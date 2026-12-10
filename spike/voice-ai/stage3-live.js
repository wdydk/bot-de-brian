'use strict';

const { once } = require('node:events');
const { join } = require('node:path');
const { Client, GatewayIntentBits: I, MessageFlags, Partials } = require('discord.js');
const { Store, UserError } = require('../../src/core');
const { createVoiceAi, logCode } = require('../../src/voice-ai');
const { attachVoiceEvents } = require('../../src/voice-ai/discord-events');
const { CREATOR_ID } = require('../../src/sensei');
const { createWeb } = require('../../src/web');

const PROJECT = 'ef724dec-f708-42cd-bfb2-e130b9057705';
const ENVIRONMENT = 'df9c91db-3924-4fe5-99a5-730903ee40db';
const SERVICE = '67846a42-bd73-450e-8805-5ba9d53fab9e';
const ORIGINAL_APP_ID = '1422829801995243520';
const LAB_ORIGIN = 'https://timmy-voice-ai-spike-production.up.railway.app';
const CANARY_WINDOW_MS = 45 * 60_000;
const SNOWFLAKE = /^\d{17,20}$/;

function fault(code) { return Object.assign(new Error(code), { code }); }

function readLabConfig(env) {
    if (env.RAILWAY_PROJECT_ID !== PROJECT || env.RAILWAY_ENVIRONMENT_ID !== ENVIRONMENT ||
        env.RAILWAY_SERVICE_ID !== SERVICE || env.RAILWAY_VOLUME_MOUNT_PATH !== '/data') throw fault('VOICE_LAB_SCOPE_MISMATCH');
    if (env.VOICE_SPIKE_ENABLE !== 'true' || env.DISCORD_TOKEN) throw fault('VOICE_LAB_START_FORBIDDEN');
    const { VOICE_SPIKE_DISCORD_TOKEN: token, VOICE_SPIKE_APP_ID: appId, VOICE_SPIKE_GUILD_ID: guildId } = env;
    if (!SNOWFLAKE.test(appId || '') || !SNOWFLAKE.test(guildId || '') || !token || !env.OPENAI_API_KEY?.trim()) {
        throw fault('VOICE_LAB_CONFIG_MISSING');
    }
    const tokenId = Buffer.from(token.split('.')[0], 'base64url').toString('utf8');
    if (appId === ORIGINAL_APP_ID || tokenId !== appId) throw fault('VOICE_LAB_APP_MISMATCH');
    const wakeModel = env.VOICE_SPIKE_LAB_WAKE_ENABLED === 'true' ? env.VOICE_SPIKE_WAKE_MODEL : undefined;
    return { token, appId, guildId, wakeModel };
}

function webClientFor(client, guildId) {
    return {
        get user() { return client.user; },
        isReady: () => client.isReady() && client.guilds.cache.has(guildId),
        guilds: {
            get cache() {
                const guild = client.guilds.cache.get(guildId);
                return new Map(guild ? [[guildId, guild]] : []);
            }
        }
    };
}

function wireCommands(client, voiceAi, guildId, log) {
    client.on('interactionCreate', async interaction => {
        if (interaction.guildId !== guildId || interaction.commandName !== 'voice' || !interaction.isChatInputCommand()) return;
        const joining = interaction.options.getSubcommand(false) === 'join';
        try {
            await voiceAi.handle(interaction);
            if (joining && interaction.guild) log({ phase: 'VOICE_JOIN', code: 'VOICE_JOIN_READY' });
        }
        catch (error) {
            const content = error instanceof UserError ? error.message : 'No pude completar la operación de voz.';
            if (error instanceof UserError && joining) {
                log({ phase: 'VOICE_JOIN', code: logCode(error, 'VOICE_JOIN_REJECTED') });
            }
            if (!(error instanceof UserError)) console.warn('[VOICE LAB]', logCode(error, 'VOICE_LAB_COMMAND_FAILED'));
            if (interaction.deferred || interaction.replied) await interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => {});
            else await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    });
}

