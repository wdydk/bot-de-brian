'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const WebSocket = require('ws');
const { MODEL, openProbeBudget } = require('../spike/voice-ai/realtime-budget');
const { OUTPUT_LIMIT, runRealtimeProbe } = require('../spike/voice-ai/realtime');

const KEY = 'test-key-only-valid-in-this-test';
const TRANSCRIPT = 'fake-transcript-only-valid-in-this-test';
const AUDIO = Buffer.alloc(2400, 'fake-pcm-only-valid-in-this-test');
const usage = {
    input_tokens: 29,
    output_tokens: 56,
    input_token_details: { text_tokens: 29, cached_tokens: 5 },
    output_token_details: { text_tokens: 4, audio_tokens: 52 },
};

function temporaryBudget(t) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-realtime-probe-'));
    t.after(() => rmSync(directory, { force: true, recursive: true }));
    return directory;
}

async function mockSocket(t, handler) {
    const server = new WebSocket.WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    t.after(() => new Promise(resolve => {
        for (const client of server.clients) client.terminate();
        server.close(resolve);
    }));
    server.on('connection', (socket, request) => {
        assert.equal(request.headers.authorization, `Bearer ${KEY}`);
        const send = event => socket.send(JSON.stringify(event));
        send({ type: 'session.created', session: { model: MODEL } });
        socket.on('message', raw => handler(JSON.parse(raw), send, socket));
    });
    return key => new WebSocket(`ws://127.0.0.1:${server.address().port}`, { headers: { authorization: `Bearer ${key}` } });
}

test('Realtime Cedar and Echo negotiate identical bounded prompts and leave only usage metadata', async t => {
    const directory = temporaryBudget(t);
    const budget = openProbeBudget(directory, { initialize: true });
    let expectedVoice;
    let compares;
    let responses = 0;
    const createSocket = await mockSocket(t, (event, send) => {
        if (event.type === 'session.update') {
            assert.equal(event.session.audio.output.voice, expectedVoice);
            assert.equal(event.session.audio.output.format.rate, 24000);
            assert.equal(event.session.audio.input.turn_detection, null);
            assert.equal(event.session.audio.input.transcription, undefined);
            assert.equal(event.session.max_output_tokens, OUTPUT_LIMIT);
            assert.equal(event.session.tracing, null);
            assert.deepEqual(event.session.tools, []);
            send({ type: 'session.updated', session: event.session });
        } else if (event.type === 'conversation.item.create') {
            const text = event.item.content[0].text;
            if (compares) assert.equal(text, compares);
            compares = text;
            send({ type: 'conversation.item.added', item: event.item });
            send({ type: 'conversation.item.done', item: event.item });
        } else if (event.type === 'response.create') {
            responses++;
            assert.equal(event.response.max_output_tokens, OUTPUT_LIMIT);
            send({ type: 'response.created', response: { id: 'response_under_test' } });
            send({ type: 'response.output_audio.delta', response_id: 'old_response', delta: AUDIO.toString('base64') });
            send({ type: 'response.output_audio.delta', response_id: 'response_under_test', delta: AUDIO.toString('base64') });
            send({ type: 'response.output_audio_transcript.done', transcript: TRANSCRIPT });
            send({ type: 'response.done', response: { id: 'response_under_test', status: 'completed', usage } });
        } else assert.fail(`Unexpected client event ${event.type}`);
    });
    try {
        for (const voice of ['cedar', 'echo']) {
            expectedVoice = voice;
            const pcm = [];
            const metrics = await runRealtimeProbe({ voice, key: KEY, ledger: budget, createSocket, onAudio: data => pcm.push(data) });
            assert.equal(metrics.voice, voice);
            assert.equal(metrics.model, MODEL);
            assert.equal(metrics.audioMs, 50);
            assert.equal(metrics.costUsd, 0.001067);
            assert.ok(metrics.firstAudioMs >= 0);
            assert.deepEqual(pcm, [AUDIO]);
        }
        assert.equal(responses, 2);
        assert.deepEqual(budget.totals(), { estimatedUsd: 0.002134, heldUsd: 0, availableUsd: 0.997866 });
        for (const file of readdirSync(directory)) {
            assert.match(file, /^realtime-probe-usage\.sqlite(?:-wal|-shm)?$/);
            const content = readFileSync(join(directory, file));
            for (const sensitive of [KEY, TRANSCRIPT, AUDIO, compares]) assert.ok(!content.includes(sensitive));
        }
    } finally { budget.close(); }
});

