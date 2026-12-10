'use strict';

const { performance } = require('node:perf_hooks');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType, Client, GatewayIntentBits, PermissionFlagsBits: P } = require('discord.js');
const {
    AudioPlayerStatus, DAVESession, EndBehaviorType, StreamType, VoiceConnectionStatus,
    createAudioPlayer, createAudioResource, entersState, joinVoiceChannel
} = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { CREATOR_ID } = require('../../src/sensei');
const { createVoiceOwnership } = require('./ownership');

const PRODUCTION_APP_ID = '1422829801995243520';
const SESSION_MS = 90_000;
const CREATOR_WAIT_MS = 120_000;

function fault(code) {
    return Object.assign(new Error(code), { code });
}

function readConfig(env) {
    if (env.VOICE_SPIKE_ENABLE !== 'true') throw fault('SPIKE_DISABLED');
    if (env.DISCORD_TOKEN) throw fault('PRODUCTION_TOKEN_VARIABLE_PRESENT');
    const { VOICE_SPIKE_APP_ID: appId, VOICE_SPIKE_GUILD_ID: guildId,
        VOICE_SPIKE_CHANNEL_ID: channelId, VOICE_SPIKE_DISCORD_TOKEN: token } = env;
    if (![appId, guildId, channelId].every(id => /^\d{17,20}$/.test(id ?? '')) || !token) {
        throw fault('SPIKE_CONFIG_MISSING');
    }
    if (appId === PRODUCTION_APP_ID) throw fault('PRODUCTION_APP_FORBIDDEN');
    return { appId, guildId, channelId, token };
}

function inspectRoom(channel, botId) {
    const normalVoice = channel?.type === ChannelType.GuildVoice;
    const occupants = normalVoice
        ? channel.guild.voiceStates.cache.filter(state => state.channelId === channel.id)
        : null;
    return {
        normalVoice,
        privateRoom: normalVoice && channel.permissionsFor(channel.guild.roles.everyone)?.has(P.ViewChannel) === false,
        creatorPresent: occupants?.has(CREATOR_ID) ?? false,
        otherParticipants: occupants?.filter(state => state.id !== CREATOR_ID && state.id !== botId).size ?? 0
    };
}

function roomIsAllowed(channel, botId) {
    const { privateRoom, creatorPresent, otherParticipants } = inspectRoom(channel, botId);
    return privateRoom && creatorPresent && otherParticipants === 0;
}

async function waitForRoom(channel, botId, signal, log) {
    const deadline = performance.now() + CREATOR_WAIT_MS;
    let lastReported = '';
    while (true) {
        signal.throwIfAborted();
        const room = inspectRoom(channel, botId);
        const summary = JSON.stringify(room);
        if (summary !== lastReported) {
            log({ phase: 'CHANNEL', ...room });
            lastReported = summary;
        }
        if (!room.normalVoice) throw fault('NORMAL_VOICE_CHANNEL_REQUIRED');
        if (!room.privateRoom) throw fault('PRIVATE_VOICE_CHANNEL_REQUIRED');
        if (room.creatorPresent && room.otherParticipants === 0) return;
        if (performance.now() >= deadline) throw fault('CREATOR_ROOM_TIMEOUT');
        await delay(500, undefined, { signal });
    }
}

function daveIsReady(connection) {
    const dave = connection?.state.networking?.state.dave;
    return connection?.state.status === VoiceConnectionStatus.Ready &&
        dave?.protocolVersion > 0 && dave.session?.ready === true;
}

function hasMicrophoneSignal(pcm) {
    for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
        if (Math.abs(pcm.readInt16LE(offset)) >= 120) return true;
    }
    return false;
}

function makeTone() {
    const pcm = Buffer.alloc(48_000 * 4);
    for (let frame = 0; frame < 48_000; frame++) {
        const fade = Math.min(1, frame / 960, (47_999 - frame) / 960);
        const value = Math.round(Math.sin(frame * 2 * Math.PI * 440 / 48_000) * 4500 * fade);
        pcm.writeInt16LE(value, frame * 4);
        pcm.writeInt16LE(value, frame * 4 + 2);
    }
    return pcm;
}

function checkNativeDave() {
    const session = new DAVESession(1, '200000000000000001', '300000000000000001', {});
    let generated = false;
    session.once('keyPackage', packet => { generated = Buffer.isBuffer(packet) && packet.length > 0; });
    session.reinit();
    if (!generated || session.session?.protocolVersion !== 1) throw fault('DAVE_NATIVE_INIT_FAILED');
    session.session.reset();
    return { phase: 'RUNTIME', nativeDave: 'KEY_PACKAGE_OK', node: process.version, arch: process.arch };
}

