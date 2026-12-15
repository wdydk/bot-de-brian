'use strict';
const {randomUUID}=require('node:crypto');
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,InteractionContextType,MessageFlags}=require('discord.js');
const {UserError,ExpiringCache}=require('./core');
const {P}=require('./permissions');
const {createSocialFamily,familySettings,patchFamilySettings}=require('./social-family');
const {attachment,animeGif}=require('./social-gifs');
const labels={hug:['🤗','abrazo virtual','se dieron un abrazo virtual'],kiss:['💜','beso virtual','compartieron un beso virtual'],slap:['✋','bofetada de broma','aceptaron una bofetada de broma'],ship:['💞','pareja ficticia','aceptaron aparecer como pareja ficticia'],marry:['💍','matrimonio virtual','celebraron un matrimonio virtual'],adopt:['🧸','adopción virtual']};
const verbs=new Set(Object.keys(labels));
const familyVerbs=new Set(['marry','adopt']);
const userIdPattern=/^\d{17,20}$/u;
const ANIME_INTERACTIONS=Object.freeze(['hug','kiss','slap']);
const instantLabels={kill:['💀','KO ficticio','derrota de broma a'],hug:['🤗','Abrazo virtual','envía un abrazo virtual a'],kiss:['💜','Beso virtual','envía un beso virtual a'],slap:['✋','Bofetada de broma','lanza una bofetada ficticia a'],ship:['💞','Ship ficticio','imagina una pareja ficticia con']};
class SocialCenter{
 constructor(store,clock=Date.now){this.store=store;this.family=createSocialFamily(store);this.clock=clock;this.pending=new ExpiringCache(10*60000,3000);this.limit=new ExpiringCache(15000,3000);this.incoming=new ExpiringCache(60000,5000);this.pairs=new ExpiringCache(10*60000,5000);this.instantSender=new ExpiringCache(10000,5000);this.instantTarget=new ExpiringCache(20000,5000);}
 enabled(g){if(!this.store.guild(g).socialEnabled)throw new UserError('Social Center está desactivado en este servidor. El dueño puede activarlo con >socialconfig on o desde el panel.');}
 preferences(g){return g ? this.store.guild(g).socialOptOut : this.store.data?.socialDmOptOut;}
 optedOut(g,u){return this.preferences(g)?.[u]===true;}
 preference(g,u,mode){
  const scope=g?'en este servidor':'en mensajes directos';
  if(mode==='status')return this.optedOut(g,u)?`Tus interacciones sociales están desactivadas ${scope}.`:`Tus interacciones sociales están activas ${scope}.`;
  if(!['off','on'].includes(mode))throw new UserError('Usa on, off o status.');
  const previous=this.preferences(g),preferences={...previous};
  if(mode==='off')preferences[u]=true;else delete preferences[u];
  if(g)this.store.patchGuild(g,{socialOptOut:preferences});
  else{
   this.store.data.socialDmOptOut=preferences;
   try{this.store.save();}
   catch(error){
    if(previous===undefined)delete this.store.data.socialDmOptOut;
    else this.store.data.socialDmOptOut=previous;
    throw error;
   }
  }
  return mode==='off'?`Interacciones sociales desactivadas ${scope}.`:`Interacciones sociales activadas ${scope}.`;
 }
 instant(g,from,to,verb){
  if(!Object.hasOwn(instantLabels,verb))throw new UserError('Esta interacción requiere una solicitud.');
  if(!ANIME_INTERACTIONS.includes(verb)){
   if(!g)throw new UserError('Usa esta interacción en un servidor.');
   this.enabled(g);
  }
  if(from===to)throw new UserError('No puedes mencionarte a ti mismo.');
  if(this.optedOut(g,from)||this.optedOut(g,to))throw new UserError('Esta interacción no está disponible con esos miembros.');
  const senderKey=(g||'dm')+':'+from;
  const targetKey=g ? g+':'+to : senderKey+':'+to;
  if(this.instantSender.get(senderKey))throw new UserError('Espera 10 segundos entre interacciones.');
  if(this.instantTarget.get(targetKey))throw new UserError('Espera antes de interactuar con esa persona nuevamente.');
  const [emoji,title,action]=instantLabels[verb];
  const card=new EmbedBuilder().setColor(0xb8a5ff).setTitle(emoji+' '+title).setDescription('<@'+from+'> '+action+' <@'+to+'>.').setFooter({text:'Timmy Max · Interacción ficticia · /socialprivacy'});
  this.instantSender.set(senderKey,true);this.instantTarget.set(targetKey,true);
  const gif=attachment(verb);
  if(gif)card.setImage('attachment://'+gif.name);
  return {embeds:[card],...(gif?{files:[gif]}:{}),allowedMentions:{parse:[]}};
 }
 async animeInteraction(g,from,to,verb){
  const payload=this.instant(g,from,to,verb);
  const media=await animeGif(verb);
  if(this.optedOut(g,from)||this.optedOut(g,to))throw new UserError('Esta interacción no está disponible con esos miembros.');
  if(media){
   payload.embeds[0].setImage('attachment://'+media.attachment.name).setFooter({text:media.credit+' · /socialprivacy'});
   payload.files=[media.attachment];
  }
  return payload;
 }
 pair(g,u){return familySettings(this.store,g).socialMarriages?.[u]||null;}
 request(g,from,to,verb,channel=null){
  if(g===null){
   if(!familyVerbs.has(verb)||![from,to,channel].every(id=>typeof id==='string'&&userIdPattern.test(id)))throw new UserError('Elige a una persona en este mensaje directo.');
  }else this.enabled(g);
  if(from===to)throw new UserError('No puedes enviarte esta interacción a ti mismo. Menciona a otra persona.');
  if(!verbs.has(verb))throw new UserError('Interacción desconocida.');
  if(this.optedOut(g,from)||this.optedOut(g,to))throw new UserError('Esta interacción no está disponible con esos miembros.');
  const pair=g+':'+from+':'+to;
  if(this.pairs.get(pair))throw new UserError('Ya tienes una solicitud pendiente para esta persona.');
  const until=this.limit.get(g+':'+from);
  if(until&&until>this.clock())throw new UserError('Espera '+Math.ceil((until-this.clock())/1000)+' segundos antes de otra solicitud.');
  if(this.incoming.get(g+':'+to))throw new UserError('Esta persona recibió una solicitud recientemente. Intenta más tarde.');
  if(verb==='marry'&&(this.pair(g,from)||this.pair(g,to)))throw new UserError('Ya existe un matrimonio virtual.');
  if(verb==='adopt')this.family.validateAdoption(g,from,to);
  const id=randomUUID().slice(0,12);this.pending.set(g+':'+id,{from,to,verb,channel});this.pairs.set(pair,id);this.limit.set(g+':'+from,this.clock()+15000);this.incoming.set(g+':'+to,true);return id;
 }
 lookup(g,u,id){
  if(g!==null)this.enabled(g);
  const p=this.pending.get(g+':'+id);if(!p||p.to!==u||this.optedOut(g,p.from)||this.optedOut(g,p.to))throw new UserError('No hay solicitud vigente para ti. Puede haber caducado o ya haberse respondido.');return p;
 }
 cancel(g,id){
  const p=this.pending.get(g+':'+id);if(p){this.pending.delete(g+':'+id);const key=g+':'+p.from+':'+p.to;if(this.pairs.get(key)===id)this.pairs.delete(key);}
 }
 respond(g,u,id,accept){
  const p=this.lookup(g,u,id);
  if(accept&&p.verb==='marry'){if(this.pair(g,p.from)||this.pair(g,p.to))throw new UserError('Uno ya tiene matrimonio virtual.');const pairs={...familySettings(this.store,g).socialMarriages,[p.from]:p.to,[p.to]:p.from};patchFamilySettings(this.store,g,{socialMarriages:pairs});}
  if(accept&&p.verb==='adopt')this.family.adopt(g,p.from,p.to);
  this.cancel(g,id);return accept?p:null;
 }
 invitation(g,id,verb,sender,server){
  const [emoji,label]=labels[verb];
  const row=this.invitationButtons(g,id,'Aceptar y mostrar');
  const description=familyVerbs.has(verb)?'Al aceptar, el vínculo aparecerá en `/familia` en ese servidor.':'Tú decides si quieres participar.';
  const instructions='También puedes responder en privado desde ese servidor con `/socialreply accion:aceptar id:'+id+'` o `/socialreply accion:rechazar id:'+id+'`.';
  return {content:'Solicitud privada de '+sender+' en '+server+'. Si aceptas con el botón, Timmy podrá mostrar el resultado en el canal original. Rechazar es privado. Caduca en 10 minutos.\nID de solicitud: `'+id+'`\n'+instructions,embeds:[new EmbedBuilder().setColor(0xb8a5ff).setTitle(emoji+' '+label).setDescription(description)],components:[row],allowedMentions:{parse:[]}};
 }
 invitationButtons(scope,id,acceptLabel){
  const prefix=`tm:social:${scope}:${id}:`;
  return new ActionRowBuilder().addComponents(
   new ButtonBuilder().setCustomId(prefix+'yes').setLabel(acceptLabel).setStyle(ButtonStyle.Success),
   new ButtonBuilder().setCustomId(prefix+'no').setLabel('Rechazar').setStyle(ButtonStyle.Secondary)
  );
 }
 directInvitation(id,verb,from,to){
  const [emoji,label]=labels[verb];
  const embed=new EmbedBuilder().setColor(0xb8a5ff).setTitle(emoji+' '+label)
   .setDescription(`<@${from}> envió una solicitud a <@${to}>. El vínculo se guarda cuando la persona invitada acepta.`)
   .setFooter({text:'Timmy Max · Caduca en 10 minutos'});
  return {embeds:[embed],components:[this.invitationButtons('dm',id,'Aceptar')],allowedMentions:{parse:[]}};
 }
 celebration(result){
  const [emoji,label,description]=labels[result.verb];
  const message=result.verb==='adopt'?`<@${result.to}> se unió a la familia virtual de <@${result.from}>.`:
   `<@${result.from}> y <@${result.to}> ${description}.`;
  return new EmbedBuilder().setColor(0xb8a5ff).setTitle(emoji+' '+label).setDescription(message).setFooter({text:'Timmy Max · Social Center'});
 }
 async complete(guild,user,id,accept,{publish=true}={}){
  const p=this.lookup(guild.id,user,id);
  // Revalidate both members before accepting. No publication to another guild/channel.
  const target=await guild.members.fetch({user,force:true}).catch(()=>null);
  const sender=accept?await guild.members.fetch({user:p.from,force:true}).catch(()=>null):null;
  if(!target||accept&&!sender)throw new UserError('Uno de los miembros ya no está disponible.');
  const result=this.respond(guild.id,user,id,accept);
  if(!result)return 'Solicitud rechazada en privado.';
  const [,label]=labels[result.verb];
  let published=false;
  if(publish&&result.channel&&guild.channels?.fetch){
    try{
      const ch=await guild.channels.fetch(result.channel),me=await guild.members.fetchMe({force:true});
      if(ch?.guild?.id===guild.id&&ch.isTextBased()&&ch.permissionsFor(target)?.has(P.ViewChannel)&&ch.permissionsFor(sender)?.has(P.ViewChannel)&&ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks])){
        await ch.send({embeds:[this.celebration(result)],allowedMentions:{parse:[]}});published=true;
      }
    }catch{}
  }
  const familyNote=familyVerbs.has(result.verb)?' El vínculo aparece en `/familia`.':'';
  await sender.user.send({content:'Tu solicitud de '+label+' fue aceptada.'+familyNote,allowedMentions:{parse:[]}}).catch(()=>{});
  return published?'Interacción aceptada. Timmy mostró el resultado en el canal original.':'Interacción aceptada en privado.'+familyNote;
 }
 async handle(i,client){
  if(!i.isButton()||!i.customId?.startsWith('tm:social:'))return false;
  const m=/^tm:social:(\d{17,20}|dm):([a-f0-9]{8}-[a-f0-9]{3}):(yes|no)$/.exec(i.customId);
  if(!m||i.guildId||!client.user?.id||i.message?.author?.id!==client.user.id)throw new UserError('Solicitud inválida.');
  if(m[1]==='dm'){
   if(i.context!==InteractionContextType.PrivateChannel)throw new UserError('Usa esta solicitud en el mensaje directo donde se creó.');
   const pending=this.lookup(null,i.user.id,m[2]);
   if(pending.channel!==i.channelId)throw new UserError('Usa esta solicitud en el mensaje directo donde se creó.');
   await i.deferUpdate();
   let result;
   try{result=this.respond(null,i.user.id,m[2],m[3]==='yes');}
   catch(error){
    const content=error instanceof UserError?error.message:'No se pudo guardar la solicitud. Vuelve a intentarlo.';
    await i.followUp({content,flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}});
    return true;
   }
   await i.editReply({content:result?null:'Solicitud rechazada.',embeds:result?[this.celebration(result)]:[],components:[],allowedMentions:{parse:[]}});
   return true;
  }
  this.lookup(m[1],i.user.id,m[2]);
  await i.deferUpdate();
  const guild=client.guilds.cache.get(m[1]);if(!guild){await i.editReply({content:'El servidor no está disponible.',components:[],embeds:[]});return true;}
  try{const text=await this.complete(guild,i.user.id,m[2],m[3]==='yes');await i.editReply({content:text,components:[],embeds:[],allowedMentions:{parse:[]}});}
  catch(e){await i.editReply({content:e instanceof UserError?e.message:'No se pudo completar la solicitud.',components:[],embeds:[],allowedMentions:{parse:[]}});}
  return true;
 }
 divorce(g,u){const p=this.pair(g,u);if(!p)throw new UserError('No tienes matrimonio virtual.');const pairs={...familySettings(this.store,g).socialMarriages};delete pairs[u];if(pairs[p]===u)delete pairs[p];patchFamilySettings(this.store,g,{socialMarriages:pairs});}
}
module.exports={SocialCenter,ANIME_INTERACTIONS};
