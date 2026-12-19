'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { MODEL, initializeVoiceBudget, openVoiceBudget } = require('../src/voice-ai/budget');
const { DEFAULT_VOICE, END_OF_SPEECH_MS, openDialogue, openLegacyDialogue } = require('../src/voice-ai/dialogue');
const { DETECTIVE_PERSONALITY } = require('../src/timmy-personality');

const PCM = Buffer.alloc(960, 32);
const USAGE = {
    input_tokens: 30, output_tokens: 12,
    input_token_details: { audio_tokens: 25, text_tokens: 5 },
    output_token_details: { audio_tokens: 12 }
};

class Peer extends EventEmitter {
    sent = [];
    terminated = false;
    bufferedAmount = 0;

    constructor() {
        super();
        queueMicrotask(() => this.emitEvent('session.created', { session: { model: MODEL } }));
    }

    emitEvent(type, payload) { this.emit('message', JSON.stringify({ type, ...payload })); }
    matching(type) { return this.sent.filter(event => event.type === type); }
    terminate() { this.terminated = true; }

    send(raw, callback) {
        const event = JSON.parse(raw);
        this.sent.push(event);
        callback();
        if (event.type === 'session.update') this.emitEvent('session.updated', { session: event.session });
    }
}

function harness(t, { testing = false, engine = openDialogue } = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-voice-engine-'));
    initializeVoiceBudget(directory);
    const ledger = openVoiceBudget(directory, { testing });
    const state = { ledger, events: [], audio: [], peer: null, dialogue: null };
    const open = async options => {
        state.dialogue = await engine({ key: 'test-credential', ledger,
            onEvent: event => state.events.push(event), onAudio: frame => state.audio.push(frame),
            createSocket: () => { state.peer = new Peer(); return state.peer; }, ...options });
        return state.dialogue;
    };
    t.after(() => {
        state.dialogue?.close();
        ledger.close();
        rmSync(directory, { recursive: true, force: true });
    });
    return { state, open };
}

function commit(peer, number) {
    const item_id = `user-${number}`;
    peer.emitEvent('input_audio_buffer.speech_stopped', { item_id });
    peer.emitEvent('conversation.item.done', { item: { id: item_id, role: 'user' } });
    peer.emitEvent('input_audio_buffer.committed', { item_id });
}

function complete(state, number) {
    const responseId = `response-${number}`;
    const itemId = `audio-${number}`;
    state.peer.emitEvent('response.created', { response: { id: responseId } });
    state.peer.emitEvent('response.output_audio.delta', { response_id: responseId, item_id: itemId, content_index: 0, delta: PCM.toString('base64') });
    state.peer.emitEvent('response.done', { response: { id: responseId, status: 'completed', usage: USAGE } });
    state.dialogue.playbackComplete({ itemId, responseId });
}

function speak(state, number) {
    assert.equal(state.dialogue.append(PCM), true);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: `user-${number}` });
    commit(state.peer, number);
    complete(state, number);
}

test('a failed ledger read blocks the socket and only exposes the diagnostic code', async t => {
    const { open, state } = harness(t);
    await assert.rejects(open({ ledger: { totals() { throw new Error('private path'); } } }),
        { code: 'VOICE_LEDGER_UNAVAILABLE', message: 'VOICE_LEDGER_UNAVAILABLE' });
    assert.equal(state.peer, null);
});

test('HTTP handshake failures preserve only recognized status codes', async t => {
    const { open } = harness(t);
    for (const statusCode of [401, 403, 404, 429, 500]) {
        const socket = new EventEmitter();
        let terminated = false;
        socket.terminate = () => { terminated = true; };
        await assert.rejects(open({ createSocket() {
            queueMicrotask(() => socket.emit('unexpected-response', null, { statusCode, resume() {} }));
            return socket;
        } }), { code: statusCode === 500 ? 'VOICE_DIALOGUE_WEBSOCKET' : 'VOICE_DIALOGUE_HTTP_' + statusCode });
        assert.equal(terminated, true);
    }
});

