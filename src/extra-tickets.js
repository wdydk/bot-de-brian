'use strict';
const {randomUUID}=require('node:crypto');
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ChannelSelectMenuBuilder,RoleSelectMenuBuilder,ChannelType,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags}=require('discord.js');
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
const styles={minimal:'Minimalista',classic:'Clásico',elegant:'Elegante'};
const colors={lavender:['Lavanda',0xb8a5ff],blue:['Azul',0x5865f2],green:['Verde',0x57f287],red:['Rojo',0xed4245],pink:['Rosa',0xeb459e],gold:['Dorado',0xfee75c],gray:['Gris',0x747f8d],dark:['Oscuro',0x2b2d31]};
function reasons(value,title){
 const list=String(value||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!list.length)return [title||'Soporte'];
 if(list.length>10||list.some(x=>x.length>80)||new Set(list.map(x=>x.toLowerCase())).size!==list.length)throw new UserError('Usa hasta 10 motivos distintos de máximo 80 caracteres, uno por línea.');
 return list;
}
function panelPayload(id,d,preview=false){
 const style=Object.hasOwn(styles,d.style)?d.style:'minimal',color=colors[d.color]?.[1]??colors.lavender[1];
 const options=d.reasons?.length?d.reasons:[d.title||'Soporte'];
 const embed={title:d.title,description:d.purpose,color};
 if(style==='classic')embed.footer={text:'Timmy Max · Ticket privado'};
 if(style==='elegant'){embed.author={name:'Timmy Max · Centro de atención'};embed.description=d.purpose+'\n\nSelecciona el motivo de tu solicitud en el menú.';}
 return {embeds:[embed],components:[row(new StringSelectMenuBuilder().setCustomId('tm:extra:open:'+id).setPlaceholder('Selecciona el motivo').setDisabled(preview).addOptions(options.map((label,n)=>({label,value:String(n)}))))],allowedMentions:{parse:[]}};
}
function form(id,d,reason){
 const m=new ModalBuilder().setCustomId('tm:extra:form:'+id+(reason===undefined?'':':'+reason)).setTitle((d.reasons?.[reason]||d.title).slice(0,45));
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
  const ready=Boolean(d.title&&d.purpose&&d.questions?.length&&d.channel&&d.category&&d.role);
  const rows=[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(key('details')).setLabel('1. Nombre y preguntas').setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId(key('design')).setLabel('Estilo y color').setStyle(ButtonStyle.Secondary).setDisabled(!d.title)),
   row(new ChannelSelectMenuBuilder().setCustomId(key('channel')).setPlaceholder('2. Canal del panel').addChannelTypes(ChannelType.GuildText)),
   row(new ChannelSelectMenuBuilder().setCustomId(key('category')).setPlaceholder('3. Categoría privada').addChannelTypes(ChannelType.GuildCategory)),
   row(new RoleSelectMenuBuilder().setCustomId(key('role')).setPlaceholder('4. Equipo de soporte')),
   new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(key('publish')).setLabel('5. Confirmar y publicar').setStyle(ButtonStyle.Success).setDisabled(!ready),new ButtonBuilder().setCustomId(key('cancel')).setLabel('Cancelar').setStyle(ButtonStyle.Secondary))];
  return {content:'**Timmy · Ticket Studio extra**\nNombre: '+(d.title||'pendiente')+'\nCanal: '+(d.channel?'<#'+d.channel+'>':'pendiente')+'\nCategoría: '+(d.category?'<#'+d.category+'>':'pendiente')+'\nEquipo: '+(d.role?'<@&'+d.role+'>':'pendiente')+'\nPreguntas: '+(d.questions?.join(' / ')||'pendiente')+'\nMotivos: '+(d.reasons?.join(' / ')||'pendiente')+'\nDiseño: '+(styles[d.style]||styles.minimal)+' · '+(colors[d.color]?.[0]||colors.lavender[0])+'\nEl dueño y administradores de Discord conservan acceso. El panel normal no se modifica.',embeds:d.title?panelPayload(id,d,true).embeds:[],components:rows,allowedMentions:{parse:[]}};
 }
 designView(id,d){
  const key=a=>'tm:extra:draft:'+id+':'+a;
  const p=panelPayload(id,d,true);
  const menu=(action,placeholder,options,current)=>row(new StringSelectMenuBuilder().setCustomId(key(action)).setPlaceholder(placeholder).addOptions(options.map(([value,label])=>({value,label,default:value===current}))));
  return {...p,content:'**Vista previa · personaliza tu panel**\nElige el estilo y el color; los cambios se reflejan al instante. El menú de motivos está desactivado hasta publicar.',components:[...p.components,menu('style','Selecciona el estilo',Object.entries(styles),d.style||'minimal'),menu('color','Selecciona el color',Object.entries(colors).map(([k,v])=>[k,v[0]]),d.color||'lavender'),row(new ButtonBuilder().setCustomId(key('back')).setLabel('Volver a configuración').setStyle(ButtonStyle.Secondary))]};
 }
 async refresh(ctx){
  if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa el canal del panel.');
  await this.admin(ctx.guild,ctx.user.id);
  const panels=this.store.guild(ctx.guild.id).extraTicketPanels||{};
  let updated=0,failed=0;
  for(const [id,d] of Object.entries(panels)){
   if(d.channel!==ctx.channel.id)continue;
   try{const p=await ctx.channel.messages.fetch(d.message);await p.edit(panelPayload(id,d));updated++;}catch{failed++;}
  }
  return ctx.reply('Paneles extra actualizados: '+updated+' · No disponibles: '+failed+'.');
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
     const filled=(input,value)=>value?input.setValue(value):input;
     modal.addComponents(row(filled(text('title','Nombre del ticket',TextInputStyle.Short,45),d.title)),row(filled(text('purpose','¿Para qué sirve?',TextInputStyle.Paragraph,500),d.purpose)),row(filled(text('questions','Preguntas (1 a 3, una por línea)',TextInputStyle.Paragraph,140),d.questions?.join('\n'))),row(filled(text('reasons','Motivos (uno por línea, hasta 10)',TextInputStyle.Paragraph,810).setRequired(false),d.reasons?.join('\n'))));
     await i.showModal(modal);return true;
    }
    if(action==='design'&&i.isButton()&&d.title){await i.update(this.designView(id,d));return true;}
    if(action==='back'&&i.isButton()){await i.update(this.view(id,d));return true;}
    if(['style','color'].includes(action)&&i.isStringSelectMenu()){
     const choices=action==='style'?styles:colors;
     if(!Object.hasOwn(choices,i.values[0]))throw new UserError('Opción inválida.');
     d[action]=i.values[0];await i.update(this.designView(id,d));return true;
    }
    if(action==='cancel'&&i.isButton()){d.done=true;await i.update({content:'Cancelado. No se guardó ningún cambio.',embeds:[],components:[]});return true;}
    if(action==='save'&&i.isModalSubmit()){
     const title=i.fields.getTextInputValue('title').trim(),purpose=i.fields.getTextInputValue('purpose').trim(),qs=questions(i.fields.getTextInputValue('questions'));
     if(!title||!purpose)throw new UserError('Completa nombre y propósito.');
     Object.assign(d,{title,purpose,questions:qs,reasons:reasons(i.fields.getTextInputValue('reasons'),title)});await i.update(this.view(id,d));return true;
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
     try{
      guardSelfAssignable(d.role,this.store.guild(i.guildId));
      this.store.patchGuild(i.guildId,{extraTicketPanels:{...panels,[id]:{title:d.title,purpose:d.purpose,questions:d.questions,channel:d.channel,category:d.category,role:d.role,message:p.id,reasons:d.reasons||[d.title],style:d.style||'minimal',color:d.color||'lavender'}}});
     }
     catch(e){await p.delete().catch(()=>{});throw e;}
     d.done=true;await i.editReply({content:'Panel extra publicado en <#'+d.channel+'>. El panel normal sigue igual.',embeds:[],components:[]});return true;
    });
   });
  }
  const d=this.store.guild(i.guildId).extraTicketPanels?.[id];
  if(!d||d.channel!==i.channelId)throw new UserError('Este panel ya no está registrado.');
  if(kind==='open'&&(i.isButton()||i.isStringSelectMenu())){
   if(i.message.id!==d.message)throw new UserError('Panel incorrecto.');
   const choices=d.reasons?.length?d.reasons:[d.title];
   const n=i.isButton()?0:Number(i.values[0]);
   if(!Number.isInteger(n)||n<0||n>=choices.length)throw new UserError('Motivo inválido.');
   await i.showModal(form(id,{...d,reasons:choices},n));return true;
  }
  if(kind==='form'&&i.isModalSubmit()){
   await i.deferReply({flags:MessageFlags.Ephemeral});
   const member=await i.guild.members.fetch({user:i.user.id,force:true}),channel=await i.guild.channels.fetch(d.channel,{force:true});
   if(!channel?.permissionsFor(member)?.has([P.ViewChannel,P.ReadMessageHistory]))throw new UserError('No tienes acceso al panel.');
   const choices=d.reasons?.length?d.reasons:[d.title];
   const n=action===undefined?0:Number(action);
   if(!Number.isInteger(n)||n<0||n>=choices.length)throw new UserError('Motivo inválido.');
   const summary='Motivo: '+choices[n]+'\n'+d.questions.map((q,n)=>q+': '+i.fields.getTextInputValue('q'+n)).join('\n');
   await this.tickets.open(i,id,{...d,title:choices[n],summary});return true;
  }
  throw new UserError('Acción inválida.');
 }
}
module.exports={ExtraTickets,questions,request,panelPayload,form,reasons};
