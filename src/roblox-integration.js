'use strict';
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const {UserError,ExpiringCache}=require('./core');
const rbxId=x=>typeof x==='string'&&/^[1-9]\d{0,19}$/.test(x);
const discordId=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
class Roblox{
 constructor(store,env=process.env,fetchImpl=fetch){this.store=store;this.env=env;this.fetch=fetchImpl;this.cache=new ExpiringCache(60000,1000);this.bioPending=new ExpiringCache(600000,2000);this.bioRate=new ExpiringCache(5000,5000);this.bioBusy=new Set();this.avatarCache=new ExpiringCache(600000,2000);}
 ready(){return Boolean(this.env.ROBLOX_CLIENT_ID&&this.env.ROBLOX_CLIENT_SECRET);}
 db(){if(!this.database){this.database=new DatabaseSync(path.join(this.store.directory,'roblox-links.sqlite'));this.database.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS links(discord TEXT PRIMARY KEY,roblox TEXT NOT NULL UNIQUE,at INTEGER NOT NULL)');}return this.database;}
 linked(user){return this.db().prepare('SELECT roblox,at FROM links WHERE discord=?').get(user)||null;}
 unlink(user){this.bioPending.delete(user);this.db().prepare('DELETE FROM links WHERE discord=?').run(user);}
 begin(origin,user){
  if(!this.ready()||!discordId(user)||!origin.startsWith('https://'))throw new UserError('Vinculación Roblox no configurada o requiere HTTPS.');
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  const pending={state,verifier,user,at:Date.now()},url=new URL('https://apis.roblox.com/oauth/v1/authorize');
  url.search=new URLSearchParams({client_id:this.env.ROBLOX_CLIENT_ID,redirect_uri:origin+'/roblox/callback',scope:'openid profile',response_type:'code',state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}).toString();
  return {pending,url:url.href};
 }
 async json(url,options={}){
  let res;try{res=await this.fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw new UserError('Roblox no respondió.');}
  if(!res.ok)throw new UserError(res.status===429?'Roblox limitó las solicitudes. Espera.':'Roblox no confirmó esta consulta.');
  try{return await res.json();}catch{throw new UserError('Respuesta de Roblox inválida.');}
 }
 async bioLookup(input){
  if(typeof input!=='string')throw new UserError('Escribe tu nombre de usuario real de Roblox o ID numérico.');
  const name=input.trim();
  let id=name;
  if(!rbxId(id)){
   if(!/^[a-zA-Z0-9_]{3,20}$/u.test(name))throw new UserError('Escribe tu @username de Roblox (sin @), no el nombre visible.');
   const result=await this.json('https://users.roblox.com/v1/usernames/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({usernames:[name],excludeBannedUsers:true})});
   const found=result.data?.find(x=>typeof x.name==='string'&&x.name.toLowerCase()===name.toLowerCase());
   id=String(found?.id||'');
   if(!rbxId(id))throw new UserError('No encontré ese usuario de Roblox.');
  }
  const profile=await this.json('https://users.roblox.com/v1/users/'+id,{cache:'no-store',headers:{'Cache-Control':'no-cache'}});
  if(String(profile.id)!==id||typeof profile.name!=='string'||profile.isBanned===true)throw new UserError('Perfil Roblox no disponible.');
  return {id,name:profile.name,description:typeof profile.description==='string'?profile.description:null};
 }
 async bioOperation(user,work){
  if(!discordId(user))throw new UserError('Identidad Discord inválida.');
  if(this.bioBusy.has(user)||this.bioRate.get(user))throw new UserError('Espera cinco segundos antes de volver a intentar.');
  if(this.bioBusy.size>=10)throw new UserError('Hay varias verificaciones en curso. Intenta de nuevo.');
  this.bioBusy.add(user);this.bioRate.set(user,true);
  try{return await work();}finally{this.bioBusy.delete(user);}
 }
 async beginBio(user,input){
  return this.bioOperation(user,async()=>{
   if(this.linked(user))throw new UserError('Ya tienes una cuenta vinculada. Usa >robloxlink status o >robloxlink unlink para cambiarla.');
   const p=await this.bioLookup(input);
   const owner=this.db().prepare('SELECT discord FROM links WHERE roblox=?').get(p.id);
   if(owner&&owner.discord!==user)throw new UserError('Esa cuenta Roblox ya está vinculada a otro usuario.');
   const challenge={id:p.id,name:p.name,code:'TIMMY-'+randomBytes(12).toString('hex').toUpperCase()};
   this.bioPending.set(user,challenge);
   return {...challenge};
  });
 }
 async verifyBio(user){
  return this.bioOperation(user,async()=>{
   const pending=this.bioPending.get(user);
   if(!pending)throw new UserError('No tienes un código activo. Usa >robloxlink TU_USUARIO. Los códigos duran 10 minutos.');
   const profile=await this.bioLookup(pending.id);
   if(this.bioPending.get(user)!==pending)throw new UserError('El código expiró o fue cancelado. Solicita uno nuevo.');
   if(profile.description===null)throw new UserError('Roblox no devolvió una descripción pública. Revisa si tu descripción es visible o usa OAuth.');
   if(!profile.description.split(/\s+/u).includes(pending.code))throw new UserError('Todavía no encuentro el código exacto en tu descripción. Guarda el cambio, espera unos segundos y vuelve a usar >robloxlink verify.');
   const db=this.db();
   if(this.linked(user))throw new UserError('Ya tienes una cuenta vinculada. No cambié tu cuenta.');
   // Both uniqueness constraints are enforced atomically by SQLite.
   const result=db.prepare('INSERT OR IGNORE INTO links VALUES(?,?,?)').run(user,pending.id,Date.now());
   if(!result.changes)throw new UserError('La cuenta Roblox o Discord ya está vinculada. No modifiqué ninguna vinculación.');
   this.bioPending.delete(user);
   return {id:pending.id,name:profile.name};
  });
 }
 async connect(origin,user,pending,state,code,verify){
  if(!this.ready()||!pending||pending.user!==user||Date.now()-pending.at>300000||!eq(pending.state,state)||typeof code!=='string'||!code||code.length>2048)throw new UserError('Vinculación caducada o no válida.');
  const token=await this.json('https://apis.roblox.com/oauth/v1/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:this.env.ROBLOX_CLIENT_ID,client_secret:this.env.ROBLOX_CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:origin+'/roblox/callback',code_verifier:pending.verifier}).toString()});
  if(typeof token.access_token!=='string'||!token.access_token)throw new UserError('Roblox no devolvió autorización.');
  try{
   const profile=await this.json('https://apis.roblox.com/oauth/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token}});
   if(!rbxId(profile.sub))throw new UserError('Roblox no devolvió un ID válido.');
   await verify();
   const db=this.db(),owner=db.prepare('SELECT discord FROM links WHERE roblox=?').get(profile.sub);
   if(owner&&owner.discord!==user)throw new UserError('Esta cuenta ya está vinculada. Desvincúlala desde tu otra cuenta de Discord.');
   db.prepare('INSERT INTO links VALUES(?,?,?) ON CONFLICT(discord) DO UPDATE SET roblox=excluded.roblox,at=excluded.at').run(user,profile.sub,Date.now());
   this.bioPending.delete(user);
   return profile.sub;
  }finally{
   // No tokens are stored. Best-effort revocation of the short-lived grant.
   const revoke=token.refresh_token||token.access_token;
   await this.fetch('https://apis.roblox.com/oauth/v1/token/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:this.env.ROBLOX_CLIENT_ID,client_secret:this.env.ROBLOX_CLIENT_SECRET,token:revoke}).toString(),redirect:'error',signal:AbortSignal.timeout(5000)}).catch(()=>{});
  }
 }
 async avatars(ids){
  const unique=[...new Set(ids.filter(rbxId))].slice(0,100),out=new Map();
  const missing=unique.filter(id=>{const v=this.avatarCache.get(id);if(v){out.set(id,v);return false;}return true;});
  if(missing.length){
   const query=new URLSearchParams({userIds:missing.join(','),size:'150x150',format:'Png',isCircular:'false'});
   const result=await this.json('https://thumbnails.roblox.com/v1/users/avatar-headshot?'+query).catch(()=>null);
   for(const item of Array.isArray(result?.data)?result.data:[]){
    const id=String(item.targetId);
    if(!missing.includes(id)||item.state!=='Completed'||typeof item.imageUrl!=='string')continue;
    try{const u=new URL(item.imageUrl);if(u.protocol!=='https:'||!u.hostname.endsWith('.rbxcdn.com')||u.username||u.password||u.port)continue;
     out.set(id,u.href);this.avatarCache.set(id,u.href);
    }catch{}
   }
  }
  return out;
 }
 async profile(id){
  if(!rbxId(id))throw new UserError('Usa un ID numérico de Roblox.');
  const cached=this.cache.get(id);if(cached)return cached;
  const u=await this.json('https://users.roblox.com/v1/users/'+id);
  if(String(u.id)!==id||typeof u.name!=='string')throw new UserError('Perfil no disponible.');
  const friends=await this.json('https://friends.roblox.com/v1/users/'+id+'/friends/count').catch(()=>null);
  const p={id,name:u.name.slice(0,100),display:String(u.displayName||u.name).slice(0,100),created:typeof u.created==='string'?u.created.slice(0,10):null,friends:Number.isSafeInteger(friends?.count)?friends.count:null,url:'https://www.roblox.com/users/'+id+'/profile'};
  this.cache.set(id,p);return p;
 }
 close(){this.database?.close();this.database=null;}
}
module.exports={Roblox,rbxId};
