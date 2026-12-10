'use strict';

const path = require('node:path');
const { createVoiceOwnership } = require('./ownership');
const { openVoiceBudget } = require('./budget');
const { createVoiceSessions } = require('./session');
const { createVoiceCommands, definition, registerPilotCommand } = require('./commands');

const SNOWFLAKE = /^\d{17,20}$/;
const LAB_PROJECT_ID = 'ef724dec-f708-42cd-bfb2-e130b9057705';

function readPilot(env, storeDirectory) {
    const guildId = env.VOICE_AI_GUILD_ID;
    const channelId = env.VOICE_AI_CHANNEL_ID;
    if (env.VOICE_AI_ENABLED !== 'true' || !SNOWFLAKE.test(guildId || '') || !SNOWFLAKE.test(channelId || '')) return null;
    const onRailway = Boolean(env.RAILWAY_PROJECT_ID || env.RAILWAY_ENVIRONMENT_ID);
    const ledgerDirectory = onRailway ? env.RAILWAY_VOLUME_MOUNT_PATH : env.VOICE_AI_LEDGER_DIR || storeDirectory;
    const wakeModel = env.VOICE_AI_WAKE_MODEL;
    return {
        guildId, channelId,
        ledgerDirectory: ledgerDirectory && (!onRailway || path.isAbsolute(ledgerDirectory)) ? path.resolve(ledgerDirectory) : null,
        testing: env.RAILWAY_PROJECT_ID === LAB_PROJECT_ID || env.VOICE_AI_TESTING !== 'false',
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
        if (measurement && Number.isFinite(value)) safe[key] = value;
    }
    if (Object.keys(safe).length) console.info('[VOICE AI]', JSON.stringify(safe));
}

function createVoiceAi({ client, store, env = process.env }) {
    const pilot = readPilot(env, store.directory);
    let budget;
    if (pilot?.ledgerDirectory) {
        try { budget = openVoiceBudget(pilot.ledgerDirectory, { testing: pilot.testing }); }
        catch (error) { console.warn('[VOICE AI]', logCode(error, 'VOICE_LEDGER_UNAVAILABLE')); }
    } else if (pilot) console.warn('[VOICE AI]', 'VOICE_PERSISTENT_DIRECTORY_REQUIRED');
    const key = env.OPENAI_API_KEY?.trim();
    const ownership = pilot && budget && key ? createVoiceOwnership() : null;
    const sessions = ownership ? createVoiceSessions({ client, ownership, ledger: budget, key,
        guildId: pilot.guildId, channelId: pilot.channelId, trial: pilot.testing, wakeConfig: pilot.wakeConfig, log: voiceLog }) : null;
    const commands = createVoiceCommands({ pilot, store, sessions, budget, ownership });

    return {
        guildId: pilot?.guildId,
        musicOptions: ownership ? { voiceOwnership: ownership, voiceGuildId: pilot.guildId } : undefined,
        sessions,
        handle: commands.handle,
        register: standardGuildId => registerPilotCommand(client, pilot?.guildId, standardGuildId),
        guildCommands(guildId, commands) { return pilot?.guildId === guildId ? [...commands, definition] : commands; },
        onVoiceStateUpdate(old, next) {
            ownership?.observeBotVoiceState(old, next);
            return sessions?.onVoiceStateUpdate(old, next);
        },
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
