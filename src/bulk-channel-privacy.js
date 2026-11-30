'use strict';
const {randomUUID}=require('node:crypto');
const {ChannelType,OverwriteType,ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder,AttachmentBuilder}=require('discord.js');
const {UserError,ExpiringCache,Serial}=require('./core');
const {P}=require('./permissions');
const {clean}=require('./admin-conversation');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const types=new Set([ChannelType.GuildText,ChannelType.GuildVoice,ChannelType.GuildAnnouncement,ChannelType.GuildForum,ChannelType.GuildMedia].filter(Number.isInteger));
function request(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));if(t===null)return null;
 const f=fold(t).replace(/^[¿¡]\s*/u,'');
 if(!/^(?:(?:por favor|puedes|podrias|quiero que|necesito que)[, ]+)*(?:pon\w*|haz\w*|vuelve\w*|convierte\w*|configura\w*|cambia\w*|privatiza\w*|deja\w*)\b/u.test(f)||!/\b(?:todos los canales|todas las salas|all channels)\b/u.test(f)||!/\b(?:privad\w*|privatiza\w*)\b/u.test(f))return null;
 const roles=[...new Set([...t.matchAll(/<@&(\d{17,20})>/gu)].map(m=>m[1]))];
 if(roles.length!==1||/\b(?:excepto|salvo|menos|sin|no|unicamente|exclusivamente|solo|solamente|borra\w*|elimina\w*|quita\w*)\b/u.test(f)||/<#\d+>|<@!?\d+>/u.test(t))return {problem:'Para aplicar este cambio masivo, menciona un solo rol y pide privacidad de los canales públicos. Los canales privados, los permisos existentes y los administradores se conservan.'};
 return {roleId:roles[0]};
}
function snapshots(ch){
 return [...ch.permissionOverwrites.cache.values()].map(o=>({id:o.id,type:o.type,allow:String(o.allow.bitfield),deny:String(o.deny.bitfield)})).sort((a,b)=>a.id.localeCompare(b.id));
}
const fingerprint=ch=>JSON.stringify([ch.name,ch.type,ch.parentId??null,snapshots(ch)]);
function protectedChannel(ch,cfg,guild,channels,ticketIds=[]){
 const ids=new Set([cfg.logChannel,cfg.staffPolicy?.channel,cfg.ticketCategory,cfg.ticketPanelChannel,cfg.verification?.channelId,cfg.verification?.categoryId,cfg.tsb?.ticketCategory,cfg.tsb?.ticketPanelChannel,guild.rulesChannelId,guild.publicUpdatesChannelId,guild.safetyAlertsChannelId,...Object.keys(cfg.verificationTickets||{}),...ticketIds].filter(Boolean));
 const name=s=>fold(s).replace(/[\p{P}\p{S}\s_]+/gu,' ');
 return ids.has(ch.id)||ids.has(ch.parentId)||[ch.name,channels.get(ch.parentId)?.name].some(n=>/\b(?:staff|moderation|moderacion|admin|administracion|logs?|audit|auditoria|referee|arbitros?|tickets?|verification|verificacion|rules|reglas|welcome|bienvenida|onboarding)\b/u.test(name(n)));
}
async function access(ctx,cfg,roleId){
 const actor=await requireConfiguredAdmin(ctx,cfg),g=ctx.guild,me=await g.members.fetchMe({force:true});
 // Keep access to every affected channel even after @everyone is denied.
 if(!me.permissions.has(P.Administrator))throw new UserError('Para este cambio masivo Timmy necesita Administrador; así no pierde acceso ni puede dejar una configuración a medias por sus propios permisos.');
 const role=await g.roles.fetch(roleId,{force:true});
 if(!role||role.id===g.id||role.managed||role.permissions.has(P.Administrator)||!role.editable||me.roles.highest.comparePositionTo(role)<=0||actor.id!==g.ownerId&&actor.roles.highest.comparePositionTo(role)<=0)throw new UserError('Menciona un rol normal por debajo de Timmy y de tu rol más alto.');
 if(g.roles.everyone.permissions.has(P.Administrator))throw new UserError('@everyone tiene Administrador; Discord no permite ocultar canales a ese rol.');
 return {actor,role,me,roleBits:String(role.permissions.bitfield),everyoneBits:String(g.roles.everyone.permissions.bitfield)};
}
async function inspect(ctx,cfg,roleId,ticketIds=[]){
 const {actor,role,roleBits,everyoneBits}=await access(ctx,cfg,roleId),g=ctx.guild;
 const channels=await g.channels.fetch(),targets=[],skipped=[];
 for(const ch of channels.values()){
  if(!ch||!types.has(ch.type))continue;
  const reason=protectedChannel(ch,cfg,g,channels,ticketIds)?'protegido (staff, tickets, verificación o acceso inicial)':!ch.permissionsFor(g.roles.everyone)?.has(P.ViewChannel)?'ya privado':ch.permissionOverwrites.cache.get(role.id)?.deny.has(P.ViewChannel)?'el rol tiene una denegación explícita':!ch.permissionsFor(actor)?.has([P.ViewChannel,P.ManageRoles])?'sin permiso del solicitante':null;
  if(reason){skipped.push({id:ch.id,name:ch.name,reason});continue;}
  targets.push({id:ch.id,name:ch.name,before:fingerprint(ch)});
 }
 targets.sort((a,b)=>a.id.localeCompare(b.id));skipped.sort((a,b)=>a.id.localeCompare(b.id));
 return {roleId,roleName:role.name,roleBits,everyoneBits,targets,skipped};
}
function updated(ch,guildId,roleId){
 const map=new Map(snapshots(ch).map(o=>[o.id,{...o,allow:BigInt(o.allow),deny:BigInt(o.deny)}]));
 for(const [id,allow] of [[guildId,false],[roleId,true]]){
  const o=map.get(id)||{id,type:OverwriteType.Role,allow:0n,deny:0n};
  o.allow=allow?o.allow|P.ViewChannel:o.allow&~P.ViewChannel;
  o.deny=allow?o.deny&~P.ViewChannel:o.deny|P.ViewChannel;
  map.set(id,o);
 }
 return [...map.values()];
}
async function execute(ctx,cfg,plan,ticketIds=[]){
 const fresh=await inspect(ctx,cfg,plan.roleId,ticketIds);
 if(fresh.roleBits!==plan.roleBits||fresh.everyoneBits!==plan.everyoneBits||fresh.roleName!==plan.roleName||JSON.stringify(fresh.targets)!==JSON.stringify(plan.targets)||JSON.stringify(fresh.skipped)!==JSON.stringify(plan.skipped))throw new UserError('Los canales o permisos cambiaron desde la vista previa. Solicita un plan nuevo.');
 const done=[],g=ctx.guild;
 for(const target of plan.targets){
  try{
   const ch=await g.channels.fetch(target.id,{force:true});
   if(!ch||fingerprint(ch)!==target.before)throw new UserError('El canal cambió desde la vista previa.');
   const current=await access(ctx,cfg,plan.roleId);
   if(current.roleBits!==plan.roleBits||current.everyoneBits!==plan.everyoneBits||current.role.name!==plan.roleName||!ch.permissionsFor(current.actor)?.has([P.ViewChannel,P.ManageRoles]))throw new UserError('Los permisos cambiaron durante la operación.');
   await ch.permissionOverwrites.set(updated(ch,g.id,plan.roleId),'Privacidad masiva Timmy confirmada por '+ctx.user.id);
   done.push(target.id);
  }catch(e){return {done,error:e instanceof UserError?e.message:'Discord rechazó un cambio. Revisa los canales antes de repetir la solicitud.',failed:target.id};}
 }
 return {done,error:null};
}
class BulkPrivacy{
 constructor(){this.pending=new ExpiringCache(120000,500);this.latest=new ExpiringCache(120000,500);this.serial=new Serial();}
 key(ctx){return [ctx.guild.id,ctx.channel.id,ctx.user.id].join(':');}
 async start(ctx,cfg,roleId,ticketIds=[]){
  return this.serial.run(ctx.guild.id,async()=>{
   const plan=await inspect(ctx,cfg,roleId,ticketIds);
   const key=this.key(ctx),old=this.latest.get(key);if(old)this.pending.delete(old);
   if(!plan.targets.length)return ctx.reply('No encontré canales públicos compatibles para cambiar. Los privados y protegidos se mantienen.');
   const token=randomUUID(),job={key,plan,messageId:null};this.pending.set(token,job);this.latest.set(key,token);
   const list=plan.targets.map(x=>'<#'+x.id+'>').join(' · '),excluded=plan.skipped.map(x=>'#'+x.name+' — '+x.reason).join('\n');
   const detail='Rol: <@&'+roleId+'>\nCanales públicos a modificar: **'+plan.targets.length+'**\nCanales omitidos: **'+plan.skipped.length+'**\n\nSolo cambiaré Ver canal: denegar a @everyone y permitir al rol. No modificaré los demás permisos, ni abriré canales privados. Los administradores y otras excepciones existentes conservan acceso. Los canales sincronizados se editarán individualmente.';
   const msg=await ctx.reply({embeds:[new EmbedBuilder().setColor(0x5865f2).setTitle('Timmy · Privacidad de canales').setDescription(detail+'\n\n'+(list.length<=1400?list:'Consulta el archivo con todos los canales.')).setFooter({text:'No se ha cambiado nada. Confirma en 2 minutos.'})],files:[new AttachmentBuilder(Buffer.from('CAMBIAR\n'+plan.targets.map(x=>'#'+x.name+' ('+x.id+')').join('\n')+'\n\nOMITIR\n'+excluded),{name:'plan-privacidad.txt'})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:privacybulk:'+token+':confirm').setLabel('Confirmar cambios').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('tm:privacybulk:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))],allowedMentions:{parse:[]}});
   job.messageId=msg?.id||null;
  });
 }
 async finish(ctx,cfg,token,cancel,ticketIds=[]){
  return this.serial.run(ctx.guild.id,async()=>{
   const job=this.pending.get(token);
   if(!job||job.key!==this.key(ctx))throw new UserError('Este plan caducó o pertenece a otra persona. Solicita uno nuevo.');
   this.pending.delete(token);this.latest.delete(job.key);
   if(cancel)return {done:[],cancelled:true};
   return execute(ctx,cfg,job.plan,ticketIds);
  });
 }
 replyToken(ctx,text){
  const t=clean(text,undefined,false);
  if(!/^(?:confirmar|confirmo|cancela|cancelar|cancelo)[.!]?$/iu.test(t||''))return null;
  const token=this.latest.get(this.key(ctx)),job=token&&this.pending.get(token);
  if(!job?.messageId||ctx.source?.reference?.messageId!==job.messageId)return null;
  return {token,cancel:/^cancel/iu.test(t)};
 }
}
module.exports={request,inspect,execute,updated,BulkPrivacy};
