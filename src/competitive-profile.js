'use strict';
const {randomUUID}=require('node:crypto');
const {ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,StringSelectMenuBuilder,MessageFlags}=require('discord.js');
const {UserError,ExpiringCache}=require('./core');
const {state}=require('./competitive');
const regions=[
 ['São Paulo, Brasil','Miami, Florida','Dallas, Texas','Los Angeles, California','Lima, Perú','Buenos Aires, Argentina','Querétaro, México','Santiago, Chile','Ashburn, Virginia','New York, New York','Atlanta, Georgia','Chicago, Illinois','Columbus, Ohio','Seattle, Washington','Toronto, Canadá'],
 ['London, United Kingdom','Amsterdam, Netherlands','Frankfurt, Germany','Paris, France','Dublin, Ireland','Warsaw, Poland','Milan, Italy','Zürich, Switzerland','Athens, Greece','Istanbul, Türkiye','Tel Aviv, Israel','Cape Town, South Africa','Mumbai, India','Singapore','Tokyo, Japan','Seoul, South Korea','Sydney, Australia','Hong Kong','Dubai, UAE']
];
const countries=new Set('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const row=(...items)=>new ActionRowBuilder().addComponents(items);
const key=(d,a)=>'tm:tsbprofile:'+d.token+':'+a;
const button=(d,a,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(key(d,a)).setLabel(label).setStyle(style);
const cancel=d=>button(d,'cancel','Cancelar',ButtonStyle.Danger);
const flags=i=>i.guild?{flags:MessageFlags.Ephemeral}:{};
const payload=(title,description,components=[])=>({embeds:[new EmbedBuilder().setColor(0x5865f2).setTitle(title).setDescription(description)],components,allowedMentions:{parse:[]}});
function details(displayName,country,status=''){
 const name=displayName.trim(),iso=country.trim().toUpperCase();
 if(!name||name.length>40||/[\r\n<>\u0000-\u001f]/u.test(name))throw new UserError('El nombre debe tener entre 1 y 40 caracteres sin saltos de línea.');
 if(iso&&!countries.has(iso))throw new UserError('Usa un código de país de dos letras, por ejemplo CO, MX, US, ES, o déjalo vacío.');
 const v=status.trim().toLowerCase();
 if(v&&!['disponible','no disponible'].includes(v))throw new UserError('Estado: disponible o no disponible.');
 return {displayName:name,country:iso,status:v==='no disponible'?'No disponible':'Disponible'};
}
class ProfileSetup{
 constructor(competitive,roblox,client){this.competitive=competitive;this.roblox=roblox;this.client=client;this.pending=new ExpiringCache(900000,1000);this.latest=new ExpiringCache(900000,1000);this.busy=new Set();}
 async open(ctx,args=[]){
  if(!ctx.guild)throw new UserError('Abre >profile en el servidor donde quieres competir.');
  const s=state(this.competitive.store.guild(ctx.guild.id));
  if(!s.enabled)throw new UserError('Activa TSB Competitive en /setup.');
  if(args.length>1)throw new UserError('Usa >profile o >profile @usuario.');
  const uid=args.length?this.competitive.resolve(s,args[0]):ctx.user.id;
  const card=await this.competitive.profileCard(ctx,uid);
  if(uid!==ctx.user.id){if(!card)throw new UserError('No hay perfil verificado.');return ctx.reply({embeds:[card],allowedMentions:{parse:[]}});}
  const old=s.players[uid],d={token:randomUUID(),guildId:ctx.guild.id,userId:uid,stage:'start',old};
  const ownerKey=d.guildId+':'+uid,previous=this.latest.get(ownerKey);if(previous)this.pending.delete(previous);
  this.latest.set(ownerKey,d.token);this.pending.set(d.token,d);
  const components=[row(button(d,'here',card?'Editar perfil':'Crear perfil',ButtonStyle.Success),button(d,'dm','Configurar por DM'),cancel(d))];
  return ctx.reply(card?{embeds:[card],components,allowedMentions:{parse:[]}}:payload('Profile Setup','Crea tu perfil competitivo. Tu nombre, cuenta Roblox, host preferido y país opcional serán visibles a la comunidad cuando publiques tu perfil o entres en el top. No se asignará ninguna fase ni puesto automáticamente.',components));
 }
 form(d){
  const linked=this.roblox.linked(d.userId);
  const modal=new ModalBuilder().setCustomId(key(d,'form')).setTitle('Configurar perfil TSB');
  const display=new TextInputBuilder().setCustomId('display').setLabel('Display name competitivo').setStyle(TextInputStyle.Short).setMaxLength(40);
  if(d.old?.displayName)display.setValue(d.old.displayName);
  modal.addComponents(row(display));
  if(!linked)modal.addComponents(row(new TextInputBuilder().setCustomId('roblox').setLabel('Roblox username o ID').setStyle(TextInputStyle.Short).setMaxLength(20)));
  const country=new TextInputBuilder().setCustomId('country').setLabel('País opcional (CO, MX, US, ES…)').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(2);
  if(d.old?.country)country.setValue(d.old.country);
  modal.addComponents(row(country));
  const status=new TextInputBuilder().setCustomId('status').setLabel('Estado: disponible o no disponible').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(20);
  status.setValue(d.old?.status==='No disponible'?'no disponible':'disponible');modal.addComponents(row(status));
  return modal;
 }
 regionPage(d){
  return payload('Elige tu host preferido','Selecciona la región donde prefieres jugar, no tu dirección ni ubicación real. No verificamos tu país o latencia.',[
   ...regions.map((values,i)=>row(new StringSelectMenuBuilder().setCustomId(key(d,'region'+i)).setPlaceholder(i===0?'Américas · selecciona host':'Europa, Asia, África y Oceanía').addOptions(values.map(v=>({label:v,value:v}))))),
   row(button(d,'unknown','Sin preferencia'),cancel(d))
  ]);
 }
 async finish(i,d,ctx){
  const p=await this.competitive.saveProfile(ctx,d.details);
  this.pending.delete(d.token);
  const card=await this.competitive.profileCard(ctx,ctx.user.id);
  return i.editReply({content:'✅ Perfil guardado. Un árbitro asignará tu fase y tu puesto. Puedes borrar el código de Roblox si lo usaste.',embeds:card?[card]:[],components:[],allowedMentions:{parse:[]}});
 }
 async handle(i){
  if(!i.customId?.startsWith('tm:tsbprofile:'))return false;
  const [, ,token,action]=i.customId.split(':'),d=this.pending.get(token);
  if(!d||d.userId!==i.user.id||(i.guild&&i.guild.id!==d.guildId)){
   await i.reply({content:'Este panel caducó o pertenece a otra persona. Usa >profile.',...flags(i)});return true;
  }
  if(this.busy.has(token)){await i.reply({content:'Ya estoy procesando este perfil.',...flags(i)});return true;}
  this.busy.add(token);
  try{
   const guild=this.client.guilds.cache.get(d.guildId);
   const member=await guild?.members.fetch({user:i.user.id,force:true}).catch(()=>null);
   if(!member||!state(this.competitive.store.guild(d.guildId)).enabled)throw new UserError('El servidor o el perfil ya no están disponibles.');
   const ctx={guild,user:i.user,member};
   if(action==='cancel'&&i.isButton()){
    this.pending.delete(token);await i.update({content:'Configuración cancelada.',embeds:[],components:[]});return true;
   }
   if(action==='dm'&&i.isButton()&&d.stage==='start'&&i.guild){
    await i.deferReply(flags(i));
    try{await i.user.send(payload('Profile Setup','Continúa aquí con tu formulario de perfil.',[row(button(d,'here','Abrir formulario',ButtonStyle.Primary),cancel(d))]));}
    catch{throw new UserError('No pude enviarte un DM. Usa Configurar aquí.');}
    await i.editReply({content:'Te envié el formulario por DM.'});return true;
   }
   if(action==='here'&&i.isButton()&&d.stage==='start'){
    d.formLinked=this.roblox.linked(d.userId)?.roblox||null;
    await i.showModal(this.form(d));return true;
   }
   if(action==='form'&&i.isModalSubmit()&&d.stage==='start'){
    const link=this.roblox.linked(d.userId)?.roblox||null;
    if(link!==d.formLinked)throw new UserError('Cambió tu vinculación. Abre >profile nuevamente.');
    const fields=details(i.fields.getTextInputValue('display'),i.fields.getTextInputValue('country'),i.fields.getTextInputValue('status'));
    d.details={...fields};d.expected=link;
    if(!link){d.username=i.fields.getTextInputValue('roblox').trim();if(!d.username)throw new UserError('Indica tu usuario Roblox.');}
    d.stage='region';await i.reply({...this.regionPage(d),...flags(i)});return true;
   }
   if(d.stage==='region'&&((['region0','region1'].includes(action)&&i.isStringSelectMenu())||(action==='unknown'&&i.isButton()))){
    const host=action==='unknown'?'Sin preferencia':i.values[0];
    if(action!=='unknown'&&!regions[Number(action.at(-1))].includes(host))throw new UserError('Host inválido.');
    d.details.host=host;
    await i.deferUpdate();
    if(d.expected){
     if(this.roblox.linked(d.userId)?.roblox!==d.expected)throw new UserError('Cambió tu vinculación. Abre >profile nuevamente.');
     await this.finish(i,d,ctx);return true;
    }
    const p=await this.roblox.beginBio(d.userId,d.username);
    d.expected=p.id;d.challenge=p.code;d.stage='verify';
    await i.editReply(payload('Verifica tu Roblox','Añade este código exacto en una línea de tu [descripción de Roblox](https://www.roblox.com/users/'+p.id+'/profile) y guarda.\n\n`'+p.code+'`\n\nCaduca en 10 minutos. No compartas contraseñas.',[row(button(d,'verify','Ya añadí el código',ButtonStyle.Success),cancel(d))]));return true;
   }
   if(action==='verify'&&i.isButton()&&d.stage==='verify'){
    await i.deferUpdate();
    const linked=this.roblox.linked(d.userId);
    if(linked?.roblox!==d.expected){
     if(linked||this.roblox.bioPending.get(d.userId)?.code!==d.challenge)throw new UserError('El código cambió o caducó. Vuelve a abrir >profile.');
     const p=await this.roblox.verifyBio(d.userId);if(p.id!==d.expected)throw new UserError('La cuenta no coincide.');
    }
    await this.finish(i,d,ctx);return true;
   }
   throw new UserError('Este paso ya no está activo. Usa >profile si necesitas reiniciar.');
  }catch(error){
   const message=error instanceof UserError?error.message:'No pude completar la configuración. Intenta nuevamente.';
   // Preserve controls on retry (especially a missing bio code).
   if(i.deferred||i.replied)await i.followUp({content:'❌ '+message,...flags(i)}).catch(()=>{});
   else await i.reply({content:'❌ '+message,...flags(i)}).catch(()=>{});
   return true;
  }finally{this.busy.delete(token);}
 }
}
module.exports={ProfileSetup,regions,details};
