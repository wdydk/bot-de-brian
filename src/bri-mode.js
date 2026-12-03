'use strict';
const {UserError,Serial,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const {ChannelType,WebhookType}=require('discord.js');
const words=new Map(Object.entries({hola:'ola',adiós:'adio',adios:'adio',que:'ke',qué:'ke',porque:'porke',porqué:'porke',bueno:'weno',buena:'wena',buenas:'wenas',buenos:'wenos',también:'tmb',tambien:'tmb',gracias:'grasias',quiero:'kiero',mucho:'muxo',mucha:'muxa',muchos:'muxos',muchas:'muxas',estoy:'toy',estás:'tas',estas:'tas',estamos:'tamos',verdad:'verda',sí:'si',hacer:'aser',hace:'ase',haciendo:'asiendo',hecho:'echo',haré:'are',ahora:'aora',pues:'pos',como:'komo',cómo:'komo',algo:'argo',para:'pa',nada:'nda',voy:'voi',vengo:'bengo',ver:'ber',veo:'beo',haber:'aber',ahh:'aah',jajaja:'jajsja'}));
// Preserve Discord mentions, emoji, timestamps, URLs, markdown code and spoiler content.
const protectedText=/(?:<@!?\d+>|<@&\d+>|<#\d+>|<a?:\w+:\d+>|<t:\d+(?::[tTdDfFR])?>|<\/[^>]+:\d+>|@everyone\b|@here\b|https?:\/\/[^\s<>]+|discord\.gg\/[^\s<>]+|\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|\|\|[\s\S]*?\|\|)/giu;
function transform(value){
 const source=String(value);
 let result='',last=0;
 const plain=s=>s.replace(/\p{L}+/gu,w=>{
  const lower=w.toLowerCase();
  if(words.has(lower))return words.get(lower);
  return lower.normalize('NFD').replace(/\p{M}/gu,'').replace(/^h(?=[aeiou])/u,'').replace(/qu(?=[ei])/gu,'k').replace(/c(?=[ei])/gu,'s').replace(/v/gu,'b').replace(/ll/gu,'y');
 });
 for(const match of source.matchAll(protectedText)){result+=plain(source.slice(last,match.index))+match[0];last=match.index+match[0].length;}
 return result+plain(source.slice(last));
}
function eligible(m){
 return Boolean(m.guild&&!m.author?.bot&&!m.webhookId&&!m.channel?.isThread?.()&&
  (m.channel?.type===undefined||[ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(m.channel.type))&&
  !m.attachments?.size&&!m.stickers?.size&&!m.poll&&!m.flags?.has?.('IsVoiceMessage')&&
  typeof m.content==='string'&&m.content.trim()&&!/^\s*[>/,]/u.test(m.content));
}
const required=[P.ViewChannel,P.SendMessages,P.ManageMessages,P.ManageWebhooks];
function permitted(channel,me){return Boolean(me&&channel.permissionsFor(me)?.has(required));}
const hookName='Timmy Bri';
async function resolveWebhook(channel,me){
 const hooks=await channel.fetchWebhooks();
 const own=hooks.find(h=>h.type===WebhookType.Incoming&&h.owner?.id===me.id&&h.channelId===channel.id&&h.name===hookName&&h.token);
 return own||await channel.createWebhook({name:hookName,reason:'Modo Bri voluntario'});
}
function chunks(text){
 // Discord webhook messages have a 2000 UTF-16 unit limit. Never split a surrogate pair.
 const result=[];let current='';
 for(const char of text){if(current.length+char.length>2000){result.push(current);current='';}current+=char;}
 if(current)result.push(current);
 return result;
}
function payloads(m){
 const name=String(m.member?.displayName||m.author?.globalName||m.author?.username||'Usuario').slice(0,80);
 const avatarURL=m.member?.displayAvatarURL?.({extension:'png',size:512})||m.author?.displayAvatarURL?.({extension:'png',size:512});
 let content=transform(m.content);
 // Incoming webhooks cannot send native replies; preserve the reference as a link.
 if(m.reference?.messageId&&m.reference.channelId===m.channel.id)content+=' \n-# https://discord.com/channels/'+m.guild.id+'/'+m.channel.id+'/'+m.reference.messageId;
 return chunks(content).map(part=>({content:part,username:name,...(avatarURL?{avatarURL}:{}),allowedMentions:{parse:[],repliedUser:false}}));
}
async function replaceMessage(m,webhook){
 const sent=[];
 try{
  for(const payload of payloads(m)){
   const copy=await webhook.send(payload);
   if(!copy?.id)throw new Error('Webhook did not confirm the message');
   sent.push(copy.id);
  }
 }catch{
  // If a long message only partially posts, remove our confirmed copies, not the original.
  for(const id of sent)await webhook.deleteMessage(id).catch(()=>{});
  return false;
 }
 if(!sent.length)return false;
 try{await m.delete();}
 catch(e){
  if(e?.code===10008)return true; // already deleted
  for(const id of sent)await webhook.deleteMessage(id).catch(()=>{});
  return false;
 }
 return true;
}
class BriMode{
 constructor(store){this.store=store;this.serial=new Serial();this.hooks=new ExpiringCache(5*60000,500);this.pending=new Map();}
 enabled(g,c,u){return this.store.guild(g).briUsers?.[c+':'+u]===true;}
 async preference(ctx,mode){
  if(!ctx.guild||ctx.channel.isThread?.()||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(ctx.channel.type))throw new UserError('Usa Bri en un canal normal de texto.');
  if(!['on','off','status'].includes(mode))throw new UserError('Usa >bri on|off|status.');
  const id=ctx.channel.id+':'+ctx.user.id,cfg=this.store.guild(ctx.guild.id);
  if(mode==='status')return this.enabled(ctx.guild.id,ctx.channel.id,ctx.user.id)?'Modo Bri activo para ti en este canal.':'Modo Bri apagado.';
  if(mode==='on'){
   const me=await ctx.guild.members.fetchMe();
   if(!permitted(ctx.channel,me))throw new UserError('Timmy necesita Ver canal, Enviar mensajes, Gestionar mensajes y Gestionar webhooks en este canal.');
   await this.serial.run(ctx.channel.id,async()=>{const hook=await resolveWebhook(ctx.channel,me);this.hooks.set(ctx.channel.id,hook);});
  }
  const users={...cfg.briUsers};if(mode==='on')users[id]=true;else delete users[id];
  this.store.patchGuild(ctx.guild.id,{briUsers:users});
  return mode==='on'?'Modo Bri activado. Timmy reemplazará tus mensajes de texto con tu foto y apodo, incluso si no cambia la ortografía. Usa >bri off para desactivarlo.':'Modo Bri desactivado.';
 }
 async handle(m){
  if(!eligible(m)||!this.enabled(m.guild.id,m.channel.id,m.author.id))return false;
  const key=m.channel.id,count=this.pending.get(key)||0;
  // Queue messages instead of discarding messages sent within a cooldown.
  if(count>=50)return false;
  this.pending.set(key,count+1);
  try{return await this.serial.run(key,async()=>{
   if(!this.enabled(m.guild.id,key,m.author.id))return false;
   const me=await m.guild.members.fetchMe().catch(()=>null);
   if(!permitted(m.channel,me))return false;
   let hook=this.hooks.get(key);
   try{
    if(!hook){hook=await resolveWebhook(m.channel,me);this.hooks.set(key,hook);}
    const ok=await replaceMessage(m,hook);
    if(!ok)this.hooks.delete(key);
    return ok;
   }catch{this.hooks.delete(key);return false;}
  });}finally{const remaining=(this.pending.get(key)||1)-1;if(remaining)this.pending.set(key,remaining);else this.pending.delete(key);}
 }
}
module.exports={BriMode,transform,eligible,replaceMessage,payloads,resolveWebhook,chunks};
