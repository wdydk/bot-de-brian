'use strict';

const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { initializeVoiceBudget, openVoiceBudget } = require('../src/voice-ai/budget');
const { openProbeBudget } = require('../spike/voice-ai/realtime-budget');

const FILE = 'realtime-probe-usage.sqlite';
const USAGE = {
    input_tokens: 56,
    output_tokens: 40,
    input_token_details: { text_tokens: 36, audio_tokens: 20, cached_tokens: 12 },
    output_token_details: { text_tokens: 10, audio_tokens: 30 }
};
const ESTIMATE = 0.0008456;

function directory(t) {
    const path = mkdtempSync(join(tmpdir(), 'timmy-voice-budget-'));
    t.after(() => rmSync(path, { recursive: true, force: true }));
    return path;
}

test('requires a persistent existing ledger and never replaces one during initialization', t => {
    const path = directory(t);
    const file = join(path, FILE);
    assert.throws(() => openVoiceBudget(path), { code: 'ENOENT' });
    assert.equal(existsSync(file), false);
    initializeVoiceBudget(path);
    const ledger = openVoiceBudget(path);
    try {
        assert.deepEqual(ledger.totals().testing, { estimatedUsd: 0, heldUsd: 0, availableUsd: 1 });
        assert.deepEqual(ledger.totals().monthly, { estimatedUsd: 0, heldUsd: 0, availableUsd: 20 });
        ledger.reserve('echo');
        assert.throws(() => initializeVoiceBudget(path), { code: 'EEXIST' });
        assert.equal(ledger.totals().heldUsd, 0.1);
    } finally { ledger.close(); }
});

test('preserves a corrupt ledger instead of treating it as zero usage', t => {
    const path = directory(t);
    const file = join(path, FILE);
    writeFileSync(file, 'ledger-corrupt');
    assert.throws(() => openVoiceBudget(path));
    assert.equal(readFileSync(file, 'utf8'), 'ledger-corrupt');
});

test('stage two and the legacy spike share the $1 cumulative cap across restarts', t => {
    const path = directory(t);
    const legacy = openProbeBudget(path, { initialize: true });
    const settled = legacy.reserve('cedar');
    assert.equal(legacy.settle(settled, USAGE), ESTIMATE);
    for (let i = 0; i < 8; i++) legacy.reserve('echo');
    const ledger = openVoiceBudget(path, { now: () => new Date('2027-01-01T00:00:00Z') });
    try {
        assert.equal(ledger.totals().estimatedUsd, ESTIMATE);
        assert.equal(ledger.totals().heldUsd, 0.8);
        ledger.reserve('echo');
        assert.throws(() => ledger.reserve('echo'), { message: 'VOICE_BUDGET_LIMIT' });
        assert.throws(() => legacy.reserve('echo'), { message: 'VOICE_PROBE_BUDGET_LIMIT' });
    } finally {
        ledger.close();
        legacy.close();
    }
    const restarted = openVoiceBudget(path, { now: () => new Date('2027-02-01T00:00:00Z') });
    try {
        assert.equal(restarted.totals().estimatedUsd, ESTIMATE);
        assert.equal(restarted.totals().heldUsd, 0.9);
        assert.throws(() => restarted.reserve('echo'), { message: 'VOICE_BUDGET_LIMIT' });
    } finally { restarted.close(); }
});

test('monthly usage uses calendar months in UTC and holds unknown usage across boundaries', t => {
    const path = directory(t);
    initializeVoiceBudget(path);
    let now = new Date('2027-01-31T23:58:00Z');
    const ledger = openVoiceBudget(path, { testing: false, now: () => now });
    try {
        const billed = ledger.reserve('echo');
        assert.equal(ledger.settle(billed, USAGE), ESTIMATE);
        const unknown = ledger.reserve('echo');
        assert.equal(ledger.settle(unknown, { input_tokens: -1 }), null);
        assert.equal(ledger.totals().month, '2027-01');
        assert.equal(ledger.totals().estimatedUsd, ESTIMATE);
        assert.equal(ledger.totals().heldUsd, 0.1);
        now = new Date('2027-02-01T00:02:00Z');
        assert.deepEqual(ledger.totals().monthly, { estimatedUsd: 0, heldUsd: 0.1, availableUsd: 19.9 });
        assert.equal(ledger.settle(unknown, USAGE), ESTIMATE);
        assert.equal(ledger.settle(unknown, null), ESTIMATE);
        assert.equal(ledger.totals().heldUsd, 0);
        assert.equal(ledger.totals().availableUsd, 20);
        assert.equal(ledger.settle('unknown-id', USAGE), null);
    } finally { ledger.close(); }
});

test('an overlapping legacy probe cannot exceed the common $20 monthly gate', t => {
    const path = directory(t);
    const older = openProbeBudget(path, { initialize: true });
    const first = openVoiceBudget(path, { testing: false });
    const second = openVoiceBudget(path, { testing: false });
    try {
        for (let i = 0; i < 199; i++) (i % 2 ? first : second).reserve('echo');
        older.reserve('cedar');
        assert.throws(() => older.reserve('echo'), { message: 'VOICE_BUDGET_LIMIT' });
        assert.throws(() => first.reserve('echo'), { message: 'VOICE_BUDGET_LIMIT' });
        assert.equal(second.totals().heldUsd, 20);
        assert.equal(second.totals().availableUsd, 0);
    } finally {
        first.close();
        second.close();
        older.close();
    }
});

test('the ledger stores only approved accounting metadata and an overrun stops future requests', t => {
    const path = directory(t);
    initializeVoiceBudget(path);
    const ledger = openVoiceBudget(path);
    try {
        const id = ledger.reserve('echo');
        assert.equal(ledger.settle(id, {
            input_tokens: 0, output_tokens: 10_000, prompt: 'private-transcript-from-test', audio: 'raw-audio-from-test'
        }), 0.2);
        assert.equal(ledger.totals().availableUsd, 0);
        assert.throws(() => ledger.reserve('echo'), { message: 'VOICE_BUDGET_LIMIT' });
        for (const file of readdirSync(path)) {
            const data = readFileSync(join(path, file));
            assert.equal(data.includes('private-transcript-from-test'), false);
            assert.equal(data.includes('raw-audio-from-test'), false);
        }
    } finally { ledger.close(); }
});
