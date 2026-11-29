'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Roblox}=require('../src/roblox-integration');
const user='210000000000000001',other='210000000000000002';
function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-roblox-bio-'));
 const profiles={'42':{id:42,name:'TestPlayer',description:''},'43':{id:43,name:'AnotherPlayer',description:''}};
 const fetcher=async(url,options)=>{
  if(url==='https://users.roblox.com/v1/usernames/users'){
   const username=JSON.parse(options.body).usernames[0];
   return Response.json({data:Object.values(profiles).filter(p=>p.name.toLowerCase()===username.toLowerCase())});
  }
  const p=profiles[url.split('/').at(-1)];
  return p?Response.json(p):new Response('',{status:404});
 };
 const r=new Roblox({directory},{},fetcher);
 t.after(()=>{r.close();fs.rmSync(directory,{recursive:true,force:true});});
 return {r,profiles,directory,fetcher};
}
test('verify fresh public bio, bind numeric account and persist without OAuth',async t=>{
 const {r,profiles,directory,fetcher}=fixture(t);
 const p=await r.beginBio(user,'testplayer');
 assert.match(p.code,/^TIMMY-[A-F0-9]{24}$/);
 assert.equal(r.linked(user),null);
 r.bioRate.delete(user);
 await assert.rejects(r.verifyBio(user),/no encuentro/);
 profiles['43'].description=p.code;
 r.bioRate.delete(user);
 await assert.rejects(r.verifyBio(user),/no encuentro/);
 profiles['42'].description='My bio\n'+p.code;
 r.bioRate.delete(user);
 assert.equal((await r.verifyBio(user)).id,'42');
 assert.equal(r.linked(user).roblox,'42');
 profiles['42'].description='';
 r.bioRate.delete(user);
 await assert.rejects(r.verifyBio(user),/código activo/);
 await assert.rejects(r.beginBio(other,'42'),/ya está vinculada/);
 r.close();
 const restarted=new Roblox({directory},{},fetcher);
 try{assert.equal(restarted.linked(user).roblox,'42');}finally{restarted.close();}
});
test('challenges belong to their Discord requester and expire or cancel',async t=>{
 const {r,profiles}=fixture(t);
 const a=await r.beginBio(user,'42'), b=await r.beginBio(other,'42');
 assert.notEqual(a.code,b.code);
 profiles['42'].description=a.code;
 r.bioRate.delete(other);
 await assert.rejects(r.verifyBio(other),/no encuentro/);
 r.bioPending.items.get(user).expires=Date.now()-1;
 r.bioRate.delete(user);
 await assert.rejects(r.verifyBio(user),/código activo/);
 r.bioRate.delete(user);
 const next=await r.beginBio(user,'42');
 assert.notEqual(next.code,a.code);
 r.unlink(user);
 r.bioRate.delete(user);
 await assert.rejects(r.verifyBio(user),/código activo/);
 assert.equal(r.linked(user),null);
});
test('first valid verifier wins and another challenge cannot overwrite the link',async t=>{
 const {r,profiles}=fixture(t);
 const a=await r.beginBio(user,'42'), b=await r.beginBio(other,'42');
 profiles['42'].description=a.code+'\n'+b.code;
 r.bioRate.delete(user);r.bioRate.delete(other);
 await r.verifyBio(user);
 await assert.rejects(r.verifyBio(other),/ya está vinculada/);
 assert.equal(r.linked(other),null);
 assert.equal(r.linked(user).roblox,'42');
});