async function run(env = process.env, log = value => console.log(JSON.stringify(value)), mode = 'tone') {
    const config = readConfig(env);
    const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages] });
    const ownership = createVoiceOwnership();
    const abort = new AbortController();
    const stop = code => abort.abort(fault(code));
    const onTerm = () => stop('SIGNAL');
    let notice, subscription, receiver, player, decoder, connection, lease, timer;
    let received = 0;
    let firstReceivedMs;
    let firstPlayingMs;
    let phase = 'GATEWAY';
    let onVoiceState, onNoticeDelete;
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    process.once('SIGTERM', onTerm);
    process.once('SIGINT', onTerm);
    const loginTimeout = setTimeout(() => stop('GATEWAY_TIMEOUT'), 25_000);
    const onClientError = () => stop('GATEWAY_ERROR');
    client.on('error', onClientError);
    let outcome;
    try {
        const ready = new Promise((resolve, reject) => {
            abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true });
            client.once('clientReady', resolve);
        });
        const login = client.login(config.token).catch(() => { throw fault('DISCORD_LOGIN_FAILED'); });
        await Promise.all([login, ready]);
        clearTimeout(loginTimeout);
        if (client.application.id !== config.appId || client.application.id === PRODUCTION_APP_ID) {
            throw fault('APP_ID_MISMATCH');
        }
        phase = 'CHANNEL';
        const guild = await client.guilds.fetch(config.guildId);
        const channel = await guild.channels.fetch(config.channelId);
        await waitForRoom(channel, client.user.id, abort.signal, log);
        if (!channel.permissionsFor(client.user)?.has([P.ViewChannel, P.Connect, P.Speak, P.SendMessages])) {
            throw fault('CHANNEL_PERMISSIONS');
        }
        onVoiceState = (old, next) => {
            if (next.guild.id !== guild.id) return;
            if (!roomIsAllowed(channel, client.user.id) ||
                (next.id === client.user.id && (old.channelId === channel.id && next.channelId !== channel.id ||
                    next.channelId === channel.id && (next.serverDeaf || next.serverMute)))) {
                receiver?.destroy();
                stop('ROOM_CHANGED');
            }
        };
        client.on('voiceStateUpdate', onVoiceState);
        const initialNotice = mode === 'tone'
            ? 'Timmy Voice AI · Prueba DAVE. Se probará el micrófono del creador en memoria y se oirá un tono. Esta prueba no envía voz a OpenAI.'
            : 'Timmy Voice AI · Preparando una prueba privada. El micrófono se habilitará cuando se indique.';
        notice = await channel.send({ content: initialNotice, allowedMentions: { parse: [] } });
        onNoticeDelete = message => { if (message.id === notice.id) stop('NOTICE_REMOVED'); };
        client.on('messageDelete', onNoticeDelete);
        abort.signal.throwIfAborted();
        if (!roomIsAllowed(channel, client.user.id)) throw fault('ROOM_CHANGED');
        lease = ownership.acquire({ guildId: guild.id, channelId: channel.id, mode: 'voice-ai' });
        if (!lease) throw fault('VOICE_ALREADY_OWNED');
        phase = 'DAVE';
        connection = joinVoiceChannel({ guildId: guild.id, channelId: channel.id,
            adapterCreator: guild.voiceAdapterCreator, daveEncryption: true, selfDeaf: false, selfMute: false });
        connection.on('error', () => stop('VOICE_CONNECTION_ERROR'));
        connection.on(VoiceConnectionStatus.Disconnected, () => stop('VOICE_DISCONNECTED'));
        const handshake = AbortSignal.any([abort.signal, AbortSignal.timeout(20_000)]);
        await entersState(connection, VoiceConnectionStatus.Ready, handshake);
        while (!daveIsReady(connection)) await delay(50, undefined, { signal: handshake });
        log({ phase, readyMs: elapsed(), protocol: connection.state.networking.state.dave.protocolVersion });
        if (mode !== 'tone') {
            phase = mode === 'compare' ? 'COMPARE' : mode === 'wake-check' ? 'WAKE' : 'DIALOGUE';
            const { runLive } = require('./live-discord');
            outcome = await runLive({ mode, env, client, notice, connection, stop, signal: abort.signal,
                canCapture: () => !abort.signal.aborted && ownership.isActive(lease) && daveIsReady(connection) &&
                    roomIsAllowed(channel, client.user.id),
                hasSignal: hasMicrophoneSignal, log });
            return outcome.result !== 'FAIL';
        }
        await notice.edit('Timmy Voice AI · Escuchando el micrófono del creador en memoria. Habla durante unos segundos y confirma si oyes el tono.');
        abort.signal.throwIfAborted();
        phase = 'AUDIO';
        const audioStarted = performance.now();
        const audioElapsed = () => Math.round(performance.now() - audioStarted);
        const codec = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
        decoder = codec;
        receiver = connection.receiver.subscribe(CREATOR_ID, { end: { behavior: EndBehaviorType.Manual } });
        receiver.on('error', () => stop('RECEIVER_ERROR'));
        receiver.on('data', opus => {
            if (abort.signal.aborted || !ownership.isActive(lease) || !daveIsReady(connection)) return;
            try {
                const pcm = codec.decode(opus);
                if (hasMicrophoneSignal(pcm)) {
                    received++;
                    firstReceivedMs ??= audioElapsed();
                }
            } catch { stop('OPUS_DECODE_FAILED'); }
        });
        player = createAudioPlayer();
        player.on('error', () => stop('PLAYER_ERROR'));
        player.once(AudioPlayerStatus.Playing, () => { firstPlayingMs = audioElapsed(); });
        subscription = connection.subscribe(player);
        if (!subscription) throw fault('PLAYER_SUBSCRIBE_FAILED');
        player.play(createAudioResource(Readable.from([makeTone()]), { inputType: StreamType.Raw }));
        timer = setTimeout(() => stop('WINDOW_ENDED'), SESSION_MS);
        while (!abort.signal.aborted && (received < 12 || firstPlayingMs === undefined || player.state.status !== AudioPlayerStatus.Idle)) {
            await delay(50, undefined, { signal: abort.signal });
        }
        abort.signal.throwIfAborted();
        outcome = { phase, result: 'TRANSPORT_PASS_AUDIBILITY_REQUIRES_CONFIRMATION', packets: received, firstReceivedMs, firstPlayingMs };
    } catch (error) {
        outcome = { phase, result: 'FAIL', code: abort.signal.aborted ? abort.signal.reason.code :
            /^[A-Z_]+$/.test(error?.code ?? '') ? error.code :
            /^VOICE_(PROBE|DIALOGUE)_[A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'PROBE_FAILED', packets: received, firstReceivedMs, firstPlayingMs };
    } finally {
        clearTimeout(timer);
        clearTimeout(loginTimeout);
        if (lease) ownership.beginClose(lease);
        receiver?.destroy();
        decoder?.delete();
        player?.stop(true);
        subscription?.unsubscribe();
        if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
        if (onVoiceState) client.off('voiceStateUpdate', onVoiceState);
        if (onNoticeDelete) client.off('messageDelete', onNoticeDelete);
        if (notice) await notice.edit({ content: 'Timmy Voice AI · Prueba finalizada. El micrófono ya está desactivado.', components: [] }).catch(() => {});
        await client.destroy();
        process.off('SIGINT', onTerm);
        process.off('SIGTERM', onTerm);
        if (outcome) log(outcome);
    }
    return outcome.result !== 'FAIL';
}