test('Budget persists unreported attempts and refuses a request before opening a socket', async t => {
    const directory = temporaryBudget(t);
    const first = openProbeBudget(directory, { initialize: true });
    for (let i = 0; i < 9; i++) first.reserve('cedar');
    first.close();
    const reopened = openProbeBudget(directory);
    try {
        const createSocket = await mockSocket(t, (event, send) => {
            assert.equal(event.type, 'session.update');
            send({ type: 'error', error: { message: `secret provider payload ${KEY}` } });
        });
        await assert.rejects(runRealtimeProbe({ voice: 'echo', key: KEY, ledger: reopened, createSocket }),
            { message: 'VOICE_PROBE_PROTOCOL' });
        assert.deepEqual(reopened.totals(), { estimatedUsd: 0, heldUsd: 1, availableUsd: 0 });
        let opened = false;
        await assert.rejects(runRealtimeProbe({ voice: 'echo', key: KEY, ledger: reopened, createSocket: () => { opened = true; } }),
            { message: 'VOICE_PROBE_BUDGET_LIMIT' });
        assert.equal(opened, false);
    } finally { reopened.close(); }
});

test('Budget accounts once for cancelled usage and blocks further attempts after an unexpected overrun', t => {
    const directory = temporaryBudget(t);
    const budget = openProbeBudget(directory, { initialize: true });
    try {
        const cancelled = budget.reserve('cedar');
        assert.equal(budget.settle(cancelled, null), null);
        assert.equal(budget.totals().heldUsd, 0.1);
        budget.settle(cancelled, usage);
        budget.settle(cancelled, usage);
        assert.equal(budget.totals().estimatedUsd, 0.001067);
        const overrun = budget.reserve('echo');
        budget.settle(overrun, { input_tokens: 0, output_tokens: 5001 });
        assert.equal(budget.totals().availableUsd, 0);
        assert.throws(() => budget.reserve('cedar'), { message: 'VOICE_PROBE_BUDGET_LIMIT' });
    } finally { budget.close(); }
});

test('CLI requires an explicit run opt-in and rejects Railway production', t => {
    const directory = temporaryBudget(t);
    const script = join(__dirname, '../spike/voice-ai/realtime-cli.js');
    const env = { TIMMY_VOICE_PROBE_DATA_DIR: directory };
    function run(flag, otherEnv = {}) {
        return spawnSync(process.execPath, [script, flag], { env: { ...env, ...otherEnv }, encoding: 'utf8', timeout: 2000 });
    }
    assert.equal(run('--init-ledger').status, 0);
    const optedOut = run('--measure');
    assert.equal(optedOut.status, 1);
    assert.match(optedOut.stderr, /VOICE_PROBE_OPT_IN_REQUIRED/);
    const production = run('--measure', {
        RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_ENVIRONMENT_ID: 'id', RAILWAY_VOLUME_MOUNT_PATH: directory,
        TIMMY_VOICE_PROBE_RAILWAY_ENVIRONMENT_ID: 'id', TIMMY_VOICE_PROBE_ENABLED: '1', OPENAI_API_KEY: KEY,
    });
    assert.equal(production.status, 1);
    assert.match(production.stderr, /VOICE_PROBE_ISOLATED_RAILWAY_VOLUME_REQUIRED/);
    assert.ok(!production.stderr.includes(KEY));
    assert.deepEqual(JSON.parse(run('--status').stdout), { estimatedUsd: 0, heldUsd: 0, availableUsd: 1 });
});