test('pilot initializes Echo with its sensei, Spanish fallback and session context', async t => {
    const { state, open } = harness(t);
    await open();
    const configuration = state.peer.matching('session.update')[0].session;
    assert.equal(DEFAULT_VOICE, 'echo');
    assert.equal(configuration.audio.output.voice, DEFAULT_VOICE);
    assert.ok(configuration.instructions.includes(DETECTIVE_PERSONALITY));
    assert.match(configuration.instructions, /Brian, tu creador y sensei/u);
    assert.match(configuration.instructions, /llamada entre amigos/u);
    assert.match(configuration.instructions, /sigue el hilo cuando te respondan «ajá»/iu);
    assert.match(configuration.instructions, /Empieza en español/u);
    assert.match(configuration.instructions, /adapta tu manera de hablar al idioma de tu interlocutor/u);
    assert.equal(configuration.truncation.token_limits.post_instructions, 5_000);
    assert.equal(configuration.audio.input.transcription, undefined);
    assert.equal(configuration.tracing, null);
    assert.equal(configuration.max_output_tokens, 1_024);
    for (let index = 1; index <= 4; index++) speak(state, index);
    assert.equal(state.peer.matching('session.update').length, 1);
    assert.equal(state.peer.matching('response.create').length, 4);
    assert.equal(state.peer.matching('conversation.item.delete').length, 0);
    assert.equal(state.peer.terminated, false);
    state.peer.emitEvent('response.output_audio_transcript.done', { transcript: 'No se registra' });
    assert.equal(state.events.some(event => Object.hasOwn(event, 'transcript')), false);
});

test('starts in the selected language while adapting to the sensei', async t => {
    const { state, open } = harness(t);
    await assert.rejects(open({ locale: 'en; override prompt' }), { message: 'VOICE_DIALOGUE_INVALID_LOCALE' });
    assert.equal(state.peer, null);
    await open({ locale: 'pt', voice: 'cedar' });
    const configuration = state.peer.matching('session.update')[0].session;
    assert.equal(configuration.audio.output.voice, 'cedar');
    assert.match(configuration.instructions, /portugués.*hasta que tu interlocutor hable o pida otro idioma/u);
});

test('guest dialogue keeps its own participant identity and reserves sensei for the verified creator', async t => {
    const { state, open } = harness(t);
    await open({ participant: { isCreator: false, name: 'Luz\n「voz」' } });
    const prompt = state.peer.matching('session.update')[0].session.instructions;
    assert.match(prompt, /Brian es tu creador y sensei/);
    assert.match(prompt, /nombre visible es «Luzvoz».*No es Brian/);
    assert.doesNotMatch(prompt, /Tu interlocutor es Brian/);
});

test('trial continues past three turns and 45 seconds while reserving each turn', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { state, open } = harness(t, { testing: true });
    await open();
    for (let index = 1; index <= 5; index++) {
        t.mock.timers.tick(15_000);
        speak(state, index);
    }
    assert.equal(state.peer.matching('session.update').length, 1);
    assert.equal(state.peer.matching('response.create').length, 5);
    assert.equal(state.peer.terminated, false);
    assert.equal(state.ledger.totals().heldUsd, 0);
    assert.ok(state.ledger.totals().estimatedUsd > 0);
    for (let index = 0; index < 9; index++) state.ledger.reserve('echo');
    assert.equal(state.dialogue.append(PCM), false);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_BUDGET_LIMIT');
    assert.equal(state.peer.terminated, true);
    assert.equal(state.ledger.totals().heldUsd, 0.9);
});