if (require.main === module) {
    const command = Promise.resolve().then(() => {
        const mode = process.env.VOICE_SPIKE_MODE;
        const modeArgs = new Map([['runtime-check', '--runtime-check'], ['init-ledger', '--init-ledger'],
            ['budget-status', '--budget-status'], ['tone', ''], ['compare', '--compare'], ['wake-check', '--wake-check'],
            ['conversation', '--conversation'], ['realtime-measure', '--realtime-measure'], ['stage3-live', '--stage3-live']]);
        if (mode !== undefined && !modeArgs.has(mode)) throw fault('INVALID_PROBE_MODE');
        const arg = mode !== undefined ? modeArgs.get(mode) : process.argv[2];
        if (arg === '--runtime-check') { console.log(JSON.stringify(checkNativeDave())); return true; }
        if (arg === '--stage3-live') return require('./stage3-live').runStage3Lab(process.env);
        if (arg === '--realtime-measure') {
            const { runMeasuredLab } = require('./realtime-lab');
            return runMeasuredLab(process.env).then(result => {
                console.log(JSON.stringify(result));
                return result.result !== 'FAIL';
            });
        }
        if (arg === '--init-ledger' || arg === '--budget-status') {
            const { ledgerPath } = require('./live-discord');
            const { openProbeBudget } = require('./realtime-budget');
            const ledger = openProbeBudget(ledgerPath(process.env), { initialize: arg === '--init-ledger' });
            try { console.log(JSON.stringify({ phase: 'BUDGET', ...ledger.totals() })); }
            finally { ledger.close(); }
            return true;
        }
        if (arg && !['--compare', '--conversation', '--wake-check'].includes(arg)) throw fault('INVALID_PROBE_MODE');
        return run(process.env, undefined, { '--compare': 'compare', '--conversation': 'conversation', '--wake-check': 'wake-check' }[arg]);
    });
    command.then(passed => { process.exitCode = passed ? 0 : 1; }).catch(error => {
        console.error(JSON.stringify({ phase: 'CONFIG', code: /^[A-Z_]+$/.test(error?.code ?? '') ? error.code : 'PROBE_FAILED' }));
        process.exitCode = 1;
    });
}

module.exports = { readConfig, inspectRoom, roomIsAllowed, waitForRoom, daveIsReady, hasMicrophoneSignal, makeTone, checkNativeDave };
