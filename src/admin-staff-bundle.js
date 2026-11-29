'use strict';
const {ChannelType,OverwriteType}=require('discord.js');
const {UserError}=require('./core');
const {P}=require('./permissions');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/gu,' ').trim();
const wake=/^(?:(?:oye|hey|hola)\s+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/u;
function parseStaffBundle(text,{botId,requireAddress=false}={}){
    let t=fold(text);
    const a=wake.exec(t);
    if((requireAddress&&!a)||(a?.[1]&&a[1]!==botId))return null;
    if(a)t=t.slice(a[0].length);
    const header=/^(?:creame|crea|hazme|haz) un canal (?:privado )?llamado ([\p{L}\p{N} _-]{1,80}?) y (?:crea(?:me)?|haz(?:me)?) (?:1|2|un|dos) role?s? (?:uno )?llamado staff\s*:\s*/u.exec(t);
    if(!header)return null;
    const tail=t.slice(header[0].length);
    // Accept the enumerated preset only; never infer a privileged role from arbitrary prose.
    const expected=/^• gestionar mensajes \(borrar mensajes inapropiados o spam\)\.\s*• acceso a canales de staff y reportes\.\s*• evitar expulsiones o baneos directos al inicio\.\s*• moderador:\s*• aislar temporalmente \/ mutear miembros \(timeout\)\.\s*• expulsar \(kick\) y banear \(ban\) usuarios\.\s*• gestionar mensajes \(incluyendo borrar en masa o fijar mensajes\) y gestionar hilos\.\s*• ver el registro de auditoria \(audit log\) para rastrear acciones\.\s*y agregalos en ese canal que solo lo puedan ver ellos y aparte admins y owners[.!]?$/u;
    if(!expected.test(tail))return {kind:'staffBundle',problem:'Detecté un canal y roles de staff, pero hay permisos o condiciones que no pude interpretar con certeza. Escribe: Timmy, crea un canal privado llamado NOMBRE con roles Staff y Moderador.'};
    return {kind:'staffBundle',channel:header[1].trim()};
}
function parseStaffPreset(text,{botId,requireAddress=false}={}){
    let t=fold(text);const a=wake.exec(t);
    if((requireAddress&&!a)||(a?.[1]&&a[1]!==botId))return null;
    if(a)t=t.slice(a[0].length);
    const m=/^(?:crea(?:me)?|haz(?:me)?) un canal privado llamado ([\p{L}\p{N} _-]{1,80}?) con (?:los )?roles staff y moderador[.!]?$/u.exec(t);
    return m?{kind:'staffBundle',channel:m[1].trim()}:null;
}
const roleSpecs=()=>[
    {name:'Staff',permissions:[P.ManageMessages]},
    {name:'Moderador',permissions:[P.ModerateMembers,P.KickMembers,P.BanMembers,P.ManageMessages,P.PinMessages,P.ManageThreads,P.ViewAuditLog].filter(x=>typeof x==='bigint')}
];
const channelName=plan=>fold(plan.channel).replace(/[^ \p{L}\p{N}_-]/gu,'').replace(/ +/gu,'-').replace(/^-+|-+$/gu,'');
async function inspect(ctx,plan,cfg){
    const actor=await requireConfiguredAdmin(ctx,cfg);
    if(plan.problem)throw new UserError(plan.problem);
    const {guild}=ctx,me=await guild.members.fetchMe({force:true}),name=channelName(plan),specs=roleSpecs();
    if(!name||name.length>80||guild.roles.everyone.permissions.has(P.Administrator))throw new UserError('Nombre inválido o @everyone tiene Administrador.');
    if(!actor.permissions.has(P.Administrator)||!me.permissions.has([P.ManageRoles,P.ManageChannels,P.ViewChannel,P.SendMessages,P.ReadMessageHistory,...specs.flatMap(s=>s.permissions)]))throw new UserError('Timmy necesita Gestionar roles, Gestionar canales y los permisos que concederá.');
    const roles=await guild.roles.fetch();await guild.channels.fetch();
    if(guild.channels.cache.some(ch=>ch.name===name))throw new UserError('Ya existe un canal con ese nombre. No cambiaré sus permisos.');
    // Don't silently reuse or modify privileged existing roles or their memberships.
    for(const s of specs)if(roles.some(r=>fold(r.name)===fold(s.name)))throw new UserError('Ya existe el rol '+s.name+'. No lo modificaré ni duplicaré. Usa otro flujo para roles existentes.');
    return {name,specs,me};
}
async function executeStaffBundle(ctx,plan,cfg){
    const {name,specs,me}=await inspect(ctx,plan,cfg),{guild}=ctx;
    const created=[];
    try{
        for(const s of specs)created.push(await guild.roles.create({name:s.name,permissions:s.permissions,mentionable:false,hoist:false,reason:'Timmy: estructura Staff confirmada por '+ctx.user.id}));
        const allow=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory];
        const channel=await guild.channels.create({name,type:ChannelType.GuildText,permissionOverwrites:[
            {id:guild.id,type:OverwriteType.Role,deny:[P.ViewChannel]},
            ...created.map(role=>({id:role.id,type:OverwriteType.Role,allow})),
            {id:me.id,type:OverwriteType.Member,allow}
        ],reason:'Timmy: canal privado confirmado por '+ctx.user.id});
        return ctx.reply({content:'✅ Creé <#'+channel.id+'> y los roles '+created.map(r=>'<@&'+r.id+'>').join(' y ')+'. Staff: gestionar mensajes. Moderador: timeout, kick, ban, mensajes, hilos y auditoría. El dueño y quienes tienen Administrador conservan acceso. No asigné roles a personas, no cambié la jerarquía de Timmy ni otros canales. Para reportes existentes indica el canal exacto.',allowedMentions:{parse:[]}});
    }catch(e){
        // Do not delete roles after an ambiguous Discord API response.
        return ctx.reply({content:'No se confirmó toda la operación. Roles cuya creación sí se confirmó: '+(created.map(r=>'<@&'+r.id+'>').join(', ')||'ninguno')+'. Revisa roles y canales antes de reintentar. No asigné roles a personas.',allowedMentions:{parse:[]}});
    }
}
module.exports={parseStaffBundle,parseStaffPreset,inspect,executeStaffBundle,roleSpecs,channelName};
