'use strict';

const { ChannelType } = require('discord.js');
const { Serial, UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');

const SNOWFLAKE = /^\d{17,20}$/;
const MODES = new Set(['disabled', 'creator', 'roles', 'public']);
const LIMIT_USD = 20;
const EMPTY_IDS = Object.freeze([]);
const DEFAULT_POLICY = Object.freeze({ mode: 'disabled', roles: EMPTY_IDS, channels: EMPTY_IDS, limitUsd: LIMIT_USD, wake: true });

function requireCreator(actorId) {
    if (actorId !== CREATOR_ID) throw new UserError('Solo el creador global puede administrar Timmy Voice AI.');
}

function ids(value) {
    if (!Array.isArray(value) || value.length > 250 || value.some(id => typeof id !== 'string' || !SNOWFLAKE.test(id))) return null;
    return [...new Set(value)];
}

function normalizePolicy(raw) {
    if (!raw || !MODES.has(raw.mode)) return null;
    const roles = ids(raw.roles);
    const channels = ids(raw.channels);
    const limit = raw.limitUsd ?? LIMIT_USD;
    if (!roles || !channels || !Number.isFinite(limit) || limit < 0 || limit > LIMIT_USD) return null;
    if (raw.mode !== 'disabled' && !channels.length) return null;
    if (raw.mode === 'roles' && !roles.length) return null;
    return {
        mode: raw.mode, roles, channels,
        limitUsd: Math.round(limit * 100) / 100,
        wake: raw.wake === true
    };
}

function createVoicePolicy({ store, client, enabled, guildAllowed = () => true }) {
    const cache = new Map();
    const writes = new Serial();
    let emergency = store.data.voiceAiEmergency !== undefined && store.data.voiceAiEmergency !== false;

    function getPolicy(guildId) {
        const raw = store.data.guilds?.[guildId]?.voiceAiPolicy;
        if (!raw) return DEFAULT_POLICY;
        const cached = cache.get(guildId);
        if (cached?.raw === raw) return cached.policy;
        const decoded = normalizePolicy(raw);
        const policy = decoded && !decoded.roles.includes(guildId) ? Object.freeze({ ...decoded,
            roles: Object.freeze(decoded.roles), channels: Object.freeze(decoded.channels) }) : DEFAULT_POLICY;
        cache.set(guildId, { raw, policy });
        return policy;
    }

    function channelAllowed(guild, channelId) {
        if (!enabled || emergency || !guild?.id || guild.available === false || !guildAllowed(guild.id)) return false;
        const config = getPolicy(guild.id);
        return config.mode !== 'disabled' && config.channels.includes(channelId) &&
            guild.channels?.cache.get(channelId)?.type === ChannelType.GuildVoice;
    }

    function canParticipate(guild, userId, channelId) {
        if (!userId || !channelAllowed(guild, channelId) || guild.voiceStates?.cache.get(userId)?.channelId !== channelId) return false;
        const member = guild.members?.cache.get(userId);
        if (!member?.user || member.user.bot || member.pending || (member.communicationDisabledUntilTimestamp ?? 0) > Date.now()) return false;
        const config = getPolicy(guild.id);
        if (config.mode === 'creator') return userId === CREATOR_ID;
        if (config.mode === 'public') return true;
        return config.mode === 'roles' && config.roles.some(id => id !== guild.id && guild.roles?.cache.has(id) && member.roles?.cache.has(id));
    }

    function setPolicy(actorId, guildId, draft, verifyCurrent) {
        requireCreator(actorId);
        if (typeof guildId !== 'string' || !SNOWFLAKE.test(guildId)) throw new UserError('Selecciona un servidor de Timmy.');
        return writes.run(guildId, () => savePolicy(guildId, draft, verifyCurrent));
    }

    async function savePolicy(guildId, draft, verifyCurrent) {
        const guild = client.guilds.cache.get(guildId);
        if (!guild || guild.available === false || !guildAllowed(guildId)) throw new UserError('Timmy no está disponible en ese servidor.');
        const old = getPolicy(guildId);
        const next = normalizePolicy({ ...old, ...draft });
        if (!next || next.roles.includes(guildId)) throw new UserError('Revisa el modo, los roles, los canales y el límite de 0 a 20 USD.');
        if (next.mode !== 'disabled') {
            const channels = await guild.channels.fetch();
            if (!next.channels.every(id => channels.get(id)?.type === ChannelType.GuildVoice)) {
                throw new UserError('Selecciona canales de voz normales del servidor.');
            }
            if (next.mode === 'roles') {
                const roles = await guild.roles.fetch();
                if (!next.roles.every(id => roles.has(id))) throw new UserError('Selecciona roles vigentes del servidor.');
            }
        }
        if (client.guilds.cache.get(guildId) !== guild || guild.available === false || !guildAllowed(guildId)) {
            throw new UserError('El servidor dejó de estar disponible.');
        }
        verifyCurrent?.();
        store.patchGuild(guildId, { voiceAiPolicy: next });
        cache.delete(guildId);
        return getPolicy(guildId);
    }

    function setEmergency(actorId, active) {
        requireCreator(actorId);
        if (typeof active !== 'boolean') throw new UserError('Selecciona un estado válido para el interruptor.');
        if (active) emergency = true;
        const before = store.data.voiceAiEmergency;
        store.data.voiceAiEmergency = active;
        try { store.save(); }
        catch (error) {
            if (before === undefined) delete store.data.voiceAiEmergency;
            else store.data.voiceAiEmergency = before;
            throw error;
        }
        emergency = active;
        return emergency;
    }

    return { getPolicy, canParticipate, channelAllowed, setPolicy, setEmergency, isEmergency: () => emergency };
}

module.exports = { createVoicePolicy, requireCreator };
