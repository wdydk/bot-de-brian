'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { setImmediate: flush } = require('node:timers/promises');
const test = require('node:test');
const { ChannelType, Collection } = require('discord.js');
const { AudioPlayerStatus, VoiceConnectionStatus } = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { CREATOR_ID } = require('../src/sensei');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');
const { createVoiceSessions } = require('../src/voice-ai/session');

const GUILD_ID = '100000000000000001';
const ROOM_ID = '200000000000000001';
const BOT_ID = '300000000000000001';
const OTHER_ID = '300000000000000002';

function fixture(t, options = {}) {
    const client = new EventEmitter();
    const audit = new EventEmitter();
    const ownership = createVoiceOwnership();
    const notices = [];
    const input = [];
    const events = [];
    const voicePayloads = [];
    let adapterDestroyed = 0;
    let restReads = 0;
    let ends = 0;
    let joins = 0;
    let engine;
    let sessions;
    const members = new Collection([[CREATOR_ID, { id: CREATOR_ID, channelId: ROOM_ID }]]);
    client.user = { id: BOT_ID };
    client.rest = { get: async () => {
        restReads++;
        throw Object.assign(new Error('Unknown voice state'), { status: options.restStatus ?? 404, code: 10065 });
    } };
    if (options.useFastReleaseTimeout) {
        const waitForRelease = ownership.waitForRelease;
        ownership.waitForRelease = lease => waitForRelease(lease, 10);
    }
    const everyone = {};
    const guild = {
        id: GUILD_ID, roles: { everyone }, voiceStates: { cache: members },
        channels: { fetch: async () => room },
        voiceAdapterCreator: () => ({
            sendPayload(packet) {
                voicePayloads.push(packet.d.channel_id);
                const previous = members.get(BOT_ID) || { id: BOT_ID, channelId: null };
                const next = { id: BOT_ID, channelId: packet.d.channel_id, guild };
                if (next.channelId) members.set(next.id, next);
                else members.delete(next.id);
                if (next.channelId || !options.dropGatewayExit) {
                    queueMicrotask(() => { ownership.observeBotVoiceState(previous, next); sessions.onVoiceStateUpdate(previous, next); });
                }
                return true;
            },
            destroy() { adapterDestroyed++; }
        })
    };
    const room = {
        id: ROOM_ID, guild, type: ChannelType.GuildVoice,
        permissionsFor(subject) { return { has: () => subject !== everyone || options.publicRoom === true }; },
        async send(payload) {
            notices.push(payload);
            return {
                id: '400000000000000001', guildId: GUILD_ID, channelId: ROOM_ID,
                async edit(update) { notices.push(update); }
            };
        }
    };
    const receivedBy = [];
    const receiver = new EventEmitter();
    receiver.destroy = () => {};
    const player = new EventEmitter();
    player.play = resource => { player.resource = resource; };
    player.stop = () => { player.emit(AudioPlayerStatus.Idle, { resource: player.resource }); };
    const transport = {
        getVoiceConnection: () => undefined,
        createAudioPlayer: () => player,
        async entersState(connection) {
            if (options.failHandshake) throw new Error('Handshake interrupted after signalling');
            return connection;
        },
        joinVoiceChannel({ adapterCreator, daveEncryption, selfDeaf }) {
            assert.equal(daveEncryption, true);
            assert.equal(selfDeaf, false);
            joins++;
            const connection = new EventEmitter();
            const adapter = adapterCreator({});
            adapter.sendPayload({ op: 4, d: { channel_id: ROOM_ID } });
            connection.state = { status: VoiceConnectionStatus.Ready, networking: { state: { dave: { protocolVersion: 1, session: { ready: true } } } } };
            connection.receiver = { speaking: new EventEmitter(), subscribe(userId) { receivedBy.push(userId); return receiver; } };
            connection.subscribe = () => ({ unsubscribe() {} });
            connection.destroy = send => {
                if (send) adapter.sendPayload({ op: 4, d: { channel_id: null } });
                connection.state = { status: VoiceConnectionStatus.Destroyed };
                adapter.destroy();
            };
            return connection;
        }
    };
    sessions = createVoiceSessions({ client, ownership, ledger: {}, key: 'fake-test-key', guildId: GUILD_ID,
        channelId: ROOM_ID, transport, log: entry => {
            events.push(entry);
            if (entry.phase === 'CLOSED') audit.emit('closed', entry.code);
        }, ...options, async connectDialogue(params) {
            engine = params;
            return {
                append(pcm) { input.push(pcm); }, endUtterance() { ends++; }, playbackComplete() {}, close() {}
            };
        }
    });
    t.after(() => sessions.shutdown());
    return {
        sessions, audit, guild, notices, ownership, receiver, receivedBy, player, events, input, voicePayloads,
        get adapterDestroyed() { return adapterDestroyed; }, get restReads() { return restReads; },
        get joins() { return joins; }, get engine() { return engine; }, get ends() { return ends; },
        join(settings, userId = CREATOR_ID, channelId = ROOM_ID) { return sessions.join({ guild, userId, channelId, settings }); },
        async click(id) {
            const message = notices[0].components[0].components[0];
            const result = [];
            client.emit('interactionCreate', { isButton: () => true, customId: message.data.custom_id,
                user: { id }, guild, guildId: GUILD_ID, channelId: ROOM_ID, message: { id: '400000000000000001' },
                async reply(data) { result.push(data.content); }, async deferUpdate() { result.push('deferred'); } });
            await flush();
            return result;
        }
    };
}

