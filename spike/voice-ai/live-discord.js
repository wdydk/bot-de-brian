'use strict';

const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const { AudioPlayerStatus, EndBehaviorType, createAudioPlayer, entersState } = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { CREATOR_ID } = require('../../src/sensei');
const { createActivation } = require('./activation');
const { openDialogue } = require('./dialogue');
const { openProbeBudget, VOICES } = require('./realtime-budget');
const { runRealtimeProbe } = require('./realtime');
const { createPlayback, downsampleStereo48 } = require('./probe-audio');

const LAB = {
    project: 'ef724dec-f708-42cd-bfb2-e130b9057705',
    environment: 'df9c91db-3924-4fe5-99a5-730903ee40db',
    service: '67846a42-bd73-450e-8805-5ba9d53fab9e'
};

function fault(code) {
    return Object.assign(new Error(code), { code });
}

function ledgerPath(env) {
    if (env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_SERVICE_ID) {
        if (env.RAILWAY_PROJECT_ID !== LAB.project || env.RAILWAY_ENVIRONMENT_ID !== LAB.environment ||
            env.RAILWAY_SERVICE_ID !== LAB.service) throw fault('VOICE_LAB_SCOPE_MISMATCH');
        if (env.RAILWAY_VOLUME_MOUNT_PATH !== '/data') throw fault('VOICE_LAB_VOLUME_REQUIRED');
        return '/data';
    }
    const directory = env.TIMMY_VOICE_PROBE_DATA_DIR;
    if (!directory || !path.isAbsolute(directory)) throw fault('VOICE_LAB_VOLUME_REQUIRED');
    return directory;
}

function startWakeWorker(config, onWake, log) {
    if (config.VOICE_SPIKE_WAKE_ENABLED !== 'true' || !config.VOICE_SPIKE_WAKE_MODEL) return null;
    const worker = spawn(config.VOICE_SPIKE_PYTHON || 'python3', ['-B', path.join(__dirname, 'wake.py'),
        config.VOICE_SPIKE_WAKE_MODEL, '--stream'], {
        env: { PATH: process.env.PATH, PYTHONUNBUFFERED: '1' }, stdio: ['pipe', 'pipe', 'ignore']
    });
    const lines = createInterface({ input: worker.stdout });
    let ready = false;
    let closed = false;
    let silenceTimer;
    const timeout = setTimeout(() => finish('WAKE_WORKER_TIMEOUT'), 10_000);
    function finish(code) {
        if (closed) return;
        closed = true;
        clearTimeout(timeout);
        clearInterval(silenceTimer);
        lines.close();
        worker.stdin.destroy();
        worker.kill();
        if (code) log({ phase: 'WAKE', code });
    }
    worker.on('error', () => finish('WAKE_WORKER_ERROR'));
    worker.on('exit', () => finish('WAKE_WORKER_EXIT'));
    worker.stdin.on('error', () => finish('WAKE_WORKER_ERROR'));
    lines.on('line', line => {
        try {
            const event = JSON.parse(line);
            if (event.event === 'ready') {
                ready = true;
                clearTimeout(timeout);
                log({ phase: 'WAKE', code: 'READY' });
            }
            if (ready && event.event === 'wake') onWake(event);
        } catch { finish('WAKE_WORKER_OUTPUT_INVALID'); }
    });
    function write(pcm) {
        if (!ready || closed) return;
        if (worker.stdin.writableLength > 64_000) return finish('WAKE_WORKER_SLOW');
        worker.stdin.write(pcm);
    }
    return {
        input(pcm) {
            clearInterval(silenceTimer);
            write(pcm);
        },
        endUtterance() {
            clearInterval(silenceTimer);
            if (!ready || closed) return;
            const silence = Buffer.alloc(640);
            let frames = 0;
            silenceTimer = setInterval(() => {
                write(silence);
                if (++frames >= 75) clearInterval(silenceTimer);
            }, 20);
            silenceTimer.unref();
        },
        close: () => finish()
    };
}

