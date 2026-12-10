'use strict';

const WebSocket = require('ws');
const { MODEL, VOICES } = require('./realtime-budget');

const OUTPUT_LIMIT = 320;
const PCM_RATE = 24_000;
const ITEM_ID = 'item_voice_probe';
const PCM_MAX_BYTES = PCM_RATE * 2 * 12;
const SAMPLE = 'Sistemas listos, Brian. Te escucho.';

function openSocket(key) {
    return new WebSocket(`wss://api.openai.com/v1/realtime?model=${MODEL}`, {
        headers: { Authorization: `Bearer ${key}` },
        handshakeTimeout: 6000,
        followRedirects: false,
        maxPayload: 512 * 1024,
        perMessageDeflate: false,
    });
}

function sessionUpdate(voice) {
    return {
        type: 'session.update',
        session: {
            type: 'realtime',
            output_modalities: ['audio'],
            instructions: 'Habla en español. Usa un tono sereno, preciso y natural, con la energía contenida de un androide atento.',
            audio: { input: { turn_detection: null }, output: { voice, format: { type: 'audio/pcm', rate: PCM_RATE } } },
            max_output_tokens: OUTPUT_LIMIT,
            reasoning: { effort: 'low' },
            tracing: null,
            tools: [],
        },
    };
}

async function runRealtimeProbe({ voice, key, ledger, onAudio = () => {}, createSocket = openSocket, timeoutMs = 25_000, signal }) {
    if (!VOICES.includes(voice)) throw new Error('VOICE_PROBE_INVALID_VOICE');
    if (typeof key !== 'string' || !key.trim()) throw new Error('VOICE_PROBE_KEY_REQUIRED');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 25_000) throw new Error('VOICE_PROBE_INVALID_TIMEOUT');
    signal?.throwIfAborted();
    const attempt = ledger.reserve(voice);
    const started = performance.now();

    return new Promise((resolve, reject) => {
        let socket;
        let settled = false;
        let stage = 'connecting';
        let sessionMs;
        let turnStarted;
        let responseId;
        let firstAudioMs;
        let audioBytes = 0;
        const timer = setTimeout(() => finish('VOICE_PROBE_TIMEOUT'), timeoutMs);
        const cancel = () => finish('VOICE_PROBE_CANCELLED');
        signal?.addEventListener('abort', cancel, { once: true });
        function finish(errorCode, result) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            socket?.terminate();
            if (errorCode) reject(Object.assign(new Error(errorCode), { metrics: result }));
            else resolve(result);
        }
        function send(payload) {
            socket.send(JSON.stringify(payload), error => {
                if (error) finish('VOICE_PROBE_WEBSOCKET');
            });
        }

        function handle(event) {
            if (event.type === 'error') return finish('VOICE_PROBE_PROTOCOL');
            if (stage === 'connecting' && event.type === 'session.created') {
                const model = event.session?.model;
                if (model !== MODEL && !(typeof model === 'string' && model.startsWith(`${MODEL}-`))) {
                    return finish('VOICE_PROBE_MODEL_MISMATCH');
                }
                stage = 'configuring';
                sessionMs = performance.now() - started;
                return send(sessionUpdate(voice));
            }
            if (stage === 'configuring' && event.type === 'session.updated') {
                if (event.session?.audio?.output?.voice !== voice || event.session.max_output_tokens !== OUTPUT_LIMIT) {
                    return finish('VOICE_PROBE_CONFIG_MISMATCH');
                }
                stage = 'committing';
                return send({ type: 'conversation.item.create', item: {
                    id: ITEM_ID, type: 'message', role: 'user', content: [{ type: 'input_text', text: `Lee en voz alta esta frase, exactamente una vez: ${SAMPLE}` }],
                } });
            }
            if (stage === 'committing' && event.item?.id === ITEM_ID &&
                ['conversation.item.created', 'conversation.item.added', 'conversation.item.done'].includes(event.type)) {
                stage = 'awaiting-response';
                turnStarted = performance.now();
                return send({ type: 'response.create', response: { max_output_tokens: OUTPUT_LIMIT } });
            }
            if (stage === 'awaiting-response' && event.type === 'response.created' && typeof event.response?.id === 'string') {
                stage = 'responding';
                responseId = event.response.id;
            }
            if (stage === 'responding' && event.type === 'response.output_audio.delta' && event.response_id === responseId) {
                if (typeof event.delta !== 'string' || !event.delta.length) return finish('VOICE_PROBE_INVALID_AUDIO');
                const pcm = Buffer.from(event.delta, 'base64');
                audioBytes += pcm.length;
                if (!pcm.length || pcm.length % 2 || audioBytes > PCM_MAX_BYTES) return finish('VOICE_PROBE_INVALID_AUDIO');
                firstAudioMs ??= performance.now() - turnStarted;
                try { onAudio(pcm); }
                catch { finish('VOICE_PROBE_AUDIO_SINK'); }
            }
            if (stage === 'responding' && event.type === 'response.done' && event.response?.id === responseId) {
                const { usage, status } = event.response;
                const costUsd = ledger.settle(attempt, usage);
                if (costUsd === null) return finish('VOICE_PROBE_USAGE_MISSING');
                const reason = event.response.status_details?.reason;
                const metrics = {
                    model: MODEL, voice, sessionMs: Math.round(sessionMs), firstAudioMs: firstAudioMs === undefined ? null : Math.round(firstAudioMs),
                    turnMs: Math.round(performance.now() - turnStarted), audioMs: Math.round(audioBytes / (PCM_RATE * 2) * 1000),
                    inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, costUsd,
                    responseStatus: ['completed', 'cancelled', 'incomplete', 'failed'].includes(status) ? status : 'unknown',
                    reason: ['max_output_tokens', 'content_filter', 'turn_detected', 'client_cancelled'].includes(reason) ? reason : undefined
                };
                finish(!audioBytes || status !== 'completed' ? 'VOICE_PROBE_RESPONSE_INCOMPLETE' : null, metrics);
            }
        }

        try { socket = createSocket(key); }
        catch { finish('VOICE_PROBE_WEBSOCKET'); return; }
        socket.on('error', () => finish('VOICE_PROBE_WEBSOCKET'));
        socket.on('close', () => finish('VOICE_PROBE_DISCONNECTED'));
        socket.on('unexpected-response', (_request, response) => {
            response.resume();
            const status = response.statusCode;
            finish([401, 403, 404, 429].includes(status) ? `VOICE_PROBE_HTTP_${status}` : 'VOICE_PROBE_WEBSOCKET');
        });
        socket.on('message', raw => {
            if (settled) return;
            try { handle(JSON.parse(raw.toString())); }
            catch { finish('VOICE_PROBE_PROTOCOL'); }
        });
    });
}

module.exports = { PCM_RATE, OUTPUT_LIMIT, runRealtimeProbe };
