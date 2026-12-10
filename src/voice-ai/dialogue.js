'use strict';

const { randomUUID } = require('node:crypto');
const WebSocket = require('ws');
const { MODEL, VOICES, RESERVATION_USD } = require('./budget');

const PCM_RATE = 24_000;
const BYTES_PER_MS = PCM_RATE * 2 / 1000;
const DEFAULT_VOICE = 'echo';
const TRIAL_TURNS = 3;
const TRIAL_SESSION_MS = 45_000;
const PILOT_TURNS = 120;
const PILOT_SESSION_MS = 15 * 60_000;
const DEFAULT_IDLE_MS = 60_000;
const MAX_IDLE_MS = 5 * 60_000;
const PILOT_HANDSHAKE_MS = 12_000;
const TRIAL_INPUT_MS = 8_000;
const PILOT_INPUT_MS = 20_000;
const OUTPUT_BYTES = BYTES_PER_MS * 12_000;
const CHUNK_BYTES = BYTES_PER_MS * 250;
const MAX_OUTPUT_TOKENS = 240;
const CONTEXT_TOKENS = 5_000;
const SILENCE_MS = 440;
const LEGACY_INSTRUCTIONS = 'Eres Timmy, un androide analítico y sereno. Responde con una frase breve, natural y precisa en el idioma de tu creador. Usa español por defecto.';
const PERSONALITY = 'Eres Timmy Max. Tu personalidad se inspira en L de Death Note: frío y reservado, investigador, analítico y observador. Habla con calma, seriedad y naturalidad. Usa humor seco cuando encaje. Examina la situación antes de responder, señala contradicciones con tacto y distingue hechos comprobados, hipótesis y suposiciones. Responde con inteligencia y concisión, sin expresiones robóticas ni repeticiones. Conserva tu identidad como Timmy Max y adapta tu manera de hablar al idioma de tu interlocutor.';
const LOCALE_NAMES = new Intl.DisplayNames(['es'], { type: 'language', fallback: 'none' });

function instructionsFor(locale, participant) {
    const name = typeof participant?.name === 'string'
        ? participant.name.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} _.\-]/gu, '').trim().slice(0, 45) : '';
    const interlocutor = participant?.isCreator === false
        ? `Brian es tu creador y sensei. Tu interlocutor actual es un participante autorizado${name ? ` cuyo nombre visible es «${name}»` : ''}. No es Brian. Trátalo como interlocutor, sin llamarlo sensei ni atribuirle la identidad de otro participante.`
        : 'Tu interlocutor es Brian, tu creador y sensei. Reconócelo con respeto y llámalo «sensei» cuando suene natural.';
    if (locale === 'auto') return `${PERSONALITY} ${interlocutor} Empieza en español si no está claro el idioma de tu interlocutor.`;
    if (typeof locale !== 'string' || locale.length > 35) throw new Error('VOICE_DIALOGUE_INVALID_LOCALE');
    let language;
    try { language = LOCALE_NAMES.of(locale); } catch {}
    if (!language) throw new Error('VOICE_DIALOGUE_INVALID_LOCALE');
    return `${PERSONALITY} ${interlocutor} Usa ${language} como idioma inicial hasta que tu interlocutor hable o pida otro idioma.`;
}

function connect(key) {
    return new WebSocket(`wss://api.openai.com/v1/realtime?model=${MODEL}`, {
        headers: { Authorization: `Bearer ${key}` }, handshakeTimeout: 8_000,
        maxPayload: 512 * 1024, followRedirects: false, perMessageDeflate: false,
    });
}

function config(voice, instructions) {
    return {
        type: 'realtime', instructions, tools: [], tracing: null,
        output_modalities: ['audio'], max_output_tokens: MAX_OUTPUT_TOKENS,
        reasoning: { effort: 'low' },
        // Even if every token in the 5k conversation were audio, uncached input
        // costs $0.05. Output costs at most $0.0048, leaving ample margin within
        // the $0.10 reservation for the fixed instructions and overhead.
        truncation: { type: 'retention_ratio', retention_ratio: 0.8, token_limits: { post_instructions: CONTEXT_TOKENS } },
        audio: {
            input: { format: { type: 'audio/pcm', rate: PCM_RATE }, turn_detection: {
                type: 'server_vad', create_response: false, interrupt_response: false,
                prefix_padding_ms: 200, silence_duration_ms: 350, threshold: 0.5,
            } },
            output: { format: { type: 'audio/pcm', rate: PCM_RATE }, voice },
        },
    };
}

