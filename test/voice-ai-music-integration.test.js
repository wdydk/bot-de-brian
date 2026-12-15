'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { getVoiceConnection, VoiceConnectionStatus } = require('@discordjs/voice');
const { Music } = require('../src/music');
const { LavaVoice } = require('../src/lavalink-voice');
const { lavaFilters } = require('../src/music-effects');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');

const BOT = 'test-bot';
let nextGuild = 0;

class FakeLavaSocket extends EventEmitter {
    constructor() {
        super();
        queueMicrotask(() => this.emit('message', JSON.stringify({ op: 'ready', sessionId: 'test-session' })));
    }
    terminate() { this.emit('close'); }
}

function fixture(t, { allGuilds = false } = {}) {
    const guildId = `voice-music-${++nextGuild}`;
    const text = { id: 'text', permissionsFor: () => ({ has: () => true }), send: async () => {} };
    const voice = { id: 'voice', type: 2, permissionsFor: () => ({ has: () => true }) };
    const payloads = [];
    let callbacks;
    let onPayload;
    let destroyed = 0;
    const member = { voice: { channel: voice } };
    const self = { voice: { channelId: null, serverMute: false } };
    const config = {};
    const guild = {
        id: guildId,
        members: { fetch: async () => member, fetchMe: async () => self },
        channels: { fetch: async id => id === voice.id ? voice : text },
        voiceAdapterCreator(methods) {
            callbacks = methods;
            return {
                sendPayload(packet) {
                    payloads.push(packet.d.channel_id);
                    onPayload?.();
                    if (packet.d.channel_id) queueMicrotask(() => {
                        const connection = getVoiceConnection(guildId);
                        if (connection?.state.status === VoiceConnectionStatus.Signalling) {
                            // Deliver real player frames to a local sink, without UDP or a Discord server.
                            connection.prepareAudioPacket = () => {};
                            connection.dispatchAudio = () => true;
                            connection.setSpeaking = () => true;
                            connection.state = { ...connection.state, status: VoiceConnectionStatus.Ready };
                        }
                    });
                    return true;
                },
                destroy() { destroyed++; }
            };
        }
    };
    const guard = createVoiceOwnership();
    const voiceOptions = { voiceOwnership: guard, ...(allGuilds ? {} : { voiceGuildId: guildId }) };
    const music = new Music({ user: { id: BOT } }, { guild: () => config }, voiceOptions);
    music.lavaCatalog = false;
    t.after(() => { music.guildDeleted(guildId); guard.forgetGuild(guildId); music.closeAll(); });
    return {
        guildId, guild, config, voice, text, music, guard, payloads,
        ctx: { guild, channel: text, user: { id: 'creator' } },
        acquire: () => guard.acquire({ guildId, channelId: voice.id, mode: 'voice-ai', botId: BOT }),
        ack: () => guard.observeBotVoiceState({ channelId: voice.id }, { guild, id: BOT, channelId: null }),
        waitForPayload: () => new Promise(resolve => { onPayload = resolve; }),
        get callbacks() { return callbacks; },
        get destroyed() { return destroyed; }
    };
}

test('an AI lease prevents music, Lavalink and the radio from creating a second adapter', async t => {
    const f = fixture(t);
    assert.ok(f.acquire());
    await assert.rejects(f.music.join(f.ctx), /conexión de voz está ocupada/);
    await assert.rejects(f.music._connectLava(f.ctx), /conexión de voz está ocupada/);
    f.config.officialRuntime = { voice: { channel: f.voice.id, text: f.text.id, owner: f.ctx.user.id } };
    await f.music.ensureOfficialVoice(f.guild, f.config.officialRuntime.voice);
    assert.deepEqual(f.payloads, []);
    assert.equal(f.callbacks, undefined);
    assert.equal(f.guard.status(f.guildId).mode, 'voice-ai');
});

