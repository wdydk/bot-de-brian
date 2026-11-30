'use strict';
const { randomUUID } = require('node:crypto');
const { UserError, ExpiringCache } = require('./core');
const { P, requirePermission, requireHierarchy, safeRole } = require('./permissions');
const { guardCommunityRole, guardEarnedRole } = require('./delegation');
const { requireConfiguredAdmin } = require('./ai-role-actions');

class BulkRoles {
    constructor(store) {
        this.store = store;
        this.pending = new ExpiringCache(120000, 100);
        this.active = new Set();
    }
    async validate(ctx, roleId) {
        if (!ctx.guild || ctx.channel.isThread?.()) throw new UserError('Usa >role all @rol en un canal de texto normal del servidor.');
        const cfg = this.store.guild(ctx.guild.id);
        const actor = await requireConfiguredAdmin(ctx, cfg);
        const bot = await ctx.guild.members.fetchMe({ force: true });
        const role = await ctx.guild.roles.fetch(roleId, { force: true });
        requirePermission(bot, P.ManageRoles);
        safeRole(role, bot, actor);
        guardCommunityRole(role, cfg);
        guardEarnedRole(role, cfg);
        if (role.permissions.toArray().some(name => /^(?:Manage|Administrator|ViewAuditLog|ViewGuildInsights|Ban|Kick|Moderate|Mute|Deafen|MoveMembers|MentionEveryone|PinMessages|BypassSlowmode)/u.test(name))) {
            throw new UserError('El autorrol masivo solo admite roles sin privilegios administrativos o de moderación.');
        }
        return {actor, bot, role};
    }
    eligible(target, {actor, bot, role}, operation='add') {
        if (!target || target.user.bot || (operation==='add'?target.roles.cache.has(role.id):!target.roles.cache.has(role.id))) return false;
        if (target.id === actor.id) return true;
        try { requireHierarchy(actor, target, bot); return true; }
        catch (error) { if (error instanceof UserError) return false; throw error; }
    }
    async prepare(ctx, input, operation='add') {
        if(!['add','remove'].includes(operation))throw new UserError('Usa add o remove.');
        const match = /^(?:<@&(\d{17,20})>|(\d{17,20}))$/u.exec(input || '');
        if (!match) throw new UserError('Uso: >role all @rol. Menciona exactamente un rol.');
        if (!ctx.guild) throw new UserError('Usa este comando en un servidor.');
        if (this.active.has(ctx.guild.id)) throw new UserError('Ya hay una asignación masiva en curso en este servidor.');
        const checked = await this.validate(ctx, match[1] || match[2]);
        const members = await ctx.guild.members.fetch();
        const ids = [...members.values()].filter(member => this.eligible(member, checked, operation)).map(member => member.id);
        const skipped = members.size - ids.length;
        if (!ids.length) return {count:0, skipped, roleId:checked.role.id};
        const token = randomUUID();
        this.pending.set(token, {guildId:ctx.guild.id, userId:ctx.user.id, channelId:ctx.channel.id,
            operation,roleId:checked.role.id, bits:checked.role.permissions.bitfield.toString(), ids, skipped});
        return {token, count:ids.length, skipped, roleId:checked.role.id,operation};
    }
    async finish(ctx, token, cancel, onStart) {
        const job = this.pending.get(token);
        if (!job || !ctx.guild || job.guildId !== ctx.guild.id || job.userId !== ctx.user.id || job.channelId !== ctx.channel.id) {
            throw new UserError('Esta solicitud expiró o pertenece a otra persona, canal o servidor.');
        }
        if (cancel) { this.pending.delete(token); return null; }
        if (this.active.has(ctx.guild.id)) throw new UserError('Ya hay una asignación masiva en curso en este servidor.');
        this.pending.delete(token);
        this.active.add(ctx.guild.id);
        const result = {roleId:job.roleId, added:0, removed:0, operation:job.operation||'add', failed:0, skipped:job.skipped, remaining:job.ids.length, stopped:false};
        try {
            let checked = await this.validate(ctx, job.roleId);
            if (checked.role.permissions.bitfield.toString() !== job.bits) throw new UserError('El rol cambió desde la vista previa. Ejecuta el comando otra vez.');
            await onStart();
            for (let i = 0; i < job.ids.length; i++) {
                if (i && i % 10 === 0) {
                    try {
                        checked = await this.validate(ctx, job.roleId);
                        if (checked.role.permissions.bitfield.toString() !== job.bits) throw new UserError('El rol cambió.');
                    } catch { result.stopped = true; break; }
                }
                try {
                    const target = await ctx.guild.members.fetch({user:job.ids[i],force:true});
                    if (!this.eligible(target,checked,result.operation)) result.skipped++;
                    else {
                        await target.roles[result.operation](checked.role, 'Timmy: cambio masivo solicitado por ' + ctx.user.id);
                        if(result.operation==='remove')result.removed++;else result.added++;
                    }
                } catch (error) {
                    if (error.code === 10007) result.skipped++;
                    else {
                        result.failed++;
                        // Stop if Discord revoked role management or the role disappeared.
                        if ([50013, 50001, 10011].includes(error.code)) result.stopped = true;
                    }
                }
                result.remaining--;
                if (result.stopped) break;
            }
            return result;
        } finally { this.active.delete(ctx.guild.id); }
    }
}
module.exports = { BulkRoles };
