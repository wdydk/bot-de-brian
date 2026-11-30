'use strict';
const {PermissionsBitField}=require('discord.js');
const {UserError}=require('./core');
const {P}=require('./permissions');
const {roleIds}=require('./staff-policy');
const fold=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const preset={staff:['ManageMessages','ModerateMembers'],mod:['ManageMessages','ModerateMembers','KickMembers']};
const allowed=['ViewChannel','SendMessages','ReadMessageHistory','AttachFiles','EmbedLinks','AddReactions','UseExternalEmojis','UseApplicationCommands','Connect','Speak','Stream','MuteMembers','DeafenMembers','MoveMembers','ManageMessages','PinMessages','ManageThreads','ModerateMembers','KickMembers','ViewAuditLog'].filter(k=>typeof P[k]==='bigint');
const labels={Administrator:'Administrador',ManageMessages:'Gestionar mensajes',ModerateMembers:'Moderar miembros (timeout)',KickMembers:'Expulsar miembros',BanMembers:'Banear miembros',ManageRoles:'Gestionar roles',ManageGuild:'Gestionar servidor',ManageChannels:'Gestionar canales',AttachFiles:'Adjuntar archivos',ViewChannel:'Ver canal',SendMessages:'Enviar mensajes',ReadMessageHistory:'Leer historial',MuteMembers:'Silenciar en voz',MoveMembers:'Mover/desconectar miembros'};
const display=keys=>keys.map(k=>labels[k]||k).join(', ')||'Ninguno';
function parsePreset(text,{botId,requireAddress=false}={}){
 let t=String(text||'').trim();
 const a=/^(?:(?:oye|hey|hola)\s+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/iu.exec(t);
 if((requireAddress&&!a)||(a?.[1]&&a[1]!==botId))return null;
 if(a)t=t.slice(a[0].length);
 const m=/^(?:por favor[, ]+)?(?:modifica|edita|cambia|configura|ajusta|ponle|dale)\s+(?:(?:el|al)\s+)?rol(?:e)?\s+(.+?)\s+(?:(?:con|a|para que tenga)\s+)?(?:los\s+)?permisos\s+(?:de|del)\s+(?:(?:un|una|el)\s+)?(staff|mod|moderador)[.!]?\s*$/iu.exec(t);
 if(!m||/[<>@]/u.test(m[1])&&!/^<@&\d{17,20}>$/u.test(m[1]))return null;
 return {kind:'plan',actions:[{type:'edit_role_permissions',role:m[1].trim(),operation:'preset',preset:fold(m[2])==='staff'?'staff':'mod'}]};
}
function validateEdit(a,selector){
 const role=selector(a.role);
 if(a.operation==='preset'){
  if(!Object.hasOwn(preset,a.preset))throw new UserError('Elige el perfil Staff o Mod. No se concede Administrador desde la IA.');
  return {type:a.type,role,operation:'preset',preset:a.preset};
 }
 if(!['replace','add','remove'].includes(a.operation)||!Array.isArray(a.permissions)||a.permissions.length>25||(!a.permissions.length&&a.operation!=='replace')||a.permissions.some(k=>!(a.operation==='remove'?[...allowed,'Administrator','ManageRoles','ManageGuild','ManageChannels','BanMembers','ManageWebhooks']:allowed).includes(k)||typeof P[k]!=='bigint'))throw new UserError('Permisos de rol no permitidos o desconocidos.');
 return {type:a.type,role,operation:a.operation,permissions:[...new Set(a.permissions)]};
}
function reserved(cfg,id){
 return [cfg.autorole,cfg.supportRole,cfg.birthday?.roleId,cfg.boosts?.roleId,cfg.verification?.roleId,cfg.verification?.removeRoleId,cfg.verification?.applicantRole,cfg.tsb?.refereeRole,...Object.values(cfg.tsb?.rankRoles||{}),...Object.values(cfg.roleButtons||{}),...Object.values(cfg.levelRoles||{}),...Object.values(cfg.personalRoles||{})].includes(id)||Boolean(cfg.delegatedRoles?.[id]?.length);
}
function compute(a,r,actor,me,guild,cfg){
 if(!r||r.id===guild.id||r.managed||!r.editable||roleIds(cfg.staffPolicy?.admin).includes(r.id)||me.roles?.cache?.has(r.id))throw new UserError('No se puede editar @everyone, integraciones ni los roles Admin designados.');
 if(me.roles.highest.comparePositionTo(r)<=0||(actor.id!==guild.ownerId&&actor.roles.highest.comparePositionTo(r)<=0)||actor.roles?.cache?.has(r.id))throw new UserError('El rol debe estar por debajo de Timmy y de ti, y no puedes editar un rol que tú tienes.');
 if(reserved(cfg,r.id))throw new UserError('Este rol se usa en autorroles, recompensas, verificación, soporte, competitivo o delegaciones. Separa esas funciones antes de editarlo.');
 const before=r.permissions.bitfield,requested=new PermissionsBitField((a.operation==='preset'?preset[a.preset]:a.permissions).map(k=>P[k])).bitfield;
 const after=a.operation==='add'?before|requested:a.operation==='remove'?before&~requested:requested;
 const added=after&~before;
 if((after&P.Administrator)!==0n)throw new UserError('El rol conserva Administrador. Usa el perfil Staff/Mod o retira Administrador explícitamente.');
 if(!me.permissions.has(P.ManageRoles)||!me.permissions.has(new PermissionsBitField(added)))throw new UserError('Timmy necesita Gestionar roles y los permisos que se añadirán.');
 const level=roleIds(cfg.staffPolicy?.staff).includes(r.id)?'staff':roleIds(cfg.staffPolicy?.mod).includes(r.id)?'mod':null;
 if(level){
  const permitted=new PermissionsBitField([...allowed.filter(k=>!['KickMembers','ViewAuditLog','ManageThreads','MuteMembers','DeafenMembers','MoveMembers'].includes(k)),...preset[level]].map(k=>P[k])).bitfield;
  if((added&~permitted)!==0n)throw new UserError('El permiso solicitado supera el nivel de este rol en la jerarquía de Timmy.');
 }
 return {before:String(before),after:String(after),added:display(new PermissionsBitField(added).toArray(false)),removed:display(new PermissionsBitField(before&~after).toArray(false)),final:display(new PermissionsBitField(after).toArray(false))};
}
function inspectEdit(a,r,actor,me,guild,cfg){
 const change=compute(a,r,actor,me,guild,cfg);
 if(a.preview&&(a.preview.before!==change.before||a.preview.after!==change.after))throw new UserError('Los permisos del rol cambiaron desde la vista previa. Solicita un plan nuevo.');
 a.role=r.id;a.preview=change;
 return change;
}
function describeEdit(a){
 const p=a.preview;
 return 'Editar permisos de <@&'+a.role+'>'+(a.operation==='preset'?' · Perfil '+(a.preset==='staff'?'Staff':'Mod'):'')+'\nAñadir: '+(p?.added||'—')+'\nRetirar: '+(p?.removed||'—')+'\nPermisos finales: '+(p?.final||'—')+'\nNo cambia la jerarquía del setup ni los permisos heredados de otros roles/canales.';
}
module.exports={parsePreset,validateEdit,inspectEdit,describeEdit};
