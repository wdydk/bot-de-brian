'use strict';

const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { RESERVATION_USD, budgetBlock, initializeVoiceBudget, initializeVoiceBudgetOnce, openVoiceBudget } = require('../src/voice-ai/budget');
const { openProbeBudget } = require('./fixtures/voice-ai-legacy-budget');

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

test('budget diagnosis accepts the exact reserve and distinguishes missing data from a low balance', () => {
    for (const invalid of [undefined, null, {}, { availableUsd: NaN }, { availableUsd: Infinity },
        { availableUsd: -0.01 }, { availableUsd: '0.10' }, { availableUsd: null }]) {
        assert.equal(budgetBlock(invalid), 'VOICE_LEDGER_UNAVAILABLE');
    }
    assert.equal(budgetBlock({ availableUsd: RESERVATION_USD }), null);
    assert.equal(budgetBlock({ availableUsd: 0.099999999 }), 'VOICE_DIALOGUE_BUDGET_LIMIT');
    assert.equal(budgetBlock({ availableUsd: 0, testing: null, guild: { availableUsd: null } }), 'VOICE_DIALOGUE_BUDGET_LIMIT');
});

test('simultaneous limits report trial, then monthly, then guild', () => {
    const low = Object.freeze({ availableUsd: 0.08 });
    const totals = Object.freeze({ ...low, testing: low, monthly: low, guild: low });
    assert.equal(budgetBlock(totals), 'VOICE_BUDGET_TRIAL');
    assert.equal(budgetBlock({ ...totals, testing: null }), 'VOICE_BUDGET_MONTHLY');
    assert.equal(budgetBlock({ ...totals, testing: null, monthly: { availableUsd: 20 } }), 'VOICE_BUDGET_GUILD');
});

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

test('explicit bootstrap runs once and refuses to refill a missing ledger after use', t => {
    const path = directory(t);
    assert.throws(() => initializeVoiceBudgetOnce(join(path, 'missing')), { code: 'ENOENT' });
    assert.equal(initializeVoiceBudgetOnce(path), true);
    const ledger = openVoiceBudget(path);
    ledger.reserve('echo');
    ledger.close();
    assert.equal(initializeVoiceBudgetOnce(path), false);
    const reopened = openVoiceBudget(path);
    try { assert.equal(reopened.totals().heldUsd, 0.1); }
    finally { reopened.close(); }
    const file = join(path, FILE);
    rmSync(file);
    assert.throws(() => initializeVoiceBudgetOnce(path), { code: 'VOICE_LEDGER_INITIALIZATION_BLOCKED' });
    assert.equal(existsSync(file), false);
});

