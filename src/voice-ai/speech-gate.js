'use strict';

// Mono PCM16 at 24 kHz. Inspect small windows so even a very loud click in
// a long Opus packet cannot count as a whole syllable.
const BYTES_PER_MS = 48;
const WINDOW = 10 * BYTES_PER_MS;
const MIN_SIGNAL = 120 * BYTES_PER_MS;
const ONSET_WINDOW_MS = 200;
const HISTORY = ONSET_WINDOW_MS * BYTES_PER_MS;
const QUIET_TAIL = 120 * BYTES_PER_MS;
const MIN_RMS = 120;

function signalBytes(pcm) {
    let bytes = 0;
    for (let start = 0; start < pcm.length; start += WINDOW) {
        const end = Math.min(start + WINDOW, pcm.length);
        let energy = 0;
        for (let offset = start; offset < end; offset += 2) {
            const sample = pcm.readInt16LE(offset);
            energy += sample * sample;
        }
        if (energy >= MIN_RMS ** 2 * (end - start) / 2) bytes += end - start;
    }
    return bytes;
}

function createSpeechGate() {
    const pending = [];
    let length = 0;
    let signal = 0;
    let quiet = 0;
    let open = false;

    function reset() {
        pending.length = 0;
        length = signal = quiet = 0;
        open = false;
    }

    function push(pcm) {
        const voiced = signalBytes(pcm);
        if (open) {
            // Keep weak word endings, but never extend the pause with silence.
            quiet = voiced ? 0 : quiet + pcm.length;
            if (quiet >= QUIET_TAIL) reset();
            return { pcm, active: voiced > 0 };
        }
        if (!voiced && !length) return null;
        pending.push({ pcm, voiced });
        length += pcm.length;
        signal += voiced;
        while (length > HISTORY) {
            const first = pending.shift();
            length -= first.pcm.length;
            signal -= first.voiced;
        }
        if (!signal) reset();
        if (signal < MIN_SIGNAL) return null;
        // Replay the onset once, including short gaps between sounds.
        const onset = Buffer.concat(pending.map(frame => frame.pcm), length);
        reset();
        open = true;
        return { pcm: onset, active: true };
    }

    return { push, reset, get pending() { return signal > 0; } };
}

module.exports = { createSpeechGate, ONSET_WINDOW_MS };
