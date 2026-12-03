'use strict';
const {UserError,Serial,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const {ChannelType,WebhookType}=require('discord.js');
const extremeWords=Object.freeze({"lo":"llo","la":"lla","los":"llos","las":"llas","el":"ell","ella":"eya","él":"el","ellos":"eyos","ellas":"eyas","yo":"llo","tú":"tu","tu":"tuu","me":"meh","mi":"mii","mí":"mii","te":"the","se":"she","sé":"she","si":"shi","sí":"shi","no":"ño","y":"i","o":"oh","a":"ah","e":"eh","u":"uh","en":"enn","de":"dee","del":"dell","un":"unn","una":"unna","es":"ez","era":"hera","eres":"erez","son":"zon","soy":"zoi","ser":"zer","sea":"zea","está":"ta","esta":"ta","eso":"ezo","esto":"ezto","ese":"eze","así":"azi","asi":"azi","pero":"pedo","bien":"vien","mal":"mall","muy":"mui","más":"maz","mas":"maz","menos":"menoz","con":"kon","sin":"zin","por":"poh","para":"pa","como":"komo","cómo":"komo","que":"ke","qué":"ke","porque":"porke","porqué":"porke","cuando":"kuando","cuándo":"kuando","donde":"dondhe","dónde":"dondhe","quien":"kien","quién":"kien","cual":"kual","cuál":"kual","cuanto":"kuanto","cuánto":"kuanto","hola":"ola","adiós":"adioz","adios":"adioz","bueno":"weno","buena":"wena","buenas":"wenaz","buenos":"wenoz","también":"tmbn","tambien":"tmbn","gracias":"grasiaz","quiero":"kiero","mucho":"muxo","mucha":"muxa","muchos":"muxoz","muchas":"muxaz","estoy":"toy","estás":"taz","estas":"taz","estamos":"tamoz","verdad":"berda","hacer":"azer","hace":"aze","haces":"azez","haciendo":"aziendo","hecho":"exo","haré":"are","ahora":"aora","pues":"pos","algo":"argo","nada":"ndah","voy":"voi","vengo":"bengo","ver":"ber","veo":"beo","haber":"aber","ahh":"aah","jajaja":"jajsja","mmm":"mmmm","di":"dii","dime":"dimhe","digo":"digoh","dijo":"dijoh","todo":"todoh","todos":"todoz","toda":"todah","todas":"todaz","tengo":"tengoh","tienes":"tienez","tiene":"tienhe","puedo":"puedoh","puede":"puedhe","puedes":"puedez","podemos":"podemoz","sabe":"zabe","sabes":"zabez","saber":"zaver","siento":"ziento","gusta":"guzta","gusto":"guzto","gente":"jente","amigo":"hamigo","amiga":"hamiga","amigos":"hamigoz","amigas":"hamigaz","bro":"vro","we":"ue","wey":"uei","ok":"oki","okay":"okai","vale":"bale","vamos":"bamoz","vaya":"baia","jugar":"jugah","juego":"juegoh","juegos":"juegoz","cosa":"koza","cosas":"kozaz","casa":"kaza","trabajo":"travajo","mensaje":"menzaje","mensajes":"menzajez","ortografía":"hortografia","ortografia":"hortografia","palabra":"palavrah","palabras":"palavraz","extrema":"ekstremha","extremo":"ekstremo","mañana":"mañaana","noche":"noxe","día":"diaa","dia":"diaa","hoy":"oi","ayer":"aier","aquí":"aki","aqui":"aki","ahí":"ai","ahi":"ai","allá":"aya","alla":"aya","ya":"ia","siempre":"ziempre","nunca":"nunka","mejor":"mejoh","pendejo":"pendejoh","pendeja":"pendejah","mierda":"mierdhah","joder":"jodeh","jaja":"jajs","xd":"xddd","lol":"loll","fuck":"fuk","hello":"helo"});
function extremeWord(word){
 const lower=word.toLowerCase().normalize('NFC');
 // Leave scripts other than Latin alone; preserve the meaning of non-Spanish text as much as possible.
 if(!/^[\p{Script=Latin}\p{M}]+$/u.test(lower))return word;
 let out=Object.hasOwn(extremeWords,lower)?extremeWords[lower]:lower.normalize('NFD').replace(/(n)\u0303/gu,'ñ').replace(/\p{M}/gu,'')
  .replace(/^h(?=[aeiou])/u,'')
  .replace(/ch|ll|qu(?=[ei])|gu(?=[ei])|[cbvszgy]/gu,(m,offset,s)=>({ch:'x',ll:'y',qu:'k',gu:'g',c:/[ei]/u.test(s[offset+1]||'')?'z':'k',b:'v',v:'b',s:'z',z:'s',g:/[ei]/u.test(s[offset+1]||'')?'j':'g',y:'ll'}[m]))
  .replace(/r$/u,'h');
 // Every ordinary Latin word receives an alteration, including words that lack a phonetic substitution.
 if(!out||out===lower){const vowel=/[aeiou]/u.exec(lower);out=vowel?lower.slice(0,vowel.index)+vowel[0]+lower.slice(vowel.index):lower+lower.at(-1);}
 // Keep the first capital if the author used it; don't introduce new words or change the intended meaning.
 return /^\p{Lu}/u.test(word)?out[0].toUpperCase()+out.slice(1):out;
}
// Preserve Discord mentions, emoji, timestamps, URLs, markdown code and spoiler content.
const protectedText=/(?:<@!?\d+>|<@&\d+>|<#\d+>|<a?:\w+:\d+>|<t:\d+(?::[tTdDfFR])?>|<\/[^>]+:\d+>|@everyone\b|@here\b|https?:\/\/[^\s<>]+|discord\.gg\/[^\s<>]+|\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|\|\|[\s\S]*?\|\|)/giu;
function transform(value){
 const source=String(value);
 let result='',last=0;
 const plain=s=>s.replace(/[\p{L}\p{M}]+/gu,extremeWord);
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
 // Animated avatars default to GIF in discord.js even with extension:'png'.
 // Use Discord's own static PNG rendition; webhook GIF avatars can render as the default icon.
 const avatarOptions={extension:'png',size:512,forceStatic:true};
 const avatarURL=m.member?.displayAvatarURL?.(avatarOptions)||m.author?.displayAvatarURL?.(avatarOptions);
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
async function resolveTarget(ctx,input){
 if(input!==undefined){
  const match=/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(input);
  if(!match)throw new UserError('Menciona a un usuario válido o usa su ID.');
  return match[1]||match[2];
 }
 if(!ctx.source?.reference?.messageId)return ctx.user.id;
 const ref=await ctx.source.fetchReference().catch(()=>null);
 if(!ref||ref.guild?.id!==ctx.guild.id||ref.channelId!==ctx.channel.id||!ref.author?.id||ref.author.bot||ref.webhookId)throw new UserError('Responde a un mensaje original de un miembro de este canal.');
 return ref.author.id;
}
async function authorizeTarget(ctx,id){
 if(id===ctx.user.id)return null;
 const actor=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
 if(actor.id!==ctx.guild.ownerId&&!actor.permissions.has(P.Administrator))throw new UserError('Solo el dueño o un administrador puede cambiar Bri de otra persona.');
 const target=await ctx.guild.members.fetch({user:id,force:true}).catch(()=>null);
 if(!target||target.user.bot)throw new UserError('Selecciona un miembro humano del servidor.');
 if(!ctx.channel.permissionsFor(target)?.has([P.ViewChannel,P.SendMessages]))throw new UserError('Ese miembro no puede escribir en este canal.');
 if(actor.id!==ctx.guild.ownerId&&(target.id===ctx.guild.ownerId||actor.roles.highest.comparePositionTo(target.roles.highest)<=0))throw new UserError('No puedes modificar Bri de un miembro con rango igual o superior.');
 return target;
}
class BriMode{
 constructor(store){this.store=store;this.serial=new Serial();this.hooks=new ExpiringCache(5*60000,500);this.pending=new Map();}
 enabled(g,c,u){return this.store.guild(g).briUsers?.[c+':'+u]===true;}
 async preference(ctx,mode,input){
  if(!ctx.guild||ctx.channel.isThread?.()||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(ctx.channel.type))throw new UserError('Usa Bri en un canal normal de texto.');
  if(!['on','off','status'].includes(mode))throw new UserError('Usa >bri on|off|status.');
  const targetId=await resolveTarget(ctx,input),target=await authorizeTarget(ctx,targetId);
  const id=ctx.channel.id+':'+targetId;
  const label=target?' para <@'+targetId+'>':' para ti';
  if(mode==='status')return 'Modo Bri '+(this.enabled(ctx.guild.id,ctx.channel.id,targetId)?'activo':'apagado')+label+' en este canal.';
  if(mode==='on'){
   const me=await ctx.guild.members.fetchMe();
   if(!permitted(ctx.channel,me))throw new UserError('Timmy necesita Ver canal, Enviar mensajes, Gestionar mensajes y Gestionar webhooks en este canal.');
   await this.serial.run(ctx.channel.id,async()=>{const hook=await resolveWebhook(ctx.channel,me);this.hooks.set(ctx.channel.id,hook);});
  }
  const users={...this.store.guild(ctx.guild.id).briUsers};if(mode==='on')users[id]=true;else delete users[id];
  this.store.patchGuild(ctx.guild.id,{briUsers:users});
  if(target)return 'Modo Bri '+(mode==='on'?'activado':'desactivado')+label+' en este canal.'+(mode==='on'?' Sus mensajes aparecerán con su foto y apodo. Puede desactivarlo con >bri off.':'');
  return mode==='on'?'Modo Bri activado. Timmy reemplazará tus mensajes de texto con tu foto y apodo, con ortografía extrema en todas las palabras de texto normal. Usa >bri off para desactivarlo.':'Modo Bri desactivado.';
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
module.exports={BriMode,transform,eligible,replaceMessage,payloads,resolveWebhook,chunks,resolveTarget,authorizeTarget};
