'use strict';

const { randomBytes } = require('node:crypto');
const { Routes, escapeMarkdown } = require('discord.js');
const { ExpiringCache, Serial, UserError } = require('./core');
const { isAdmin, canUse } = require('./access');
const { P, requireHierarchy } = require('./permissions');
const { checkedRole } = require('./rewards');
const { isReservedRole } = require('./delegation');
const { ticketRoleIds } = require('./role-policy');

const INTERVAL = 10 * 60_000, GRACE = 60 * 60_000, MAX_SANCTIONS = 5;
const validId = value => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value);
const permission = { kick: P.KickMembers, ban: P.BanMembers };
const staffPermissions = [P.ManageGuild, P.ManageRoles, P.ManageMessages, P.ModerateMembers, P.KickMembers, P.BanMembers];
const stale = () => new UserError('La configuración de la etiqueta cambió. Vuelve a abrir la sección.');

// Discord.js can turn an omitted primary_guild into null or retain the cached
// value. Only make decisions from explicit fields on a fresh REST response.
function tagState(user, guildId) {
    const identity = user?.primary_guild;
    if (identity === null || identity?.identity_enabled === false) return 'missing';
    // A null identity_enabled can mean the server lost access to tags.
    if (identity?.identity_enabled !== true || !validId(identity.identity_guild_id)
        || typeof identity.tag !== 'string' || !identity.tag.trim()) return 'unknown';
    return identity.identity_guild_id === guildId ? 'matching' : 'missing';
}

function checkSanction(guild, cfg, actor, bot, action) {
    if (!Object.hasOwn(permission, action) || !isAdmin(actor, guild) ||
        !canUse({ name: action, category: 'Moderación', permission: permission[action], adminOnly: action === 'ban' },
            { guild, member: actor, staffPolicy: cfg.staffPolicy })) {
        throw new UserError('La jerarquía de Timmy no te permite aplicar esta sanción.');
    }
    if (action === 'ban' && !cfg.bansEnabled) throw new UserError('Los baneos están desactivados en /setup → Moderación.');
    if (!bot.permissions.has(permission[action])) throw new UserError('Timmy necesita el permiso ' +
        (action === 'kick' ? 'Expulsar miembros.' : 'Banear miembros.'));
}

async function configurator(guild, id) {
    const actor = await guild.members.fetch({ user: id, force: true }).catch(error => {
        if (error.code !== 10007) throw error;
    });
    if (!isAdmin(actor, guild)) throw new UserError('Quien activó la etiqueta ya no administra el servidor. Pausa y vuelve a activar la función.');
    return actor;
}

class ServerTags {
    constructor({ client, store, security, log, allowed = () => true, now = Date.now }) {
        Object.assign(this, { client, store, security, log, allowed, now });
        this.confirmations = new ExpiringCache(120_000);
        this.alerts = new ExpiringCache(60 * 60_000);
        this.serial = new Serial();
        this.scans = new Map();
        // Absence is deliberately not persisted. A restart grants a fresh hour.
        this.absences = new Map();
        this.closed = false;
    }

    settings(guild, revision) {
        const settings = this.store.guild(guild.id).serverTag;
        if (this.closed || !this.allowed(guild.id) || settings.revision !== revision) throw stale();
        return settings;
    }

    async configure({ guild, user }, patch, expected, token) {
        const cfg = this.store.guild(guild.id);
        const old = this.settings(guild, expected);
        const [key] = Object.keys(patch);
        if (Object.keys(patch).length !== 1 || !['guildId', 'roleId', 'action', 'enabled'].includes(key)) {
            throw new UserError('Ajuste de etiqueta inválido.');
        }
        if (old.enabled && patch.enabled !== false) throw new UserError('Pausa la sincronización antes de editarla.');
        const next = { ...old, ...patch, revision: old.revision + 1, actorId: patch.enabled ? user.id : null };
        if (patch.enabled !== false) {
            if (typeof next.enabled !== 'boolean' || !['none', 'kick', 'ban'].includes(next.action)) throw new UserError('Acción inválida.');
            if (next.guildId !== null && !validId(next.guildId)) throw new UserError('Escribe el ID numérico del servidor de la etiqueta.');
            if (next.roleId !== null && !validId(next.roleId)) throw new UserError('Selecciona un rol de este servidor.');
            if (next.enabled && !next.roleId && next.action === 'none') throw new UserError('Elige un rol o una sanción antes de activar.');
        }
        const bot = next.enabled ? await guild.members.fetchMe({ force: true }) : null;
        const actor = await guild.members.fetch({ user: user.id, force: true });
        if (!isAdmin(actor, guild)) throw new UserError('Solo el dueño o un administrador puede configurar esta función.');
        if (next.roleId && (next.enabled || key === 'roleId')) {
            await checkedRole(guild, next.roleId, cfg, actor, 'serverTag', this.store.data.tickets);
        }
        if (next.enabled && next.action !== 'none') {
            checkSanction(guild, cfg, actor, bot, next.action);
            const plan = this.confirmations.get(token);
            if (!plan || plan.guildId !== guild.id || plan.actorId !== actor.id || plan.revision !== expected) {
                throw new UserError('Revisa otra vez el alcance antes de confirmar la sanción.');
            }
            this.confirmations.delete(token);
        }
        this.settings(guild, expected);
        this.store.patchGuild(guild.id, { serverTag: next });
        this.forget(guild.id);
        if (next.enabled) void this.reconcile(guild);
        return next;
    }

