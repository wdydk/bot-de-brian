'use strict';

// Exercise the installed speech engines, actual Discord player and Opus codec
// in the deployment image. Only the network destination is simulated.
const { createAudioPlayer, NoSubscriberBehavior } = require('@discordjs/voice');
const Opus = require('opusscript');
const { synthesize } = require('../src/reader-speech');
const { play } = require('../src/channel-reader');

// Find the encoder delay following the 200 ms lead-in, then compare a
// downsampled copy of the decoded waveform with the original speech.
function correlation(pcm, decoded) {
    let best = 0;
    for (let lag = 9600; lag <= 10560; lag++) {
        let ab = 0, aa = 0, bb = 0;
        for (let i = 0; i < pcm.length && i + lag * 4 < decoded.length; i += 96) {
            const a = pcm.readInt16LE(i), b = decoded.readInt16LE(i + lag * 4);
            ab += a * b;
            aa += a * a;
            bb += b * b;
        }
        if (aa && bb) best = Math.max(best, ab / Math.sqrt(aa * bb));
    }
    return Number(best.toFixed(3));
}

async function verify(line, pace = 'normal') {
    const signal = AbortSignal.timeout(35000);
    const pcm = await synthesize(line, signal, pace);
    const decoded = [];
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    const decoder = new Opus(48000, 2, Opus.Application.AUDIO);
    const stats = { packetsPlayed: 0 };
    let pending, audible = 0;
    const connection = {
        state: { status: 'ready', networking: { state: {
            connectionData: stats, dave: { protocolVersion: 1, session: { ready: true } }
        } } },
        setSpeaking() {},
        prepareAudioPacket(packet) { pending = packet; },
        dispatchAudio() {
            if (!pending) return;
            const samples = decoder.decode(pending);
            decoded.push(samples);
            pending = null;
            stats.packetsPlayed++;
            for (let i = 0; i < samples.length; i += 2) {
                if (Math.abs(samples.readInt16LE(i)) > 256) { audible++; break; }
            }
        }
    };
    connection.state.subscription = player.subscribe(connection);
    try {
        const sent = await play(player, pcm, signal, connection);
        if (audible < 3) throw Error('No audible Opus speech');
        const match = correlation(pcm, Buffer.concat(decoded));
        if (match < 0.7) throw Error('Distorted reader audio: ' + match);
        console.log('Reader: Opus OK', { sent, audible, match, pace });
    } finally {
        player.stop(true);
        decoder.delete();
    }
}

(async () => {
    await verify('Hola, soy Timmy. Lectura activada.');
    await verify('Ehh');
    await verify('Hola Timmy, ¿me escuchas bien?');
    await verify('Hola Timmy, ¿me escuchas bien?', 'lento');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