test('extended playback can finish before inactivity and an incomplete reply leaves the conversation usable', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { state, open } = harness(t, { testing: true });
    const dialogue = await open({ idleMs: 30_000 });
    assert.equal(dialogue.append(PCM), true);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'user-1' });
    commit(state.peer, 1);
    state.peer.emitEvent('response.created', { response: { id: 'response-1' } });
    assert.equal(state.peer.matching('response.create')[0].response.max_output_tokens, 1_024);
    const pcm = Buffer.alloc(96_000, 32).toString('base64');
    for (let frame = 0; frame < 18; frame++) {
        state.peer.emitEvent('response.output_audio.delta', { response_id: 'response-1', item_id: 'audio-1', content_index: 0, delta: pcm });
    }
    state.peer.emitEvent('response.done', { response: { id: 'response-1', status: 'incomplete',
        status_details: { reason: 'max_output_tokens' }, usage: USAGE } });
    t.mock.timers.tick(36_000);
    assert.equal(state.peer.terminated, false);
    assert.equal(state.audio.length, 18);
    assert.ok(state.events.some(event => event.type === 'response_done' && event.status === 'incomplete' &&
        event.reason === 'max_output_tokens' && event.audioMs === 36_000));
    assert.equal(state.ledger.totals().heldUsd, 0);
    dialogue.playbackComplete({ itemId: 'audio-1', responseId: 'response-1' });
    speak(state, 2);
    t.mock.timers.tick(30_000);
    assert.equal(state.dialogue.append(PCM), false);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_IDLE');
});

test('pilot waits for a full second of silence and pads a single turn in bounded PCM chunks', async t => {
    const { state, open } = harness(t);
    const dialogue = await open();
    const vad = state.peer.matching('session.update')[0].session.audio.input.turn_detection;
    assert.equal(END_OF_SPEECH_MS, 1_000);
    assert.equal(vad.type, 'server_vad');
    assert.equal(vad.silence_duration_ms, END_OF_SPEECH_MS);
    assert.equal(vad.threshold, 0.6);
    assert.equal(dialogue.endUtterance(), false);
    assert.equal(state.ledger.totals().heldUsd, 0);
    assert.equal(dialogue.append(PCM), true);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'user-1' });
    assert.equal(dialogue.endUtterance(), true);
    assert.equal(dialogue.endUtterance(), false);
    const padding = state.peer.matching('input_audio_buffer.append').slice(1).map(frame => Buffer.from(frame.audio, 'base64'));
    assert.ok(padding.every(chunk => chunk.length > 0 && chunk.length <= 250 * 48));
    assert.deepEqual(Buffer.concat(padding), Buffer.alloc(1_100 * 48));
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    assert.equal(state.peer.matching('response.create').length, 0);
    commit(state.peer, 1);
    assert.equal(state.peer.matching('response.create').length, 1);
    complete(state, 1);
    assert.equal(state.ledger.totals().heldUsd, 0);
});

test('legacy dialogue keeps its original voice activity detection settings', async t => {
    const { state, open } = harness(t, { engine: openLegacyDialogue });
    await open({ voice: DEFAULT_VOICE });
    const vad = state.peer.matching('session.update')[0].session.audio.input.turn_detection;
    assert.equal(vad.silence_duration_ms, 350);
    assert.equal(vad.threshold, 0.5);
});

test('early VAD commits remain queued until local input ends, with one reservation per turn', async t => {
    const { state, open } = harness(t);
    let speaking = true;
    const dialogue = await open({ inputActive: () => speaking });
    for (const turn of [1, 2]) {
        assert.equal(dialogue.append(PCM), true);
        state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: `user-${turn}` });
        commit(state.peer, turn);
    }
    assert.equal(state.peer.matching('response.create').length, 0);
    assert.equal(state.ledger.totals().heldUsd, 0.2);
    speaking = false;
    dialogue.endUtterance();
    dialogue.endUtterance();
    assert.equal(state.peer.matching('input_audio_buffer.append').length, 2);
    assert.equal(state.peer.matching('response.create').length, 1);
    state.peer.emitEvent('response.created', { response: { id: 'response-1' } });
    state.peer.emitEvent('response.output_audio.delta', { response_id: 'response-1', item_id: 'audio-1',
        content_index: 0, delta: PCM.toString('base64') });
    state.peer.emitEvent('response.done', { response: { id: 'response-1', status: 'completed', usage: USAGE } });
    assert.equal(dialogue.responsePending, true);
    assert.equal(state.peer.matching('response.create').length, 1);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    speaking = true;
    dialogue.playbackComplete({ itemId: 'audio-1', responseId: 'response-1' });
    assert.equal(state.peer.matching('response.create').length, 1);
    speaking = false;
    dialogue.endUtterance();
    assert.equal(state.peer.matching('response.create').length, 2);
    complete(state, 2);
    assert.equal(dialogue.responsePending, false);
    assert.equal(state.ledger.totals().heldUsd, 0);
});

