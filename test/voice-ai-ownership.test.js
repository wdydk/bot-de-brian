'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceOwnership } = require('../spike/voice-ai/ownership');

const guildId = 'pilot';
const channelId = 'voice-channel';
const audioModes = ['voice-ai', 'music', 'lavalink', 'radio'];

test('exactly one backend may access the Discord adapter during concurrent connections', async () => {
    const ownership = createVoiceOwnership();
    const adapterCalls = [];

    async function connect(mode) {
        const lease = ownership.acquire({ guildId, channelId, mode });
        if (!lease) return null;

        await Promise.resolve();
        if (ownership.isActive(lease)) adapterCalls.push(lease.mode);
        return lease;
    }

    const leases = await Promise.all(audioModes.map(connect));

    assert.deepEqual(adapterCalls, ['voice-ai']);
    assert.deepEqual(leases.slice(1), [null, null, null]);
    assert.deepEqual(ownership.status(guildId), { mode: 'voice-ai', channelId, closing: false });
});

test('Voice AI cannot acquire a guild held by local music, Lavalink, or the radio', () => {
    for (const mode of audioModes.slice(1)) {
        const ownership = createVoiceOwnership();
        assert.ok(ownership.acquire({ guildId, channelId, mode }));
        assert.equal(ownership.acquire({ guildId, channelId: 'other-channel', mode: 'voice-ai' }), null);
        assert.equal(ownership.status(guildId).mode, mode);
    }
});

test('a Lavalink disconnect retains ownership until Discord exit and backend cleanup', () => {
    const ownership = createVoiceOwnership();
    const lease = ownership.acquire({ guildId, channelId, mode: 'lavalink' });

    assert.equal(ownership.confirmDiscordExit(lease), false);
    assert.equal(ownership.confirmBackendClosed(lease), false);
    assert.equal(ownership.beginClose(lease), true);
    assert.equal(ownership.beginClose(lease), false);
    assert.equal(ownership.isActive(lease), false);
    assert.equal(ownership.status(guildId).closing, true);
    assert.equal(ownership.confirmDiscordExit(lease), false);
    assert.equal(ownership.acquire({ guildId, channelId, mode: 'voice-ai' }), null);
    assert.equal(ownership.confirmBackendClosed(lease), true);
    assert.ok(ownership.acquire({ guildId, channelId, mode: 'voice-ai' }));
});

test('late connection success cannot attach an adapter after cancellation', async () => {
    const ownership = createVoiceOwnership();
    const lease = ownership.acquire({ guildId, channelId, mode: 'voice-ai' });
    const attached = [];
    const pendingConnection = Promise.resolve().then(() => {
        if (ownership.isActive(lease)) attached.push(lease.mode);
    });

    assert.equal(ownership.beginClose(lease), true);
    assert.equal(ownership.confirmBackendClosed(lease), false);
    assert.equal(ownership.confirmDiscordExit(lease), true);
    assert.ok(ownership.acquire({ guildId, channelId, mode: 'lavalink' }));
    await pendingConnection;

    assert.deepEqual(attached, []);
});

test('late callbacks and repeated confirmations cannot affect a successor lease', () => {
    const ownership = createVoiceOwnership();
    const previous = ownership.acquire({ guildId, channelId, mode: 'voice-ai' });
    assert.equal(ownership.beginClose(previous), true);
    assert.equal(ownership.confirmBackendClosed(previous), false);
    assert.equal(ownership.acquire({ guildId, channelId, mode: 'lavalink' }), null);
    assert.equal(ownership.confirmDiscordExit(previous), true);

    const next = ownership.acquire({ guildId, channelId, mode: 'voice-ai' });
    assert.deepEqual(next, previous);
    assert.equal(ownership.isActive(previous), false);
    assert.equal(ownership.isActive(next), true);
    assert.equal(ownership.beginClose(previous), false);

    assert.equal(ownership.beginClose(next), true);
    assert.equal(ownership.confirmDiscordExit(previous), false);
    assert.equal(ownership.confirmBackendClosed(previous), false);
    assert.equal(ownership.acquire({ guildId, channelId, mode: 'radio' }), null);
    assert.equal(ownership.confirmBackendClosed(next), false);
    assert.equal(ownership.confirmDiscordExit(next), true);
    assert.equal(ownership.status(guildId), null);
});

test('an unresolved teardown holds only its own guild', () => {
    const ownership = createVoiceOwnership();
    const lease = ownership.acquire({ guildId, channelId, mode: 'voice-ai' });
    const other = ownership.acquire({ guildId: 'another-guild', channelId, mode: 'music' });

    assert.equal(ownership.beginClose(lease), true);
    assert.equal(ownership.acquire({ guildId, channelId, mode: 'radio' }), null);
    assert.equal(ownership.isActive(other), true);
    assert.equal(ownership.status('another-guild').mode, 'music');
});
