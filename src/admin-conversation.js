'use strict';
const {ChannelType}=require('discord.js');
const {UserError,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const {roleIds}=require('./staff-policy');
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const profiles={staff:['ManageMessages','ModerateMembers'],mod:['ManageMessages','ModerateMembers','KickMembers']};
const labels={ViewChannel:'Ver canal',ReadMessageHistory:'Leer historial',SendMessages:'Enviar mensajes',ManageMessages:'Gestionar mensajes',ModerateMembers:'Moderar miembros (timeout)',KickMembers:'Expulsar miembros',BanMembers:'Banear miembros',ViewAuditLog:'Ver registro de auditoría',AttachFiles:'Adjuntar archivos',EmbedLinks:'Insertar enlaces',AddReactions:'Añadir reacciones'};
const display=p=>p.map(k=>labels[k]||k).join(', ');
function clean(text,botId,required=false){
 let t=String(text||'').trim();const m=/^(?:(?:oye|hey|hola)\s+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/iu.exec(t);
 if((required&&!m)||(m?.[1]&&m[1]!==botId))return null;
 return (m?t.slice(m[0].length):t).replace(/^(?:ahora|por favor)[,\s]+/iu,'').trim();
}
function profile(text){const t=fold(text).replace(/[.!?]+$/u,'');return /^(?:(?:los )?permisos (?:de|del) )?(?:un )?(?:mod|moderador(?:es)?)$/u.test(t)?'mod':/^(?:(?:los )?permisos (?:de|del) )?(?:un )?staff$/u.test(t)?'staff':null;}
function parseCreate(text){
 const m=/^(?:cr[eé]a(?:me)?|haz(?:me)?|(?:me )?puedes crear(?:me)?|quiero crear)\s+(?:un )?rol\s+(?:llamad[oa]|que se llame|de nombre)\s+(.+?)\s*$/iu.exec(text);
 if(!m)return null;
 const tail=m[1].replace(/[.!?]+$/u,'').trim();
 const split=/^(.+?)\s+(?:y\s+)?(?:con\s+)?(?:los\s+)?permisos\s+(?:de|del)\s+(.+)$/iu.exec(tail);
 const name=(split?split[1]:tail).replace(/^["“«]|["”»]$/gu,'').trim();
 if(!name||name.length>80||/[@<>#\r\n]/u.test(name)||/\b(?:y|pero|con|para|que|sin)\b/iu.test(name))return null;
 if(split&&!profile(split[2]))return null;
 return {name,preset:split?profile(split[2]):null};
}
function channelRequest(text){
 const t=fold(text);
 if(!/^(?:agrega\w*|anad\w*|da\w*|dale|pon\w*|permite\w*|concede\w*)\b/u.test(t)||! /\brol\b/u.test(t)||! /\bcanal\b/u.test(t))return null;
 if(/\b(?:no|sin|excepto|menos|quita\w*|retira\w*|todos|everyone|si|cuando|pero|otro)\b/u.test(t))return null;
 const roles=[...text.matchAll(/<@&(\d{17,20})>/gu)].map(m=>m[1]);
 const channels=[...text.matchAll(/<#(\d{17,20})>/gu)].map(m=>m[1]);
 if(roles.length>1||channels.length>1)return null;
 if(!roles.length&&!/\b(?:el|ese|dicho|este) rol\s+(?:a|en|al)\b/u.test(t))return null;
 if(!channels.length&&!/\b(?:este|actual) canal\b/u.test(t))return null;
 let permissions=[];
 if(/\b(?:ver|acceder|entrar)\b/u.test(t))permissions.push('ViewChannel');
 if(/\b(?:leer|historial)\b/u.test(t))permissions.push('ReadMessageHistory');
 if(/\b(?:escribir|enviar|mandar|hablar)\b/u.test(t))permissions.push('SendMessages');
 if(/\b(?:administrador|administrar|banear|expulsar|gestionar|eliminar|moderar|voz|adjuntar|reacciones|solo|solamente|unicamente|exclusivamente|mencionar|enlaces|archivos|hilos|invitar|editar|webhooks|permisos de administrador)\b/u.test(t))return null;
 return {role:roles[0]||null,channel:channels[0]||null,permissions};
}
function createContext(){
 const pending=new ExpiringCache(300000,2000),recent=new ExpiringCache(600000,2000);
 const key=ctx=>[ctx.guild.id,ctx.channel.id,ctx.user.id].join(':');
 return {pending,recent,key};
}
async function inspectChannel(a,ctx,cfg,actor,me){
 const {guild}=ctx;
 const [role,ch]=await Promise.all([guild.roles.fetch(a.role,{force:true}),guild.channels.fetch(a.channel,{force:true})]);
 if(!role||role.id===guild.id||role.managed||role.permissions.has(P.Administrator)||roleIds(cfg.staffPolicy?.admin).includes(role.id))throw new UserError('Elige un rol normal, no un rol de administración o integración.');
 if(!role.editable||me.roles.highest.comparePositionTo(role)<=0||actor.id!==guild.ownerId&&actor.roles.highest.comparePositionTo(role)<=0)throw new UserError('El rol debe estar por debajo de Timmy y de tu rol más alto.');
 if(!ch||ch.guild.id!==guild.id||ch.type!==ChannelType.GuildText)throw new UserError('Elige un canal de texto de este servidor.');
 if(!ch.permissionsFor(actor)?.has([P.ViewChannel,P.ManageRoles])||!ch.permissionsFor(me)?.has([P.ViewChannel,P.ManageRoles,...a.permissions.map(k=>P[k])]))throw new UserError('Tú y Timmy necesitáis Gestionar permisos y acceso al canal; Timmy también necesita los permisos solicitados.');
 const old=ch.permissionOverwrites.cache.get(role.id);
 const before={allow:String(old?.allow.bitfield||0n),deny:String(old?.deny.bitfield||0n)};
 if(a.preview&&(a.preview.allow!==before.allow||a.preview.deny!==before.deny))throw new UserError('Los permisos del canal cambiaron. Solicita una vista previa nueva.');
 a.preview=before;
 return {role,ch};
}
async function applyChannel(a,ctx,cfg,actor,me){
 const {role,ch}=await inspectChannel(a,ctx,cfg,actor,me);
 await ch.permissionOverwrites.edit(role,Object.fromEntries(a.permissions.map(k=>[k,true])),{reason:'Timmy AI confirmado por '+ctx.user.id});
 return 'Actualicé '+role.name+' en #'+ch.name+': '+display(a.permissions)+'. Los demás permisos permanecen iguales.';
}
module.exports={profiles,display,clean,profile,parseCreate,channelRequest,createContext,inspectChannel,applyChannel};