test('server policy changes cannot bypass the shared adapter in any guild or disturb another guild', async t => {
    const first = fixture(t, { allGuilds: true });
    const second = fixture(t);
    t.after(() => {
        first.music.guildDeleted(second.guildId);
        first.guard.forgetGuild(second.guildId);
    });
    const voiceInSecond = () => first.guard.acquire({
        guildId: second.guildId, channelId: second.voice.id, mode: 'voice-ai', botId: BOT
    });
    // A guild may enable voice while music is active. Music already owns the adapter.
    const playing = await first.music.join(second.ctx);
    assert.equal(first.guard.status(second.guildId).mode, 'music');
    assert.equal(voiceInSecond(), null);
    assert.ok(first.acquire());
    await assert.rejects(first.music.join(first.ctx), /conexión de voz está ocupada/);
    assert.deepEqual(first.payloads, []);
    assert.deepEqual(second.payloads, [second.voice.id]);

    const releasing = first.music._destroy(playing);
    assert.equal(voiceInSecond(), null);
    first.guard.observeBotVoiceState({ channelId: second.voice.id }, { guild: second.guild, id: BOT, channelId: null });
    assert.equal(await releasing, true);
    const secondLease = voiceInSecond();
    assert.ok(secondLease);
    assert.equal(first.guard.status(first.guildId).mode, 'voice-ai');
    // Disabling voice while Discord is still closing cannot let the radio replace the adapter.
    first.guard.beginClose(secondLease);
    first.guard.confirmBackendClosed(secondLease);
    first.config.officialRuntime = { voice: { channel: second.voice.id, text: second.text.id, owner: second.ctx.user.id } };
    await first.music.ensureOfficialVoice(second.guild, first.config.officialRuntime.voice);
    assert.deepEqual(second.payloads, [second.voice.id, null]);
    first.guard.observeBotVoiceState({ channelId: second.voice.id }, { guild: second.guild, id: BOT, channelId: null });
    await first.music.ensureOfficialVoice(second.guild, first.config.officialRuntime.voice);
    assert.equal(first.guard.status(second.guildId).mode, 'radio');
    assert.equal(first.guard.status(first.guildId).mode, 'voice-ai');
    first.music.guildDeleted(second.guildId);
});

test('direct music retains ownership until its Discord exit and ignores stale callbacks', async t => {
    const f = fixture(t);
    const s = await f.music.join(f.ctx);
    const stale = f.callbacks;
    assert.equal(f.guard.status(f.guildId).mode, 'music');
    assert.equal(f.acquire(), null);
    const release = f.music._destroy(s);
    assert.deepEqual(f.payloads, [f.voice.id, null]);
    assert.equal(f.guard.status(f.guildId).closing, true);
    assert.equal(f.acquire(), null);
    f.ack();
    assert.equal(await release, true);
    assert.ok(f.acquire());
    stale.destroy();
    stale.onVoiceStateUpdate({ user_id: BOT, channel_id: null });
    f.music._destroy(s);
    assert.equal(f.destroyed, 1);
    assert.deepEqual(f.payloads, [f.voice.id, null]);
    assert.equal(f.guard.status(f.guildId).mode, 'voice-ai');
});

test('official radio also holds a lease and guild removal closes it without a delayed leave', async t => {
    const f = fixture(t);
    const radio = { channel: f.voice.id, text: f.text.id, owner: f.ctx.user.id };
    f.config.officialRuntime = { voice: radio };
    await f.music.ensureOfficialVoice(f.guild, radio);
    assert.equal(f.music.sessions.get(f.guildId).officialPinned, true);
    assert.equal(f.guard.status(f.guildId).mode, 'radio');
    assert.equal(f.acquire(), null);
    f.music.guildDeleted(f.guildId);
    assert.deepEqual(f.payloads, [f.voice.id]);
    assert.equal(f.destroyed, 1);
    assert.equal(f.guard.status(f.guildId), null);
});