    async preview({ guild, member }, expected) {
        if (!isAdmin(member, guild)) throw new UserError('Solo el dueño o un administrador puede revisar la etiqueta.');
        const settings = this.settings(guild, expected);
        const counts = await this.roster(guild, settings);
        this.settings(guild, expected);
        const token = randomBytes(6).toString('hex');
        if (counts.matching && settings.action !== 'none') {
            this.confirmations.set(token, { guildId: guild.id, actorId: member.id, revision: expected });
        }
        return { ...counts, token };
    }

    async roster(guild, settings, visit) {
        const counts = { matching: 0, missing: 0, unknown: 0 };
        let after = '0';
        while (true) {
            const query = new URLSearchParams({ limit: '1000', after });
            const page = await this.client.rest.get(Routes.guildMembers(guild.id), { query });
            this.settings(guild, settings.revision);
            if (!Array.isArray(page)) throw new UserError('No pude leer los miembros del servidor.');
            for (const row of page) {
                if (!validId(row?.user?.id) || row.user.bot || row.pending) continue;
                const state = tagState(row.user, settings.guildId || guild.id);
                counts[state]++;
                visit?.(row, state);
            }
            if (page.length < 1000) return counts;
            const last = page.at(-1)?.user?.id;
            if (!validId(last) || BigInt(last) <= BigInt(after)) throw new UserError('Discord no completó la lista de miembros.');
            after = last;
        }
    }

    active(guild, settings) {
        return !this.closed && guild.available !== false && this.allowed(guild.id) && settings?.enabled === true &&
            this.store.guild(guild.id).serverTag === settings && this.client.guilds.cache.get(guild.id) === guild;
    }

    start() {
        const tick = () => {
            for (const guild of this.client.guilds.cache.values()) void this.reconcile(guild);
        };
        this.timer = setInterval(tick, INTERVAL);
        this.timer.unref();
        tick();
    }

    close() {
        this.closed = true;
        clearInterval(this.timer);
        this.absences.clear();
    }

    forget(guildId, userId) {
        if (userId) this.absences.get(guildId)?.delete(userId);
        else this.absences.delete(guildId);
    }

    async warn(guild, error) {
        if (this.closed || !this.allowed(guild.id) || error.code === 10007 || this.alerts.get(guild.id)) return;
        this.alerts.set(guild.id, true);
        console.warn('[ETIQUETA]', guild.id, error.code || error.name);
        const detail = error instanceof UserError ? error.message : 'No pude completar la comprobación. Revisa mis permisos y la jerarquía de roles.';
        await this.log(guild, 'Revisa la etiqueta de servidor', { detail });
    }

    userUpdated(before, user) {
        if (user.bot || ['identityEnabled', 'identityGuildId', 'tag'].every(k => before.primaryGuild?.[k] === user.primaryGuild?.[k])) return;
        const jobs = [];
        for (const guild of this.client.guilds.cache.values()) {
            this.forget(guild.id, user.id);
            const member = guild.members.cache.get(user.id);
            if (member) jobs.push(this.joined(member));
        }
        return Promise.all(jobs);
    }

    async joined(member) {
        if (member.user.bot || member.pending) return;
        const guild = member.guild;
        const settings = this.store.data.guilds[guild.id]?.serverTag;
        if (settings?.roleId && this.active(guild, settings)) await this.syncRole(guild, settings, member.id);
    }

    async profile(id) {
        const user = await this.client.rest.get(Routes.user(id));
        return user?.id === id && !user.bot ? user : null;
    }

    async describe(id, guildId) {
        const user = await this.profile(id).catch(() => null);
        const state = tagState(user, guildId);
        if (state === 'unknown') return 'No disponible';
        const tag = user.primary_guild;
        if (!tag?.identity_enabled) return 'Sin etiqueta visible';
        const source = state === 'matching' ? 'este servidor' : 'servidor ' + tag.identity_guild_id;
        return escapeMarkdown(tag.tag) + ' · ' + source;
    }