function packet() {
    const codec = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
    try {
        const pcm = Buffer.alloc(3840);
        for (let sample = 0; sample < 960; sample++) {
            const value = Math.round(Math.sin(Math.PI * 2 * sample / 48) * 4000);
            pcm.writeInt16LE(value, sample * 4);
            pcm.writeInt16LE(value, sample * 4 + 2);
        }
        return Buffer.from(codec.encode(pcm, 960));
    } finally { codec.delete(); }
}

test('creator, authorized private room and free adapter are required before connecting', async t => {
    const state = fixture(t);
    await assert.rejects(state.join({}, OTHER_ID), { code: 'VOICE_NOT_CREATOR' });
    await assert.rejects(state.join({}, CREATOR_ID, '999'), { code: 'VOICE_WRONG_CHANNEL' });
    state.guild.voiceStates.cache.set(OTHER_ID, { id: OTHER_ID, channelId: ROOM_ID });
    await assert.rejects(state.join(), { code: 'VOICE_ROOM_UNAVAILABLE' });
    state.guild.voiceStates.cache.delete(OTHER_ID);
    const radio = state.ownership.acquire({ guildId: GUILD_ID, channelId: ROOM_ID, mode: 'radio', botId: BOT_ID });
    await assert.rejects(state.join(), { code: 'VOICE_BUSY' });
    assert.equal(state.ownership.isActive(radio), true);
    assert.equal(state.joins, 0);
});

test('manual activation is the Echo default and only the creator is subscribed after the public notice', async t => {
    const state = fixture(t);
    const armed = await state.join();
    assert.deepEqual(armed, { phase: 'armed', channelId: ROOM_ID, voice: 'echo', wake: false, activatedBy: undefined });
    assert.match(state.notices[0].content, /Activar Timmy/);
    assert.equal(state.engine, undefined);
    assert.deepEqual(state.receivedBy, []);
    assert.match((await state.click(OTHER_ID))[0], /creador/);
    assert.equal(state.engine, undefined);
    assert.deepEqual(await state.click(CREATOR_ID), ['deferred']);
    assert.equal(state.sessions.status(GUILD_ID).phase, 'listening');
    assert.equal(state.engine.voice, 'echo');
    assert.equal(state.engine.locale, 'auto');
    assert.equal(state.engine.idleMs, 60_000);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
    state.receiver.emit('data', packet());
    assert.deepEqual(state.input.map(pcm => pcm.length), [960]);
    state.engine.onAudio({ itemId: 'answer', responseId: 'response', pcm: Buffer.alloc(960) });
    assert.ok(state.player.resource.read());
    assert.equal(state.engine.onInterrupt({ itemId: 'answer' }), 20);

    const closed = once(state.audit, 'closed');
    const intruder = { id: OTHER_ID, channelId: ROOM_ID, guild: state.guild };
    state.guild.voiceStates.cache.set(OTHER_ID, intruder);
    state.sessions.onVoiceStateUpdate({ channelId: null }, intruder);
    assert.equal(state.engine.signal.aborted, true);
    state.receiver.emit('data', packet());
    assert.equal(state.input.length, 1);
    assert.deepEqual(await closed, ['ROOM_CHANGED']);
    assert.equal(state.ownership.status(GUILD_ID), null);
    assert.match(state.notices.at(-1).content, /Micrófono desactivado/);
});

