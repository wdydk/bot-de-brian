'use strict';

const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const test = require('node:test');
const { AudioPlayerStatus } = require('@discordjs/voice');
const { downsampleStereo48, createPlayback } = require('../src/voice-ai/audio');

class TestPlayer extends EventEmitter {
    play(resource) { this.resource = resource; }
    stop() {
        const old = { resource: this.resource };
        this.resource = null;
        this.emit(AudioPlayerStatus.Idle, old);
    }
}

test('downsampler maps one Discord frame to Realtime and wake detector PCM', () => {
    const pcm = Buffer.alloc(960 * 4);
    for (let offset = 0; offset < pcm.length; offset += 4) {
        pcm.writeInt16LE(1234, offset);
        pcm.writeInt16LE(432, offset + 2);
    }
    const realtime = downsampleStereo48(pcm, 2);
    const wake = downsampleStereo48(pcm, 3);
    assert.equal(realtime.length, 960);
    assert.equal(wake.length, 640);
    assert.equal(realtime.readInt16LE(958), 833);
    assert.equal(wake.readInt16LE(638), 833);
    assert.throws(() => downsampleStereo48(Buffer.alloc(2), 2), /PCM_STEREO_FRAME_INVALID/);
});

test('stops only the designated playback and truncates to actual consumed PCM frames', () => {
    const player = new TestPlayer();
    const completed = [];
    const playback = createPlayback(player, item => completed.push(item));
    try {
        playback.write('old', Buffer.alloc(2));
        playback.write('old', Buffer.alloc(3 * 960 - 2));
        const old = player.resource;
        assert.ok(old.read());
        assert.ok(old.read());
        assert.equal(playback.interrupt('unrelated'), null);
        assert.equal(playback.interrupt('old'), 40);
        assert.equal(old.playStream.destroyed, true);
        playback.write('new', Buffer.alloc(960), 'response-new');
        assert.equal(playback.interrupt('old'), null);
        assert.ok(player.resource.read());
        playback.end('new');
        player.stop();
        assert.equal(playback.interrupt('new'), null);
        assert.deepEqual(completed, [{ itemId: 'new', responseId: 'response-new' }]);
    } finally { playback.close(); }
});

test('audio playback memory is bounded even if the consumer stalls', () => {
    const player = new TestPlayer();
    const playback = createPlayback(player);
    try {
        playback.write('too-much', Buffer.alloc(2_250 * 960));
        assert.throws(() => playback.write('too-much', Buffer.alloc(960)), /AUDIO_QUEUE_LIMIT/);
        assert.equal(playback.interrupt('too-much'), 0);
    } finally { playback.close(); }
});
