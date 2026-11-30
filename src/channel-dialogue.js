'use strict';
const {ChannelType}=require('discord.js');
const {UserError,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const {clean}=require('./admin-conversation');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const styleRe=/(?:\s+)(?:con\s+)?(?:estilo\s+(?:de\s+texto\s+)?|letras\s+)(aesthetic|astetic|asthetic|estetic[oa]|minimalista|gamer|gaming|elegante|gotic[oa])[.!]?$/iu;
const rolesRe=/^(?:para\s+)?(?:el\s+)?(?:rol(?:e)?\s+)?(<@&\d{17,20}>|@?[\p{L}\p{N}_ -]{1,60})[.!]?$/u;
function styled(value,style){
 const base=value.normalize('NFKC').trim().replace(/^["«“]|["»”]$/gu,'').toLowerCase().replace(/\s+/gu,'-');
 if(!base||base.length>75||/[@<>#\r\n\u0000-\u001f]/u.test(base))throw new UserError('Nombre de canal inválido.');
 const s=fold(style);
 return /^(?:aesthetic|astetic|asthetic|estetic[oa]|elegante)$/.test(s)?'✦・'+base:/^(?:gamer|gaming)$/.test(s)?'⚔・'+base:/^gotic[oa]$/.test(s)?'†・'+base:base;
}
function parse(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));if(t===null)return null;
 const f=fold(t);
 if(/^(?:no|como|que|dime|explica|imagina|si)\b/u.test(f))return null;
 const m=/^(?:renombra\w*|modifica\w*|cambia\w*|edita\w*)\s+(?:el\s+|la\s+)?(?:nombre\s+(?:del?|de la)\s+)?(?:canal|categoria)\s+(<#\d{17,20}>|#[\p{L}\p{N}_-]+|[\p{L}\p{N}_-]+)\s+(?:por|a|como|que se llame)\s+(.+)$/iu.exec(t);
 if(m){
  const style=styleRe.exec(m[2]),name=(style?m[2].slice(0,style.index):m[2]).replace(/[.!]+$/u,'').trim();
  if(/\b(?:y|pero|sin|excepto|permisos|privado|publico|mueve|elimina|estilo)\b/u.test(fold(name)))return null;
  return {kind:'rename',channel:m[1].replace(/^<#|>$|^#/gu,''),name:styled(name,style?.[1])};
 }
 const noPerm=/^(?:haz(?:me)?|crea(?:me)?)\s+(?:un\s+)?rol(?:e)?\s+(?:(?:llamad[oa]|de nombre)\s+)?([\p{L}\p{N}_ -]{1,60}?)\s+sin permisos(?: adicionales)?[.!]?$/iu.exec(t);
 if(noPerm&&!/\b(?:y|pero|excepto|no|con)\b/u.test(fold(noPerm[1])))return {kind:'emptyRole',name:noPerm[1].trim()};
 const make=/^(?:haz(?:me)?|crea(?:me)?|abre(?:me)?)\s+(?:un\s+)?canal\s+(?:de\s+)?(?:bienvenida|welcome)[.!]?$/u.exec(f);
 if(make)return {kind:'start',name:'bienvenida'};
 const privateReq=/^(?:haz(?:me)?|crea(?:me)?|abre(?:me)?)\s+(?:un\s+)?canal\s+privado\s+para\s+(.+)$/iu.exec(t);
 if(privateReq&&rolesRe.test(privateReq[1])&&!/\b(?:y|pero|excepto|sin|no)\b/u.test(fold(privateReq[1])))return {kind:'audience',role:privateReq[1]};
 return null;
}
async function roleFor(guild,value){
 const key=value.replace(/^<@&|>$|^@/gu,'').trim(),roles=[...(await guild.roles.fetch()).values()];
 if(/^(?:everyone|here)$/u.test(fold(key)))throw new UserError('Elige un rol de miembros, no @everyone ni @here.');
 const matches=roles.filter(r=>/^\d{17,20}$/u.test(key)?r.id===key:fold(r.name)===fold(key));
 if(matches.length>1)throw new UserError('Hay varios roles llamados '+key+'. Selecciona la mención exacta.');
 const role=matches[0];
 if(role&&(role.id===guild.id||role.managed||role.permissions.has(P.Administrator)))throw new UserError('Selecciona un rol normal, sin Administrador.');
 return {role,key};
}
const create=(name,role)=>({kind:'plan',actions:[{type:'create_channel',name,channelType:'text',visibility:'private',access:role?[{role:role.id,permissions:['ViewChannel','ReadMessageHistory','SendMessages']}]:[],category:null,topic:''}]});
class ChannelDialogue{
 constructor(){this.pending=new ExpiringCache(300000,1000);}
 key(ctx){return [ctx.guild.id,ctx.channel.id,ctx.user.id].join(':');}
 async route(ctx,cfg,text,options,preview){
  const t=clean(text,options.botId,Boolean(options.requireAddress));if(t===null)return false;
  const key=this.key(ctx),old=this.pending.get(key),request=parse(text,options),f=fold(t);
  const linked=old&&old.messageId&&ctx.source?.reference?.messageId===old.messageId;
  if(!request&&!linked)return false;
  if(!request&&!/^(?:privado|publico|cancelar|cancela|solo (?:para )?administradores)[.!]?$/u.test(f)&&!(old?.stage==='audience'&&rolesRe.test(t)))return false;
  await requireConfiguredAdmin(ctx,cfg);
  const ask=async(d,message)=>{const sent=await ctx.reply(message);this.pending.set(key,{...d,messageId:sent?.id||null});return true;};
  if(request?.kind==='emptyRole'){
   await preview(ctx,{kind:'plan',actions:[{type:'create_role',name:request.name,permissions:[]}]});return true;
  }
  if(request?.kind==='rename'){
   const channels=[...(await ctx.guild.channels.fetch()).values()].filter(Boolean);
   const matches=channels.filter(c=>c.id===request.channel||fold(c.name)===fold(request.channel));
   if(matches.length!==1)throw new UserError(matches.length?'Hay varios canales con ese nombre. Menciona el exacto.':'No encontré ese canal en este servidor.');
   await preview(ctx,{kind:'plan',actions:[{type:'rename_channel',channel:matches[0].id,name:request.name}]});return true;
  }
  if(request?.kind==='start')return ask({name:request.name,stage:'visibility'},'Prepararé #'+request.name+'. ¿Público o privado? Responde a este mensaje; recordaré el nombre.');
  if(!request&&/^(?:cancelar|cancela)[.!]?$/u.test(f)){this.pending.delete(key);await ctx.reply('Cancelado. No hice cambios.');return true;}
  if(!request&&old.stage==='visibility'){
   if(/^publico[.!]?$/u.test(f)){await preview(ctx,{kind:'plan',actions:[{type:'create_channel',name:old.name,channelType:'text',visibility:'public',access:[],category:null,topic:''}]});this.pending.delete(key);return true;}
   if(/^privado[.!]?$/u.test(f))return ask({...old,stage:'audience'},'Perfecto: #'+old.name+' será privado. ¿Qué rol puede entrar? Escribe su nombre o mención, o «solo administradores».');
   return false;
  }
  if(!request&&old.stage==='audience'&&/^(?:privado|publico)[.!]?$/u.test(f))return ask(old,'#'+old.name+' está pendiente. Indica el rol que puede acceder, o «solo administradores».');
  if(!request&&old.stage==='audience'&&/^solo (?:para )?administradores[.!]?$/u.test(f)){await preview(ctx,create(old.name,null));this.pending.delete(key);return true;}
  const reference=request?.kind==='audience'?request.role:rolesRe.exec(t)?.[1];
  if(!reference)return false;
  // New standalone requests keep legacy handling unless an exact pending dialogue or a missing typed role is involved.
  if(!old&&/^(?:solo (?:para )?)?administradores?$/u.test(fold(reference)))return false;
  const {role,key:roleName}=await roleFor(ctx.guild,reference);
  if(!old&&role&&request?.kind==='audience')return false;
  if(!role&&/^\d{17,20}$/u.test(roleName))throw new UserError('Ese rol ya no existe. Elige otro rol del servidor.');
  const name=old?.name||styled(role?.name||roleName);
  if(!role){
   const message='❌ El rol «'+roleName+'» todavía no existe. Pídeme «crea un rol llamado '+roleName+' sin permisos» y confirma su creación; después dime «Timmy, crea un canal privado para @'+roleName+'».';
   if(old)return ask({name,stage:'audience'},message+' Conservaré #'+name+' durante cinco minutos.');
   await ctx.reply(message);return true;
  }
  await preview(ctx,create(name,role));this.pending.delete(key);return true;
 }
}
module.exports={parse,styled,roleFor,ChannelDialogue};
