'use strict';
const {randomUUID}=require('node:crypto');
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelSelectMenuBuilder,RoleSelectMenuBuilder,ChannelType,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags}=require('discord.js');
const {UserError,ExpiringCache,Serial}=require('./core');
const {canConfigure}=require('./staff-policy');
const {P}=require('./permissions');
const {guardSelfAssignable}=require('./delegation');
const {clean}=require('./admin-conversation');
const idPattern=/^[a-f0-9-]{36}$/;
const row=x=>new ActionRowBuilder().addComponents(x);
const text=(id,label,style,max)=>new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(true).setMaxLength(max);
function questions(value){
 const list=String(value).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!list.length||list.length>3||list.some(x=>x.length>45))throw new UserError('Escribe entre 1 y 3 preguntas, una por línea, de hasta 45 caracteres.');
 return list;
}
function request(value,botId){
 const s=clean(value,botId,true);
 return s!==null&&/^(?:crea|haz|configura|prepara|quiero crear)\s+(?:un\s+)?(?:panel\s+de\s+)?tickets?\s+(?:extra|personalizad[oa]s?|adicional(?:es)?)\b/iu.test(s);
}
function panelPayload(id,d,preview=false){
 return {embeds:[{title:d.title,description:d.purpose,color:0xb8a5ff,footer:{text:preview?'Vista previa · nada publicado':'Timmy Max · Ticket privado'}}],
 components:[row(new ButtonBuilder().setCustomId('tm:extra:open:'+id).setLabel('Abrir ticket').setStyle(ButtonStyle.Primary).setDisabled(preview))],allowedMentions:{parse:[]}};
}
function form(id,d){
 const m=new ModalBuilder().setCustomId('tm:extra:form:'+id).setTitle(d.title.slice(0,45));
 for(const [n,q] of d.questions.entries())m.addComponents(row(text('q'+n,q,TextInputStyle.Paragraph,300)));
 return m;
}
class ExtraTickets{
 constructor(store,tickets){this.store=store;this.tickets=tickets;this.drafts=new ExpiringCache(15*60000,250);this.serial=new Serial();}
 async admin(g,u){const m=await g.members.fetch({user:u,force:true});if(!canConfigure(m,g,this.store.guild(g.id)))throw new UserError('Solo el dueño o Admin configurado puede crear paneles.');return m;}
 async verify(g,m,d,complete=false){
  const me=await g.members.fetchMe({force:true});
  if(g.roles.everyone.permissions.has(P.Administrator))throw new UserError('@everyone tiene Administrador. No puedo garantizar privacidad.');
  if(d.channel){const c=await g.channels.fetch(d.channel,{force:true});if(c?.type!==ChannelType.GuildText||!c.permissionsFor(m)?.has([P.ViewChannel,P.SendMessages])||!c.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,P.ReadMessageHistory]))throw new UserError('Canal de publicación no accesible.');}
  if(d.category){const c=await g.channels.fetch(d.category,{force:true});if(c?.type!==ChannelType.GuildCategory||!c.permissionsFor(me)?.has([P.ViewChannel,P.ManageChannels,P.ManageRoles]))throw new UserError('Categoría privada inválida o sin permisos para Timmy.');}
  if(d.role){const r=await g.roles.fetch(d.role,{force:true});if(!r||r.id===g.id||r.managed||r.permissions.has(P.Administrator))throw new UserError('Selecciona un rol de soporte específico sin Administrador.');guardSelfAssignable(r.id,this.store.guild(g.id));}
  if(complete&&!(d.title&&d.purpose&&d.questions?.length&&d.channel&&d.category&&d.role))throw new UserError('Completa los pasos.');
 }
 view(id,d){
  const key=a=>'tm:extra:draft:'+id+':'+a;
  const ready=Boolean(d.title&&d.channel&&d.category&&d.role);
  const rows=[row(new ButtonBuilder().setCustomId(key('details')).setLabel('1. Nombre y preguntas').setStyle(ButtonStyle.Primary)),
   row(new ChannelSelectMenuBuilder().setCustomId(key('channel')).setPlaceholder('2. Canal del panel').addChannelTypes(ChannelType.GuildText)),
   row(new ChannelSelectMenuBuilder().setCustomId(key('category')).setPlaceholder('3. Categoría privada').addChannelTypes(ChannelType.GuildCategory)),
   row(new RoleSelectMenuBuilder().setCustomId(key('role')).setPlaceholder('4. Equipo de soporte')),
   new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(key('publish')).setLabel('5. Confirmar y publicar').setStyle(ButtonStyle.Success).setDisabled(!ready),new ButtonBuilder().setCustomId(key('cancel')).setLabel('Cancelar').setStyle(ButtonStyle.Secondary))];
  return {content:'**Timmy · Ticket Studio extra**\nNombre: '+(d.title||'pendiente')+'\nCanal: '+(d.channel?'<#'+d.channel+'>':'pendiente')+'\nCategoría: '+(d.category?'<#'+d.category+'>':'pendiente')+'\nEquipo: '+(d.role?'<@&'+d.role+'>':'pendiente')+'\nPreguntas: '+(d.questions?.join(' / ')||'pendiente')+'\nEl dueño y administradores de Discord conservan acceso. El panel normal no se modifica.',embeds:d.title?panelPayload(id,d,true).embeds:[],components:rows,allowedMentions:{parse:[]}};
 }
 async start(ctx){if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa un canal normal.');await this.admin(ctx.guild,ctx.user.id);const id=randomUUID(),d={guild:ctx.guild.id,user:ctx.user.id,origin:ctx.channel.id};this.drafts.set(id,d);return ctx.reply(this.view(id,d));}
 async route(ctx,value,botId){if(!request(value,botId)||!ctx.guild||!this.store.guild(ctx.guild.id).ai)return false;await this.start(ctx);return true;}
 async handle(i){
  if(!i.customId?.startsWith('tm:extra:'))return false;
  if(!i.guild)throw new UserError('Solo en un servidor.');
  const [,,kind,id,action]=i.customId.split(':');
  if(!idPattern.test(id))throw new UserError('Panel inválido.');
  if(kind==='draft'){
   return this.serial.run(id,async()=>{
    const d=this.drafts.get(id);if(!d||d.done||d.guild!==i.guildId||d.user!==i.user.id||d.origin!==i.channelId)throw new UserError('Asistente caducado o ajeno.');
    const m=await this.admin(i.guild,i.user.id);
    if(action==='details'&&i.isButton()){
     const modal=new ModalBuilder().setCustomId('tm:extra:draft:'+id+':save').setTitle('Diseña tu ticket');
     modal.addComponents(row(text('title','Nombre del ticket',TextInputStyle.Short,45)),row(text('purpose','¿Para qué sirve?',TextInputStyle.Paragraph,500)),row(text('questions','Preguntas (1 a 3, una por línea)',TextInputStyle.Paragraph,140)));
     await i.showModal(modal);return true;
    }
    if(action==='cancel'&&i.isButton()){d.done=true;await i.update({content:'Cancelado. No se guardó ningún cambio.',embeds:[],components:[]});return true;}
    if(action==='save'&&i.isModalSubmit()){
     const title=i.fields.getTextInputValue('title').trim(),purpose=i.fields.getTextInputValue('purpose').trim(),qs=questions(i.fields.getTextInputValue('questions'));
     if(!title||!purpose)throw new UserError('Completa nombre y propósito.');
     Object.assign(d,{title,purpose,questions:qs});await i.update(this.view(id,d));return true;
    }
    if((['channel','category'].includes(action)&&i.isChannelSelectMenu())||(action==='role'&&i.isRoleSelectMenu())){
     await i.deferUpdate();const next={...d,[action]:i.values[0]};await this.verify(i.guild,m,next);Object.assign(d,next);await i.editReply(this.view(id,d));return true;
    }
    if(action!=='publish'||!i.isButton())throw new UserError('Acción inválida.');
    await i.deferUpdate();
    return this.serial.run('publish:'+i.guildId,async()=>{
     await this.verify(i.guild,m,d,true);
     const cfg=this.store.guild(i.guildId),panels=cfg.extraTicketPanels||{};
     if(Object.keys(panels).length>=25)throw new UserError('Límite de 25 paneles extra.');
     const channel=await i.guild.channels.fetch(d.channel,{force:true});
     const p=await channel.send(panelPayload(id,d));
     try{this.store.patchGuild(i.guildId,{extraTicketPanels:{...panels,[id]:{title:d.title,purpose:d.purpose,questions:d.questions,channel:d.channel,category:d.category,role:d.role,message:p.id}}});}
     catch(e){await p.delete().catch(()=>{});throw e;}
     d.done=true;await i.editReply({content:'Panel extra publicado en <#'+d.channel+'>. El panel normal sigue igual.',embeds:[],components:[]});return true;
    });
   });
  }
  const d=this.store.guild(i.guildId).extraTicketPanels?.[id];
  if(!d||d.channel!==i.channelId)throw new UserError('Este panel ya no está registrado.');
  if(kind==='open'&&i.isButton()){
   if(i.message.id!==d.message)throw new UserError('Panel incorrecto.');
   await i.showModal(form(id,d));return true;
  }
  if(kind==='form'&&i.isModalSubmit()){
   await i.deferReply({flags:MessageFlags.Ephemeral});
   const member=await i.guild.members.fetch({user:i.user.id,force:true}),channel=await i.guild.channels.fetch(d.channel,{force:true});
   if(!channel?.permissionsFor(member)?.has([P.ViewChannel,P.ReadMessageHistory]))throw new UserError('No tienes acceso al panel.');
   const summary=d.questions.map((q,n)=>q+': '+i.fields.getTextInputValue('q'+n)).join('\n');
   await this.tickets.open(i,id,{...d,summary});return true;
  }
  throw new UserError('Acción inválida.');
 }
}
module.exports={ExtraTickets,questions,request,panelPayload,form};