test('a long pilot utterance preserves its reservation and lets the next turn continue', async t => {
    const { state, open } = harness(t);
    await open();
    const chunk = Buffer.alloc(12_000, 32);
    assert.equal(state.dialogue.append(chunk), true);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'user-1' });
    for (let index = 1; index < 120; index++) assert.equal(state.dialogue.append(chunk), true);
    assert.equal(state.dialogue.append(chunk), false);
    assert.equal(state.events.at(-1).type, 'input_capped');
    const uploaded = state.peer.matching('input_audio_buffer.append');
    const uploadedBytes = uploaded.reduce((total, frame) => total + Buffer.from(frame.audio, 'base64').length, 0);
    assert.equal(uploadedBytes, (30_000 + 1_100) * 48);
    commit(state.peer, 1);
    assert.equal(state.dialogue.append(chunk), false);
    assert.equal(state.peer.matching('response.create').length, 0);
    state.dialogue.endUtterance();
    assert.equal(state.peer.matching('response.create').length, 1);
    complete(state, 1);
    assert.equal(state.ledger.totals().heldUsd, 0);
    speak(state, 2);
    assert.equal(state.peer.matching('response.create').length, 2);
    assert.equal(state.peer.terminated, false);
});

test('clearing unconfirmed noise blocks new uploads until acknowledgement and preserves unknown charges', async t => {
    const { state, open } = harness(t);
    const dialogue = await open();
    dialogue.append(PCM);
    dialogue.endUtterance();
    assert.equal(dialogue.discardUnconfirmed(), true);
    assert.equal(dialogue.clearing, true);
    assert.equal(dialogue.append(PCM), false);
    assert.equal(dialogue.discardUnconfirmed(), false);
    assert.equal(state.peer.matching('input_audio_buffer.clear').length, 1);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'stale' });
    assert.ok(!state.events.some(e => e.type === 'speech_started'));
    state.peer.emitEvent('input_audio_buffer.cleared');
    assert.equal(dialogue.clearing, false);
    speak(state, 2);
    assert.equal(state.peer.matching('response.create').length, 1);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    assert.ok(state.ledger.totals().estimatedUsd > 0);
});

test('a late commit after a clear cannot consume a new reservation or trigger a response', async t => {
    const { state, open } = harness(t);
    const dialogue = await open();
    dialogue.append(PCM);
    dialogue.endUtterance();
    dialogue.discardUnconfirmed();
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'stale' });
    state.peer.emitEvent('input_audio_buffer.cleared');
    assert.equal(dialogue.append(PCM), true);
    state.peer.emitEvent('input_audio_buffer.committed', { item_id: 'stale' });
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_LATE_INPUT');
    assert.equal(state.peer.matching('response.create').length, 0);
    assert.equal(state.ledger.totals().heldUsd, 0.2);
});

test('a committed or live input is never cleared while waiting for a response', async t => {
    const { state, open } = harness(t);
    const dialogue = await open();
    dialogue.append(PCM);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'user-1' });
    assert.equal(dialogue.discardUnconfirmed(), false);
    commit(state.peer, 1);
    assert.equal(dialogue.discardUnconfirmed(), false);
    assert.equal(state.peer.matching('input_audio_buffer.clear').length, 0);
    complete(state, 1);
    assert.equal(state.ledger.totals().heldUsd, 0);
});

test('playback extends the inactivity interval and noise without VAD does not', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { state, open } = harness(t);
    await open({ idleMs: 100 });
    t.mock.timers.tick(90);
    speak(state, 1);
    t.mock.timers.tick(75);
    assert.equal(state.peer.terminated, false);
    assert.equal(state.dialogue.append(PCM), true);
    t.mock.timers.tick(25);
    assert.equal(state.peer.terminated, true);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_IDLE');
    assert.equal(state.ledger.totals().heldUsd, 0.1);
});