function createComparison({ connection, notice, log, stop, signal }) {
    const player = createAudioPlayer({ behaviors: { maxMissedFrames: 50 } });
    const playback = createPlayback(player);
    const subscription = connection.subscribe(player);
    player.on('error', () => stop('PLAYER_ERROR'));
    return {
        async play(voice, key, ledger) {
            signal.throwIfAborted();
            await notice.edit({ content: `Timmy Voice AI · Escucha la muestra ${voice === 'cedar' ? '1 de 2 (Cedar)' : '2 de 2 (Echo)'}. Tu micrófono no se envía a OpenAI.` });
            signal.throwIfAborted();
            const result = await runRealtimeProbe({ voice, key, ledger, signal, onAudio: pcm => playback.write(voice, pcm) });
            playback.end(voice);
            if (player.state.status !== AudioPlayerStatus.Idle) {
                await entersState(player, AudioPlayerStatus.Idle, AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
            }
            log({ phase: 'COMPARE', ...result });
            await delay(700, undefined, { signal });
        },
        close() {
            playback.close();
            subscription?.unsubscribe();
        }
    };
}

async function runLive({ mode, env, client, notice, connection, canCapture, hasSignal, log, stop, signal }) {
    if (mode === 'wake-check') {
        if (env.VOICE_SPIKE_WAKE_ENABLED !== 'true') throw fault('WAKE_DISABLED');
        return runConversation({ env, client, notice, connection, canCapture, hasSignal, log, stop, signal, wakeOnly: true });
    }
    if (!env.OPENAI_API_KEY?.trim()) throw fault('OPENAI_KEY_REQUIRED');
    const ledger = openProbeBudget(ledgerPath(env));
    try {
        if (mode === 'compare') {
            const comparison = createComparison({ connection, notice, log, stop, signal });
            try { for (const voice of VOICES) await comparison.play(voice, env.OPENAI_API_KEY, ledger); }
            finally { comparison.close(); }
            log({ phase: 'BUDGET', ...ledger.totals() });
            return { phase: 'COMPARE', result: 'RESPONSES_RECEIVED_LISTENER_CONFIRMATION_REQUIRED' };
        }
        return await runConversation({ env, client, notice, connection, canCapture, hasSignal, log, stop, signal, ledger });
    } finally { ledger.close(); }
}

async function runConversation({ env, client, notice, connection, canCapture, hasSignal, log, stop, signal, ledger, wakeOnly = false }) {
    const player = createAudioPlayer({ behaviors: { maxMissedFrames: 50 } });
    let dialogue;
    const pcmOutput = createPlayback(player, item => dialogue?.playbackComplete(item));
    const subscription = connection.subscribe(player);
    const decoder = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
    let receiver, activation, wake, activatedBy;
    let inputEnabled = false;
    let speaking = false;
    let turns = 0;
    let interruptions = 0;
    let ended;
    let wakeDelayMs;
    let wakeSignalPackets = 0;
    let resolveClosed;
    const closed = new Promise(resolve => { resolveClosed = resolve; });
    const stopListening = () => {
        receiver?.destroy();
        wake?.close();
        activation?.close();
        dialogue?.close();
    };
    signal.addEventListener('abort', stopListening, { once: true });
    const onEnd = id => {
        if (id !== CREATOR_ID) return;
        if (!dialogue) wake?.endUtterance();
        if (speaking) {
            speaking = false;
            dialogue?.endUtterance();
        }
    };
    player.on('error', () => stop('PLAYER_ERROR'));
    try {
        activation = createActivation({ client, guildId: notice.guildId, channelId: notice.channelId,
            canActivate: canCapture, maxAgeMs: 90_000,
            async onActivate({ source }) {
                signal.throwIfAborted();
                wake?.close();
                activatedBy = source;
                if (wakeOnly) {
                    ended = 'WAKE_DETECTED';
                    await notice.edit({ content: 'Timmy Voice AI · Detecté «Oye, Timmy». Prueba local terminada.', components: [] });
                    resolveClosed();
                    return;
                }
                await notice.edit({ content: 'Timmy Voice AI · Conectando con OpenAI. Espera el aviso para hablar.', components: [] });
                signal.throwIfAborted();
                dialogue = await openDialogue({ voice: env.VOICE_SPIKE_VOICE || 'cedar', key: env.OPENAI_API_KEY, ledger, signal,
                    onAudio: ({ itemId, responseId, pcm }) => pcmOutput.write(itemId, pcm, responseId),
                    onInterrupt: ({ itemId }) => pcmOutput.interrupt(itemId),
                    onEvent(event) {
                        const { itemId, responseId, ...metrics } = event;
                        log({ phase: 'DIALOGUE', ...metrics });
                        if (event.type === 'audio-done') pcmOutput.end(itemId);
                        if (event.type === 'response_done') turns++;
                        if (event.type === 'interrupted') interruptions++;
                        if (event.type === 'closed') { ended = event.code; resolveClosed(); }
                    }
                });
                signal.throwIfAborted();
                await notice.edit({ content: 'Timmy Voice AI · Escuchando al creador. El audio se procesa en tiempo real con OpenAI. Habla brevemente y, si quieres probar la interrupción, vuelve a hablar mientras Timmy responde.', components: [] });
                signal.throwIfAborted();
                inputEnabled = true;
            },
            onError(code) { stop(code); }
        });
        await notice.edit({ content: wakeOnly
            ? 'Timmy Voice AI · Prueba local. Di «Oye, Timmy» y haz una pausa. No se conecta a OpenAI.'
            : env.VOICE_SPIKE_WAKE_ENABLED === 'true'
            ? 'Timmy Voice AI · Pulsa el botón o di «Oye, Timmy». La frase se verifica localmente antes de conectar con OpenAI.'
            : 'Timmy Voice AI · Pulsa «Activar» para conectar con OpenAI.', components: wakeOnly ? [] : activation.components });
        signal.throwIfAborted();
        activation.bind(notice);
        wake = startWakeWorker(env, event => {
            if (Number.isFinite(event.elapsedMs) && Number.isFinite(event.wakeEndMs)) {
                wakeDelayMs = Math.max(0, Math.round(event.elapsedMs - event.wakeEndMs));
            }
            void activation.triggerWake();
        }, log);
        if (wakeOnly && !wake) throw fault('WAKE_WORKER_UNAVAILABLE');
        receiver = connection.receiver.subscribe(CREATOR_ID, { end: { behavior: EndBehaviorType.Manual } });
        receiver.on('error', () => stop('RECEIVER_ERROR'));
        receiver.on('data', opus => {
            if (!canCapture() || signal.aborted) return;
            try {
                const pcm = decoder.decode(opus);
                if (!dialogue) {
                    if (wakeOnly && hasSignal(pcm)) wakeSignalPackets++;
                    return wake?.input(downsampleStereo48(pcm, 3));
                }
                if (!inputEnabled) return;
                if (!speaking && !hasSignal(pcm)) return;
                speaking = true;
                dialogue.append(downsampleStereo48(pcm, 2));
            } catch { stop('AUDIO_PIPELINE_ERROR'); }
        });
        connection.receiver.speaking.on('end', onEnd);
        const abort = once(signal, 'abort').then(() => { signal.throwIfAborted(); });
        await Promise.race([closed, abort, delay(wakeOnly ? 55_000 : 90_000, undefined, { signal, ref: false })]);
        if (wakeOnly) {
            const code = ended || (wakeSignalPackets ? 'WAKE_NOT_DETECTED' : 'WAKE_NO_SIGNAL');
            return { phase: 'WAKE', result: ended ? 'WAKE_PASS' : 'FAIL', code, wakeDelayMs, wakeSignalPackets };
        }
        if (!ended) throw fault('CONVERSATION_WINDOW_ENDED');
        if (player.state.status !== AudioPlayerStatus.Idle) {
            await entersState(player, AudioPlayerStatus.Idle, AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
        }
        const normalEnd = ['VOICE_DIALOGUE_TURN_LIMIT', 'VOICE_DIALOGUE_TIMEOUT'].includes(ended);
        const result = normalEnd && turns ? 'RESPONSES_RECEIVED_LISTENER_CONFIRMATION_REQUIRED' : 'FAIL';
        return { phase: 'DIALOGUE', result, code: ended, turns, interruptions, activatedBy, ...ledger.totals() };
    } finally {
        signal.removeEventListener('abort', stopListening);
        stopListening();
        connection.receiver.speaking.off('end', onEnd);
        pcmOutput.close();
        subscription?.unsubscribe();
        decoder.delete();
    }
}

module.exports = { ledgerPath, runLive };
