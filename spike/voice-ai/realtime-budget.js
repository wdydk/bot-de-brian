'use strict';

const { openSync, closeSync, realpathSync, statSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const MODEL = 'gpt-realtime-2.1-mini';
const VOICES = Object.freeze(['cedar', 'echo']);
const USD_NANO = 1_000_000_000;
const LIMIT = USD_NANO;
// One text-only turn. 128k uncached text input tokens at $0.60/M plus
// 320 output tokens at the highest $20/M rate total at most $0.084.
const RESERVATION = USD_NANO / 10;

function charge(usage) {
    const input = usage?.input_tokens;
    const output = usage?.output_tokens;
    if (![input, output].every(value => Number.isSafeInteger(value) && value >= 0)) return null;

    const inputRates = { text_tokens: 600, audio_tokens: 10_000, image_tokens: 800 };
    const outputRates = { text_tokens: 2_400, audio_tokens: 20_000 };
    function cost(total, details, rates) {
        let remaining = total;
        let amount = 0;
        for (const [field, rate] of Object.entries(rates)) {
            const tokens = details?.[field] ?? 0;
            if (!Number.isSafeInteger(tokens) || tokens < 0 || tokens > remaining) return null;
            remaining -= tokens;
            amount += tokens * rate;
        }
        // Treat all cache hits as uncached and any unclassified usage at the highest rate.
        const estimate = amount + remaining * Math.max(...Object.values(rates));
        return Number.isSafeInteger(estimate) ? estimate : null;
    }
    const inputCost = cost(input, usage.input_token_details, inputRates);
    const outputCost = cost(output, usage.output_token_details, outputRates);
    return inputCost === null || outputCost === null ? null : inputCost + outputCost;
}

function openProbeBudget(directory, { initialize = false } = {}) {
    const file = path.join(realpathSync(directory), 'realtime-probe-usage.sqlite');
    if (initialize) closeSync(openSync(file, 'wx', 0o600));
    if (!statSync(file).isFile()) throw new Error('VOICE_PROBE_INVALID_LEDGER');
    const db = new DatabaseSync(file, { readOnly: false, timeout: 2500 });
    try {
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
        if (initialize) {
            db.exec(`CREATE TABLE attempts (
                id TEXT PRIMARY KEY, started_at TEXT NOT NULL, model TEXT NOT NULL,
                voice TEXT NOT NULL, reserve_nano INTEGER NOT NULL,
                cost_nano INTEGER, input_tokens INTEGER, output_tokens INTEGER
            ) STRICT`);
        }
        const sum = db.prepare(`SELECT
            COALESCE(SUM(cost_nano), 0) AS estimated_nano,
            COALESCE(SUM(CASE WHEN cost_nano IS NULL THEN reserve_nano END), 0) AS held_nano,
            COALESCE(MAX(cost_nano > reserve_nano), 0) AS overrun
            FROM attempts`);
        const insert = db.prepare('INSERT INTO attempts (id, started_at, model, voice, reserve_nano) VALUES (?, ?, ?, ?, ?)');
        const update = db.prepare(`UPDATE attempts SET cost_nano = ?, input_tokens = ?, output_tokens = ?
            WHERE id = ? AND cost_nano IS NULL`);
        function totals() {
            return sum.get();
        }
        return {
            reserve(voice) {
                if (!VOICES.includes(voice)) throw new Error('VOICE_PROBE_INVALID_VOICE');
                db.exec('BEGIN IMMEDIATE');
                try {
                    const { estimated_nano, held_nano, overrun } = totals();
                    if (overrun || estimated_nano + held_nano + RESERVATION > LIMIT) throw new Error('VOICE_PROBE_BUDGET_LIMIT');
                    const id = randomUUID();
                    insert.run(id, new Date().toISOString(), MODEL, voice, RESERVATION);
                    db.exec('COMMIT');
                    return id;
                } catch (error) {
                    db.exec('ROLLBACK');
                    throw error;
                }
            },
            settle(id, usage) {
                const costNano = charge(usage);
                if (costNano === null) return null;
                update.run(costNano, usage.input_tokens, usage.output_tokens, id);
                return costNano / USD_NANO;
            },
            totals() {
                const { estimated_nano, held_nano, overrun } = totals();
                return {
                    estimatedUsd: estimated_nano / USD_NANO,
                    heldUsd: held_nano / USD_NANO,
                    availableUsd: overrun ? 0 : Math.max(0, LIMIT - estimated_nano - held_nano) / USD_NANO,
                };
            },
            close() { db.close(); },
        };
    } catch (error) {
        db.close();
        throw error;
    }
}

module.exports = { MODEL, VOICES, RESERVATION_USD: RESERVATION / USD_NANO, openProbeBudget };
