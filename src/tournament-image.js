'use strict';
const {renderPNG,avatarData}=require('./score-image');
const {panel,capacity}=require('./tournaments');
const {ExpiringCache,UserError}=require('./core');
const {P}=require('./permissions');
const avatars=new ExpiringCache(5*60000,2000);
async function identities(guild,t,profiles){
 const output={};
 // Bounded batches avoid a burst of Discord REST calls and CDN downloads.
 for(let i=0;i<t.players.length;i+=5)await Promise.all(t.players.slice(i,i+5).map(async uid=>{
  const member=guild.members.cache?.get(uid)||await guild.members.fetch({user:uid,force:true}).catch(()=>null);
  const url=member?.displayAvatarURL?.({size:128,extension:'png',forceStatic:true})||member?.user?.displayAvatarURL?.({size:128,extension:'png',forceStatic:true});
  let avatar=url&&avatars.get(url);
  if(url&&!avatar){avatar=await avatarData(url);if(avatar)avatars.set(url,avatar);}
  output[uid]={name:String(member?.displayName||member?.user?.username||profiles[uid]?.displayName||profiles[uid]?.username||'Jugador').slice(0,80),avatar:avatar||null};
 }));
 return output;
}
async function imagePayload(ctx,t,profiles){
 const payload=panel(t);
 if(!t)return payload;
 const data={name:t.name,prize:t.prize||'Sin premio anunciado',capacity:capacity(t),status:t.status,players:t.players,rounds:t.rounds,winner:t.winner||null,identities:await identities(ctx.guild,t,profiles)};
 const png=await renderPNG(data,'tournament');
 return {...payload,files:[{attachment:png,name:'tsb-torneo-'+t.id.slice(0,8)+'.png',description:'Tablero '+t.name+' · '+t.players.length+'/'+capacity(t)+' inscritos. '+t.status}]};
}
async function ensureBoardAccess(ctx){
 const me=await ctx.guild.members.fetchMe({force:true});
 if(!ctx.channel?.isTextBased?.()||ctx.channel.isThread?.()||!ctx.channel.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.AttachFiles,P.ReadMessageHistory]))throw new UserError('Timmy necesita Ver canal, Enviar mensajes, Adjuntar archivos y Leer historial en este canal.');
}
async function publishBoard(ctx,t,payload){
 if(t.messageId){
  let old;try{old=await ctx.channel.messages.fetch(t.messageId);}catch(error){if(error.code!==10008)throw error;}
  if(old){
   if(old.author?.id!==ctx.guild.client.user.id)throw new UserError('El mensaje guardado no pertenece a Timmy.');
   await old.edit({...payload,attachments:[],embeds:[]});return old;
  }
 }
 return ctx.channel.send(payload);
}
module.exports={imagePayload,publishBoard,ensureBoardAccess,identities};
