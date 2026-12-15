'use strict';
const {UserError}=require('./core');
const {clean}=require('./admin-conversation');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const {checkedRole}=require('./rewards');
const ROLE=/<@&(\d{17,20})>/u;
const MAX_XP=2147483647;
function request(text,options={}){
 const raw=clean(text,options.botId,Boolean(options.requireAddress));
 if(raw===null)return null;
 const sentence=/^(?:cuando (?:alguien|un miembro) (?:alcance|consiga|llegue a)) (\d{1,10})\s*XP,?\s*(?:dale|asígnale|asignale|entrega(?:le)?) (?:el )?rol (<@&\d{17,20}>)[.!]?$/iu.exec(raw);
 const list=/^(?:configura(?:me)? (?:las )?recompensas(?: de)? XP|crea(?:me)? (?:un )?embed de roles (?:de|por) experiencia)\s*:\s*(.+)$/iu.exec(raw);
 if(!sentence&&!list)return null;
 const items=sentence?[sentence[1]+' XP '+sentence[2]]:list[1].split(/\s*[,;]\s*/u);
 if(!items.length||items.length>20)throw new UserError('Prepara hasta 20 recompensas de XP por solicitud.');
 const rows=items.map(item=>{
  const m=/^(\d{1,10})\s*XP\s+(<@&\d{17,20}>)\s*[.]?$/iu.exec(item.trim());
  if(!m)throw new UserError('Usa el formato 250 XP @Rol, 1500 XP @OtroRol. Menciona los roles reales.');
  const xp=Number(m[1]),roleId=ROLE.exec(m[2])[1];
  if(!Number.isSafeInteger(xp)||xp<1||xp>MAX_XP)throw new UserError('Indica una XP entre 1 y '+MAX_XP+'.');
  return {xp,roleId};
 });
 if(new Set(rows.map(x=>x.xp)).size!==rows.length||new Set(rows.map(x=>x.roleId)).size!==rows.length)throw new UserError('No repitas cantidades ni roles en la misma solicitud.');
 return rows.sort((a,b)=>a.xp-b.xp);
}
async function inspect(ctx,cfg,rows,expected,tickets){
 const actor=await requireConfiguredAdmin(ctx,cfg);
 if(!cfg.levels.enabled)throw new UserError('Activa primero el módulo Niveles en /setup.');
 const before=JSON.stringify(Object.entries(cfg.levelRoles||{}).sort());
 if(expected!==undefined&&expected!==before)throw new UserError('Las recompensas cambiaron desde la vista previa. Prepara otra solicitud.');
 const next={...cfg.levelRoles};
 const snapshots=[];
 for(const {xp,roleId} of rows){
  const key='xp:'+xp;
  if(next[key]&&next[key]!==roleId)throw new UserError('Ya existe otra recompensa para '+xp+' XP. No la reemplazaré automáticamente.');
  if(Object.entries(next).some(([k,v])=>k!==key&&v===roleId))throw new UserError('Ese rol ya pertenece a otra recompensa.');
  if([cfg.verification?.applicantRole,cfg.tsb?.refereeRole,...Object.values(cfg.tsb?.rankRoles||{})].includes(roleId))throw new UserError('No se puede usar un rol reservado de verificación o competición.');
  const role=await checkedRole(ctx.guild,roleId,cfg,actor,'levels',tickets);
  snapshots.push([role.id,role.name,String(role.permissions.bitfield)]);
  next[key]=roleId;
 }
 if(Object.keys(next).filter(k=>k.startsWith('xp:')).length>50)throw new UserError('Máximo 50 recompensas personalizadas por servidor.');
 return {before,next,snapshots};
}
function describe(rows){
 return rows.map(({xp,roleId})=>'✦ <@&'+roleId+'> — **'+xp.toLocaleString('es-ES')+' XP**').join('\n');
}
async function apply(ctx,store,job){
 const cfg=store.guild(ctx.guild.id);
 const fresh=await inspect(ctx,cfg,job.rows,job.before,store.data?.tickets);
 if(JSON.stringify(job.snapshots)!==JSON.stringify(fresh.snapshots))throw new UserError('Un rol cambió desde la vista previa. Prepara otra solicitud.');
 store.patchGuild(ctx.guild.id,{levelRoles:fresh.next});
 return describe(job.rows);
}
module.exports={request,inspect,describe,apply};
