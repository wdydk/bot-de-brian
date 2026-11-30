'use strict';
const {ChannelType}=require('discord.js');
const {P}=require('./permissions');
const {canUse}=require('./access');
const {UserError}=require('./core');
const {createPrivateChannel}=require('./private-channels');
const {ExpiringCache}=require('./core');
const {randomUUID}=require('node:crypto');
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
function suggestion(question){
 const q=fold(question);
 if(/\b(?:tickets?|tiket(?:s)?|tiquets?)\b/.test(q)&&/\b(?:panel|configur\w*|crea\w*|public\w*|hacer|haz\w*|activar)\b/.test(q))return 'ticket';
 if(/\bcanal(?:es)?\b/.test(q)&&/\b(?:crea\w*|crear|hacer|haz\w*|abre\w*|privad\w*|configur\w*)\b/.test(q))return 'channel';
 return null;
}
function requireAdmin(member,guild,cfg){
 if(!canUse({adminOnly:true,category:'Configuración'},{member,guild,staffPolicy:cfg.staffPolicy}))throw new UserError('Solo el dueño o un administrador autorizado puede realizar esta acción.');
}
function createGuidedActions({store,tickets,log}){
 const pending=new ExpiringCache(120000,1000);
 const id=s=>typeof s==='string'&&/^\d{17,20}$/.test(s);
 const validText=ch=>ch?.type===ChannelType.GuildText;
 function visible(ch,member){return Boolean(ch?.permissionsFor(member)?.has([P.ViewChannel,P.SendMessages]));}
 async function options(guild,member){
  const cfg=store.guild(guild.id);requireAdmin(member,guild,cfg);
  const [roles,channels]=await Promise.all([guild.roles.fetch(),guild.channels.fetch()]);
  const me=await guild.members.fetchMe({force:true});
  const configured=channels.get(cfg.ticketCategory)?.type===ChannelType.GuildCategory&&Boolean(roles.get(cfg.supportRole)&&cfg.supportRole!==guild.id&&!roles.get(cfg.supportRole).managed);
  return {guild:guild.name,ticketReady:configured,roles:[...roles.values()].filter(r=>r.id!==guild.id&&!r.managed&&!r.permissions.has(P.Administrator)).map(r=>({id:r.id,name:r.name})).slice(0,250),channels:[...channels.values()].filter(ch=>validText(ch)&&visible(ch,member)&&ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,P.ReadMessageHistory])).map(ch=>({id:ch.id,name:ch.name})).slice(0,500)};
 }
 async function prepare(guild,member,user,sessionKey,input){
  const cfg=store.guild(guild.id);requireAdmin(member,guild,cfg);
  let plan,summary;
  if(input.kind==='channel'){
   const name=fold(input.name).trim().replace(/[^\p{L}\p{N}_-]+/gu,'-').replace(/^-+|-+$/g,'');
   if(!name||name.length>100||!['admins','members'].includes(input.access))throw new UserError('Elige un nombre y quién puede acceder.');
   if(input.access==='members'){
    if(!id(input.role))throw new UserError('Selecciona un rol de miembros.');
    const roles=await guild.roles.fetch(),r=roles.get(input.role);
    if(!r||r.id===guild.id||r.managed||r.permissions.has(P.Administrator))throw new UserError('Selecciona un rol de miembros sin Administrador.');
    plan={kind:'channel',name,access:'members',role:r.id};
    summary='Crear #'+name+' privado para '+r.name+' (ver, leer historial y enviar mensajes). Dueño y administradores conservan acceso.';
   }else{plan={kind:'channel',name,access:'admins',role:null};summary='Crear #'+name+' privado, solo para el dueño y usuarios con Administrador de Discord.';}
  }else if(input.kind==='ticket'){
   if(!tickets||!id(input.channel))throw new UserError('Selecciona el canal del panel.');
   const opts=await options(guild,member);
   if(!opts.ticketReady)throw new UserError('Primero configura la categoría y el rol de soporte en Discord: /setup → Tickets.');
   if(!opts.channels.some(c=>c.id===input.channel))throw new UserError('No tienes acceso a ese canal o Timmy carece de permisos.');
   const ch=opts.channels.find(c=>c.id===input.channel);
   plan={kind:'ticket',channel:ch.id,category:cfg.ticketCategory,support:cfg.supportRole};
   summary=(cfg.ticketPanelChannel===ch.id&&cfg.ticketPanelMessage?'Actualizar':'Publicar')+' el panel de tickets en #'+ch.name+'.';
  }else throw new UserError('Acción no admitida.');
  const token=randomUUID();pending.set(token,{guild:guild.id,user:user.id,sessionKey,plan});return {token,summary};
 }
 async function confirm(guild,member,user,sessionKey,token){
  const cfg=store.guild(guild.id);requireAdmin(member,guild,cfg);
  const item=pending.get(token);
  if(!item||item.guild!==guild.id||item.user!==user.id||item.sessionKey!==sessionKey)throw new UserError('La confirmación expiró o no es válida. Prepara la acción otra vez.');
  pending.delete(token);
  const plan=item.plan;
  if(plan.kind==='channel'){
   let answer;
   await createPrivateChannel({guild,user,reply:async payload=>{answer=payload.content;}},plan,cfg);
   await log?.(guild,'Canal privado creado desde Timmy AI Web',{actor:user});
   const channelId=/<#(\d{17,20})>/.exec(answer||'')?.[1];
   return {answer:(answer||'Canal creado.').replace(/<#\d{17,20}>/,'#'+plan.name),...(channelId?{url:'https://discord.com/channels/'+guild.id+'/'+channelId}:{})};
  }
  if(!tickets||cfg.ticketCategory!==plan.category||cfg.supportRole!==plan.support)throw new UserError('Cambió la configuración de tickets. Revisa y confirma otra vez.');
  const opts=await options(guild,member);
  if(!opts.ticketReady||!opts.channels.some(c=>c.id===plan.channel))throw new UserError('Los permisos o la configuración cambiaron.');
  const channel=await guild.channels.fetch(plan.channel);
  if(!validText(channel)||!visible(channel,member))throw new UserError('Canal no disponible.');
  const result=await tickets.panel(channel,member);
  await log?.(guild,'Panel de tickets publicado desde Timmy AI Web',{actor:user,channel});
  return {answer:'Panel de tickets listo en #'+channel.name+'.',url:'https://discord.com/channels/'+guild.id+'/'+channel.id+'/'+result.id};
 }
 return {options,prepare,confirm};
}
module.exports={suggestion,createGuidedActions};
