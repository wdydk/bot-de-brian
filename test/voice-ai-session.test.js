'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { setImmediate: flush } = require('node:timers/promises');
const test = require('node:test');
const { ChannelType, Collection, MessageFlags } = require('discord.js');
const { AudioPlayerStatus, VoiceConnectionStatus } = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { CREATOR_ID } = require('../src/sensei');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');
const { createVoiceSessions } = require('../src/voice-ai/session');
const { openDialogue } = require('../src/voice-ai/dialogue');
const { MODEL } = require('../src/voice-ai/budget');
const { createVoicePolicy } = require('../src/voice-ai/policy');

const GUILD_ID = '100000000000000001';
const ROOM_ID = '200000000000000001';
const BOT_ID = '300000000000000001';
const OTHER_ID = '300000000000000002';
const THIRD_ID = '300000000000000003';
const ROLE_ID = '500000000000000001';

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
    let rejectFollowUp = options.failFollowUpOnce;
    let engine;
    let sessions;
    const engines = [];
    const memberProfiles = new Collection();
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
        id: GUILD_ID, roles: { everyone, cache: new Collection([[ROLE_ID, { id: ROLE_ID }]]) }, voiceStates: { cache: members },
        members: { cache: memberProfiles, fetch: async query => {
            assert.deepEqual({ cache: query.cache, force: query.force }, { cache: false, force: true });
            return options.fetchMember ? options.fetchMember(query.user, memberProfiles) : memberProfiles.get(query.user);
        } },
        channels: { cache: new Collection(), fetch: async () => room },
        voiceAdapterCreator: () => ({
            sendPayload(packet) {
                voicePayloads.push(packet.d.channel_id);
                if (packet.d.channel_id === null && options.rejectGatewayLeave) return false;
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
    client.guilds = { cache: new Collection([[GUILD_ID, guild]]) };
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
    guild.channels.cache.set(ROOM_ID, room);
    const store = { data: { guilds: options.config ? { [GUILD_ID]: { voiceAiPolicy: options.config } } : {} }, save() {} };
    const policy = options.config ? createVoicePolicy({ store, client, enabled: true }) : undefined;
    const receivedBy = [];
    const receivers = new Map();
    const receiversPerGuild = new Map([[GUILD_ID, receivers]]);
    function makeReceiver() {
        const receiver = new EventEmitter();
        receiver.destroy = () => { receiver.destroyed = true; };
        return receiver;
    }
    const receiver = makeReceiver();
    receivers.set(CREATOR_ID, receiver);
    const player = new EventEmitter();
    player.play = resource => { player.resource = resource; };
    let stops = 0;
    player.stop = () => { stops++; player.emit(AudioPlayerStatus.Idle, { resource: player.resource }); };
    let connection;
    const transport = {
        getVoiceConnection: () => undefined,
        createAudioPlayer: () => player,
        async entersState(connection) {
            if (options.failHandshake) throw new Error('Handshake interrupted after signalling');
            return connection;
        },
        joinVoiceChannel({ guildId: targetGuild, channelId: targetChannel, adapterCreator, daveEncryption, selfDeaf }) {
            assert.equal(daveEncryption, true);
            assert.equal(selfDeaf, false);
            joins++;
            const joined = new EventEmitter();
            connection = joined;
            const adapter = adapterCreator({});
            adapter.sendPayload({ op: 4, d: { channel_id: targetChannel } });
            joined.state = { status: VoiceConnectionStatus.Ready, networking: { state: { dave: { protocolVersion: 1, session: { ready: true } } } } };
            joined.receiver = { speaking: new EventEmitter(), subscribe(userId) {
                receivedBy.push(userId);
                const tracks = receiversPerGuild.get(targetGuild);
                const track = tracks.get(userId) || makeReceiver();
                tracks.set(userId, track);
                return track;
            } };
            joined.subscribe = () => ({ unsubscribe() {} });
            joined.destroy = send => {
                if (send) adapter.sendPayload({ op: 4, d: { channel_id: null } });
                joined.state = { status: VoiceConnectionStatus.Destroyed };
                adapter.destroy();
            };
            return joined;
        }
    };
    const scoped = [];
    sessions = createVoiceSessions({ client, ownership, ledger: { forParticipant(guildId, userId) {
        const result = { guildId, userId };
        scoped.push(result);
        return result;
    } }, key: 'fake-test-key', guildId: GUILD_ID, policy,
        channelId: ROOM_ID, transport, log: entry => {
            events.push(entry);
            if (entry.phase === 'CLOSED') audit.emit('closed', entry.code);
        }, ...options, async connectDialogue(params) {
            engine = params;
            if (options.connectDialogue) return options.connectDialogue(params);
            const inputs = [];
            const context = { params, inputs, discards: 0, clearing: false };
            engines.push(context);
            return {
                get clearing() { return context.clearing; },
                discardUnconfirmed() { context.clearing = true; context.discards++; return true; },
                append(pcm) { input.push(pcm); inputs.push(pcm); }, endUtterance() { ends++; }, playbackComplete() {}, close() {}
            };
        }
    });
    t.after(() => sessions.shutdown());
    return {
        sessions, audit, guild, notices, ownership, receiver, receivers, receivedBy, player, events, input, voicePayloads, memberProfiles, engines, scoped, policy, store,
        get adapterDestroyed() { return adapterDestroyed; }, get restReads() { return restReads; },
        get joins() { return joins; }, get engine() { return engine; }, get ends() { return ends; }, get stops() { return stops; },
        join(settings, userId = CREATOR_ID, channelId = ROOM_ID) { return sessions.join({ guild, userId, channelId, settings }); },
        endSpeech(userId) { connection.receiver.speaking.emit('end', userId); },
        fixtureGuild(otherId, otherRoomId) {
            const noticeId = otherRoomId + '1';
            const localNotices = [];
            const voiceStates = new Collection([[CREATOR_ID, { id: CREATOR_ID, channelId: otherRoomId }]]);
            const otherGuild = {
                id: otherId, roles: { everyone: {}, cache: new Collection() },
                voiceStates: { cache: voiceStates }, members: { cache: new Collection(), fetch: async query => otherGuild.members.cache.get(query.user) },
                channels: { cache: new Collection(), fetch: async () => otherRoom },
                voiceAdapterCreator: () => ({
                    sendPayload(packet) {
                        const previous = voiceStates.get(BOT_ID) || { channelId: null };
                        const next = { id: BOT_ID, channelId: packet.d.channel_id, guild: otherGuild };
                        if (next.channelId) voiceStates.set(BOT_ID, next);
                        else voiceStates.delete(BOT_ID);
                        queueMicrotask(() => { ownership.observeBotVoiceState(previous, next); sessions.onVoiceStateUpdate(previous, next); });
                        return true;
                    },
                    destroy() {}
                })
            };
            otherGuild.members.cache.set(CREATOR_ID, { id: CREATOR_ID, user: { bot: false }, guild: otherGuild });
            const otherRoom = {
                id: otherRoomId, guild: otherGuild, type: ChannelType.GuildVoice,
                permissionsFor() { return { has: () => true }; },
                async send(payload) {
                    localNotices.push(payload);
                    return { id: noticeId, guildId: otherId, channelId: otherRoomId, async edit(update) { localNotices.push(update); } };
                }
            };
            const otherReceivers = new Map();
            receiversPerGuild.set(otherId, otherReceivers);
            otherGuild.channels.cache.set(otherRoomId, otherRoom);
            client.guilds.cache.set(otherId, otherGuild);
            store.data.guilds[otherId] = { voiceAiPolicy: { mode: 'public', roles: [], channels: [otherRoomId], wake: false } };
            return { guild: otherGuild, roomId: otherRoomId, noticeId, notices: localNotices, receivers: otherReceivers };
        },
        async click(id, index = 0, messageId = '400000000000000001', target = { guild, roomId: ROOM_ID, notices }) {
            const message = target.notices[0].components[0].components[index];
            const result = [];
            client.emit('interactionCreate', { isButton: () => true, customId: message.data.custom_id,
                user: { id }, guild: target.guild, guildId: target.guild.id, channelId: target.roomId, message: { id: messageId },
                async reply(data) { result.push(data.content); }, async deferUpdate() { result.push('deferred'); },
                async followUp(data) {
                    assert.equal(data.flags, MessageFlags.Ephemeral);
                    assert.equal(result[0], 'deferred');
                    if (rejectFollowUp) {
                        rejectFollowUp = false;
                        throw new Error('Discord follow-up did not reach the participant');
                    }
                    result.push(data.content);
                } });
            await flush();
            return result;
        }
    };
}

function addParticipant(state, id, roles = [], extra = {}) {
    const member = { id, user: { bot: false }, guild: state.guild, roles: { cache: new Collection(roles.map(role => [role, { id: role }])) }, ...extra };
    state.memberProfiles.set(id, member);
    state.guild.voiceStates.cache.set(id, { id, channelId: ROOM_ID, guild: state.guild });
    return member;
}

function packet(amplitude = 4000) {
    const codec = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
    try {
        const pcm = Buffer.alloc(3840);
        for (let sample = 0; sample < 960; sample++) {
            const value = Math.round(Math.sin(Math.PI * 2 * sample / 48) * amplitude);
            pcm.writeInt16LE(value, sample * 4);
            pcm.writeInt16LE(value, sample * 4 + 2);
        }
        return Buffer.from(codec.encode(pcm, 960));
    } finally { codec.delete(); }
}

function speak(receiver, frames = 6, opus = packet()) {
    for (let frame = 0; frame < frames; frame++) receiver.emit('data', opus);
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
    assert.match(state.notices[0].content, /Activar Timmy\*\* una vez/);
    assert.match(state.notices[0].content, /pueden ser oídas/);
    assert.deepEqual(state.notices[0].components[0].components.map(button => button.data.label), ['Activar Timmy', 'Retirar consentimiento']);
    assert.equal(state.engine, undefined);
    assert.deepEqual(state.receivedBy, []);
    assert.match((await state.click(OTHER_ID))[0], /creador/);
    assert.equal(state.engine, undefined);
    const activation = await state.click(CREATOR_ID);
    assert.equal(activation[0], 'deferred');
    assert.match(activation[1], /Ya puedes hablar/);
    assert.equal(state.sessions.status(GUILD_ID).phase, 'listening');
    assert.equal(state.engine.voice, 'echo');
    assert.equal(state.engine.locale, 'auto');
    assert.equal(state.engine.idleMs, 60_000);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
    assert.match((await state.click(CREATOR_ID))[1], /Ya puedes hablar/);
    assert.equal(state.engines.length, 1);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
    speak(state.receiver);
    assert.deepEqual(state.input.map(pcm => pcm.length), [6 * 960]);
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

test('a failed private confirmation can be retried without reopening the participant context', async t => {
    const state = fixture(t, { failFollowUpOnce: true });
    await state.join();
    assert.deepEqual(await state.click(CREATOR_ID), ['deferred']);
    assert.equal(state.sessions.status(GUILD_ID).phase, 'listening');
    assert.match(state.notices.at(-1).content, /Escucha activa/);
    assert.match((await state.click(CREATOR_ID))[1], /Ya puedes hablar/);
    assert.equal(state.engines.length, 1);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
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
    assert.deepEqual(state.receivedBy, []);
    const activation = await state.click(CREATOR_ID, 1);
    assert.deepEqual(activation, ['deferred']);
    state.receiver.emit('data', packet());
    assert.deepEqual(localInput.map(pcm => pcm.length), [640]);
    assert.equal(state.engine, undefined);
    wake();
    await flush();
    assert.match(activation[1], /Ya puedes hablar/);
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

test('a rejected Gateway leave releases the lease when REST confirms the bot is absent', async t => {
    const state = fixture(t, { rejectGatewayLeave: true, useFastReleaseTimeout: true });
    await state.join();
    state.guild.voiceStates.cache.delete(BOT_ID);
    assert.equal(await state.sessions.leave(GUILD_ID, CREATOR_ID), true);
    assert.deepEqual(state.voicePayloads, [ROOM_ID, null]);
    assert.equal(state.restReads, 1);
    assert.equal(state.ownership.status(GUILD_ID), null);
    assert.equal((await state.join()).phase, 'armed');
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

const rolePolicy = { mode: 'roles', roles: [ROLE_ID], channels: [ROOM_ID], limitUsd: 20, wake: false };

test('a trial balance exhausted after join explains activation privately and never opens audio', async t => {
    let sockets = 0;
    const state = fixture(t, { config: rolePolicy, connectDialogue: params => openDialogue({
        ...params, ledger: { totals: () => ({ availableUsd: 0.04, testing: { availableUsd: 0.04 } }) },
        createSocket: () => { sockets++; throw new Error('unexpected'); }
    }) });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    addParticipant(state, OTHER_ID, [ROLE_ID]);
    await state.join();
    const creator = await state.click(CREATOR_ID);
    assert.match(creator[1], /pruebas.*\$0\.10.*\/voice usage/);
    const participant = await state.click(OTHER_ID);
    assert.match(participant[1], /presupuesto/);
    assert.doesNotMatch(participant[1], /pruebas|\$|usage/);
    assert.doesNotMatch(state.notices.at(-1).content, /presupuesto|\$|usage/);
    assert.deepEqual(state.events.filter(e => e.phase === 'PARTICIPANT').map(e => e.code), ['VOICE_BUDGET_TRIAL', 'VOICE_BUDGET_TRIAL']);
    assert.equal(sockets, 0);
    assert.deepEqual(state.receivedBy, []);
    assert.equal(state.sessions.status(GUILD_ID).phase, 'armed');
});

test('unknown activation errors stay private and another participant keeps their conversation', async t => {
    const state = fixture(t, { config: rolePolicy, connectDialogue(params) {
        if (!params.participant.isCreator) throw Object.assign(new Error('sensitive details'), { code: 'PRIVATE_ID' });
        return { close() {} };
    } });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    addParticipant(state, OTHER_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    const replies = await state.click(OTHER_ID);
    assert.match(replies[1], /\/voice status/);
    assert.equal(state.events.at(-1).code, 'ACTIVATION_FAILED');
    assert.doesNotMatch(JSON.stringify([replies, state.events, state.notices]), /sensitive details|PRIVATE_ID/);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
    assert.deepEqual(state.sessions.list()[0].participants, [CREATOR_ID]);
});

test('wake activation reports OpenAI throttling privately and stops the local receiver', async t => {
    let wake;
    const state = fixture(t, { config: { ...rolePolicy, wake: true }, wakeConfig: { model: '/isolated-model' },
        startWake(_options, onWake) { wake = onWake; return { close() {} }; },
        connectDialogue() { throw Object.assign(new Error('private provider text'), { code: 'VOICE_DIALOGUE_HTTP_429' }); }
    });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    const replies = await state.click(CREATOR_ID, 1);
    wake();
    await flush();
    assert.match(replies[1], /OpenAI limitó/);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_HTTP_429');
    assert.doesNotMatch(JSON.stringify([replies, state.events]), /private provider text/);
    assert.equal(state.receiver.destroyed, true);
});

test('a late connection rejection after withdrawal does not send a second failure', async t => {
    let fail;
    const state = fixture(t, { config: rolePolicy, connectDialogue: () => new Promise((_resolve, reject) => { fail = reject; }) });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    const activation = await state.click(CREATOR_ID);
    await state.click(CREATOR_ID, 1);
    fail(new Error('VOICE_DIALOGUE_DISCONNECTED'));
    await flush();
    assert.deepEqual(activation, ['deferred']);
    assert.equal(state.events.at(-1).code, 'CONSENT_WITHDRAWN');
    assert.deepEqual(state.receivedBy, []);
});

test('isolated clicks and a quiet microphone never take a turn or start an upload', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t, { config: rolePolicy });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    for (const packets of [1, 4, 5, 3]) {
        speak(state.receiver, packets);
        state.endSpeech(CREATOR_ID);
        t.mock.timers.tick(150);
    }
    speak(state.receiver, 80, packet(40));
    t.mock.timers.tick(2_000);
    assert.equal(state.engine.inputActive(), false);
    assert.equal(state.sessions.list()[0].speakerId, undefined);
    assert.deepEqual(state.input, []);
    assert.equal(state.ends, 0);
    assert.equal(state.engines[0].discards, 0);
});

test('a pause of 500 or 999 ms stays in one turn, and the first full second ends it exactly once', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t, { config: rolePolicy });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    state.engine.onEvent({ type: 'speech_started' });
    for (const pause of [500, 999]) {
        t.mock.timers.tick(100);
        state.endSpeech(CREATOR_ID);
        t.mock.timers.tick(pause - 100);
        assert.equal(state.ends, 0);
        assert.equal(state.engine.inputActive(), true);
        speak(state.receiver);
    }
    t.mock.timers.tick(100);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(899);
    assert.equal(state.ends, 0);
    t.mock.timers.tick(1);
    assert.equal(state.engine.inputActive(), false);
    assert.equal(state.ends, 1);
    assert.equal(Buffer.concat(state.input).length, 18 * 960);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(1_500);
    assert.equal(state.ends, 1);
});

test('isolated clicks inside the pause cannot keep the microphone turn open', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    for (let i = 0; i < 4; i++) {
        t.mock.timers.tick(200);
        state.receiver.emit('data', packet());
        state.endSpeech(CREATOR_ID);
    }
    t.mock.timers.tick(200);
    assert.equal(state.ends, 1);
    assert.equal(state.input.length, 1);
});

test('a new syllable starting at 990 ms gets time to qualify without a second turn', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(990);
    const opus = packet();
    for (let i = 0; i < 6; i++) {
        if (i) t.mock.timers.tick(20);
        state.receiver.emit('data', opus);
    }
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(999);
    assert.equal(state.ends, 0);
    assert.equal(state.input.length, 2);
    t.mock.timers.tick(1);
    assert.equal(state.ends, 1);
});

test('Discord and Realtime together reserve once and never respond early to a split sentence', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let holds = 0;
    const sent = [];
    const peer = new EventEmitter();
    const event = (type, fields) => peer.emit('message', JSON.stringify({ type, ...fields }));
    peer.terminate = () => {};
    peer.send = (raw, cb) => {
        const packet = JSON.parse(raw);
        sent.push(packet.type);
        cb();
        if (packet.type === 'session.update') event('session.updated', { session: packet.session });
    };
    const state = fixture(t, { connectDialogue: params => openDialogue({
        ...params, ledger: { totals: () => ({ availableUsd: 1 }), reserve: () => ++holds },
        createSocket() {
            queueMicrotask(() => event('session.created', { session: { model: MODEL } }));
            return peer;
        }
    }) });
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver, 2);
    state.endSpeech(CREATOR_ID);
    assert.equal(holds, 0);
    assert.deepEqual(sent, ['session.update']);
    speak(state.receiver);
    event('input_audio_buffer.speech_started', { item_id: 'one' });
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(500);
    assert.equal(sent.filter(type => type === 'input_audio_buffer.append').length, 1);
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    event('input_audio_buffer.speech_stopped', { item_id: 'one' });
    event('input_audio_buffer.committed', { item_id: 'one' });
    event('conversation.item.done', { item: { id: 'one', role: 'user' } });
    t.mock.timers.tick(999);
    assert.equal(sent.includes('response.create'), false);
    t.mock.timers.tick(1);
    assert.equal(sent.filter(type => type === 'response.create').length, 1);
    assert.equal(holds, 1);
});

