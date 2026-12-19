'use strict';

const { closeSync, fsyncSync, lstatSync, openSync, realpathSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { dirname, join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const MODEL = 'gpt-realtime-2.1-mini';
const VOICES = Object.freeze(['echo', 'cedar']);
const NANO_USD = 1_000_000_000;
const MONTHLY_LIMIT = 20 * NANO_USD;
const TEST_LIMIT = NANO_USD;
const RESERVATION = NANO_USD / 10;
const RESERVATION_USD = RESERVATION / NANO_USD;
const TEST_ATTEMPTS = 'attempts';
const MONTHLY_ATTEMPTS = 'voice_monthly_attempts';
const ALL_ATTEMPTS = 'voice_all_attempts';
const ATTEMPT_SCOPE = 'voice_attempt_scope';
const SCOPED_ATTEMPTS = 'voice_scoped_attempts';
const LEDGER_NAME = 'realtime-probe-usage.sqlite';
const SNOWFLAKE = /^\d{17,20}$/;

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
const PERIOD_ESTIMATE = `COALESCE(SUM(CASE WHEN substr(started_at, 1, 7) = ? THEN cost_nano ELSE 0 END), 0) AS estimated`;
const MONTHLY_SUM = `SELECT ${PERIOD_ESTIMATE}, ${COUNTS} FROM ${ALL_ATTEMPTS}`;

function pathFor(directory) {
    return join(realpathSync(directory), LEDGER_NAME);
}

function transaction(db, run, readOnly = false) {
    db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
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

function installAttributionSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS ${ATTEMPT_SCOPE} (
            trial INTEGER NOT NULL CHECK(trial IN (0, 1)), id TEXT NOT NULL,
            guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
            PRIMARY KEY (trial, id)
        ) STRICT;
        CREATE INDEX IF NOT EXISTS voice_attempt_scope_guild_user ON ${ATTEMPT_SCOPE} (guild_id, user_id);
        CREATE VIEW IF NOT EXISTS ${SCOPED_ATTEMPTS} AS
            SELECT scope.guild_id, scope.user_id, attempt.started_at, attempt.reserve_nano, attempt.cost_nano
            FROM ${ATTEMPT_SCOPE} AS scope JOIN ${TEST_ATTEMPTS} AS attempt ON scope.trial = 1 AND scope.id = attempt.id
            UNION ALL
            SELECT scope.guild_id, scope.user_id, attempt.started_at, attempt.reserve_nano, attempt.cost_nano
            FROM ${ATTEMPT_SCOPE} AS scope JOIN ${MONTHLY_ATTEMPTS} AS attempt ON scope.trial = 0 AND scope.id = attempt.id;
    `);
}

function initializeVoiceBudget(directory) {
    const file = pathFor(directory);
    closeSync(openSync(file, 'wx', 0o600));
    const db = new DatabaseSync(file, { timeout: 2500 });
    try {
        transaction(db, () => {
            db.exec(`CREATE TABLE ${TEST_ATTEMPTS} ${ATTEMPT_COLUMNS};`);
            installMonthlySchema(db);
            installAttributionSchema(db);
        });
    } finally { db.close(); }
}

function syncDirectory(directory) {
    const fd = openSync(directory, 'r');
    try { fsyncSync(fd); }
    finally { closeSync(fd); }
}

function initializeVoiceBudgetOnce(directory) {
    const file = pathFor(directory);
    const resolved = dirname(file);
    let marker;
    try { marker = openSync(file + '.initialized', 'wx', 0o600); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (marker !== undefined) {
        try { fsyncSync(marker); }
        finally { closeSync(marker); }
    }
    // The marker must survive an interrupted first write. Later boots can
    // open a surviving ledger, but a missing ledger never resets usage.
    syncDirectory(resolved);
    try { lstatSync(file); return false; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (marker === undefined) {
        const code = 'VOICE_LEDGER_INITIALIZATION_BLOCKED';
        throw Object.assign(new Error(code), { code });
    }
    initializeVoiceBudget(resolved);
    syncDirectory(resolved);
    return true;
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

function amounts(row) {
    return { estimatedUsd: row.estimated / NANO_USD, heldUsd: row.held / NANO_USD };
}

function currency(row, limit) {
    const available = row.overrun ? 0 : Math.max(0, limit - row.estimated - row.held);
    return { ...amounts(row), availableUsd: available / NANO_USD };
}

// The snapshot already includes outstanding reservations. Report global limits
// first so a server setting isn't blamed for a block it cannot resolve.
function budgetBlock(totals) {
    if (!Number.isFinite(totals?.availableUsd) || totals.availableUsd < 0) return 'VOICE_LEDGER_UNAVAILABLE';
    if (totals.availableUsd >= RESERVATION_USD) return null;
    const insufficient = balance => Number.isFinite(balance) && balance >= 0 && balance < RESERVATION_USD;
    if (insufficient(totals.testing?.availableUsd)) return 'VOICE_BUDGET_TRIAL';
    if (insufficient(totals.monthly?.availableUsd)) return 'VOICE_BUDGET_MONTHLY';
    if (insufficient(totals.guild?.availableUsd)) return 'VOICE_BUDGET_GUILD';
    return 'VOICE_DIALOGUE_BUDGET_LIMIT';
}

function validateScope(scope, requireUser = false) {
    if (scope === undefined && !requireUser) return;
    const { guildId, userId } = scope ?? {};
    if (typeof guildId !== 'string' || !SNOWFLAKE.test(guildId) ||
        ((requireUser || userId !== undefined) && (typeof userId !== 'string' || !SNOWFLAKE.test(userId)))) {
        throw new Error('VOICE_BUDGET_INVALID_SCOPE');
    }
    return { guildId, userId };
}

function openVoiceBudget(directory, { testing = true, now = () => new Date(),
    getGuildLimitUsd = () => MONTHLY_LIMIT / NANO_USD } = {}) {
    if (typeof testing !== 'boolean' || typeof now !== 'function' || typeof getGuildLimitUsd !== 'function') {
        throw new Error('VOICE_BUDGET_INVALID_CONFIG');
    }
    const file = pathFor(directory);
    if (!lstatSync(file).isFile()) throw new Error('VOICE_BUDGET_INVALID_LEDGER');
    const db = new DatabaseSync(file, { timeout: 2500 });
    try {
        const table = testing ? TEST_ATTEMPTS : MONTHLY_ATTEMPTS;
        // Prepare before adding the monthly schema. A missing or damaged trial
        // ledger must block spending rather than being recreated with $0 used.
        const trialSum = db.prepare(OVERALL_SUM);
        db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
        transaction(db, () => {
            installMonthlySchema(db);
            installAttributionSchema(db);
        });
        const monthSum = db.prepare(MONTHLY_SUM);
        const scopedSum = db.prepare(`SELECT ${PERIOD_ESTIMATE}, ${COUNTS} FROM ${SCOPED_ATTEMPTS}`);
        const guildSum = db.prepare(`SELECT ${PERIOD_ESTIMATE}, ${COUNTS} FROM ${SCOPED_ATTEMPTS} WHERE guild_id = ?`);
        const userSum = db.prepare(`SELECT ${PERIOD_ESTIMATE}, ${COUNTS} FROM ${SCOPED_ATTEMPTS} WHERE guild_id = ? AND user_id = ?`);
        const usersByGuild = db.prepare(`SELECT user_id, ${PERIOD_ESTIMATE}, ${COUNTS} FROM ${SCOPED_ATTEMPTS}
            WHERE guild_id = ? AND (cost_nano IS NULL OR substr(started_at, 1, 7) = ?)
            GROUP BY user_id ORDER BY estimated + held DESC, user_id`);
        const insert = db.prepare(`INSERT INTO ${table} (id, started_at, model, voice, reserve_nano) VALUES (?, ?, ?, ?, ?)`);
        const attribute = db.prepare(`INSERT INTO ${ATTEMPT_SCOPE} (trial, id, guild_id, user_id) VALUES (?, ?, ?, ?)`);
        const settlements = [MONTHLY_ATTEMPTS, TEST_ATTEMPTS].map((name, trial) => ({
            find: db.prepare(`SELECT attempt.cost_nano, scope.guild_id, scope.user_id FROM ${name} AS attempt
                LEFT JOIN ${ATTEMPT_SCOPE} AS scope ON scope.trial = ${trial} AND scope.id = attempt.id WHERE attempt.id = ?`),
            update: db.prepare(`UPDATE ${name} SET cost_nano = ?, input_tokens = ?, output_tokens = ?
                WHERE id = ? AND cost_nano IS NULL`)
        }));
        const guildBudget = (guildId, month) => {
            const usd = getGuildLimitUsd(guildId);
            if (!Number.isFinite(usd) || usd < 0 || usd > MONTHLY_LIMIT / NANO_USD) throw new Error('VOICE_BUDGET_INVALID_GUILD_LIMIT');
            const ceiling = Math.floor(usd * NANO_USD);
            return { monthlyLimitUsd: ceiling / NANO_USD, ...currency(guildSum.get(month, guildId), ceiling) };
        };
        const snapshot = (instant, scope) => {
            const month = instant.slice(0, 7);
            const total = monthSum.get(month);
            const attributed = scopedSum.get(month);
            const monthly = currency(total, MONTHLY_LIMIT);
            const trial = testing ? currency(trialSum.get(), TEST_LIMIT) : null;
            const active = trial || monthly;
            const guild = scope && guildBudget(scope.guildId, month);
            const user = scope?.userId && amounts(userSum.get(month, scope.guildId, scope.userId));
            return {
                ...active, availableUsd: Math.min(active.availableUsd, monthly.availableUsd, guild?.availableUsd ?? Infinity),
                monthlyLimitUsd: MONTHLY_LIMIT / NANO_USD, testLimitUsd: testing ? TEST_LIMIT / NANO_USD : null,
                month, monthly, testing: trial,
                unattributed: amounts({ estimated: total.estimated - attributed.estimated, held: total.held - attributed.held }),
                ...(guild ? { guild } : {}), ...(user ? { user } : {})
            };
        };
        const stamp = () => new Date(now()).toISOString();
        const ledger = {
            reserve(voice, attribution) {
                if (!VOICES.includes(voice)) throw new Error('VOICE_BUDGET_INVALID_VOICE');
                const scope = validateScope(attribution, attribution !== undefined);
                return transaction(db, () => {
                    const instant = stamp();
                    if (snapshot(instant, scope).availableUsd < RESERVATION / NANO_USD) throw new Error('VOICE_BUDGET_LIMIT');
                    const id = randomUUID();
                    insert.run(id, instant, MODEL, voice, RESERVATION);
                    if (scope) attribute.run(Number(testing), id, scope.guildId, scope.userId);
                    return id;
                });
            },
            settle(id, usage, attribution) {
                if (typeof id !== 'string' || !id) return null;
                const scope = validateScope(attribution, attribution !== undefined);
                const estimate = charge(usage);
                return transaction(db, () => {
                    for (const { find, update } of settlements) {
                        const row = find.get(id);
                        if (!row) continue;
                        if (scope && (row.guild_id !== scope.guildId || row.user_id !== scope.userId)) continue;
                        if (row.cost_nano !== null) return row.cost_nano / NANO_USD;
                        if (estimate === null) return null;
                        update.run(estimate, usage.input_tokens, usage.output_tokens, id);
                        return estimate / NANO_USD;
                    }
                    return null;
                });
            },
            totals: scope => transaction(db, () => snapshot(stamp(), validateScope(scope)), true),
            guildUsage(guildId) {
                validateScope({ guildId });
                const month = stamp().slice(0, 7);
                return transaction(db, () => ({ month, ...guildBudget(guildId, month), users: usersByGuild.all(month, guildId, month)
                    .map(row => ({ userId: row.user_id, ...amounts(row) })) }), true);
            },
            forParticipant(guildId, userId) {
                const scope = validateScope({ guildId, userId }, true);
                return {
                    reserve: voice => ledger.reserve(voice, scope),
                    settle: (id, usage) => ledger.settle(id, usage, scope),
                    totals: () => ledger.totals(scope)
                };
            },
            close: () => db.close()
        };
        return ledger;
    } catch (error) {
        db.close();
        throw error;
    }
}

module.exports = { MODEL, VOICES, RESERVATION_USD, budgetBlock, initializeVoiceBudget, initializeVoiceBudgetOnce, openVoiceBudget };
