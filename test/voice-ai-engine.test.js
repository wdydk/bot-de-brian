'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { MODEL, initializeVoiceBudget, openVoiceBudget } = require('../src/voice-ai/budget');
const { DEFAULT_VOICE, openDialogue } = require('../src/voice-ai/dialogue');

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

function harness(t, { testing = false } = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-voice-engine-'));
    initializeVoiceBudget(directory);
    const ledger = openVoiceBudget(directory, { testing });
    const state = { ledger, events: [], audio: [], peer: null, dialogue: null };
    const open = async options => {
        state.dialogue = await openDialogue({ key: 'test-credential', ledger,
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

test('pilot initializes Echo with its sensei, Spanish fallback and session context', async t => {
    const { state, open } = harness(t);
    await open();
    const configuration = state.peer.matching('session.update')[0].session;
    assert.equal(DEFAULT_VOICE, 'echo');
    assert.equal(configuration.audio.output.voice, DEFAULT_VOICE);
    assert.match(configuration.instructions, /L de Death Note/u);
    assert.match(configuration.instructions, /Brian, tu creador y sensei/u);
    assert.match(configuration.instructions, /hechos comprobados, hipótesis y suposiciones/u);
    assert.match(configuration.instructions, /Empieza en español/u);
    assert.match(configuration.instructions, /adapta tu manera de hablar al idioma de tu interlocutor/u);
    assert.equal(configuration.truncation.token_limits.post_instructions, 5_000);
    assert.equal(configuration.audio.input.transcription, undefined);
    assert.equal(configuration.tracing, null);
    assert.equal(configuration.max_output_tokens, 240);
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

test('trial limits the session and the number of turns through the same engine', async t => {
    const { state, open } = harness(t, { testing: true });
    await assert.rejects(open({ trial: true, timeoutMs: 45_001 }), { message: 'VOICE_DIALOGUE_INVALID_TIMEOUT' });
    assert.equal(state.peer, null);
    await open({ trial: true });
    for (let index = 1; index <= 3; index++) speak(state, index);
    assert.equal(state.peer.matching('response.create').length, 3);
    assert.equal(state.peer.terminated, true);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_TURN_LIMIT');
    assert.equal(state.dialogue.append(PCM), false);
});

test('a long pilot utterance preserves its reservation and lets the next turn continue', async t => {
    const { state, open } = harness(t);
    await open();
    const chunk = Buffer.alloc(12_000, 32);
    assert.equal(state.dialogue.append(chunk), true);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    state.peer.emitEvent('input_audio_buffer.speech_started', { item_id: 'user-1' });
    for (let index = 1; index < 80; index++) assert.equal(state.dialogue.append(chunk), true);
    assert.equal(state.dialogue.append(chunk), false);
    assert.equal(state.events.at(-1).type, 'input_capped');
    const uploaded = state.peer.matching('input_audio_buffer.append');
    const uploadedBytes = uploaded.reduce((total, frame) => total + Buffer.from(frame.audio, 'base64').length, 0);
    assert.equal(uploadedBytes, (20_000 + 440) * 48);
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
