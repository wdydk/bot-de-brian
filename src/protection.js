'use strict';

const { ExpiringCache, Serial, UserError } = require('./core');
const { P } = require('./permissions');

function sendState(channel, guildId) {
    const overwrite = channel.permissionOverwrites.cache.get(guildId);
    return overwrite?.allow.has(P.SendMessages) ? true : overwrite?.deny.has(P.SendMessages) ? false : null;
}

async function readChannel(guild, id) {
    const channel = await guild.channels.fetch(id, { force: true });
    if (!channel?.permissionOverwrites?.cache || channel.id !== id || (channel.guildId && channel.guildId !== guild.id)) {
        throw new UserError('No pude comprobar los permisos del canal.');
    }
    return channel;
}

class Protection {
    constructor(store, log, welcomeRole) {
        this.store = store; this.log = log; this.welcomeRole = welcomeRole;
        this.windows = new ExpiringCache(10000);
        this.alerts = new ExpiringCache(60000);
        this.timers = new Map(); this.serial = new Serial();
    }
    async observe(guild, kind) {
        const cfg = this.store.guild(guild.id);
        if (!cfg.protection.enabled) return;
        const key = guild.id + ':' + kind, now = Date.now(), joins = kind === 'joins';
        const events = (this.windows.get(key) || []).filter(t => now - t < 10000);
        events.push(now); this.windows.set(key, events.slice(-5));
        const wave = events.length >= (joins ? 5 : 3);
        const gate = cfg.protection.gate && (cfg.autorole || cfg.serverTag?.enabled && cfg.serverTag.roleId);
        if (joins && gate && (wave || cfg.gateUntil > now)) {
            this.store.patchGuild(guild.id, { gateUntil: now + 60000 });
            this.schedule(guild);
        }
        if (!wave) return;
        if (this.alerts.get(key)) return;
        this.alerts.set(key, true);
        await this.log(guild, joins ? 'Entradas rápidas' : 'Eliminaciones rápidas', joins
            ? 'Al menos 5 personas entraron en 10 segundos.' + (gate ? ' Se aplaza el autorrol por un minuto de calma.' : '')
            : 'Se eliminaron al menos 3 canales o roles en 10 segundos. Revisa el registro de auditoría de Discord.');
    }
    async joined(member) {
        if (member.user.bot) return;
        await this.observe(member.guild, 'joins');
        const cfg = this.store.guild(member.guild.id);
        if (!cfg.autorole) return;
        if (cfg.protection.enabled && cfg.protection.gate && cfg.gateUntil > Date.now()) {
            const pending = { ...cfg.pendingWelcomeRoles, [member.id]: true };
            this.store.patchGuild(member.guild.id, { pendingWelcomeRoles: pending });
            this.schedule(member.guild);
        } else await this.welcomeRole(member);
    }
    schedule(guild) {
        clearTimeout(this.timers.get(guild.id));
        this.timers.delete(guild.id);
        const cfg = this.store.guild(guild.id);
        const pending = Object.values(cfg.pendingWelcomeRoles);
        if (!pending.length) return;
        const nextRetry = pending.reduce((min, retry) => Math.min(min, retry === true ? 0 : retry), Infinity);
        const gateEnd = cfg.protection.enabled && cfg.protection.gate ? cfg.gateUntil : 0;
        const wait = Math.max(gateEnd, nextRetry) - Date.now();
        const timer = setTimeout(() => {
            this.timers.delete(guild.id);
            this.release(guild).catch(error => console.warn('[PROTECTION]', error.code || error.name));
        }, Math.max(1000, wait + 100));
        timer.unref(); this.timers.set(guild.id, timer);
    }
    async release(guild) {
        return this.serial.run('gate:' + guild.id, async () => {
            const cfg = this.store.guild(guild.id);
            for (const id of Object.keys(cfg.pendingWelcomeRoles || {})) {
                if (cfg.protection.enabled && cfg.protection.gate && cfg.gateUntil > Date.now()) break;
                const retry = cfg.pendingWelcomeRoles[id];
                if (retry !== true && retry > Date.now()) continue;
                try {
                    const member = await guild.members.fetch({ user: id, force: true });
                    if (cfg.autorole) await this.welcomeRole(member);
                } catch (error) {
                    if (error.code !== 10007) {
                        this.store.patchGuild(guild.id, { pendingWelcomeRoles: { ...cfg.pendingWelcomeRoles, [id]: Date.now() + 300000 } });
                        if (retry === true) await this.log(guild, 'Revisa el autorrol', {target:id,detail:'Timmy volverá a intentar entregar el autorrol pendiente.'});
                        continue;
                    }
                }
                const pending = { ...cfg.pendingWelcomeRoles }; delete pending[id];
                this.store.patchGuild(guild.id, { pendingWelcomeRoles: pending });
            }
            this.schedule(guild);
        });
    }
    async lock(ctx, channel, locked, { skipExisting = false } = {}) {
        return this.serial.run('lock:' + channel.id, async () => {
            const cfg = this.store.guild(ctx.guild.id), key = ctx.guild.id;
            const exists = Object.hasOwn(cfg.locks, channel.id);
            if (!exists && !locked) {
                if (skipExisting) return null;
                throw new UserError('Este canal no tiene un bloqueo de Timmy.');
            }
            const me = await ctx.guild.members.fetchMe();
            const live = await readChannel(ctx.guild, channel.id).catch(() => null);
            if (!live) throw new UserError('No pude comprobar el permiso actual. Revisa el acceso de Timmy y vuelve a intentarlo.');
            if (!live.permissionsFor(me)?.has(P.ManageRoles)) throw new UserError('Timmy necesita Gestionar roles en ese canal para editar sus permisos.');
            const clear = () => {
                const locks = { ...cfg.locks };
                delete locks[channel.id];
                this.store.patchGuild(key, { locks });
            };
            const current = sendState(live, key), previous = exists ? cfg.locks[channel.id] : current;
            if (exists && current !== false) {
                // A prior operation was interrupted or someone edited the channel.
                // Never overwrite an unrelated manual change during reconciliation.
                clear();
                if (current !== previous) {
                    throw new UserError('El permiso cambió manualmente. Conservé el cambio y retiré el registro antiguo. Revisa el canal antes de volver a bloquearlo.');
                }
                if (!locked) return 'El permiso anterior ya estaba restaurado. Retiré el registro de bloqueo.';
            } else if (exists && locked) {
                if (skipExisting) return null;
                throw new UserError('Este canal ya tiene un bloqueo registrado.');
            }
            if (locked) this.store.patchGuild(key, { locks: { ...cfg.locks, [channel.id]: current } });
            const desired = locked ? false : previous;
            try { await live.permissionOverwrites.edit(key, { SendMessages: desired }); }
            catch (error) {
                // An HTTP timeout can occur after Discord applied the overwrite.
                const after = await readChannel(ctx.guild, channel.id).catch(() => null);
                if (!after) {
                    if (locked && [50001, 50013].includes(error.code)) {
                        clear();
                        throw new UserError('Discord rechazó el bloqueo. Revisa los permisos de Timmy y vuelve a intentarlo.');
                    }
                    throw new UserError('No pude confirmar el cambio. Conservé el permiso anterior. Repite la acción para comprobar el estado o usa /unlock para restaurarlo.');
                }
                const observed = sendState(after, key);
                if (locked && observed === previous) {
                    clear();
                    throw new UserError('El bloqueo no se aplicó. Revisa los permisos de Timmy y vuelve a intentarlo.');
                }
                if (observed !== desired) {
                    if (observed === false) throw new UserError('El canal sigue bloqueado. Revisa los permisos de Timmy y repite /unlock.');
                    clear();
                    throw new UserError('El permiso cambió durante la operación. Conservé el ajuste actual del canal y retiré el registro de bloqueo.');
                }
            }
            if (!locked) clear();
            await this.log(ctx.guild, locked ? 'Bloqueo de canal' : 'Canal restaurado', {actor:ctx.user,channel});
            return locked ? 'Canal bloqueado para @everyone. Los permisos explícitos de otros roles pueden permitir escribir.' : 'Permiso anterior restaurado.';
        });
    }
    close() { for (const timer of this.timers.values()) clearTimeout(timer); this.timers.clear(); }
}
module.exports = { Protection };
