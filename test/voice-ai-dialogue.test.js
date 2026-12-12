'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { MODEL, openProbeBudget } = require('./fixtures/voice-ai-legacy-budget');
const { openLegacyDialogue: openDialogue } = require('../src/voice-ai/dialogue');

const KEY = 'private-fake-key-1234';
const PCM = Buffer.alloc(4_800, 'private-fake-pcm-1234');
const TRANSCRIPT = 'private-fake-transcript-1234';
const USAGE = { input_tokens: 40, output_tokens: 25,
    input_token_details: { audio_tokens: 30, text_tokens: 10 },
    output_token_details: { audio_tokens: 25 } };

class Peer extends EventEmitter {
    sent = [];
    done = false;
    bufferedAmount = 0;

    constructor({ update = session => session, inspect = () => {} } = {}) {
        super();
        this.update = update;
        this.inspect = inspect;
        queueMicrotask(() => this.event('session.created', { session: { model: MODEL } }));
    }

    send(raw, callback) {
        const event = JSON.parse(raw);
        this.sent.push(event);
        this.inspect(event);
        callback();
        if (event.type === 'session.update') this.event('session.updated', { session: this.update(event.session) });
    }

    event(type, payload = {}) { this.emit('message', JSON.stringify({ type, ...payload })); }
    matching(type) { return this.sent.filter(event => event.type === type); }
    terminate() { this.done = true; }
}

function setup(t, options = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-realtime-dialogue-'));
    const ledger = openProbeBudget(directory, { initialize: true });
    let peer;
    const events = [];
    const audio = [];
    const createSocket = key => {
        assert.equal(key, KEY);
        peer = new Peer(options);
        return peer;
    };
    t.after(() => {
        ledger.close();
        rmSync(directory, { force: true, recursive: true });
    });
    const open = async (extra = {}) => {
        const dialogue = await openDialogue({ voice: 'cedar', key: KEY, ledger, createSocket,
            onEvent: event => events.push(event), onAudio: frame => audio.push(frame), ...extra });
        t.after(() => dialogue.close());
        return dialogue;
    };
    return { directory, ledger, events, audio, open, get peer() { return peer; } };
}

function finishInput(peer, index) {
    const item_id = `input-${index}`;
    peer.event('input_audio_buffer.speech_stopped', { item_id });
    peer.event('input_audio_buffer.committed', { item_id });
    peer.event('conversation.item.added', { item: { id: item_id, role: 'user', content: [{ audio: PCM.toString('base64') }] } });
}

function response(peer, index) {
    peer.event('response.created', { response: { id: `response-${index}` } });
    audioDelta(peer, index);
}

function audioDelta(peer, index) {
    peer.event('response.output_audio.delta', { response_id: `response-${index}`, item_id: `audio-${index}`,
        content_index: 0, delta: PCM.toString('base64') });
}

function finishResponse(peer, index, status = 'completed', usage = USAGE) {
    peer.event('response.done', { response: { id: `response-${index}`, status, usage } });
}

