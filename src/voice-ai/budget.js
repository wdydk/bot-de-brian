'use strict';

const { closeSync, lstatSync, openSync, realpathSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const MODEL = 'gpt-realtime-2.1-mini';
const VOICES = Object.freeze(['echo', 'cedar']);
const NANO_USD = 1_000_000_000;
const MONTHLY_LIMIT = 20 * NANO_USD;
const TEST_LIMIT = NANO_USD;
const RESERVATION = NANO_USD / 10;
const TEST_ATTEMPTS = 'attempts';
const MONTHLY_ATTEMPTS = 'voice_monthly_attempts';
const ALL_ATTEMPTS = 'voice_all_attempts';
const LEDGER_NAME = 'realtime-probe-usage.sqlite';

// Identical to the original spike table, so both runtimes spend from the same
// cumulative trial cap without importing, rewriting, or resetting its rows.
const ATTEMPT_COLUMNS = `(
    id TEXT PRIMARY KEY, started_at TEXT NOT NULL, model TEXT NOT NULL,
    voice TEXT NOT NULL, reserve_nano INTEGER NOT NULL,
    cost_nano INTEGER, input_tokens INTEGER, output_tokens INTEGER
) STRICT`;

const COUNTS = `COALESCE(SUM(CASE WHEN cost_nano IS NULL THEN reserve_nano ELSE 0 END), 0) AS held,
    COALESCE(MAX(cost_nano > reserve_nano), 0) AS overrun`;
const OVERALL_SUM = `SELECT COALESCE(SUM(cost_nano), 0) AS estimated, ${COUNTS} FROM ${TEST_ATTEMPTS}`;
const MONTHLY_SUM = `SELECT COALESCE(SUM(CASE WHEN substr(started_at, 1, 7) = ? THEN cost_nano ELSE 0 END), 0)
    AS estimated, ${COUNTS} FROM ${ALL_ATTEMPTS}`;

function pathFor(directory) {
    return join(realpathSync(directory), LEDGER_NAME);
}

function transaction(db, run) {
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = run();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function installMonthlySchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS ${MONTHLY_ATTEMPTS} ${ATTEMPT_COLUMNS};
        CREATE VIEW IF NOT EXISTS ${ALL_ATTEMPTS} AS
            SELECT id, started_at, reserve_nano, cost_nano FROM ${TEST_ATTEMPTS} UNION ALL
            SELECT id, started_at, reserve_nano, cost_nano FROM ${MONTHLY_ATTEMPTS};
        CREATE TRIGGER IF NOT EXISTS voice_trial_cap_before_insert BEFORE INSERT ON ${TEST_ATTEMPTS}
        WHEN (
            SELECT COALESCE(SUM(COALESCE(cost_nano, reserve_nano)), 0)
                + NEW.reserve_nano > ${TEST_LIMIT} OR COALESCE(MAX(cost_nano > reserve_nano), 0)
            FROM ${TEST_ATTEMPTS}
        ) BEGIN SELECT RAISE(ABORT, 'VOICE_PROBE_BUDGET_LIMIT'); END;
    `);
    // The old probe still writes to attempts directly. Check the common month
    // in SQLite so an overlapping probe cannot bypass the monthly cap.
    for (const table of [TEST_ATTEMPTS, MONTHLY_ATTEMPTS]) {
        db.exec(`
            CREATE TRIGGER IF NOT EXISTS voice_monthly_cap_${table} BEFORE INSERT ON ${table}
            WHEN (
                SELECT COALESCE(SUM(CASE
                    WHEN cost_nano IS NULL THEN reserve_nano
                    WHEN substr(started_at, 1, 7) = substr(NEW.started_at, 1, 7) THEN cost_nano
                    ELSE 0 END), 0) + NEW.reserve_nano > ${MONTHLY_LIMIT}
                    OR COALESCE(MAX(cost_nano > reserve_nano), 0)
                FROM ${ALL_ATTEMPTS}
            ) BEGIN SELECT RAISE(ABORT, 'VOICE_BUDGET_LIMIT'); END;
        `);
    }
}

function initializeVoiceBudget(directory) {
    const file = pathFor(directory);
    closeSync(openSync(file, 'wx', 0o600));
    const db = new DatabaseSync(file, { timeout: 2500 });
    try {
        transaction(db, () => {
            db.exec(`CREATE TABLE ${TEST_ATTEMPTS} ${ATTEMPT_COLUMNS};`);
            installMonthlySchema(db);
        });
    } finally { db.close(); }
}

function tokenCost(total, detail, rates) {
    if (!Number.isSafeInteger(total) || total < 0) return null;
    let remaining = total;
    let amount = 0;
    for (const [name, rate] of Object.entries(rates)) {
        const tokens = detail?.[name] ?? 0;
        if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > remaining) return null;
        remaining -= tokens;
        amount += tokens * rate;
    }
    // Charge uncached rates and price unknown token categories at the highest
    // applicable rate. Currency uses integer nanodollars.
    const estimate = amount + remaining * Math.max(...Object.values(rates));
    return Number.isSafeInteger(estimate) ? estimate : null;
}

function charge(usage) {
    const input = tokenCost(usage?.input_tokens, usage?.input_token_details,
        { text_tokens: 600, audio_tokens: 10_000, image_tokens: 800 });
    const output = tokenCost(usage?.output_tokens, usage?.output_token_details,
        { text_tokens: 2_400, audio_tokens: 20_000 });
    if (input === null || output === null || !Number.isSafeInteger(input + output)) return null;
    return input + output;
}

function currency(row, limit) {
    const available = row.overrun ? 0 : Math.max(0, limit - row.estimated - row.held);
    return { estimatedUsd: row.estimated / NANO_USD, heldUsd: row.held / NANO_USD, availableUsd: available / NANO_USD };
}

function openVoiceBudget(directory, { testing = true, now = () => new Date() } = {}) {
    if (typeof testing !== 'boolean' || typeof now !== 'function') throw new Error('VOICE_BUDGET_INVALID_CONFIG');
    const file = pathFor(directory);
    if (!lstatSync(file).isFile()) throw new Error('VOICE_BUDGET_INVALID_LEDGER');
    const db = new DatabaseSync(file, { timeout: 2500 });
    try {
        const table = testing ? TEST_ATTEMPTS : MONTHLY_ATTEMPTS;
        // Prepare before adding the monthly schema. A missing or damaged trial
        // ledger must block spending rather than being recreated with $0 used.
        const trialSum = db.prepare(OVERALL_SUM);
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
        transaction(db, () => installMonthlySchema(db));
        const monthSum = db.prepare(MONTHLY_SUM);
        const insert = db.prepare(`INSERT INTO ${table} (id, started_at, model, voice, reserve_nano) VALUES (?, ?, ?, ?, ?)`);
        const settlements = [TEST_ATTEMPTS, MONTHLY_ATTEMPTS].map(name => ({
            find: db.prepare(`SELECT cost_nano FROM ${name} WHERE id = ?`),
            update: db.prepare(`UPDATE ${name} SET cost_nano = ?, input_tokens = ?, output_tokens = ?
                WHERE id = ? AND cost_nano IS NULL`)
        }));
        const snapshot = instant => {
            const month = instant.slice(0, 7);
            const monthly = currency(monthSum.get(month), MONTHLY_LIMIT);
            const trial = testing ? currency(trialSum.get(), TEST_LIMIT) : null;
            const active = trial || monthly;
            return {
                ...active, availableUsd: Math.min(active.availableUsd, monthly.availableUsd),
                monthlyLimitUsd: MONTHLY_LIMIT / NANO_USD, testLimitUsd: testing ? TEST_LIMIT / NANO_USD : null,
                month, monthly, testing: trial
            };
        };
        const stamp = () => new Date(now()).toISOString();
        return {
            reserve(voice) {
                if (!VOICES.includes(voice)) throw new Error('VOICE_BUDGET_INVALID_VOICE');
                return transaction(db, () => {
                    const instant = stamp();
                    if (snapshot(instant).availableUsd < RESERVATION / NANO_USD) throw new Error('VOICE_BUDGET_LIMIT');
                    const id = randomUUID();
                    insert.run(id, instant, MODEL, voice, RESERVATION);
                    return id;
                });
            },
            settle(id, usage) {
                if (typeof id !== 'string' || !id) return null;
                const estimate = charge(usage);
                return transaction(db, () => {
                    for (const { find, update } of settlements) {
                        const row = find.get(id);
                        if (!row) continue;
                        if (row.cost_nano !== null) return row.cost_nano / NANO_USD;
                        if (estimate === null) return null;
                        update.run(estimate, usage.input_tokens, usage.output_tokens, id);
                        return estimate / NANO_USD;
                    }
                    return null;
                });
            },
            totals: () => snapshot(stamp()),
            close: () => db.close()
        };
    } catch (error) {
        db.close();
        throw error;
    }
}

module.exports = { MODEL, VOICES, RESERVATION_USD: RESERVATION / NANO_USD, initializeVoiceBudget, openVoiceBudget };
