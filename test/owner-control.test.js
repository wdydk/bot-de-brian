'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createOwnerControl}=require('../src/owner-control');
const A='11111111111111111',B='22222222222222222',U='33333333333333333';
function setup(){
 const calls=[],dm=[],store={data:{guilds:{[B]:{saved:'keep'}},tickets:{}},save(){}};
 const guilds=new Map();
 const install=id=>{const g={id,leave:async()=>{calls.push(id);guilds.delete(id);}};guilds.set(id,g);return g;};
 install(A);install(B);
 const client={guilds:{cache:guilds},fetchInvite:async()=>({guild:{id:A}}),users:{fetch:async id=>({send:async msg=>dm.push([id,msg.content])})}};
 const env={OWNER_DASHBOARD_USER_ID:U,OWNER_PROTECTED_GUILD_ID:A};
 return {store,client,env,install,calls,dm,c:createOwnerControl(client,store,env)};
}
test('leave and block preserve guild configuration, persist across control recreation and can be undone',async()=>{
 const h=setup();await h.c.leave(B,true);
 assert.deepEqual(h.calls,[B]);assert.equal(h.store.data.guilds[B].saved,'keep');assert.ok(h.c.blocked(B));
 const next=createOwnerControl(h.client,h.store,h.env);assert.ok(next.blocked(B));
 assert.equal(await next.joined(h.install(B)),true);assert.deepEqual(h.calls,[B,B]);
 await next.unblock(B);assert.equal(next.blocked(B),false);
 assert.equal(await next.joined(h.install(B)),false);
 await next.departed(h.client.guilds.cache.get(B));
 assert.ok(h.dm.every(x=>x[0]===U));
 assert.ok(next.state().events.some(x=>x.kind==='retirado'));
});
test('official protection and failures fail closed, including revalidation before leaving',async()=>{
 const h=setup();
 await assert.rejects(h.c.leave(A,true),/protegido/);
 h.client.fetchInvite=async()=>({guild:{id:B}});
 await assert.rejects(h.c.leave(B,true),/protección/);
 h.client.fetchInvite=async()=>({guild:{id:A}});
 await assert.rejects(h.c.leave(B,true,async()=>{throw Error('revoked');}),/revoked/);
 h.store.save=()=>{throw Error('storage');};
 await assert.rejects(h.c.leave(B,true),/storage/);
 assert.deepEqual(h.calls,[]);assert.equal(h.c.blocked(B),false);
});
test('a failed departure keeps the requested block and may be retried',async()=>{
 const h=setup();h.client.guilds.cache.get(B).leave=async()=>{throw Error('network');};
 await assert.rejects(h.c.leave(B,true),/no confirmó/);assert.ok(h.c.blocked(B));
 await h.c.enforce(h.install(B));assert.deepEqual(h.calls,[B]);
});


test('official invite resolves safely without manual protected ID',async()=>{
 const h=setup();delete h.env.OWNER_PROTECTED_GUILD_ID;
 assert.equal(await h.c.resolveProtection(),A);
 await assert.rejects(h.c.leave(A,true),/protegido/);
 h.client.fetchInvite=async()=>{throw Error('offline');};
 await assert.rejects(h.c.leave(B,true),/verificar la invitación oficial/);
 assert.deepEqual(h.calls,[]);
 h.client.fetchInvite=async()=>({guild:{id:A}});
 await h.c.leave(B,true);assert.deepEqual(h.calls,[B]);
});
test('invalid explicit protection ID does not silently fall back',async()=>{
 const h=setup();h.env.OWNER_PROTECTED_GUILD_ID='invalid';
 await assert.rejects(h.c.leave(B,true),/no es un ID/);assert.deepEqual(h.calls,[]);
});