test('live dialogue applies deterministic limits before the first upload or response', async t => {
    let state;
    state = setup(t, { inspect: event => {
        if (event.type === 'input_audio_buffer.append' || event.type === 'response.create') assert.equal(state.ledger.totals().heldUsd, 0.1);
    } });
    const dialogue = await state.open();
    const settings = state.peer.matching('session.update')[0].session;
    assert.equal(settings.audio.input.format.rate, 24_000);
    assert.equal(settings.audio.input.turn_detection.create_response, false);
    assert.equal(settings.audio.input.turn_detection.interrupt_response, false);
    assert.equal(settings.audio.input.transcription, undefined);
    assert.equal(settings.tracing, null);
    assert.equal(settings.truncation.token_limits.post_instructions, 5_000);
    assert.deepEqual(settings.tools, []);
    assert.equal(state.peer.matching('input_audio_buffer.append').length, 0);
    assert.equal(state.ledger.totals().heldUsd, 0);
    assert.equal(dialogue.append(PCM), true);
    state.peer.event('input_audio_buffer.speech_started', { item_id: 'input-1' });
    assert.equal(state.peer.matching('response.create').length, 0);
    finishInput(state.peer, 1);
    state.peer.event('input_audio_buffer.committed', { item_id: 'input-1' });
    assert.equal(state.peer.matching('response.create').length, 1);
    assert.equal(state.peer.matching('response.create')[0].response.max_output_tokens, 240);
    response(state.peer, 1);
    state.peer.event('response.output_audio_transcript.done', { transcript: TRANSCRIPT });
    state.peer.event('response.output_audio.done', { response_id: 'response-1', item_id: 'audio-1', content_index: 0 });
    finishResponse(state.peer, 1);
    assert.deepEqual(state.audio, [{ pcm: PCM, responseId: 'response-1', itemId: 'audio-1' }]);
    assert.equal(state.events.filter(event => event.type === 'audio-done').length, 1);
    assert.equal(state.ledger.totals().heldUsd, 0);
    assert.equal(state.ledger.totals().estimatedUsd, 0.000806);
    for (const file of readdirSync(state.directory)) {
        assert.match(file, /^realtime-probe-usage\.sqlite(?:-wal|-shm)?$/);
        const bytes = readFileSync(join(state.directory, file));
        for (const sensitive of [KEY, PCM, TRANSCRIPT, PCM.toString('base64')]) assert.ok(!bytes.includes(sensitive));
    }
    assert.ok(!JSON.stringify(state.events).includes(TRANSCRIPT));
});

test('barge-in stops playback before cancelling, truncates unheard audio and drops stale deltas', async t => {
    const order = [];
    const state = setup(t, { inspect: event => order.push(event.type) });
    const dialogue = await state.open({ onInterrupt: event => {
        assert.deepEqual(event, { responseId: 'response-1', itemId: 'audio-1' });
        order.push('stopped_local_playback');
        return 42;
    } });
    dialogue.append(PCM);
    finishInput(state.peer, 1);
    response(state.peer, 1);
    dialogue.append(PCM);
    state.peer.event('input_audio_buffer.speech_started', { item_id: 'input-2' });
    assert.deepEqual(order.slice(-3), ['stopped_local_playback', 'response.cancel', 'conversation.item.truncate']);
    assert.deepEqual(state.peer.matching('conversation.item.truncate')[0], {
        type: 'conversation.item.truncate', item_id: 'audio-1', content_index: 0, audio_end_ms: 42,
    });
    audioDelta(state.peer, 1);
    finishResponse(state.peer, 1, 'cancelled');
    finishInput(state.peer, 2);
    assert.equal(state.peer.matching('response.create').length, 1);
    state.peer.event('conversation.item.truncated', { item_id: 'audio-1', audio_end_ms: 42 });
    assert.equal(state.peer.matching('response.create').length, 2);
    state.peer.event('response.done', { response: { id: 'response-1', usage: USAGE } });
    response(state.peer, 2);
    finishResponse(state.peer, 2);
    assert.deepEqual(state.audio.map(frame => frame.responseId), ['response-1', 'response-2']);
    assert.equal(state.ledger.totals().estimatedUsd, 0.001612);
});

test('interrupts Discord playback of an already completed response without a stale cancel', async t => {
    const state = setup(t);
    const dialogue = await state.open({ onInterrupt: () => 20 });
    dialogue.append(PCM);
    finishInput(state.peer, 1);
    response(state.peer, 1);
    finishResponse(state.peer, 1);
    dialogue.append(PCM);
    state.peer.event('input_audio_buffer.speech_started', { item_id: 'input-2' });
    assert.equal(state.peer.matching('response.cancel').length, 0);
    assert.equal(state.peer.matching('conversation.item.truncate')[0].audio_end_ms, 20);
    audioDelta(state.peer, 1);
    assert.equal(state.audio.length, 1);
});

