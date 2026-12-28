'use strict';

// Exercise the installed speech engines, actual Discord player and Opus codec
// in the deployment image. Only the network destination is simulated.
const { createAudioPlayer, NoSubscriberBehavior } = require('@discordjs/voice');
const Opus = require('opusscript');
const { synthesize } = require('../src/reader-speech');
const { play } = require('../src/channel-reader');

async function verify(line) {
    const signal = AbortSignal.timeout(35000);
    const pcm = await synthesize(line, signal);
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
        console.log('Reader: Opus OK', { sent, audible });
    } finally {
        player.stop(true);
        decoder.delete();
    }
}

(async () => {
    await verify('Hola, soy Timmy. Lectura activada.');
    await verify('Ehh');
    await verify('Hola Timmy, ¿me escuchas bien?');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
