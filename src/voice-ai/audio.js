'use strict';

const { Readable } = require('node:stream');
const { AudioPlayerStatus, StreamType, createAudioResource } = require('@discordjs/voice');
const OpusScript = require('opusscript');

const SAMPLES_PER_FRAME = 480;
const PCM_FRAME_BYTES = SAMPLES_PER_FRAME * 2;
const DISCORD_FRAME_SAMPLES = 960;
const MAX_QUEUED_FRAMES = 2_250; // 45 seconds of 20 ms Discord frames.

function downsampleStereo48(pcm, ratio) {
    if (ratio !== 2 && ratio !== 3) throw new RangeError('PCM_RATIO_INVALID');
    if (pcm.length % (ratio * 4)) throw new RangeError('PCM_STEREO_FRAME_INVALID');
    const output = Buffer.alloc(pcm.length / (ratio * 2));
    for (let target = 0, offset = 0; offset < pcm.length; target += 2) {
        let sum = 0;
        for (let source = 0; source < ratio * 2; source++, offset += 2) sum += pcm.readInt16LE(offset);
        output.writeInt16LE(Math.round(sum / (ratio * 2)), target);
    }
    return output;
}

function upsampleFrame(pcm) {
    const output = Buffer.alloc(DISCORD_FRAME_SAMPLES * 4);
    for (let sample = 0; sample < SAMPLES_PER_FRAME; sample++) {
        const a = pcm.readInt16LE(sample * 2);
        const b = pcm.readInt16LE(Math.min(sample + 1, SAMPLES_PER_FRAME - 1) * 2);
        const middle = Math.round((a + b) / 2);
        output.writeInt16LE(a, sample * 8);
        output.writeInt16LE(a, sample * 8 + 2);
        output.writeInt16LE(middle, sample * 8 + 4);
        output.writeInt16LE(middle, sample * 8 + 6);
    }
    return output;
}

function createPlayback(player, onComplete = () => {}) {
    let active;
    let lastFinished;
    const encoder = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);

    function start(itemId, responseId) {
        if (active) {
            if (active.itemId === itemId) return active;
            discard(active.itemId);
        }
        const state = { itemId, responseId, pending: Buffer.alloc(0), stream: new Readable({ objectMode: true, read() {} }),
            frames: 0, resource: null, ended: false };
        state.resource = createAudioResource(state.stream, { inputType: StreamType.Opus, silencePaddingFrames: 0 });
        active = state;
        return state;
    }

    function sendFrame(state, frame) {
        if (state.stream.readableLength >= MAX_QUEUED_FRAMES) throw new Error('AUDIO_QUEUE_LIMIT');
        state.stream.push(Buffer.from(encoder.encode(upsampleFrame(frame), DISCORD_FRAME_SAMPLES)));
        state.frames++;
        if (state.frames === 1) player.play(state.resource);
    }

    function write(itemId, pcm, responseId) {
        const state = start(itemId, responseId);
        if (state.ended || pcm.length % 2) throw new Error('PCM_OUTPUT_INVALID');
        const input = Buffer.concat([state.pending, pcm]);
        let offset = 0;
        for (; offset + PCM_FRAME_BYTES <= input.length; offset += PCM_FRAME_BYTES) {
            sendFrame(state, input.subarray(offset, offset + PCM_FRAME_BYTES));
        }
        state.pending = Buffer.from(input.subarray(offset));
    }

    function end(itemId) {
        const state = active;
        if (state?.itemId !== itemId || state.ended) return;
        if (state.pending.length) {
            const lastFrame = Buffer.alloc(PCM_FRAME_BYTES);
            state.pending.copy(lastFrame);
            sendFrame(state, lastFrame);
        }
        state.pending = Buffer.alloc(0);
        state.ended = true;
        state.stream.push(null);
    }

    function discard(itemId) {
        const state = active;
        if (state?.itemId !== itemId) return null;
        const playedMs = Math.min(state.frames * 20, state.resource.playbackDuration);
        active = undefined;
        state.pending = Buffer.alloc(0);
        player.stop(true);
        state.stream.destroy();
        return playedMs;
    }

    const onIdle = old => {
        if (active && old?.resource === active.resource) {
            const { itemId, responseId, frames, ended, resource } = active;
            const played = Math.min(frames * 20, resource.playbackDuration);
            lastFinished = { itemId, played, complete: ended && played >= frames * 20 };
            active = undefined;
            if (lastFinished.complete) onComplete({ itemId, responseId });
        }
    };
    player.on(AudioPlayerStatus.Idle, onIdle);
    return {
        write, end,
        interrupt(itemId) {
            const played = discard(itemId);
            if (played !== null || lastFinished?.itemId !== itemId || lastFinished.complete) return played;
            return lastFinished.played;
        },
        close() {
            if (active) discard(active.itemId);
            player.off(AudioPlayerStatus.Idle, onIdle);
            encoder.delete();
        }
    };
}

module.exports = { downsampleStereo48, createPlayback };
