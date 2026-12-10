'use strict';

const { ledgerPath } = require('./live-discord');
const { VOICES, openProbeBudget } = require('./realtime-budget');
const { runRealtimeProbe } = require('./realtime');

function fault(code) {
    return Object.assign(new Error(code), { code });
}

async function runMeasuredLab(env, log = value => console.log(JSON.stringify(value))) {
    if (!env.RAILWAY_PROJECT_ID) throw fault('VOICE_LAB_SCOPE_MISMATCH');
    const directory = ledgerPath(env);
    if (typeof env.OPENAI_API_KEY !== 'string' || !env.OPENAI_API_KEY.trim()) throw fault('OPENAI_KEY_REQUIRED');
    const ledger = openProbeBudget(directory);
    try {
        for (const voice of VOICES) {
            try {
                const result = await runRealtimeProbe({ voice, key: env.OPENAI_API_KEY, ledger });
                log({ phase: 'MEASURE', ...result });
            } catch (error) {
                const code = /^VOICE_PROBE_[A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'VOICE_LAB_MEASURE_FAILED';
                log({ phase: 'MEASURE', voice, result: 'FAIL', code });
                return { phase: 'MEASURE', result: 'FAIL', voice, code };
            }
        }
        return { phase: 'MEASURE', result: 'RESPONSES_RECEIVED_NO_DISCORD_PLAYBACK' };
    } finally {
        try { log({ phase: 'BUDGET', ...ledger.totals() }); }
        finally { ledger.close(); }
    }
}

module.exports = { runMeasuredLab };
