'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { ChannelType, Collection } = require('discord.js');
const { VoiceConnectionStatus } = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { CREATOR_ID } = require('../src/sensei');
const { readConfig, inspectRoom, roomIsAllowed, waitForRoom, daveIsReady, hasMicrophoneSignal, makeTone } = require('../spike/voice-ai/discord');

const bot = '200000000000000001';
const other = '200000000000000002';
const config = {
    VOICE_SPIKE_ENABLE: 'true', VOICE_SPIKE_APP_ID: bot,
    VOICE_SPIKE_GUILD_ID: '100000000000000001', VOICE_SPIKE_CHANNEL_ID: '300000000000000001',
    VOICE_SPIKE_DISCORD_TOKEN: 'fake-token'
};

function room(ids, { everyoneCanSee = false, type = ChannelType.GuildVoice } = {}) {
    return {
        id: config.VOICE_SPIKE_CHANNEL_ID,
        type,
        guild: {
            roles: { everyone: {} },
            voiceStates: { cache: new Collection(ids.map(id => [id, { id, channelId: config.VOICE_SPIKE_CHANNEL_ID }])) }
        },
        permissionsFor: () => ({ has: () => everyoneCanSee })
    };
}

test('Discord probe requires explicit opt-in and an isolated application', () => {
    assert.equal(readConfig(config).appId, bot);
    assert.throws(() => readConfig({}), { code: 'SPIKE_DISABLED' });
    assert.throws(() => readConfig({ ...config, DISCORD_TOKEN: 'fake-production' }), { code: 'PRODUCTION_TOKEN_VARIABLE_PRESENT' });
    assert.throws(() => readConfig({ ...config, VOICE_SPIKE_APP_ID: '1422829801995243520' }), { code: 'PRODUCTION_APP_FORBIDDEN' });
    assert.throws(() => readConfig({ ...config, VOICE_SPIKE_CHANNEL_ID: 'invalid' }), { code: 'SPIKE_CONFIG_MISSING' });
});

test('private normal voice channel admits only the creator and the test bot', () => {
    assert.equal(roomIsAllowed(room([CREATOR_ID]), bot), true);
    assert.equal(roomIsAllowed(room([CREATOR_ID, bot]), bot), true);
    assert.equal(roomIsAllowed(room([CREATOR_ID, bot, other]), bot), false);
    assert.equal(roomIsAllowed(room([other, bot]), bot), false);
    assert.equal(roomIsAllowed(room([CREATOR_ID], { everyoneCanSee: true }), bot), false);
    assert.equal(roomIsAllowed(room([CREATOR_ID], { type: ChannelType.GuildStageVoice }), bot), false);
});

test('waits for the creator and logs room condition counts without Discord IDs', async () => {
    const candidate = room([other]);
    const signal = AbortSignal.timeout(2000);
    const logs = [];
    const waiting = waitForRoom(candidate, bot, signal, event => logs.push(event));
    candidate.guild.voiceStates.cache.set(other, { id: other, channelId: 'different-channel' });
    candidate.guild.voiceStates.cache.set(CREATOR_ID, { id: CREATOR_ID, channelId: candidate.id });
    await waiting;
    assert.deepEqual(logs, [
        { phase: 'CHANNEL', normalVoice: true, privateRoom: true, creatorPresent: false, otherParticipants: 1 },
        { phase: 'CHANNEL', normalVoice: true, privateRoom: true, creatorPresent: true, otherParticipants: 0 }
    ]);
    assert.deepEqual(inspectRoom(undefined, bot), { normalVoice: false, privateRoom: false, creatorPresent: false, otherParticipants: 0 });
    await assert.rejects(waitForRoom(room([], { everyoneCanSee: true }), bot, signal, () => {}),
        { code: 'PRIVATE_VOICE_CHANNEL_REQUIRED' });
});

test('a Ready Discord connection needs a nonzero negotiated DAVE protocol and ready encryption session', () => {
    const connection = { state: { status: VoiceConnectionStatus.Ready, networking: { state: {} } } };
    assert.equal(daveIsReady(connection), false);
    const dave = { protocolVersion: 1, session: { ready: false } };
    connection.state.networking.state.dave = dave;
    assert.equal(daveIsReady(connection), false);
    dave.session.ready = true;
    assert.equal(daveIsReady(connection), true);
    dave.protocolVersion = 0;
    assert.equal(daveIsReady(connection), false);
});

test('generated tone makes a complete in-memory PCM to Opus to PCM round trip', () => {
    const pcm = makeTone();
    const codec = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
    try {
        const frameSize = 960 * 4;
        assert.equal(pcm.length, 50 * frameSize);
        let samples = 0;
        let audible = false;
        for (let offset = 0; offset < pcm.length; offset += frameSize) {
            const opus = codec.encode(pcm.subarray(offset, offset + frameSize), 960);
            const decoded = codec.decode(opus);
            samples += decoded.length / 4;
            audible ||= hasMicrophoneSignal(decoded);
        }
        assert.equal(samples, 48_000);
        assert.equal(audible, true);
    } finally {
        codec.delete();
    }
});

test('Discord silence and low-level PCM do not count as microphone audio', () => {
    const pcm = Buffer.alloc(8);
    pcm.writeInt16LE(100, 2);
    assert.equal(hasMicrophoneSignal(pcm), false);
    pcm.writeInt16LE(-200, 4);
    assert.equal(hasMicrophoneSignal(pcm), true);
});
