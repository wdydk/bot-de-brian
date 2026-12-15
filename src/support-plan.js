'use strict';
const {ChannelType}=require('discord.js');
const {clean}=require('./admin-conversation');
const {P}=require('./permissions');
const {UserError,Serial}=require('./core');
const {guardSelfAssignable}=require('./delegation');
// A channel can already have Discord permissions before its ticket reaches the store.
// Keep normal openings and configuration changes (including rollback) in the same queue.
const supportQueue = new Serial();
function withSupport(guildId, task) {
    return supportQueue.run(guildId, task);
}
function checkChange(guildId, cfg, data, role, category) {
    guardSelfAssignable(role, cfg);
    if (cfg.supportRole === role && cfg.ticketCategory === category) return;
    const open = Object.values(data.tickets || {}).some(ticket =>
        ticket?.guildId === guildId && !ticket.competitive && !ticket.extraPanelId &&
        !ticket.closedAt && ticket.status !== 'closed');
    if (open) throw new UserError('Cierra los tickets de soporte abiertos antes de cambiar el rol o la categoría. Los permisos actuales se conservaron.');
}
function saveSupport(store, guildId, role, category) {
    checkChange(guildId, store.guild(guildId), store.data, role, category);
    store.patchGuild(guildId, { supportRole: role, ticketCategory: category });
}
function request(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));if(t===null)return null;
 const m=/^(?:prepara|configura|habilita|crea)\s+(?:el\s+)?(?:soporte|tickets?)\s+con\s+<@&(\d{17,20})>\s+y\s+(?:usa|utiliza|reutiliza)\s+(?:mi\s+|el\s+)?canal\s+<#(\d{17,20})>[.!]?$/iu.exec(t);
 return m?{role:m[1],channel:m[2]}:null;
}
async function inspect(guild,member,cfg,data,req){
 const role=await guild.roles.fetch(req.role,{force:true}),channel=await guild.channels.fetch(req.channel,{force:true}),me=await guild.members.fetchMe({force:true});
 if(!role||role.id===guild.id||role.managed||role.permissions.has(P.Administrator))throw new UserError('Selecciona un rol de soporte específico, sin Administrador.');
 if(!channel||channel.type!==ChannelType.GuildText||!channel.permissionsFor(member)?.has([P.ViewChannel,P.SendMessages])||!channel.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,P.ReadMessageHistory]))throw new UserError('No puedo publicar en el canal de soporte indicado.');
 const category=await guild.channels.fetch(cfg.ticketCategory||channel.parentId||'0',{force:true}).catch(()=>null);
 if(category?.type!==ChannelType.GuildCategory||!category.permissionsFor(me)?.has([P.ViewChannel,P.ManageChannels,P.ManageRoles]))throw new UserError('Configura una categoría de tickets válida con /setup. Timmy debe poder gestionar canales y permisos.');
 if(guild.roles.everyone.permissions.has(P.Administrator))throw new UserError('@everyone tiene Administrador. No se puede garantizar privacidad.');
 if(cfg.ticketPanelChannel&&cfg.ticketPanelChannel!==channel.id&&cfg.ticketPanelMessage)throw new UserError('Ya hay un panel de soporte en otro canal. No crearé un segundo panel.');
 const everyone=channel.permissionsFor(guild.roles.everyone);
 const roles=await guild.roles.fetch();
 checkChange(guild.id,cfg,data,role.id,category.id);
 const canOpen=[...roles.values()].filter(r=>r.id!==guild.id&&!r.managed&&channel.permissionsFor(r)?.has([P.ViewChannel,P.ReadMessageHistory])).map(r=>r.id).sort();
 const fingerprint=ch=>[ch.name,ch.parentId||null,[...ch.permissionOverwrites.cache.values()].map(o=>[o.id,String(o.allow.bitfield),String(o.deny.bitfield)]).sort()];
 const permissionState=JSON.stringify([fingerprint(channel),fingerprint(category),[...roles.values()].map(r=>[r.id,String(r.permissions.bitfield)]).sort()]);
 const plan={role:role.id,channel:channel.id,category:category.id,before:JSON.stringify([cfg.supportRole,cfg.ticketCategory,cfg.ticketPanelChannel,cfg.ticketPanelMessage]),permissionState,access:everyone?.has([P.ViewChannel,P.ReadMessageHistory])?'@everyone puede ver y leer el panel; cualquier miembro con acceso efectivo puede solicitar soporte':'Roles que por sí solos pueden ver y leer el panel: '+(canOpen.slice(0,12).map(id=>'<@&'+id+'>').join(', ')||'ninguno detectado')+(canOpen.length>12?' y otros '+(canOpen.length-12):'')+'. Permisos individuales y combinaciones de roles pueden variar'};
 return plan;
}
function summary(p){return 'Reutilizar <#'+p.channel+'> como panel de soporte.\n'+p.access+'.\nTickets privados en <#'+p.category+'>: el solicitante, <@&'+p.role+'> y Timmy tendrán acceso. Dueño y administradores de Discord conservan acceso; otros roles con acceso efectivo deben revisarse. No se cambia el canal existente ni sus permisos. El equipo con Gestionar canales puede gestionar tickets que pueda ver.';}
function apply({guild,member,store,tickets,plan}){
    return withSupport(guild.id, async () => {
        const cfg=store.guild(guild.id),checked=await inspect(guild,member,cfg,store.data,plan);
        if(JSON.stringify(checked)!==JSON.stringify(plan))throw new UserError('Cambió la configuración o los permisos. Prepara el plan otra vez.');
        const old={supportRole:cfg.supportRole,ticketCategory:cfg.ticketCategory};
        const channel=await guild.channels.fetch(plan.channel,{force:true});
        saveSupport(store,guild.id,plan.role,plan.category);
        try{await tickets.panel(channel,member);}
        catch(error){store.patchGuild(guild.id,old);throw error;}
        return 'Panel de soporte listo en <#'+plan.channel+'>. No se duplicó el canal.';
    });
}
module.exports={request,inspect,summary,apply,withSupport,saveSupport};