test('silent PCM without a Discord end event cannot postpone the response indefinitely', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    state.engine.onEvent({ type: 'speech_started' });
    const silence = packet(0);
    for (let i = 0; i < 60; i++) {
        t.mock.timers.tick(20);
        state.receiver.emit('data', silence);
    }
    assert.equal(state.ends, 1);
    assert.equal(state.engine.inputActive(), false);
    assert.ok(state.input.length < 12);
});

test('a click during playback never cancels the answer or keeps the turn busy', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    t.mock.timers.tick(1_000);
    state.engine.onEvent({ type: 'response_started' });
    state.engine.onAudio({ itemId: 'item', responseId: 'response', pcm: Buffer.alloc(960) });
    state.receiver.emit('data', packet());
    state.endSpeech(CREATOR_ID);
    assert.equal(state.input.length, 1);
    assert.equal(state.stops, 0);
    state.engine.onEvent({ type: 'audio-done', itemId: 'item' });
    state.engine.onEvent({ type: 'response_done' });
    assert.ok(state.player.resource.read());
    state.player.stop();
    assert.equal(state.sessions.list()[0].speakerId, undefined);
    assert.equal(state.engines[0].discards, 0);
});

test('withdrawal and access loss during a pause cancel the pending end of speech', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const withdraw of [true, false]) {
        const state = fixture(t, { config: rolePolicy });
        const member = addParticipant(state, CREATOR_ID, [ROLE_ID]);
        await state.join();
        await state.click(CREATOR_ID);
        speak(state.receiver);
        t.mock.timers.tick(700);
        if (withdraw) await state.click(CREATOR_ID, 1);
        else member.roles.cache.delete(ROLE_ID);
        t.mock.timers.tick(300);
        assert.equal(state.ends, 0);
        assert.equal(state.engine.signal.aborted, true);
        assert.equal(state.sessions.list()[0].speakerId, undefined);
    }
});

