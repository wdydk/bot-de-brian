'use strict';
const { ChannelType, OverwriteType } = require('discord.js');
const { UserError } = require('./core');
const { P } = require('./permissions');
const { requireConfiguredAdmin } = require('./ai-role-actions');
const fold = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const wake = /^(?:(?:oye|hey|hola)\s+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/u;
const make = '(?:creame|crea|hazme|haz)';
const namePattern = '[\\p{L}\\p{N} _-]{1,80}?';
function parseAdminBuild(text,{botId,requireAddress=false}={}) {
    let t=fold(text).replace(/\s+/gu,' ');
    const a=wake.exec(t);
    if ((requireAddress&&!a)||(a?.[1]&&a[1]!==botId)) return null;
    if(a)t=t.slice(a[0].length);
    const compound=new RegExp('^'+make+' un canal privado llamado ('+namePattern+') y '+make+' un role? llamado ('+namePattern+') (?:y )?que tenga permisos de staff(?:\\s*•\\s*gestionar mensajes \\(borrar mensajes inapropiados o spam\\)\\.\\s*•\\s*acceso a canales de staff y reportes\\.\\s*•\\s*evitar expulsiones o baneos directos al inicio\\.)?$', 'u').exec(t);
    if(compound) return {kind:'staff',channel:compound[1].trim(),role:compound[2].trim()};
    const voice=new RegExp('^'+make+' un role? llamado ('+namePattern+') (?:y )?que tenga permisos de (?:mutear|silenciar) (?:o|y) (?:expulsar|desconectar) a gente de un (?:vc|canal de voz)[.!]?$', 'u').exec(t);
    if(voice) return {kind:'voice',role:voice[1].trim()};
    return null;
}
async function executeAdminBuild(ctx,plan,cfg) {
    await requireConfiguredAdmin(ctx,cfg);
    const {guild}=ctx;
    if(!['staff','voice'].includes(plan.kind)||!new RegExp('^'+namePattern+'$','u').test(plan.role)||/^(?:everyone|here|admin(?:istrador)?|mod)$/u.test(plan.role))throw new UserError('Nombre o tipo de rol no válido.');
    const bits=plan.kind==='staff'?[P.ManageMessages]:[P.MuteMembers,P.MoveMembers];
    const me=await guild.members.fetchMe({force:true});
    if(!me.permissions.has([P.ManageRoles,...bits]))throw new UserError('A Timmy le faltan los permisos de gestión de roles solicitados.');
    if(plan.kind==='staff'&&(!me.permissions.has(P.ManageChannels)||guild.roles.everyone.permissions.has(P.Administrator)))throw new UserError('No puedo garantizar un canal privado con estos permisos.');
    const name=plan.channel?.replace(/\s+/gu,'-');
    const roles=await guild.roles.fetch();
    if(roles.some(r=>fold(r.name)===plan.role))throw new UserError('Ya existe ese rol. No lo modifiqué.');
    if(plan.kind==='staff'){
        await guild.channels.fetch();
        if(guild.channels.cache.some(c=>c.name===name))throw new UserError('Ya existe ese canal. No modifiqué sus permisos.');
    }
    const role=await guild.roles.create({name:plan.role,permissions:bits,mentionable:false,hoist:false,reason:'Construcción solicitada por '+ctx.user.id});
    let channel;
    if(plan.kind==='staff'){
        try{
            channel=await guild.channels.create({name,type:ChannelType.GuildText,permissionOverwrites:[
                {id:guild.id,type:OverwriteType.Role,deny:[P.ViewChannel]},
                {id:role.id,type:OverwriteType.Role,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageMessages]},
                {id:me.id,type:OverwriteType.Member,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]}
            ],reason:'Canal privado solicitado por '+ctx.user.id});
        }catch(error){
            // Do not delete a role if Discord may have accepted the channel creation.
            return ctx.reply({content:'Creé <@&'+role.id+'>, pero Discord no confirmó el canal privado. Revisa los canales antes de reintentar. No asigné el rol a nadie.',allowedMentions:{parse:[]}});
        }
    }
    return ctx.reply({content:channel?'Creé <@&'+role.id+'> y <#'+channel.id+'>. Staff puede gestionar mensajes; no tiene permisos de expulsar ni banear. No modifiqué canales de reportes existentes ni configuré la jerarquía Staff automáticamente. Indica el canal de reportes exacto para revisarlo.':'Creé <@&'+role.id+'> con Silenciar miembros y Mover miembros (permite desconectar del VC). No concede expulsar del servidor ni banear.',allowedMentions:{parse:[]}});
}
module.exports={parseAdminBuild,executeAdminBuild};