test('bootstrap marks a pre-existing ledger without modifying it or resetting partial initialization', t => {
    const path = directory(t);
    const file = join(path, FILE);
    writeFileSync(file, 'corrupt-or-partially-written');
    assert.equal(initializeVoiceBudgetOnce(path), false);
    assert.throws(() => openVoiceBudget(path));
    assert.equal(readFileSync(file, 'utf8'), 'corrupt-or-partially-written');
    rmSync(file);
    assert.throws(() => initializeVoiceBudgetOnce(path), { code: 'VOICE_LEDGER_INITIALIZATION_BLOCKED' });
    assert.equal(existsSync(file), false);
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
        assert.equal(budgetBlock(ledger.totals()), null);
        ledger.reserve('echo');
        assert.equal(budgetBlock(ledger.totals()), 'VOICE_BUDGET_TRIAL');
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
        assert.equal(budgetBlock(restarted.totals()), 'VOICE_BUDGET_TRIAL');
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
        assert.equal(budgetBlock(second.totals()), null);
        older.reserve('cedar');
        assert.equal(budgetBlock(second.totals()), 'VOICE_BUDGET_MONTHLY');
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

const GUILD_A = '100000000000000001';
const GUILD_B = '100000000000000002';
const USER_A = '200000000000000001';
const USER_B = '200000000000000002';

test('scope labels live usage and preserves unattributed legacy holds without transferring them to a participant', t => {
    const path = directory(t);
    const legacy = openProbeBudget(path, { initialize: true });
    legacy.reserve('cedar');
    legacy.settle(legacy.reserve('echo'), USAGE);
    legacy.close();
    const ledger = openVoiceBudget(path);
    try {
        const a = ledger.forParticipant(GUILD_A, USER_A);
        const b = ledger.forParticipant(GUILD_A, USER_B);
        const c = ledger.forParticipant(GUILD_B, USER_A);
        const aId = a.reserve('echo');
        b.reserve('echo');
        c.reserve('echo');
        assert.equal(b.settle(aId, USAGE), null);
        assert.equal(c.settle(aId, USAGE), null);
        assert.equal(a.settle(aId, USAGE), ESTIMATE);
        assert.deepEqual(ledger.totals().unattributed, { estimatedUsd: ESTIMATE, heldUsd: 0.1 });
        assert.deepEqual(a.totals().user, { estimatedUsd: ESTIMATE, heldUsd: 0 });
        assert.deepEqual(ledger.guildUsage(GUILD_A).users, [
            { userId: USER_B, estimatedUsd: 0, heldUsd: 0.1 },
            { userId: USER_A, estimatedUsd: ESTIMATE, heldUsd: 0 }
        ]);
        assert.deepEqual(ledger.guildUsage(GUILD_B).users, [
            { userId: USER_A, estimatedUsd: 0, heldUsd: 0.1 }
        ]);
        assert.equal(ledger.totals().testing.availableUsd, 0.6983088);
    } finally { ledger.close(); }
});

test('per-guild cap serializes reservations and a policy reduction takes effect for existing participants', t => {
    const path = directory(t);
    initializeVoiceBudget(path);
    const limits = new Map([[GUILD_A, 0.2], [GUILD_B, 1]]);
    const options = { testing: false, getGuildLimitUsd: guildId => limits.get(guildId) };
    const first = openVoiceBudget(path, options);
    const second = openVoiceBudget(path, options);
    try {
        const a = first.forParticipant(GUILD_A, USER_A);
        const b = second.forParticipant(GUILD_A, USER_B);
        const other = second.forParticipant(GUILD_B, USER_A);
        const one = a.reserve('echo');
        const two = b.reserve('echo');
        assert.throws(() => a.reserve('echo'), /VOICE_BUDGET_LIMIT/);
        assert.equal(first.totals({ guildId: GUILD_A }).availableUsd, 0);
        other.reserve('echo');
        limits.set(GUILD_A, 0.05);
        assert.equal(a.settle(one, USAGE), ESTIMATE);
        assert.equal(b.settle(two, USAGE), ESTIMATE);
        assert.throws(() => b.reserve('echo'), /VOICE_BUDGET_LIMIT/);
        assert.equal(first.guildUsage(GUILD_A).monthlyLimitUsd, 0.05);
        assert.equal(first.guildUsage(GUILD_B).heldUsd, 0.1);
        assert.equal(first.totals().monthly.heldUsd, 0.1);
    } finally {
        first.close();
        second.close();
    }
});

test('guild cap and report keep unknown reservations across UTC periods and restarts', t => {
    const path = directory(t);
    initializeVoiceBudget(path);
    let instant = new Date('2027-01-31T23:59:00Z');
    const options = { testing: false, now: () => instant, getGuildLimitUsd: () => 0.1 };
    const first = openVoiceBudget(path, options);
    let pending;
    try { pending = first.forParticipant(GUILD_A, USER_A).reserve('echo'); }
    finally { first.close(); }
    instant = new Date('2027-02-01T00:01:00Z');
    const restarted = openVoiceBudget(path, options);
    try {
        const a = restarted.forParticipant(GUILD_A, USER_A);
        assert.equal(a.totals().month, '2027-02');
        assert.equal(a.totals().guild.availableUsd, 0);
        assert.equal(budgetBlock(a.totals()), 'VOICE_BUDGET_GUILD');
        assert.deepEqual(restarted.guildUsage(GUILD_A).users, [{ userId: USER_A, estimatedUsd: 0, heldUsd: 0.1 }]);
        assert.throws(() => a.reserve('echo'), /VOICE_BUDGET_LIMIT/);
        assert.equal(a.settle(pending, null), null);
        assert.equal(a.totals().guild.heldUsd, 0.1);
        assert.equal(a.settle(pending, USAGE), ESTIMATE);
        assert.equal(a.totals().guild.availableUsd, 0.1);
        assert.equal(budgetBlock(a.totals()), null);
        assert.deepEqual(restarted.guildUsage(GUILD_A).users, []);
    } finally { restarted.close(); }
});

test('invalid attribution and invalid guild budget fail without holding funds', t => {
    const path = directory(t);
    initializeVoiceBudget(path);
    const ledger = openVoiceBudget(path, { getGuildLimitUsd: () => 21 });
    try {
        assert.throws(() => ledger.reserve('echo', { guildId: 'voice data', userId: USER_A }), /VOICE_BUDGET_INVALID_SCOPE/);
        assert.throws(() => ledger.reserve('echo', { guildId: GUILD_A }), /VOICE_BUDGET_INVALID_SCOPE/);
        assert.throws(() => ledger.forParticipant(GUILD_A, USER_A).reserve('echo'), /VOICE_BUDGET_INVALID_GUILD_LIMIT/);
        assert.equal(ledger.totals().heldUsd, 0);
    } finally { ledger.close(); }
});