test('if speech arrives before response ID, it is cancelled as soon as the ID is assigned', async t => {
    const state = setup(t);
    const dialogue = await state.open();
    dialogue.append(PCM);
    finishInput(state.peer, 1);
    dialogue.append(PCM);
    state.peer.event('input_audio_buffer.speech_started', { item_id: 'input-2' });
    response(state.peer, 1);
    assert.equal(state.peer.matching('response.cancel')[0].response_id, 'response-1');
    assert.equal(state.audio.length, 0);
});

test('speech end pads silence once and caps long input without opening another turn', async t => {
    const state = setup(t);
    const dialogue = await state.open();
    assert.equal(dialogue.endUtterance(), false);
    assert.equal(dialogue.append(PCM), true);
    assert.equal(dialogue.endUtterance(), true);
    assert.equal(dialogue.endUtterance(), false);
    const appends = state.peer.matching('input_audio_buffer.append');
    const padding = Buffer.concat(appends.slice(1).map(frame => Buffer.from(frame.audio, 'base64')));
    assert.deepEqual(padding, Buffer.alloc(440 * 48));
    while (dialogue.append(Buffer.alloc(12_000))) {}
    assert.equal(state.events.at(-1).type, 'input_capped');
    assert.equal(state.peer.done, false);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
    finishInput(state.peer, 1);
    assert.equal(dialogue.append(PCM), false);
    assert.equal(state.peer.matching('response.create').length, 0);
    dialogue.endUtterance();
    assert.equal(state.peer.matching('response.create').length, 1);
    assert.equal(state.ledger.totals().heldUsd, 0.1);
});

test('standalone A/B holds and dialogue share the same cap', async t => {
    const state = setup(t);
    for (let i = 0; i < 9; i++) state.ledger.reserve('echo');
    const dialogue = await state.open();
    dialogue.append(PCM);
    finishInput(state.peer, 1);
    response(state.peer, 1);
    finishResponse(state.peer, 1, 'cancelled', null);
    assert.equal(state.ledger.totals().availableUsd, 0);
    const uploaded = state.peer.matching('input_audio_buffer.append').length;
    assert.equal(dialogue.append(PCM), false);
    assert.equal(state.peer.matching('input_audio_buffer.append').length, uploaded);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_BUDGET_LIMIT');
    const currentPeer = state.peer;
    await assert.rejects(state.open(), { message: 'VOICE_DIALOGUE_BUDGET_LIMIT' });
    assert.equal(state.peer, currentPeer);
});

test('ignores extra input beyond the third turn and closes after last playback drains', async t => {
    const state = setup(t);
    const dialogue = await state.open();
    for (let index = 1; index <= 3; index++) {
        assert.equal(dialogue.append(PCM), true);
        finishInput(state.peer, index);
        response(state.peer, index);
        finishResponse(state.peer, index);
        if (index < 3) dialogue.playbackComplete({ responseId: `response-${index}`, itemId: `audio-${index}` });
    }
    assert.equal(dialogue.append(PCM), false);
    assert.equal(state.peer.done, false);
    dialogue.playbackComplete({ responseId: 'response-3', itemId: 'audio-3' });
    assert.equal(state.peer.done, true);
    assert.equal(state.events.at(-1).code, 'VOICE_DIALOGUE_TURN_LIMIT');
    assert.equal(state.peer.matching('response.create').length, 3);
});

test('fails closed when server has not confirmed the context token ceiling', async t => {
    const state = setup(t, { update: session => ({ ...session, truncation: { type: 'auto' } }) });
    await assert.rejects(state.open(), { message: 'VOICE_DIALOGUE_CONFIG_MISMATCH' });
    assert.equal(state.peer.done, true);
    assert.equal(state.peer.matching('input_audio_buffer.append').length, 0);
    assert.equal(state.ledger.totals().availableUsd, 1);
});