test('unconfirmed noise releases a shared turn, late events cannot take another listener’s turn', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t, { config: rolePolicy, publicRoom: true });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    addParticipant(state, OTHER_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    await state.click(OTHER_ID);
    const [first, second] = state.engines;
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(600);
    speak(state.receiver);
    t.mock.timers.tick(600);
    assert.equal(first.discards, 0);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(400);
    t.mock.timers.tick(1_100);
    assert.equal(first.discards, 1);
    assert.equal(state.sessions.list()[0].speakerId, undefined);
    state.receiver.emit('data', packet());
    assert.equal(first.inputs.length, 2);
    speak(state.receivers.get(OTHER_ID));
    state.endSpeech(OTHER_ID);
    second.params.onEvent({ type: 'speech_started' });
    first.params.onEvent({ type: 'speech_started' });
    first.params.onAudio({ itemId: 'late', responseId: 'stale', pcm: Buffer.alloc(960) });
    first.params.onEvent({ type: 'closed', code: 'VOICE_DIALOGUE_LATE_INPUT' });
    t.mock.timers.tick(1_100);
    assert.equal(state.player.resource, undefined);
    assert.equal(state.sessions.list()[0].speakerId, OTHER_ID);
    assert.equal(second.inputs.length, 1);
    assert.equal(second.discards, 0);
    assert.equal(second.params.signal.aborted, false);
});

