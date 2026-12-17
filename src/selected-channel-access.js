'use strict';

const { ChannelType, OverwriteType } = require('discord.js');
const { UserError } = require('./core');
const { P } = require('./permissions');
const { requireConfiguredAdmin } = require('./ai-role-actions');

const supported = new Set([
    ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement,
    ChannelType.GuildForum, ChannelType.GuildMedia, ChannelType.GuildStageVoice
]);
const required = [P.ViewChannel, P.ManageChannels, P.ManageRoles];

async function authorize(ctx, cfg) {
    const { guild } = ctx;
    const actor = await requireConfiguredAdmin(ctx, cfg);
    const roles = await guild.roles.fetch();
    const me = await guild.members.fetchMe({ force: true });
    if (actor?.id !== ctx.user.id || me?.id !== guild.client.user.id) throw new UserError('No pude verificar las identidades en este servidor.');
    if (roles.get(guild.id).permissions.has(P.Administrator)) throw new UserError('@everyone tiene Administrador y conserva acceso a todos los canales.');
    return { actor, me };
}

function snapshot(channel) {
    return [...channel.permissionOverwrites.cache.values()].map(o => ({
        id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield
    }));
}

// Discord can reorder overwrites and discard entries with no permissions.
function signature(rows) {
    return rows.filter(o => o.allow || o.deny).map(o => [o.id, o.type, o.allow, o.deny].join(':')).sort().join('|');
}

function restrict(rows, guildId, me) {
    const map = new Map(rows.map(row => [row.id, { ...row }]));
    // Discord grants the owner and native administrators access automatically.
    // A separate grant would survive a demotion and leave the channel visible.
    for (const row of map.values()) {
        if (row.id !== me.id) row.allow &= ~P.ViewChannel;
    }
    const everyone = map.get(guildId) || { id: guildId, type: OverwriteType.Role, allow: 0n, deny: 0n };
    everyone.deny |= P.ViewChannel;
    map.set(guildId, everyone);
    if (!me.permissions.has(P.Administrator)) {
        const bot = map.get(me.id) || { id: me.id, type: OverwriteType.Member, allow: 0n, deny: 0n };
        bot.allow |= P.ViewChannel;
        bot.deny &= ~P.ViewChannel;
        map.set(me.id, bot);
    }
    const updated = [...map.values()].filter(o => o.allow || o.deny);
    if (updated.length > 100) throw new UserError('El canal superaría el límite de 100 permisos personalizados de Discord.');
    return updated;
}

async function inspect(guild, cfg, id, tickets, { actor, me }) {
    const ch = await guild.channels.fetch(id, { force: true });
    if (ch?.id !== id || ch.guild?.id !== guild.id || !supported.has(ch.type)) {
        throw new UserError('Elige canales de este servidor. No puedo ocultar categorías ni hilos.');
    }
    if (tickets.has(id) || cfg.verificationTickets?.[id] || (cfg.verification?.enabled && cfg.verification.channelId === id)) {
        throw new UserError('El canal <#' + id + '> se usa para tickets o verificación.');
    }
    if ([guild.rulesChannelId, guild.publicUpdatesChannelId, guild.safetyAlertsChannelId].includes(id)) {
        throw new UserError('Discord reserva <#' + id + '> para las funciones de Comunidad.');
    }
    if (!ch.permissionsFor(actor)?.has(required) || !ch.permissionsFor(me)?.has(required)) {
        throw new UserError('Tú y Timmy necesitan Ver canal, Gestionar canales y Gestionar roles en <#' + id + '>.');
    }
    const rows = snapshot(ch);
    const updated = restrict(rows, guild.id, me);
    const before = signature(rows), after = signature(updated);
    return { ch, updated, changed: before !== after, state: JSON.stringify([ch.name, ch.type, ch.parentId, before, after]) };
}

async function execute(ctx, cfg, ids, ticketIds = []) {
    if (!ctx.guild || !Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !/^\d{17,20}$/u.test(id))) {
        throw new UserError('Indica los canales exactos de este servidor.');
    }
    const { guild } = ctx;
    const tickets = new Set(ticketIds), targets = new Map();
    const done = [], unchanged = [];
    let attempted = false, current;
    try {
        // Check the entire selection before changing even one channel.
        const initial = await authorize(ctx, cfg);
        for (const id of new Set(ids)) {
            current = id;
            const { state } = await inspect(guild, cfg, id, tickets, initial);
            targets.set(id, state);
        }
        for (const [id, state] of targets) {
            current = id;
            const auth = await authorize(ctx, cfg);
            const target = await inspect(guild, cfg, id, tickets, auth);
            if (target.state !== state) throw new UserError('El canal <#' + id + '> o sus permisos cambiaron. Vuelve a solicitar el cambio.');
            if (!target.changed) {
                unchanged.push(id);
                continue;
            }
            attempted = true;
            await target.ch.permissionOverwrites.set(target.updated, 'Privacidad solicitada por ' + ctx.user.id);
            const saved = await guild.channels.fetch(id, { force: true });
            if (saved?.id !== id || saved.guild?.id !== guild.id || !saved.permissionsFor(auth.me)?.has(P.ViewChannel) ||
                signature(snapshot(saved)) !== signature(target.updated)) {
                throw new UserError('Discord no confirmó los permisos esperados en <#' + id + '>. Revisa el canal antes de reintentar.');
            }
            done.push(id);
        }
        return { done, unchanged, error: null };
    } catch (error) {
        const failure = error instanceof UserError ? error : new UserError(attempted
            ? 'Discord no confirmó el cambio. Revisa el canal antes de reintentar.'
            : 'No pude comprobar los permisos en Discord. Revisa los canales y el acceso de Timmy.');
        if (!attempted) throw failure;
        return { done, unchanged, error: failure.message, failed: current };
    }
}

module.exports = { execute };