test('switching music transports waits for the previous Discord exit outside the music queue', async t => {
    const f = fixture(t);
    await f.music.join(f.ctx);
    let lavaStarted = false;
    f.music.lavaApi = () => { lavaStarted = true; throw new Error('test Lavalink offline'); };
    const waiting = f.waitForPayload();
    const switching = f.music.serial.run(f.guildId, () => f.music._connectLava(f.ctx));
    await waiting;
    assert.equal(f.payloads.at(-1), null);
    assert.equal(lavaStarted, false);
    assert.equal(f.acquire(), null);
    f.ack();
    await assert.rejects(switching, /test Lavalink offline/);
    assert.equal(lavaStarted, true);
    assert.equal(f.guard.status(f.guildId), null);
});

function simulateLavalink(t, f) {
    const patches = [];
    f.music.lavaApi = () => ({
        origin: new URL('http://127.0.0.1'), password: 'test',
        async call(path, method, body) {
            if (method === 'DELETE') return null;
            patches.push(body);
            if (body.voice) return { state: { connected: true } };
            if (body.track?.encoded) {
                const { connection } = f.music.sessions.get(f.guildId);
                connection.message({ op: 'event', guildId: f.guildId, type: 'TrackStartEvent', track: body.track });
            }
            return {};
        }
    });
    const connect = LavaVoice.prototype.connect;
    t.mock.method(LavaVoice.prototype, 'connect', async function (...args) {
        this.Socket = FakeLavaSocket;
        const signalled = f.waitForPayload();
        const connecting = connect.apply(this, args);
        await signalled;
        f.callbacks.onVoiceStateUpdate({ user_id: BOT, channel_id: f.voice.id, session_id: 'test-discord' });
        f.callbacks.onVoiceServerUpdate({ endpoint: 'test.local', token: 'test' });
        return connecting;
    });
    return patches;
}

test('local to Lavalink keeps mute from the first PATCH, loop and both effects', async t => {
    const f = fixture(t);
    const patches = simulateLavalink(t, f);
    const local = await f.music.join(f.ctx);
    await f.music.action(f.ctx, 'volume', 0);
    await f.music.action(f.ctx, 'loop', 'song');
    await f.music.action(f.ctx, 'bass', 'on');
    await f.music.action(f.ctx, 'slowed', '0.8');
    f.music.resolveVoice = async () => ({ track: { title: 'Track', lavaEncoded: 'recording' } });
    const leaving = f.waitForPayload();
    const playing = f.music.play(f.ctx, 'Track');
    await leaving;
    f.ack();
    assert.equal((await playing).requestStatus, 'started');
    const lava = f.music.sessions.get(f.guildId);
    assert.equal(lava.backend, 'lavalink');
    assert.equal(lava.volume, 0);
    assert.equal(lava.loop, 'song');
    assert.deepEqual(lava.effects, { bass: 6, slowed: 0.8 });
    assert.notEqual(lava.effects, local.effects);
    assert.equal(patches.find(body => body.voice).volume, 0);
    const start = patches.find(body => body.track);
    assert.equal(start.volume, 0);
    assert.deepEqual(start.filters, lavaFilters(lava.effects));
});

test('Lavalink to local applies previous controls to the first audio resource, not a later fresh join', async t => {
    const f = fixture(t);
    f.music.lavaCatalog = true;
    const patches = simulateLavalink(t, f);
    const lava = await f.music.join(f.ctx);
    assert.equal(patches[0].volume, 65);
    await f.music.action(f.ctx, 'volume', 23);
    await f.music.action(f.ctx, 'loop', 'queue');
    await f.music.action(f.ctx, 'bass', '3');
    await f.music.action(f.ctx, 'slowed', 'on');
    const leaving = f.waitForPayload();
    const tone = f.music.test(f.ctx);
    await leaving;
    f.ack();
    await tone;
    const local = f.music.sessions.get(f.guildId);
    assert.equal(local.current.resource.volume.volume, 0.23);
    assert.equal(local.loop, 'queue');
    assert.deepEqual(local.effects, { bass: 3, slowed: 0.85 });
    assert.notEqual(local.effects, lava.effects);
    await f.music.action(f.ctx, 'stop');
    f.ack();
    f.music.lavaCatalog = false;
    const fresh = await f.music.join(f.ctx);
    assert.equal(fresh.volume, 0.65);
    assert.equal(fresh.loop, 'off');
    assert.equal(fresh.effects, undefined);
});