test('noise during playback waits for the audible response to finish before freeing the turn', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t, { config: rolePolicy, publicRoom: true });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(1_000);
    state.engine.onEvent({ type: 'response_started' });
    state.engine.onAudio({ itemId: 'item', responseId: 'response', pcm: Buffer.alloc(960) });
    speak(state.receiver);
    state.endSpeech(CREATOR_ID);
    state.engine.onEvent({ type: 'audio-done', itemId: 'item' });
    state.engine.onEvent({ type: 'response_done' });
    t.mock.timers.tick(1_100);
    assert.equal(state.engines[0].discards, 0);
    assert.ok(state.player.resource.read());
    state.player.stop();
    t.mock.timers.tick(1_100);
    assert.equal(state.engines[0].discards, 1);
    assert.equal(state.sessions.list()[0].speakerId, undefined);
});

test('only an authorized participant who accepted is subscribed and each turn stays in its own context', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const state = fixture(t, { config: rolePolicy, publicRoom: true });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    addParticipant(state, OTHER_ID, [ROLE_ID]);
    addParticipant(state, THIRD_ID, [], { permissions: { has: () => true } });
    await state.join();
    assert.deepEqual(state.receivedBy, []);
    assert.equal(state.engines.length, 0);
    assert.match((await state.click(THIRD_ID))[0], /No tienes acceso/);
    assert.deepEqual(await state.click(OTHER_ID, 0, 'uncorrelated-notice'), []);
    assert.equal(state.engines.length, 0);
    assert.match((await state.click(CREATOR_ID))[1], /Ya puedes hablar/);
    assert.deepEqual(state.receivedBy, [CREATOR_ID]);
    assert.match((await state.click(OTHER_ID))[1], /Ya puedes hablar/);
    assert.deepEqual(state.receivedBy, [CREATOR_ID, OTHER_ID]);
    assert.deepEqual(state.scoped, [{ guildId: GUILD_ID, userId: CREATOR_ID }, { guildId: GUILD_ID, userId: OTHER_ID }]);
    assert.deepEqual(state.engines.map(engine => engine.params.participant.isCreator), [true, false]);
    assert.notEqual(state.engines[0].params.signal, state.engines[1].params.signal);
    assert.deepEqual(state.sessions.list()[0].participants, [CREATOR_ID, OTHER_ID]);
    speak(state.receiver);
    speak(state.receivers.get(OTHER_ID));
    assert.equal(state.engines[0].inputs.length, 1);
    assert.equal(state.engines[1].inputs.length, 0);
    state.endSpeech(CREATOR_ID);
    t.mock.timers.tick(1_000);
    state.engines[0].params.onEvent({ type: 'response_started' });
    state.engines[0].params.onAudio({ itemId: 'first-item', responseId: 'first-response', pcm: Buffer.alloc(960) });
    state.engines[0].params.onEvent({ type: 'audio-done', itemId: 'first-item' });
    state.engines[0].params.onEvent({ type: 'response_done' });
    speak(state.receivers.get(OTHER_ID));
    assert.equal(state.engines[1].inputs.length, 0);
    assert.ok(state.player.resource.read());
    state.player.stop();
    speak(state.receivers.get(OTHER_ID));
    assert.equal(state.engines[0].inputs.length, 1);
    assert.equal(state.engines[1].inputs.length, 1);
    assert.equal(state.sessions.list()[0].speakerId, OTHER_ID);
});