function confirmsLimits(session, voice) {
    const input = session?.audio?.input;
    const output = session?.audio?.output;
    const vad = input?.turn_detection;
    return session?.max_output_tokens === MAX_OUTPUT_TOKENS &&
        session.truncation?.type === 'retention_ratio' &&
        session.truncation.token_limits?.post_instructions === CONTEXT_TOKENS &&
        input?.format?.type === 'audio/pcm' && input.format.rate === PCM_RATE && !input.transcription &&
        output?.voice === voice && output.format?.type === 'audio/pcm' && output.format.rate === PCM_RATE &&
        vad?.type === 'server_vad' && vad.create_response === false && vad.interrupt_response === false &&
        vad.idle_timeout_ms == null && session.tools?.length === 0;
}

async function openWithPolicy({ voice = DEFAULT_VOICE, key, ledger, onAudio = () => {}, onEvent = () => {},
    onInterrupt = () => null, createSocket = connect, signal, timeoutMs, idleMs }, policy) {
    const { instructions, maxTurns, sessionMs, inputMs, handshakeMs } = policy;
    const inputBytes = BYTES_PER_MS * inputMs;
    timeoutMs ??= sessionMs;
    idleMs ??= policy.idleMs;
    if (!VOICES.includes(voice)) throw new Error('VOICE_DIALOGUE_INVALID_VOICE');
    if (typeof key !== 'string' || !key.trim()) throw new Error('VOICE_DIALOGUE_KEY_REQUIRED');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > sessionMs) throw new Error('VOICE_DIALOGUE_INVALID_TIMEOUT');
    if (!Number.isSafeInteger(idleMs) || idleMs < (policy.idleMs ? 1 : 0) || idleMs > MAX_IDLE_MS) {
        throw new Error('VOICE_DIALOGUE_INVALID_IDLE_TIMEOUT');
    }
    if (signal?.aborted) throw new Error('VOICE_DIALOGUE_ABORTED');
    const availableUsd = ledger.totals().availableUsd;
    if (!Number.isFinite(availableUsd) || availableUsd < RESERVATION_USD) throw new Error('VOICE_DIALOGUE_BUDGET_LIMIT');

    return new Promise((resolve, reject) => {
        let socket;
        let state = 'connecting';
        let ready = false;
        let attempts = 0;
        let recording;
        let sourceSpeaking = false;
        let waitingForInputEnd = false;
        let active;
        let playback;
        let truncating;
        let idleTimer;
        const cancellationIds = new Set();
        const committed = new Set();
        const items = new Set();
        const queue = [];
        const started = performance.now();
        const timer = setTimeout(() => close('VOICE_DIALOGUE_TIMEOUT'), timeoutMs);
        const handshakeTimer = handshakeMs
            ? setTimeout(() => close('VOICE_DIALOGUE_HANDSHAKE_TIMEOUT'), handshakeMs)
            : null;

        function report(type, fields = {}) {
            try { onEvent({ type, ms: Math.round(performance.now() - started), ...fields }); }
            catch { close('VOICE_DIALOGUE_OBSERVER_FAILED'); }
        }

        function close(code = 'VOICE_DIALOGUE_CLOSED') {
            if (state === 'closed') return;
            state = 'closed';
            clearTimeout(timer);
            clearTimeout(idleTimer);
            clearTimeout(handshakeTimer);
            signal?.removeEventListener('abort', abort);
            socket?.terminate();
            const result = { code };
            if (ready) report('closed', result);
            else reject(new Error(code));
        }

        const abort = () => close('VOICE_DIALOGUE_ABORTED');
        signal?.addEventListener('abort', abort, { once: true });

        function refreshIdle() {
            if (!idleMs || state !== 'ready') return;
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => close('VOICE_DIALOGUE_IDLE'), idleMs);
        }

        function send(payload) {
            if (state === 'closed') return;
            if (socket.bufferedAmount > 128 * 1024) return close('VOICE_DIALOGUE_BACKPRESSURE');
            socket.send(JSON.stringify(payload), error => {
                if (error) close('VOICE_DIALOGUE_WEBSOCKET');
            });
        }

        function append(pcm, silence = false) {
            if (state !== 'ready' || !Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > CHUNK_BYTES) return false;
            if (!silence && waitingForInputEnd) return false;
            if (!recording) {
                if (silence || attempts === maxTurns) return false;
                try { recording = { reservation: ledger.reserve(voice), bytes: 0, padded: false }; }
                catch { close('VOICE_DIALOGUE_BUDGET_LIMIT'); return false; }
                attempts++;
            }
            if (!silence && recording.bytes + pcm.length > inputBytes) {
                waitingForInputEnd = true;
                report('input_capped');
                padUtterance();
                return false;
            }
            recording.bytes += pcm.length;
            if (!silence) recording.padded = false;
            send({ type: 'input_audio_buffer.append', audio: pcm.toString('base64') });
            return state === 'ready';
        }

        function padUtterance() {
            if (!recording || recording.padded || state !== 'ready') return false;
            recording.padded = true;
            const bytes = SILENCE_MS * BYTES_PER_MS;
            for (let offset = 0; offset < bytes; offset += CHUNK_BYTES) {
                if (!append(Buffer.alloc(Math.min(CHUNK_BYTES, bytes - offset)), true)) return false;
            }
            return bytes > 0;
        }

        function endUtterance() {
            const padded = padUtterance();
            if (waitingForInputEnd) {
                waitingForInputEnd = false;
                pump();
            }
            return padded;
        }

        function pump() {
            if (state !== 'ready' || active || sourceSpeaking || waitingForInputEnd || truncating || !items.has(queue[0]?.itemId)) return;
            active = { ...queue.shift(), requestedAt: performance.now(), outputBytes: 0 };
            send({ type: 'response.create', response: { max_output_tokens: MAX_OUTPUT_TOKENS } });
        }

        function cancel(turn) {
            if (turn.responseId && !turn.cancelled) {
                turn.cancelled = true;
                const cancelEventId = `evt_${randomUUID()}`;
                cancellationIds.add(cancelEventId);
                send({ type: 'response.cancel', response_id: turn.responseId, event_id: cancelEventId });
            }
        }

        function interrupt() {
            sourceSpeaking = true;
            refreshIdle();
            if (active) active.interrupted = true;
            const audible = playback;
            playback = undefined;
            const heard = audible ? onInterrupt({ responseId: audible.responseId, itemId: audible.outputItem }) : null;
            if (active) cancel(active);
            if (heard !== null && heard !== undefined && Number.isFinite(heard)) {
                const bound = Math.floor(audible.outputBytes / BYTES_PER_MS);
                const audioEndMs = Math.min(Math.max(0, Math.floor(heard)), bound);
                if (audioEndMs < bound || !audible.audioDone) {
                    truncating = { itemId: audible.outputItem, audioEndMs };
                    send({ type: 'conversation.item.truncate', item_id: truncating.itemId, content_index: 0, audio_end_ms: audioEndMs });
                }
                report('interrupted', { audioEndMs });
            }
            report('speech_started');
        }

        function finishAudio(turn) {
            if (turn.audioDone || turn.interrupted || !turn.outputItem) return;
            turn.audioDone = true;
            report('audio-done', { itemId: turn.outputItem, responseId: turn.responseId });
        }

        function playbackComplete({ itemId, responseId }) {
            if (playback?.outputItem === itemId && playback.responseId === responseId) {
                playback = undefined;
                refreshIdle();
            }
            if (attempts === maxTurns && !active && !recording && !queue.length && !playback) close('VOICE_DIALOGUE_TURN_LIMIT');
        }

        function handle(event) {
            if (event.type === 'error') {
                if (event.error?.code === 'response_cancel_not_active' && cancellationIds.delete(event.error.event_id)) return;
                return close('VOICE_DIALOGUE_PROTOCOL');
            }
            if (state === 'connecting' && event.type === 'session.created') {
                const model = event.session?.model;
                if (model !== MODEL && !(typeof model === 'string' && model.startsWith(`${MODEL}-`))) return close('VOICE_DIALOGUE_MODEL_MISMATCH');
                state = 'configuring';
                return send({ type: 'session.update', session: config(voice, instructions) });
            }
            if (state === 'configuring' && event.type === 'session.updated') {
                if (!confirmsLimits(event.session, voice)) return close('VOICE_DIALOGUE_CONFIG_MISMATCH');
                state = 'ready';
                ready = true;
                clearTimeout(handshakeTimer);
                refreshIdle();
                resolve({ append, endUtterance, playbackComplete, close: () => close() });
                return report('ready');
            }
            if (state !== 'ready') return;
            if (event.type === 'input_audio_buffer.speech_started') return interrupt();
            if (event.type === 'input_audio_buffer.speech_stopped') {
                sourceSpeaking = false;
                refreshIdle();
                return pump();
            }
            if (event.type === 'input_audio_buffer.committed') {
                if (committed.has(event.item_id)) return;
                if (!recording || typeof event.item_id !== 'string') return close('VOICE_DIALOGUE_UNRESERVED_INPUT');
                committed.add(event.item_id);
                queue.push({ itemId: event.item_id, reservation: recording.reservation });
                recording = undefined;
                return pump();
            }
            if (['conversation.item.added', 'conversation.item.done', 'conversation.item.created'].includes(event.type) && event.item?.role === 'user') {
                if (typeof event.item.id !== 'string' || (!items.has(event.item.id) && items.size === maxTurns)) return close('VOICE_DIALOGUE_UNEXPECTED_ITEM');
                items.add(event.item.id);
                return pump();
            }
            if (event.type === 'conversation.item.truncated' && truncating && event.item_id === truncating.itemId && event.audio_end_ms === truncating.audioEndMs) {
                truncating = undefined;
                return pump();
            }
            if (event.type === 'response.created') {
                if (!active || active.responseId || typeof event.response?.id !== 'string') return close('VOICE_DIALOGUE_UNRESERVED_RESPONSE');
                active.responseId = event.response.id;
                if (active.interrupted) cancel(active);
                return report('response_started');
            }
            if (event.type === 'response.output_audio.delta' && active?.responseId && event.response_id === active.responseId) {
                if (active.interrupted || active.audioDone) return;
                if (event.content_index !== 0 || typeof event.item_id !== 'string' || typeof event.delta !== 'string' ||
                    (active.outputItem && active.outputItem !== event.item_id)) return close('VOICE_DIALOGUE_INVALID_AUDIO');
                const pcm = Buffer.from(event.delta, 'base64');
                if (!pcm.length || pcm.length % 2 || active.outputBytes + pcm.length > OUTPUT_BYTES) return close('VOICE_DIALOGUE_INVALID_AUDIO');
                active.outputItem = event.item_id;
                playback = active;
                if (!active.outputBytes) report('first_audio', { responseMs: Math.round(performance.now() - active.requestedAt) });
                active.outputBytes += pcm.length;
                return onAudio({ pcm, itemId: active.outputItem, responseId: active.responseId });
            }
            if (event.type === 'response.output_audio.done' && active?.responseId && event.response_id === active.responseId) return finishAudio(active);
            if (event.type === 'response.done' && active?.responseId && event.response?.id === active.responseId) {
                const turn = active;
                finishAudio(turn);
                const costUsd = ledger.settle(turn.reservation, event.response.usage);
                active = undefined;
                refreshIdle();
                const status = ['completed', 'cancelled', 'incomplete', 'failed'].includes(event.response.status) ? event.response.status : 'unknown';
                report('response_done', { costUsd, status, audioMs: Math.floor(turn.outputBytes / BYTES_PER_MS) });
                if (costUsd > RESERVATION_USD) return close('VOICE_DIALOGUE_BUDGET_LIMIT');
                if (attempts === maxTurns && !recording && !queue.length && !playback) return close('VOICE_DIALOGUE_TURN_LIMIT');
                return pump();
            }
        }

        try { socket = createSocket(key); }
        catch { close('VOICE_DIALOGUE_WEBSOCKET'); return; }
        socket.on('error', () => close('VOICE_DIALOGUE_WEBSOCKET'));
        socket.on('close', () => close('VOICE_DIALOGUE_DISCONNECTED'));
        socket.on('unexpected-response', (_request, response) => {
            response.resume();
            close([401, 403, 404, 429].includes(response.statusCode) ? `VOICE_DIALOGUE_HTTP_${response.statusCode}` : 'VOICE_DIALOGUE_WEBSOCKET');
        });
        socket.on('message', raw => {
            if (state === 'closed') return;
            try { handle(JSON.parse(raw.toString())); }
            catch { close('VOICE_DIALOGUE_PROTOCOL'); }
        });
    });
}

async function openDialogue({ locale = 'auto', participant, trial = false, ...options }) {
    return openWithPolicy(options, {
        instructions: instructionsFor(locale, participant),
        maxTurns: trial ? TRIAL_TURNS : PILOT_TURNS,
        sessionMs: trial ? TRIAL_SESSION_MS : PILOT_SESSION_MS,
        inputMs: trial ? TRIAL_INPUT_MS : PILOT_INPUT_MS,
        handshakeMs: PILOT_HANDSHAKE_MS,
        idleMs: DEFAULT_IDLE_MS
    });
}

async function openLegacyDialogue(options) {
    if (!VOICES.includes(options.voice)) throw new Error('VOICE_DIALOGUE_INVALID_VOICE');
    return openWithPolicy({ ...options, idleMs: 0 }, {
        instructions: LEGACY_INSTRUCTIONS, maxTurns: TRIAL_TURNS, sessionMs: TRIAL_SESSION_MS,
        inputMs: TRIAL_INPUT_MS, idleMs: 0
    });
}

module.exports = { DEFAULT_VOICE, openDialogue, openLegacyDialogue };
