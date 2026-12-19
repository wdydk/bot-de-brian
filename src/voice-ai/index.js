'use strict';

const path = require('node:path');
const { createVoiceOwnership } = require('./ownership');
const { initializeVoiceBudgetOnce, openVoiceBudget } = require('./budget');
const { createVoiceSessions } = require('./session');
const { createVoiceCommands, definition, registerPilotCommand } = require('./commands');
const { createVoicePolicy, requireCreator } = require('./policy');
const { checkBudget } = require('./diagnostics');

const LAB_PROJECT_ID = 'ef724dec-f708-42cd-bfb2-e130b9057705';

function readPilot(env, storeDirectory) {
    if (env.VOICE_AI_ENABLED !== 'true') return null;
    const onRailway = Boolean(env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT_ID);
    const ledgerDirectory = onRailway ? env.RAILWAY_VOLUME_MOUNT_PATH : env.VOICE_AI_LEDGER_DIR || storeDirectory;
    const wakeModel = env.VOICE_AI_WAKE_MODEL;
    return {
        ledgerDirectory: ledgerDirectory && (!onRailway || path.isAbsolute(ledgerDirectory)) ? path.resolve(ledgerDirectory) : null,
        testing: env.RAILWAY_PROJECT_ID === LAB_PROJECT_ID || env.VOICE_AI_TESTING !== 'false',
        initializeLedger: env.VOICE_AI_INITIALIZE_LEDGER === 'true',
        wakeConfig: wakeModel && path.isAbsolute(wakeModel) ? { model: wakeModel, python: env.VOICE_AI_WAKE_PYTHON } : null
    };
}

function logCode(error, fallback) {
    const code = error?.code;
    return typeof code === 'string' && /^[A-Z0-9_]{1,55}$/.test(code) ? code : fallback;
}

function voiceLog(event) {
    const safe = {};
    for (const [key, value] of Object.entries(event || {})) {
        const label = ['phase', 'type', 'code', 'source', 'status', 'voice'].includes(key);
        const measurement = ['ms', 'responseMs', 'audioEndMs', 'audioMs', 'costUsd', 'wakeDelayMs'].includes(key);
        if (label && typeof value === 'string' && /^[\w-]{1,55}$/.test(value)) safe[key] = value;
        if (key === 'reason' && ['max_output_tokens', 'content_filter', 'turn_detected', 'client_cancelled'].includes(value)) safe[key] = value;
        if (measurement && Number.isFinite(value)) safe[key] = value;
    }
    if (Object.keys(safe).length) console.info('[VOICE AI]', JSON.stringify(safe));
}

function createVoiceAi({ client, store, env = process.env, guildAllowed = () => true }) {
    const pilot = readPilot(env, store.directory);
    const policy = createVoicePolicy({ store, client, enabled: Boolean(pilot), guildAllowed });
    const key = env.OPENAI_API_KEY?.trim();
    let budget;
    if (pilot?.ledgerDirectory && key) {
        try {
            if (pilot.initializeLedger && initializeVoiceBudgetOnce(pilot.ledgerDirectory)) console.info('[VOICE AI] VOICE_LEDGER_INITIALIZED');
            budget = openVoiceBudget(pilot.ledgerDirectory, { testing: pilot.testing, getGuildLimitUsd: id => policy.getPolicy(id).limitUsd });
        }
        catch (error) { console.warn('[VOICE AI]', logCode(error, 'VOICE_LEDGER_UNAVAILABLE')); }
    } else if (pilot) console.warn('[VOICE AI]', key ? 'VOICE_PERSISTENT_DIRECTORY_REQUIRED' : 'VOICE_OPENAI_KEY_REQUIRED');
    const ownership = pilot && budget && key ? createVoiceOwnership() : null;
    const sessions = ownership ? createVoiceSessions({ client, ownership, ledger: budget, key,
        trial: pilot.testing, wakeConfig: pilot.wakeConfig, policy, log: voiceLog }) : null;
    if (sessions) {
        console.info('[VOICE AI] VOICE_READY', pilot.testing ? 'trial' : 'monthly');
        voiceLog({ phase: 'BUDGET', code: checkBudget(budget) || 'VOICE_BUDGET_READY' });
    }
    const commands = createVoiceCommands({ policy, store, sessions, budget, ownership, log: voiceLog, wakeAvailable: Boolean(pilot?.wakeConfig) });

    const offersCommand = id => Boolean(sessions) && guildAllowed(id) && policy.getPolicy(id).mode !== 'disabled';
    async function registerGuild(id, syncedGuild) {
        if (!offersCommand(id) || env.REGISTER_SLASH === 'false') return;
        await registerPilotCommand(client, id, syncedGuild);
    }

    const control = {
        enabled: Boolean(sessions), wakeAvailable: Boolean(pilot?.wakeConfig),
        getPolicy: policy.getPolicy,
        isEmergency: policy.isEmergency,
        async setPolicy(actorId, guildId, draft, verifyCurrent) {
            const saved = await policy.setPolicy(actorId, guildId, draft, verifyCurrent);
            await sessions?.onPolicyChanged(guildId);
            try { await registerGuild(guildId); }
            catch (error) { console.warn('[VOICE AI]', logCode(error, 'VOICE_COMMAND_REGISTRATION_FAILED')); }
            return saved;
        },
        async setEmergency(actorId, active) {
            requireCreator(actorId);
            try { return policy.setEmergency(actorId, active); }
            finally { await sessions?.onPolicyChanged(); }
        },
        activeSessions() { return (sessions?.list() || []).map(session => ({ ...session, participantCount: session.participants.length })); },
        usage: guildId => budget?.guildUsage(guildId) || null,
        summary: () => budget?.totals() || null,
        async disconnect(actorId, guildId) {
            requireCreator(actorId);
            return await sessions?.forceLeave(guildId) || false;
        }
    };

    return {
        control,
        musicOptions: ownership ? { voiceOwnership: ownership } : undefined,
        sessions,
        handle: commands.handle,
        registerGuild,
        async register(syncedGuild) {
            if (!sessions) return;
            for (const id of client.guilds.cache.keys()) {
                try { await registerGuild(id, syncedGuild); }
                catch (error) { console.warn('[VOICE AI]', logCode(error, 'VOICE_COMMAND_REGISTRATION_FAILED')); }
            }
        },
        guildCommands(guildId, commands) { return offersCommand(guildId) ? [...commands, definition] : commands; },
        onVoiceStateUpdate(old, next) {
            ownership?.observeBotVoiceState(old, next);
            return sessions?.onVoiceStateUpdate(old, next);
        },
        onMemberUpdate(old, next) { return sessions?.onMemberUpdate(old, next); },
        onRoleDelete(role) { return sessions?.onRoleDelete(role); },
        onPolicyChanged(guildId) { return sessions?.onPolicyChanged(guildId); },
        onNoticeRemoved(message) { return sessions?.onNoticeRemoved(message); },
        onChannelChanged(old, next) { return sessions?.onChannelChanged(old, next); },
        async onGuildDelete(guild) {
            try { await sessions?.onGuildDelete(guild); }
            finally { ownership?.forgetGuild(guild.id); }
        },
        async shutdown() {
            try { await sessions?.shutdown(); }
            finally { budget?.close(); }
        }
    };
}

module.exports = { createVoiceAi, readPilot, logCode };