test('a role revocation destroys the stream, stops queued playback and leaves other authorized contexts intact', async t => {
    const state = fixture(t, { config: rolePolicy, publicRoom: true });
    const creator = addParticipant(state, CREATOR_ID, [ROLE_ID]);
    addParticipant(state, OTHER_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    await state.click(OTHER_ID);
    const [owner, other] = state.engines;
    speak(state.receiver);
    owner.params.onEvent({ type: 'response_started' });
    owner.params.onAudio({ itemId: 'same-id', responseId: 'response', pcm: Buffer.alloc(960) });
    assert.ok(state.player.resource);
    const next = { ...creator, roles: { cache: new Collection() } };
    state.memberProfiles.set(CREATOR_ID, next);
    state.sessions.onMemberUpdate(creator, next);
    assert.equal(owner.params.signal.aborted, true);
    assert.equal(state.receiver.destroyed, true);
    assert.equal(state.stops, 1);
    assert.equal(other.params.signal.aborted, false);
    state.receiver.emit('data', packet());
    owner.params.onAudio({ itemId: 'same-id', responseId: 'response', pcm: Buffer.alloc(960) });
    speak(state.receivers.get(OTHER_ID));
    assert.equal(owner.inputs.length, 1);
    assert.equal(other.inputs.length, 1);
    assert.equal(state.sessions.list()[0].speakerId, OTHER_ID);
});

test('each audio packet rechecks role membership even before the update listener runs', async t => {
    const state = fixture(t, { config: rolePolicy });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    state.memberProfiles.get(CREATOR_ID).roles.cache.delete(ROLE_ID);
    state.receiver.emit('data', packet());
    assert.equal(state.engine.signal.aborted, true);
    assert.equal(state.receiver.destroyed, true);
    assert.deepEqual(state.input, []);
});

test('withdrawing consent while the role check is pending cancels activation', async t => {
    let pending;
    let fetches = 0;
    const state = fixture(t, { config: rolePolicy, fetchMember(id, profiles) {
        if (++fetches === 1) return profiles.get(id);
        return new Promise(resolve => { pending = () => resolve(profiles.get(id)); });
    } });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    assert.deepEqual(await state.click(CREATOR_ID), ['deferred']);
    assert.deepEqual(await state.click(CREATOR_ID, 1), ['Tu pista ya no se procesa.']);
    pending();
    await flush();
    assert.equal(state.engine, undefined);
    assert.deepEqual(state.receivedBy, []);
});

test('emergency switch revokes every participant and closes the room before further audio', async t => {
    const state = fixture(t, { config: { ...rolePolicy, mode: 'public', roles: [] }, publicRoom: true });
    addParticipant(state, CREATOR_ID);
    addParticipant(state, OTHER_ID);
    await state.join();
    await state.click(CREATOR_ID);
    await state.click(OTHER_ID);
    const closed = once(state.audit, 'closed');
    state.policy.setEmergency(CREATOR_ID, true);
    state.sessions.onPolicyChanged();
    assert.equal(state.engines.every(engine => engine.params.signal.aborted), true);
    assert.equal(state.receivers.get(OTHER_ID).destroyed, true);
    assert.deepEqual(await closed, ['VOICE_GLOBAL_PAUSE']);
    assert.match(state.notices.at(-1).content, /pausa global/);
    assert.deepEqual(state.sessions.list(), []);
});

test('rooms in different servers have independent turns and consent and retain the global room limit', async t => {
    const state = fixture(t, { config: { ...rolePolicy, mode: 'public', roles: [] }, publicRoom: true });
    addParticipant(state, CREATOR_ID);
    const secondary = state.fixtureGuild('100000000000000002', '200000000000000002');
    const third = state.fixtureGuild('100000000000000003', '200000000000000003');
    const full = state.fixtureGuild('100000000000000004', '200000000000000004');
    const enter = target => state.sessions.join({ guild: target.guild, userId: CREATOR_ID, channelId: target.roomId });
    await state.join();
    await enter(secondary);
    await enter(third);
    await assert.rejects(enter(full), { code: 'VOICE_SESSION_LIMIT' });
    await state.click(CREATOR_ID);
    assert.deepEqual(secondary.receivers, new Map());
    await state.click(CREATOR_ID, 0, secondary.noticeId, secondary);
    const [primaryEngine, secondaryEngine] = state.engines;
    assert.deepEqual(state.scoped, [{ guildId: GUILD_ID, userId: CREATOR_ID }, { guildId: secondary.guild.id, userId: CREATOR_ID }]);
    speak(state.receiver);
    assert.equal(primaryEngine.inputs.length, 1);
    assert.equal(secondaryEngine.inputs.length, 0);
    speak(secondary.receivers.get(CREATOR_ID));
    assert.equal(primaryEngine.inputs.length, 1);
    assert.equal(secondaryEngine.inputs.length, 1);
    await state.sessions.forceLeave(GUILD_ID);
    assert.equal(primaryEngine.params.signal.aborted, true);
    assert.equal(secondaryEngine.params.signal.aborted, false);
    assert.deepEqual(state.sessions.list().map(room => room.guildId), [secondary.guild.id, third.guild.id]);
});

for (const [change, code, message] of [
    [{ channelId: null }, 'VOICE_DISCONNECTED', /conexión de voz/],
    [{ channelId: '200000000000000002' }, 'VOICE_BOT_MOVED', /otro canal/],
    [{ serverMute: true }, 'VOICE_BOT_MUTED', /silenció/],
    [{ serverDeaf: true, serverMute: true }, 'VOICE_BOT_DEAFENED', /ensordeció/]
]) {
    test('bot voice state immediately stops capture and explains ' + code, async t => {
        const state = fixture(t, { config: rolePolicy });
        addParticipant(state, CREATOR_ID, [ROLE_ID]);
        await state.join();
        await state.click(CREATOR_ID);
        const states = state.guild.voiceStates.cache;
        const old = states.get(BOT_ID);
        const next = { ...old, ...change };
        if (next.channelId) states.set(BOT_ID, next);
        else states.delete(BOT_ID);
        const closed = once(state.audit, 'closed');
        state.ownership.observeBotVoiceState(old, next);
        state.sessions.onVoiceStateUpdate(old, next);
        assert.equal(state.engine.signal.aborted, true);
        assert.deepEqual(await closed, [code]);
        assert.match(state.notices.at(-1).content, message);
        assert.doesNotMatch(state.notices.at(-1).content, /autorizada|\d{17,20}/);
    });
}

test('channel renames preserve consent and a real permission loss closes with a Discord notice', async t => {
    const state = fixture(t, { config: rolePolicy });
    addParticipant(state, CREATOR_ID, [ROLE_ID]);
    await state.join();
    await state.click(CREATOR_ID);
    const room = state.guild.channels.cache.get(ROOM_ID);
    const renamed = { ...room, name: 'Private channel name' };
    state.sessions.onChannelChanged({ ...room, id: '200000000000000002' }, null);
    state.sessions.onChannelChanged(room, renamed);
    assert.equal(state.sessions.status(GUILD_ID).phase, 'listening');
    assert.equal(state.engine.signal.aborted, false);
    const closed = once(state.audit, 'closed');
    state.sessions.onChannelChanged(renamed, { ...renamed, permissionsFor: () => ({ has: () => false }) });
    assert.equal(state.receiver.destroyed, true);
    assert.deepEqual(await closed, ['VOICE_ROOM_PERMISSIONS']);
    assert.match(state.notices.at(-1).content, /permisos de Discord/);
    assert.doesNotMatch(JSON.stringify(state.events), /Private channel name|\d{17,20}/);
});

test('a removed channel and a revoked channel policy report distinct causes', async t => {
    for (const deleted of [true, false]) {
        const state = fixture(t, { config: rolePolicy });
        addParticipant(state, CREATOR_ID, [ROLE_ID]);
        await state.join();
        const closed = once(state.audit, 'closed');
        if (deleted) state.sessions.onChannelChanged(state.guild.channels.cache.get(ROOM_ID), null);
        else {
            state.store.data.guilds[GUILD_ID].voiceAiPolicy = { ...rolePolicy, channels: ['200000000000000002'] };
            state.sessions.onPolicyChanged(GUILD_ID);
        }
        assert.deepEqual(await closed, [deleted ? 'VOICE_ROOM_UNAVAILABLE' : 'VOICE_CHANNEL_REVOKED']);
        assert.match(state.notices.at(-1).content, deleted ? /disponible/ : /Timmy Voice Control/);
    }
});