test('an armed session automatically leaves without ever sending audio to OpenAI', async t => {
    const state = fixture(t, { armTimeoutMs: 15 });
    const closed = once(state.audit, 'closed');
    await state.join();
    await Promise.race([closed, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Session did not close')), 200); closed.then(() => clearTimeout(timer)); })]);
    assert.deepEqual(await closed, ['ARM_IDLE']);
    assert.equal(state.engine, undefined);
    assert.equal(state.sessions.status(GUILD_ID), null);
});

test('a configured wake detector sees only local 16 kHz input until activation and dialogue inactivity disconnects', async t => {
    const localInput = [];
    let workerClosed = false;
    let wake;
    const state = fixture(t, { wakeConfig: { model: '/isolated-model' }, startWake: (_options, onWake) => {
        wake = onWake;
        return { input(pcm) { localInput.push(pcm); }, endUtterance() {}, close() { workerClosed = true; } };
    } });
    await state.join({ voice: 'cedar', locale: 'es', wake: true, idleSeconds: 30 });
    state.receiver.emit('data', packet());
    assert.deepEqual(localInput.map(pcm => pcm.length), [640]);
    assert.equal(state.engine, undefined);
    wake();
    await flush();
    assert.equal(workerClosed, true);
    assert.equal(state.sessions.status(GUILD_ID).activatedBy, 'wake');
    assert.equal(state.engine.voice, 'cedar');
    assert.equal(state.engine.locale, 'es');
    assert.equal(state.engine.idleMs, 30_000);
    const closed = once(state.audit, 'closed');
    state.engine.onEvent({ type: 'closed', code: 'VOICE_DIALOGUE_IDLE', transcript: 'private user text' });
    assert.deepEqual(await closed, ['VOICE_DIALOGUE_IDLE']);
    assert.equal(state.sessions.status(GUILD_ID), null);
    assert.match(state.notices.at(-1).content, /inactividad/);
    assert.ok(!JSON.stringify(state.events).includes('private user text'));
});

test('a failed handshake releases once the sent leave is reconciled by Discord REST without a Gateway acknowledgement', async t => {
    const state = fixture(t, { failHandshake: true, dropGatewayExit: true, useFastReleaseTimeout: true });
    await assert.rejects(state.join(), { code: 'VOICE_JOIN_FAILED' });
    assert.deepEqual(state.voicePayloads, [ROOM_ID, null]);
    assert.equal(state.restReads, 1);
    assert.equal(state.ownership.status(GUILD_ID), null);
});

test('a REST access error leaves ownership in closing state until Discord exit is confirmed', async t => {
    const state = fixture(t, { failHandshake: true, dropGatewayExit: true, useFastReleaseTimeout: true, restStatus: 403 });
    await assert.rejects(state.join(), { code: 'VOICE_JOIN_FAILED' });
    assert.equal(state.restReads, 1);
    assert.equal(state.ownership.status(GUILD_ID).closing, true);
    await assert.rejects(state.join(), { code: 'VOICE_BUSY' });
});

test('a stale voice session does not send a leave or destroy a successor adapter', async t => {
    const state = fixture(t);
    await state.join();
    state.ownership.forgetGuild(GUILD_ID);
    const successor = state.ownership.acquire({ guildId: GUILD_ID, channelId: ROOM_ID, mode: 'radio', botId: BOT_ID });
    assert.equal(await state.sessions.leave(GUILD_ID, CREATOR_ID), true);
    assert.equal(state.ownership.isActive(successor), true);
    assert.deepEqual(state.voicePayloads, [ROOM_ID]);
    assert.equal(state.adapterDestroyed, 0);
});
