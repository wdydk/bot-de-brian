'use strict';
const {AuditLogEvent}=require('discord.js');
const {ExpiringCache}=require('./core');
const labels={
 MemberRoleUpdate:['Roles de miembro modificados','user'],
 MemberUpdate:['Miembro actualizado','user'],
 RoleCreate:['Rol creado','role'],RoleUpdate:['Rol modificado','role'],RoleDelete:['Rol eliminado','role'],
 ChannelCreate:['Canal creado','channel'],ChannelUpdate:['Canal modificado','channel'],ChannelDelete:['Canal eliminado','channel'],
 ChannelOverwriteCreate:['Permisos de canal añadidos','channel'],ChannelOverwriteUpdate:['Permisos de canal modificados','channel'],ChannelOverwriteDelete:['Permisos de canal retirados','channel'],
 MemberKick:['Miembro expulsado','user'],MemberBanAdd:['Miembro baneado','user'],MemberBanRemove:['Miembro desbaneado','user'],
 InviteCreate:['Invitación creada',null],InviteDelete:['Invitación eliminada',null],
 EmojiCreate:['Emoji creado',null],EmojiUpdate:['Emoji modificado',null],EmojiDelete:['Emoji eliminado',null],
 StickerCreate:['Sticker creado',null],StickerUpdate:['Sticker modificado',null],StickerDelete:['Sticker eliminado',null],
 WebhookCreate:['Webhook creado',null],WebhookUpdate:['Webhook modificado',null],WebhookDelete:['Webhook eliminado',null],
 GuildUpdate:['Servidor actualizado',null]
};
const changes={name:'Nombre',position:'Posición',parent_id:'Categoría',permissions:'Permisos',color:'Color',hoist:'Mostrar separado',mentionable:'Mencionable',nick:'Apodo',communication_disabled_until:'Timeout',rate_limit_per_user:'Modo lento',allow:'Permisos concedidos',deny:'Permisos denegados',permission_overwrites:'Permisos del canal',nsfw:'Canal con restricción de edad'};
function compact(value){return value==null?'—':typeof value==='object'?'Configuración modificada':String(value).slice(0,120);}
function describe(entry){
 const key=Object.keys(labels).find(k=>AuditLogEvent[k]===entry.action&&typeof AuditLogEvent[k]==='number');
 if(!key)return null;
 const [baseTitle,kind]=labels[key],target=entry.targetId||entry.target?.id;
 const timeout=key==='MemberUpdate'&&entry.changes?.find(c=>c.key==='communication_disabled_until');
 let title=baseTitle,operation=({MemberKick:'kick',MemberBanAdd:'ban',MemberBanRemove:'unban'})[key]||key;
 if(timeout){
  const until=Date.parse(timeout.new);
  const applied=Number.isFinite(until)&&until>(entry.createdTimestamp??0);
  operation=applied?'timeout':'untimeout';
  title=applied?'Timeout aplicado':'Timeout retirado';
 }
 const data={auditId:entry.id,nativeAudit:true,operation,actor:entry.executor||entry.executorId||'Desconocido',reason:entry.reason||undefined};
 if(kind&&target)data[kind==='user'?'target':kind]={id:target,name:entry.target?.name,deleted:key.endsWith('Delete')};
 const details=[];
 for(const c of entry.changes||[]){
  if(c.key==='$add'||c.key==='$remove'){
   const roles=c.new??c.old;
   if(Array.isArray(roles))details.push((c.key==='$add'?'Añadidos: ':'Retirados: ')+roles.map(r=>String(r.name||r.id).slice(0,100)).join(', '));
  }else if(Object.hasOwn(changes,c.key))details.push(changes[c.key]+': '+compact(c.old)+' → '+compact(c.new));
 }
 data.detail=[...details,'Auditoría: '+entry.id].join('\n').slice(0,1500);
 return {title,data};
}
function installServerAudit(client,store,log){
 const seen=new ExpiringCache(600000,10000);
 client.on('guildAuditLogEntryCreate',(entry,guild)=>{
  if(!store.guild(guild.id).logChannel||!entry.id||(entry.executorId||entry.executor?.id)===client.user?.id||seen.get(guild.id+':'+entry.id))return;
  const record=describe(entry);if(!record)return;
  seen.set(guild.id+':'+entry.id,true);
  Promise.resolve(log(guild,record.title,record.data)).catch(e=>console.warn('[SERVER AUDIT]',e.code||e.name));
 });
}
module.exports={describe,installServerAudit};