    syncRole(guild, settings, id) {
        return this.serial.run(guild.id + ':' + id, async () => {
            if (!this.active(guild, settings)) return;
            const cfg = this.store.guild(guild.id);
            const member = await guild.members.fetch({ user: id, force: true });
            if (member.pending || member.user.bot) return;
            const state = tagState(await this.profile(id), settings.guildId || guild.id);
            if (state !== 'missing') this.forget(guild.id, id);
            const add = state === 'matching';
            if (state === 'unknown' || member.roles.cache.has(settings.roleId) === add) return;
            const actor = await configurator(guild, settings.actorId);
            const role = await checkedRole(guild, settings.roleId, cfg, actor, 'serverTag', this.store.data.tickets);
            if (!this.active(guild, settings) || add && cfg.protection.enabled && cfg.protection.gate && cfg.gateUntil > this.now()) return;
            await member.roles[add ? 'add' : 'remove'](role, 'Sincronización de la etiqueta de servidor');
        }).catch(error => this.warn(guild, error));
    }

    reconcile(guild) {
        const settings = this.store.data.guilds[guild.id]?.serverTag;
        if (!this.active(guild, settings)) {
            this.forget(guild.id);
            return;
        }
        if (this.scans.has(settings)) return this.scans.get(settings);
        const job = this.scan(guild, settings).catch(async error => {
            if (!this.active(guild, settings)) return;
            this.forget(guild.id);
            await this.warn(guild, error);
        }).finally(() => this.scans.delete(settings));
        this.scans.set(settings, job);
        return job;
    }

    async scan(guild, settings) {
        const cfg = this.store.guild(guild.id);
        const changes = [], missing = new Set();
        const moderate = settings.action !== 'none' && (settings.action !== 'ban' || cfg.bansEnabled);
        const teams = ticketRoleIds(cfg, guild.id, this.store.data.tickets);
        const exempt = id => !guild.roles.cache.has(id) || isReservedRole(cfg, id, teams) ||
            guild.roles.cache.get(id).permissions.any(staffPermissions);
        const counts = await this.roster(guild, settings, (row, state) => {
            if (state === 'unknown' || !Array.isArray(row.roles)) return;
            if (settings.roleId && row.roles.includes(settings.roleId) !== (state === 'matching')) changes.push(row.user.id);
            if (moderate && state === 'missing' && row.user.id !== guild.ownerId &&
                !cfg.staffPolicy.whitelist.includes(row.user.id) && !row.roles.some(exempt)) missing.add(row.user.id);
        });
        if (!this.active(guild, settings)) return;
        const since = this.absences.get(guild.id) || new Map();
        if (!moderate || !counts.matching) since.clear();
        else {
            for (const id of since.keys()) if (!missing.has(id)) since.delete(id);
            for (const id of missing) if (!since.has(id)) since.set(id, this.now());
        }
        this.absences.set(guild.id, since);
        for (const id of changes) {
            if (!this.active(guild, settings)) return;
            await this.syncRole(guild, settings, id);
        }
        if (!moderate || !this.active(guild, settings)) return;
        if (!counts.matching) throw new UserError('No encontré la etiqueta en ningún perfil. Las sanciones están en pausa.');
        let attempts = 0;
        for (const [id, start] of since) {
            if (this.now() - start < GRACE) continue;
            if (attempts >= MAX_SANCTIONS || !this.active(guild, settings)) break;
            attempts++;
            // A leave or tag change during the final requests cancels the action.
            // Failed and exempt targets also start over on the next scan.
            try { await this.sanction(guild, settings, id, since); }
            catch (error) {
                if (error instanceof UserError) throw error;
                await this.warn(guild, error);
            }
            since.delete(id);
        }
    }

    async sanction(guild, settings, id, since) {
        const cfg = this.store.guild(guild.id);
        const { action } = settings;
        const actor = await configurator(guild, settings.actorId);
        const bot = await guild.members.fetchMe({ force: true });
        const target = await guild.members.fetch({ user: id, force: true });
        const state = tagState(await this.profile(id), settings.guildId || guild.id);
        if (state !== 'missing' || !this.active(guild, settings) || this.absences.get(guild.id) !== since || !since.has(id)) return;
        checkSanction(guild, cfg, actor, bot, action);
        if (target.user.bot || target.pending || isAdmin(target, guild) || cfg.staffPolicy.whitelist.includes(id)
            || target.permissions.any(staffPermissions)
            || !target[action === 'ban' ? 'bannable' : 'kickable']) return;
        const teams = ticketRoleIds(cfg, guild.id, this.store.data.tickets);
        if (target.roles.cache.some(role => isReservedRole(cfg, role.id, teams))) return;
        try { requireHierarchy(actor, target, bot); } catch { return; }
        const reason = 'Sin la etiqueta del servidor ' + (settings.guildId || guild.id) + ' durante al menos una hora. Configurado por ' + actor.id + '.';
        if (action === 'ban') await target.ban({ reason });
        else await target.kick(reason);
        this.security.safeRecord(guild.id, bot.id, id, action, reason);
        await this.log(guild, action, { operation: action, actor: bot.user, target, reason });
    }
}

module.exports = { ServerTags, tagState };