async function runStage3Lab(env = process.env, log = data => console.log(JSON.stringify(data))) {
    const config = readLabConfig(env);
    const client = new Client({ intents: [I.Guilds, I.GuildVoiceStates, I.GuildMembers, I.GuildMessages],
        partials: [Partials.Channel, Partials.Message, Partials.GuildMember], allowedMentions: { parse: [] } });
    const store = new Store(join(env.RAILWAY_VOLUME_MOUNT_PATH, 'stage4-voice-control'));
    const runtime = { ...env, VOICE_AI_ENABLED: 'true', VOICE_AI_TESTING: 'true', REGISTER_SLASH: 'true',
        VOICE_AI_WAKE_MODEL: config.wakeModel, VOICE_AI_WAKE_PYTHON: env.VOICE_SPIKE_PYTHON };
    const voiceAi = createVoiceAi({ client, store, env: runtime, guildAllowed: id => id === config.guildId });
    let web, timer, stopping;
    async function close() {
        if (stopping) return stopping;
        clearTimeout(timer);
        stopping = (async () => {
            try { await voiceAi.shutdown(); }
            finally { await Promise.allSettled([web?.close(), client.destroy()]); }
        })();
        return stopping;
    }
    const stop = () => { void close().catch(() => { process.exitCode = 1; }); };
    try {
        if (!voiceAi.sessions) throw fault('VOICE_LAB_LEDGER_UNAVAILABLE');
        client.on('error', error => console.warn('[VOICE LAB]', logCode(error, 'VOICE_LAB_CLIENT_ERROR')));
        attachVoiceEvents(client, voiceAi, id => id === config.guildId);
        wireCommands(client, voiceAi, config.guildId, log);
        client.on('guildDelete', guild => {
            if (guild.id === config.guildId) void voiceAi.onGuildDelete(guild).catch(() => {}).finally(stop);
        });
        const bounded = AbortSignal.timeout(30_000);
        const ready = once(client, 'clientReady', { signal: bounded });
        try { await Promise.all([client.login(config.token), ready]); }
        catch (error) { throw fault(/disallowed intents|4014/i.test(error?.message || '') ? 'VOICE_LAB_MEMBERS_INTENT_REQUIRED' : 'VOICE_LAB_GATEWAY_FAILED'); }
        if (client.application.id !== config.appId || !client.guilds.cache.has(config.guildId)) throw fault('VOICE_LAB_GUILD_MISMATCH');
        await voiceAi.registerGuild(config.guildId);
        web = createWeb({ client: webClientFor(client, config.guildId), store, voiceControl: voiceAi.control, voiceControlOnly: true,
            env: { NODE_ENV: 'production', WEB_BASE_URL: LAB_ORIGIN,
                DISCORD_CLIENT_ID: config.appId, DISCORD_CLIENT_SECRET: env.DISCORD_CLIENT_SECRET } });
        await web.listen(8080);
        const usage = voiceAi.control.summary();
        const policy = voiceAi.control.getPolicy(config.guildId);
        const creatorChannel = client.guilds.cache.get(config.guildId)?.voiceStates.cache.get(CREATOR_ID)?.channelId;
        log({ phase: 'STAGE3_LAB', code: 'READY', oauthConfigured: Boolean(env.DISCORD_CLIENT_SECRET),
            accessMode: policy.mode, paused: voiceAi.control.isEmergency(), wakeAvailable: voiceAi.control.wakeAvailable, allowedChannels: policy.channels.length,
            testChannelSelected: policy.channels.includes(env.VOICE_SPIKE_CHANNEL_ID),
            creatorInVoice: Boolean(creatorChannel), creatorChannelSelected: policy.channels.includes(creatorChannel),
            estimatedUsd: usage.testing.estimatedUsd,
            heldUsd: usage.testing.heldUsd, availableUsd: usage.availableUsd });
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
        timer = setTimeout(stop, CANARY_WINDOW_MS);
        timer.unref();
        return true;
    } catch (error) {
        await close();
        throw error;
    }
}

module.exports = { runStage3Lab, readLabConfig, webClientFor };
