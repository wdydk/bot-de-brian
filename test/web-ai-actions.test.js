'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {suggestion,createGuidedActions}=require('../src/web-ai-actions');
test('recognises the requests shown in the web chat',()=>{
 assert.equal(suggestion('Créame un canal'),'channel');
 assert.equal(suggestion('Timmy, quiero crear un canal privado para administradores.'),'channel');
 assert.equal(suggestion('Me puedes crear un panel de ticket?'),'ticket');
 assert.equal(suggestion('¿Cómo reproduzco música?'),null);
});
test('preparation requires authorization and confirmation is bound to the session and server',async()=>{
 const guild={id:'123456789012345678',ownerId:'123456789012345679'};
 const owner={id:guild.ownerId}, visitor={id:'123456789012345680',permissions:{has:()=>false}};
 const actions=createGuidedActions({store:{guild:()=>({})}});
 const input={kind:'channel',name:'admin chat',access:'admins'};
 await assert.rejects(actions.prepare(guild,visitor,visitor,'sid',input),/administrador/);
 const draft=await actions.prepare(guild,owner,owner,'sid',input);
 assert.match(draft.summary,/#admin-chat/);
 await assert.rejects(actions.confirm(guild,owner,owner,'wrong',draft.token),/confirmación/);
 await assert.rejects(actions.confirm({...guild,id:'123456789012345681'},owner,owner,'sid',draft.token),/confirmación/);
 await assert.rejects(actions.confirm(guild,owner,owner,'sid','invalid'),/confirmación/);
});
