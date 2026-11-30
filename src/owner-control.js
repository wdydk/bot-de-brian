'use strict';
const {UserError,Serial}=require('./core');
const {INVITE}=require('./official-community');
const validId=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
function createOwnerControl(client,store,env=process.env){
 const serial=new Serial();
 const owner=()=>validId(env.OWNER_DASHBOARD_USER_ID)?env.OWNER_DASHBOARD_USER_ID:null;
 const protectedId=()=>validId(env.OWNER_PROTECTED_GUILD_ID)?env.OWNER_PROTECTED_GUILD_ID:null;
 const state=()=>store.data.ownerControl||{blocked:{},events:[]};
 const blocked=id=>Object.hasOwn(state().blocked,id);
 function commit(next){
  const previous=store.data.ownerControl;
  store.data.ownerControl=next;
  try{store.save();}catch(e){if(previous===undefined)delete store.data.ownerControl;else store.data.ownerControl=previous;throw e;}
 }
 function change(id,kind,block){
  const before=state(), list={...before.blocked};
  if(block===true)list[id]=Date.now();
  if(block===false)delete list[id];
  commit({blocked:list,events:[{id,kind,at:Date.now()},...before.events].slice(0,200)});
 }
 async function notify(id,kind){
  if(!owner())return;
  try{const u=await client.users.fetch(owner());await u.send({content:'Timmy Max · '+kind+' · servidor ID '+id,allowedMentions:{parse:[]}});}catch(e){console.warn('[OWNER DM]',e.code||e.name);}
 }
 async function resolveProtection(){
  if(!owner())throw new UserError('Configura OWNER_DASHBOARD_USER_ID en Railway.');
  const raw=env.OWNER_PROTECTED_GUILD_ID;
  if(raw&&!protectedId())throw new UserError('OWNER_PROTECTED_GUILD_ID no es un ID de servidor válido.');
  let invite;try{invite=await client.fetchInvite(INVITE,{force:true});}catch{throw new UserError('No se pudo verificar la invitación oficial de Timmy. Acciones desactivadas por seguridad.');}
  const official=invite.guild?.id;
  if(!validId(official)||(protectedId()&&official!==protectedId()))throw new UserError('La protección del servidor oficial no coincide. Acción cancelada.');
  return official;
 }
 async function protect(id){
  if(id===protectedId()||id===env.GUILD_ID)throw new UserError('Este servidor está protegido.');
  if(id===await resolveProtection())throw new UserError('Este servidor está protegido.');
 }
 async function leave(id,block=false,verify=async()=>{}){
  if(!validId(id))throw new UserError('ID inválido.');
  return serial.run(id,async()=>{
   await protect(id);
   const g=client.guilds.cache.get(id);
   if(!g)throw new UserError('Timmy ya no está en ese servidor.');
   await verify();
   // Persist intent before leaving. If the Discord call fails, the requested block stays enabled.
   change(id,block?'bloqueo solicitado':'salida solicitada',block?true:undefined);
   try{await g.leave();}catch{change(id,'salida no confirmada');throw new UserError('Discord no confirmó la salida. Revisa el estado; si solicitaste bloqueo, sigue activo.');}
   change(id,'salida confirmada');
  });
 }
 async function unblock(id,verify=async()=>{}){
  if(!validId(id))throw new UserError('ID inválido.');
  return serial.run(id,async()=>{await verify();if(!blocked(id))throw new UserError('El servidor no está bloqueado.');change(id,'desbloqueado',false);});
 }
 async function enforce(g){
  if(!owner()||!blocked(g.id))return false;
  return serial.run(g.id,async()=>{
   if(!blocked(g.id)||!client.guilds.cache.has(g.id))return false;
   await protect(g.id);
   await g.leave();
   change(g.id,'reinstalación rechazada');
   await notify(g.id,'Reinstalación bloqueada');
   return true;
  });
 }
 async function joined(g){
  if(!owner())return false;
  if(blocked(g.id)){
   try{return await enforce(g);}catch(e){console.warn('[OWNER BLOCK]',e.code||e.name);return false;}
  }
  change(g.id,'instalado');await notify(g.id,'Instalado');return false;
 }
 async function departed(g){
  if(!owner()||g.available===false)return;
  change(g.id,'retirado');await notify(g.id,'Retirado');
 }
 return {owner,protectedId,resolveProtection,state,blocked,leave,unblock,enforce,joined,departed};
}
module.exports={createOwnerControl};
