'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {AuditLogEvent,PermissionsBitField}=require('discord.js');
const {rank,isProtected,canConfigure,roleIds,savePolicy}=require('../src/staff-policy');
const {requireConfiguredAdmin}=require('../src/ai-role-actions');
const {P}=require('../src/permissions');
const admin=require('../src/admin-actions');
const {describe}=require('../src/server-audit');
const {safeName,validate}=require('../src/expression-import');
const a='410000000000000001',b='410000000000000002',s='410000000000000003',m='410000000000000004',s2='410000000000000005',g='110000000000000001',uid='210000000000000001',owner='210000000000000002',ch='310000000000000001';
test('multiple roles preserve highest level, authorization and protection for all role IDs',async()=>{
 const cfg={staffPolicy:{mode:'audit',staff:[s,s2],mod:m,admin:[a,b]}};
 const roles=new Map([a,b,s,s2,m].map(id=>[id,{id,managed:false,editable:true,permissions:new PermissionsBitField([a,b].includes(id)?[P.Administrator]:[])}]));
 const member={id:uid,roles:{cache:new Map([[b,roles.get(b)],[s2,roles.get(s2)]])},permissions:new PermissionsBitField([P.Administrator])};
 const guild={id:g,ownerId:owner,members:{fetch:async()=>member},roles:{fetch:async id=>roles.get(id)}};
 assert.equal(rank(member,guild,cfg.staffPolicy),'admin');
 assert.equal(canConfigure(member,guild,cfg),true);
 assert.equal(await requireConfiguredAdmin({guild,user:{id:uid}},cfg),member);
 assert.equal(isProtected(cfg,s2),true);
 assert.deepEqual(roleIds(s),[s]);
 member.roles.cache.delete(b);
 assert.equal(rank(member,guild,cfg.staffPolicy),'staff');
 assert.equal(canConfigure(member,guild,cfg),false);
 await assert.rejects(requireConfiguredAdmin({guild,user:{id:uid}},cfg),/rol Admin configurado/);
});
test('reply moderation resolves message author and does not silently choose missing role',async()=>{
 const plan=admin.request('<@123> mutealo 10 minutos motivo porque me dio la gana','123',true);
 assert.deepEqual(plan,{type:'timeout',target:null,duration:'10m',reason:'porque me dio la gana'});
 const ctx={guild:{id:g},channel:{id:ch},source:{reference:{messageId:'x'},fetchReference:async()=>({guild:{id:g},channelId:ch,author:{id:uid,bot:false}})}};
 const action=await admin.resolve(ctx,plan,'123');
 assert.equal(action.command,'timeout');assert.deepEqual(action.args,[uid,'10m','porque me dio la gana']);
 await assert.rejects(admin.resolve({...ctx,source:{}},plan,'123'),/Responde/);
 const bulk=admin.request('Timmy puedes removerle rol a todos?','123',true);
 await assert.rejects(admin.resolve(ctx,bulk,'123'),/Qué rol/);
 assert.equal(admin.request('Timmy cómo puedo mutear a alguien','123',true),null);
 assert.equal(admin.candidate('Timmy no mutealo 10 minutos','123',true),false);
});
test('model action cannot invent user or role, and only returns typed parameters',()=>{
 const response=args=>({functionCalls:[{name:'admin_action',args}]});
 assert.throws(()=>admin.validateCall(response({type:'ban',target:uid,reason:'spam'}),'Banea a otro por spam'),/Menciona/);
 assert.throws(()=>admin.validateCall(response({type:'bulk',operation:'remove',role:'VIP'}),'Quita el rol Fotos a todos'),/rol exacto/);
 assert.deepEqual(admin.validateCall(response({type:'timeout',target:'reply',duration:'10m',reason:'spam'}),'Silencia a este usuario 10 minutos por spam'),{type:'timeout',target:null,duration:'10m',reason:'spam'});
});
test('native audit records true executor and role changes',()=>{
 const r=describe({id:'123',executorId:uid,targetId:owner,action:AuditLogEvent.MemberRoleUpdate,changes:[{key:'$add',new:[{id:s,name:'Staff'}]},{key:'$remove',new:[{id:m,name:'Mod'}]}]});
 assert.equal(r.data.actor,uid);assert.equal(r.data.target.id,owner);assert.match(r.data.detail,/Añadidos: Staff/);assert.match(r.data.detail,/Retirados: Mod/);
 const move=describe({id:'124',executorId:uid,targetId:ch,action:AuditLogEvent.ChannelUpdate,changes:[{key:'position',old:2,new:4}]});
 assert.match(move.data.detail,/Posición: 2 → 4/);
});
test('expression upload names and Discord output dimensions are validated',()=>{
 assert.equal(safeName('emoji',undefined),false);assert.equal(safeName('emoji','Timmy_1'),true);
 const data=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(data);data.writeUInt32BE(320,16);data.writeUInt32BE(320,20);
 assert.doesNotThrow(()=>validate('sticker',data));
 data.writeUInt32BE(128,16);assert.throws(()=>validate('sticker',data),/320/);
 assert.throws(()=>validate('emoji',Buffer.from('not an image')),/Emoji/);
});