test('a Lavalink handshake rejected before creating a player releases its voice lease', async t => {
    const f = fixture(t);
    const joined = { voiceLease: f.music._voiceLease(f.guild, f.voice.id, 'lavalink'), guild: f.guild,
        guildId: f.guildId, voiceId: f.voice.id, backend: 'lavalink' };
    let requests = 0;
    const connection = joined.connection = new LavaVoice({
        api: { origin: new URL('http://127.0.0.1'), password: 'test', call: async () => { requests++; } },
        guild: f.guild, voiceId: f.voice.id, userId: BOT, Socket: FakeLavaSocket,
        voiceAdapterCreator: () => ({ sendPayload: () => false, destroy() {} }),
        onClosing: () => f.music._beginVoiceClose(joined)
    });
    await assert.rejects(connection.connect(), /Discord no aceptó la conexión/);
    assert.equal(await f.music._destroy(joined), true);
    assert.equal(requests, 0);
    assert.ok(f.acquire());
});

test('Lavalink waits for pending patches and confirmed deletion before handing off voice', { timeout: 2000 }, async t => {
    const f = fixture(t);
    const marks = [];
    let finishPatch, finishDelete, notifyRetry;
    const pendingPatch = new Promise(resolve => { finishPatch = resolve; });
    const deleteAck = new Promise(resolve => { finishDelete = resolve; });
    const retried = new Promise(resolve => { notifyRetry = resolve; });
    const joined = { voiceLease: f.music._voiceLease(f.guild, f.voice.id, 'lavalink'), guild: f.guild,
        guildId: f.guildId, voiceId: f.voice.id, backend: 'lavalink', player: { stop() {} } };
    const api = {
        origin: new URL('http://127.0.0.1'), password: 'test',
        async call(path, method, body) {
            assert.equal(path, `/v4/sessions/test-session/players/${f.guildId}`);
            if (method === 'DELETE') {
                const alreadyTried = marks.includes('delete');
                marks.push('delete');
                if (!alreadyTried) throw new Error('temporary Lavalink error');
                notifyRetry();
                return deleteAck;
            }
            if (body.voice) return { state: { connected: true } };
            marks.push('patch');
            return pendingPatch;
        }
    };
    const connection = joined.connection = new LavaVoice({ api, guild: f.guild, voiceId: f.voice.id, userId: BOT,
        voiceAdapterCreator: f.music._voiceAdapter(f.guild, joined), onClosing: () => f.music._beginVoiceClose(joined),
        Socket: FakeLavaSocket });
    const waiting = f.waitForPayload();
    const connecting = connection.connect();
    await waiting;
    assert.deepEqual(f.payloads, [f.voice.id]);
    f.callbacks.onVoiceStateUpdate({ user_id: BOT, channel_id: f.voice.id, session_id: 'test-discord' });
    f.callbacks.onVoiceServerUpdate({ endpoint: 'test.local', token: 'test' });
    await connecting;
    f.music.sessions.set(f.guildId, joined);
    const pending = connection.patch({ paused: true });
    const release = f.music._destroy(joined);
    f.ack();
    assert.deepEqual(marks, ['patch']);
    assert.equal(f.acquire(), null);
    finishPatch({});
    await pending;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(marks, ['patch', 'delete']);
    assert.equal(f.acquire(), null);
    await retried;
    assert.deepEqual(marks, ['patch', 'delete', 'delete']);
    assert.equal(f.acquire(), null);
    finishDelete(null);
    assert.equal(await release, true);
    assert.ok(f.acquire());
});
