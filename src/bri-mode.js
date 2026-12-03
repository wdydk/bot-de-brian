'use strict';
const {UserError,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const words={hola:'ola',que:'ke',qué:'ké',porque:'porke',porqué:'porké',bueno:'weno',buena:'wena',también:'tmb',tambien:'tmb',gracias:'grasias',quiero:'kiero',mucho:'muxo',muchas:'muxas',estoy:'toy',estás:'tas',estas:'tas',estamos:'tamos',verdad:'verda',amigo:'amiguito',no:'ño',sí:'sipi',si:'si',hacer:'aser',hecho:'echo',ahora:'aora',pues:'pos'};
function transform(value){return String(value).replace(/\p{L}+/gu,w=>words[w.toLowerCase()]||w);}
function eligible(m){
 return Boolean(m.guild&&!m.author?.bot&&!m.webhookId&&!m.channel?.isThread?.()&&!m.reference&&!m.attachments?.size&&!m.stickers?.size&&!m.embeds?.length&&m.content?.length<=1500&&m.content?.trim()&&!/[@<>#\x60]|https?:|discord\.gg|^\s*[/!>,.]/iu.test(m.content));
}
async function replaceMessage(m){
 const changed=transform(m.content);if(changed===m.content)return false;
 // Never remove the source unless Discord has acknowledged the replacement.
 try{
  const name=String(m.member?.displayName||m.author.username||'Usuario').replace(/[\r\n*_~|\x60<>@]/g,'').slice(0,80);
  const posted=await m.channel.send({content:'**'+name+' · modo Bri:** '+changed,allowedMentions:{parse:[]}});
  if(!posted?.id)return false;
 }catch{return false;}
 try{await m.delete();}catch{/* Keep the source when deletion fails. */}
 return true;
}
class BriMode{
 constructor(store){this.store=store;this.limit=new ExpiringCache(1500,5000);}
 enabled(g,c,u){return this.store.guild(g).briUsers?.[c+':'+u]===true;}
 preference(ctx,mode){
  if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa Bri en un canal normal.');
  if(!['on','off','status'].includes(mode))throw new UserError('Usa >bri on|off|status.');
  const id=ctx.channel.id+':'+ctx.user.id,cfg=this.store.guild(ctx.guild.id);
  if(mode==='status')return this.enabled(ctx.guild.id,ctx.channel.id,ctx.user.id)?'Modo Bri activo para ti en este canal.':'Modo Bri apagado.';
  const users={...cfg.briUsers};if(mode==='on')users[id]=true;else delete users[id];
  this.store.patchGuild(ctx.guild.id,{briUsers:users});
  return mode==='on'?'Modo Bri activado para tus mensajes en este canal. Timmy publicará una copia marcada antes de intentar borrar el original. Usa >bri off para desactivarlo.':'Modo Bri desactivado.';
 }
 async handle(m){
  if(!eligible(m)||!this.enabled(m.guild.id,m.channel.id,m.author.id))return false;
  const key=m.guild.id+':'+m.author.id;
  if(this.limit.get(key))return false;
  const me=await m.guild.members.fetchMe().catch(()=>null);
  if(!me||!m.channel.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.ManageMessages]))return false;
  this.limit.set(key,true);
  return replaceMessage(m);
 }
}
module.exports={BriMode,transform,eligible,replaceMessage};
