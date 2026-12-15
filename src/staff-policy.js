'use strict';
const { MAX_CONFIGURED_TIMEOUT_MINUTES } = require('./moderation-records');
const { AuditLogEvent, ChannelType } = require('discord.js');
const { UserError, ExpiringCache, Serial, idOf, integer } = require('./core');
const { P } = require('./permissions');
const { automaticRoleIds } = require('./role-policy');
const roleIds=value=>Array.isArray(value)?value.filter(Boolean):value?[value]:[];
const rank = (member, guild, policy) => {
    if (!member || !guild || policy?.mode === 'off' || !policy?.mode) return null;
    if (member.id === guild.ownerId) return 'owner';
    for (const level of ['admin','mod','staff']) if (roleIds(policy[level]).some(id=>member.roles?.cache?.has(id))) return level;
    return null;
};
const grants = {
    staff: [P.ModerateMembers,P.ManageMessages],
    mod: [P.ModerateMembers,P.ManageMessages,P.KickMembers,P.ManageRoles],
    admin: [P.ModerateMembers,P.ManageMessages,P.KickMembers,P.ManageRoles,P.BanMembers]
};
function restriction(def, ctx) {
    const level = rank(ctx.member,ctx.guild,ctx.staffPolicy);
    if (!['staff','mod'].includes(level)) return null;
    if (def.adminOnly || def.category === 'Configuración') return false;
    if (def.category !== 'Moderación' || !def.permission) return null;
    // Only the explicitly requested actions (not every command with these bits).
    const names = level === 'staff' ? ['timeout','untimeout','purge'] : ['timeout','untimeout','purge','kick','role'];
    return names.includes(def.name) && grants[level].includes(def.permission);
}
const defaults = () => ({mode:'off', staff:null,mod:null,admin:null,channel:null,minutes:10,whitelist:[],revision:0});
function policyOf(cfg) { return {...defaults(), ...cfg.staffPolicy}; }
function isProtected(cfg,id) { return ['staff','mod','admin'].some(k=>roleIds(policyOf(cfg)[k]).includes(id)); }
function canConfigure(member,guild,cfg) {
    if(!member||!guild)return false;
    if(member.id===guild.ownerId)return true;
    return Boolean(member.permissions?.has(P.Administrator)&&roleIds(policyOf(cfg||{}).admin).some(id=>id!==guild.id&&member.roles?.cache?.has(id)));
}
async function validatePolicy(guild,p) {
    if (!['off','audit','enforce'].includes(p.mode)) throw new UserError('Modo inválido.');
    p.minutes=integer(p.minutes,1,MAX_CONFIGURED_TIMEOUT_MINUTES);
    const levels=['staff','mod','admin'];
    for(const level of levels){
        const list=roleIds(p[level]);
        if(list.length>10||list.some(id=>typeof id!=='string'||!/^\d{17,20}$/.test(id))) throw new UserError('Máximo 10 roles válidos por nivel.');
        p[level]=list.length>1?list:list[0]||null;
    }
    const ids=levels.flatMap(k=>roleIds(p[k]));
    if (new Set(ids).size!==ids.length) throw new UserError('Selecciona roles diferentes para cada nivel.');
    const me=await guild.members.fetchMe({force:true});
    for(const level of levels) {
        for(const id of roleIds(p[level])){
            const role=await guild.roles.fetch(idOf(id));
            if (!role || role.id===guild.id || role.managed) throw new UserError('Selecciona roles normales de este servidor.');
            if (level==='admin') {
                if (!role.permissions.has(P.Administrator)) throw new UserError('El rol Admin necesita el permiso nativo Administrador para abrir todo el panel.');
            } else {
                if (role.permissions.has(P.Administrator)) throw new UserError('Staff y Mod no pueden tener Administrador. El rol '+role.name+' tiene ese permiso. Pídele a Timmy: modifica el rol <@&'+role.id+'> con permisos de '+(level==='staff'?'un staff':'un moderador')+', confirma el plan y vuelve a seleccionarlo.');
                if (!role.editable || me.roles.highest.comparePositionTo(role)<=0) throw new UserError('El rol de Timmy debe estar por encima de Staff y Mod.');
            }
        }
    }
    p.whitelist=[...new Set(p.whitelist||[])];
    if(p.whitelist.length>50 || p.whitelist.some(x=>!/^\d{17,20}$/.test(x))) throw new UserError('Whitelist: máximo 50 IDs de usuarios válidos.');
    if(p.channel) {
        const ch=await guild.channels.fetch(idOf(p.channel));
        if(ch?.type!==ChannelType.GuildText || !ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages])) throw new UserError('Timmy necesita acceso al canal de avisos.');
    }
    if(p.mode!=='off' && (levels.some(k=>!roleIds(p[k]).length) || !p.channel || !me.permissions.has(P.ViewAuditLog))) throw new UserError('Completa los tres roles, canal de avisos y permiso Ver registro de auditoría.');
    if(p.mode==='enforce' && !me.permissions.has([P.ManageRoles,P.ModerateMembers])) throw new UserError('Para sancionar Timmy necesita Gestionar roles y Moderar miembros.');
    return ids;
}
async function savePolicy({store,guild,member,next,expected}) {
    const cfg=store.guild(guild.id), old=policyOf(cfg);
    if(!canConfigure(member,guild,cfg))throw new UserError('Solo el dueño real o el rol Admin configurado puede cambiar la jerarquía.');
    if(member.id!==guild.ownerId){
        if(Object.keys(next).some(k=>!['staff','mod','channel','mode','minutes','whitelist'].includes(k)))throw new UserError('Solo el dueño real puede cambiar el rol Admin.');
    }
    if (expected !== undefined && String(old.revision)!==String(expected)) throw new UserError('La configuración cambió. Recarga el panel.');
    const p={...old,...next};
    // A pure stop must work even if Discord roles or the notification channel are gone.
    const stopOnly=next.mode==='off' && Object.keys(next).length===1;
    const ids=stopOnly?[]:await validatePolicy(guild,p);
    // Recheck the delegated authority immediately before persistence.
    if(member.id!==guild.ownerId){
        const fresh=await guild.members.fetch({user:member.id,force:true});
        if(!canConfigure(fresh,guild,store.guild(guild.id)))throw new UserError('Ya no tienes el rol Admin autorizado.');
    }
    // Check revision again after asynchronous Discord permission checks.
    const current=store.guild(guild.id);
    if(policyOf(current).revision!==old.revision) throw new UserError('La configuración cambió. Recarga el panel.');
    if(ids.length) {
        const auto=automaticRoleIds(current);
        const reserved=[current.supportRole,current.verification?.applicantRole];
        if(ids.some(id=>auto.has(id)||reserved.includes(id)))
            throw new UserError('No uses roles de soporte, autorrol, recompensas o botones como rangos de esta jerarquía.');
    }
    p.revision=old.revision+1;
    store.patchGuild(guild.id,{staffPolicy:p});
    return p;
}
function auditAction(entry) {
    switch(entry.action) {
        case AuditLogEvent.MemberBanAdd: return ['banear',P.BanMembers];
        case AuditLogEvent.MemberBanRemove: return ['desbanear',P.BanMembers];
        case AuditLogEvent.MemberKick: return ['expulsar',P.KickMembers];
        case AuditLogEvent.MemberRoleUpdate: return entry.changes?.some(c=>['$add','$remove'].includes(c.key)) ? ['asignar o retirar roles',P.ManageRoles] : null;
        case AuditLogEvent.MemberUpdate: return entry.changes?.some(c=>c.key==='communication_disabled_until') ? ['aplicar o retirar timeout',P.ModerateMembers] : null;
        case AuditLogEvent.MessageDelete:
        case AuditLogEvent.MessageBulkDelete: return ['eliminar mensajes',P.ManageMessages];
        default: return null;
    }
}
function installAudit(client,store) {
    const seen=new ExpiringCache(10*60000,10000), serial=new Serial();
    client.on('guildAuditLogEntryCreate',(entry,guild)=>{
        serial.run(guild.id,async()=>{
            const p=policyOf(store.guild(guild.id));
            if(p.mode==='off' || !entry.id || seen.get(entry.id) || !entry.executorId || entry.executorId===guild.ownerId || entry.executorId===client.user?.id || p.whitelist.includes(entry.executorId)) return;
            if(!Number.isFinite(entry.createdTimestamp) || Math.abs(Date.now()-entry.createdTimestamp)>120000) return;
            const action=auditAction(entry); if(!action) return;
            seen.set(entry.id,true);
            let actor=await guild.members.fetch({user:entry.executorId,force:true}).catch(()=>null);
            if(!actor || actor.user?.bot) return;
            const level=rank(actor,guild,p);
            if(!['staff','mod'].includes(level) || grants[level].includes(action[1])) return;
            const reason='Rango '+level+' no autorizado para '+action[0]+'. Registro de auditoría '+entry.id+'.';
            const ch=await guild.channels.fetch(p.channel).catch(()=>null);
            if(!ch?.isTextBased()) return;
            // Never punish if we cannot first deliver a traceable warning.
            await ch.send({content:'⚠️ Timmy · Incidente confirmado por auditoría\nUsuario: <@'+actor.id+'>\nMotivo: '+reason,allowedMentions:{parse:[]}});
            if(p.mode!=='enforce') return;
            if(policyOf(store.guild(guild.id)).revision!==p.revision) return;
            actor=await guild.members.fetch({user:entry.executorId,force:true}).catch(()=>null);
            if(!actor || rank(actor,guild,p)!==level || policyOf(store.guild(guild.id)).revision!==p.revision) return;
            const me=await guild.members.fetchMe({force:true});
            if(policyOf(store.guild(guild.id)).revision!==p.revision) return;
            if(actor.permissions.has(P.Administrator) || !actor.manageable || !actor.moderatable || !me.permissions.has([P.ManageRoles,P.ModerateMembers])) {
                await ch.send({content:'No apliqué sanción automática: permisos o jerarquía insuficientes. Revisión del dueño necesaria.',allowedMentions:{parse:[]}}); return;
            }
            const removable=[...roleIds(p.staff),...roleIds(p.mod)].filter(id=>actor.roles.cache.has(id));
            if(!removable.length || removable.some(id=>!guild.roles.cache.get(id)?.editable)) return;
            try {
                // Timeout first: if it fails, do not remove roles.
                await actor.timeout(p.minutes*60000,reason);
                if(policyOf(store.guild(guild.id)).revision!==p.revision) {
                    await ch.send({content:'La jerarquía cambió durante el timeout. El timeout ya se aplicó y conservé los roles.',allowedMentions:{parse:[]}});
                    return;
                }
                await actor.roles.remove(removable,reason);
                await ch.send({content:'Timmy · Timeout de '+p.minutes+' min y retirada de rangos Staff/Mod confirmados. Motivo: '+reason,allowedMentions:{parse:[]}});
            } catch {
                await ch.send({content:'Timmy · Sanción incompleta; revisa el timeout y los roles manualmente. Motivo: '+reason,allowedMentions:{parse:[]}}).catch(()=>{});
            }
        }).catch(e=>console.warn('[STAFF AUDIT]',e.code||e.name));
    });
}
module.exports={roleIds,rank,restriction,policyOf,isProtected,canConfigure,savePolicy,auditAction,installAudit};
