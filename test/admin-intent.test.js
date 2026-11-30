'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,PermissionsBitField,ChannelType}=require('discord.js');
const {P}=require('../src/permissions');
const {candidate,validate,inspect,execute,propose}=require('../src/admin-intent');
const {canConfigure,savePolicy,policyOf}=require('../src/staff-policy');
const g='110000000000000001',owner='210000000000000001',admin='210000000000000002',normal='210000000000000003',adminRole='410000000000000001',botId='210000000000000004',role1='410000000000000002',role2='410000000000000003';
function fixture(){
 const roles=new Collection(),channels=new Collection(),calls=[];
 const role=(id,name,position,permissions=[])=>({id,name,position,editable:true,managed:false,permissions:new PermissionsBitField(permissions),comparePositionTo(other){return this.position-other.position;},async setPosition(pos){calls.push(['move',id,pos]);this.position=pos;}});
 const ar=role(adminRole,'Admin',20,[P.Administrator]),r1=role(role1,'Member',2),r2=role(role2,'VIP',4),highest=role('410000000000000009','Bot',30,[P.Administrator]);
 for(const r of [ar,r1,r2,highest])roles.set(r.id,r);
 const member=(id,held=[],permissions=[],top=r1)=>({id,roles:{cache:new Collection(held.map(r=>[r.id,r])),highest:top},permissions:new PermissionsBitField(permissions)});
 const actor=member(admin,[ar],[P.Administrator],ar),me=member(botId,[highest],[P.Administrator],highest),other=member(normal,[],[P.Administrator]),boss=member(owner,[],[P.Administrator],highest);
 const guild={id:g,ownerId:owner,roles:{everyone:role(g,'@everyone',0),fetch:async id=>id?roles.get(id):roles,create:async o=>{calls.push(['role',o]);const r=role(String(410000000000000100n+BigInt(roles.size)),o.name,1,o.permissions);roles.set(r.id,r);return r;}},channels:{fetch:async id=>id?channels.get(id):channels,create:async o=>{calls.push(['channel',o]);const ch={id:String(310000000000000100n+BigInt(channels.size)),...o};channels.set(ch.id,ch);return ch;}},members:{fetch:async({user})=>[actor,other,boss,me].find(x=>x.id===user),fetchMe:async()=>me}};
 const cfg={staffPolicy:{admin:adminRole}},store={guild:()=>cfg,patchGuild:(id,patch)=>Object.assign(cfg,patch)};
 const ctx={guild,user:{id:admin}};
 return {guild,roles,channels,calls,actor,other,boss,ctx,cfg,store};
}
test('intent routing distinguishes questions and directed requests; disallows privilege escalation',()=>{
 assert.ok(candidate('Timmy, mueve el rol Member por debajo de VIP',{requireAddress:true}));
 assert.equal(candidate('Timmy ¿cómo puedo crear roles?',{requireAddress:true}),false);
 assert.equal(candidate('Timmy no crees un rol'),false);
 assert.equal(candidate('crea un rol',{requireAddress:true}),false);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'create_role',name:'Test',permissions:['Administrator']}]}),/permisos/);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'move_role',role:'VIP',anchor:'Admin',direction:'top'}]}));
});
test('structured multi-action proposal creates real named role and private channel and moves existing role only on execute',async()=>{
 const {ctx,cfg,calls}=fixture();
 const plan=validate({kind:'plan',actions:[{type:'create_role',name:'Reports',permissions:['ManageMessages']},{type:'create_channel',name:'Reports Room',channelType:'text',visibility:'private',access:[{role:'Reports',permissions:['ViewChannel','SendMessages','ReadMessageHistory']}],category:null,topic:'Reportes'},{type:'move_role',role:'Member',anchor:'VIP',direction:'above'}]});
 await inspect(ctx,plan,cfg);assert.equal(calls.length,0);
 const result=await execute(ctx,plan,cfg);assert.equal(result.error,null);assert.equal(result.done.length,3);
 assert.deepEqual(calls[0][1].permissions,[P.ManageMessages]);
 const channel=calls[1][1];assert.equal(channel.name,'reports-room');assert.equal(channel.type,ChannelType.GuildText);
 assert.deepEqual(channel.permissionOverwrites[0].deny,[P.ViewChannel]);assert.deepEqual(channel.permissionOverwrites[1].allow,[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]);
 assert.deepEqual(calls[2],['move',role1,4]);
});
test('revalidation refuses unrelated administrators and protected role ordering',async()=>{
 const {ctx,cfg,calls,other}=fixture();
 const plan=validate({kind:'plan',actions:[{type:'move_role',role:'Member',anchor:'Admin',direction:'above'}]});
 await assert.rejects(inspect(ctx,plan,cfg),/administradores/);
 await assert.rejects(inspect({...ctx,user:{id:other.id}},plan,cfg),/Admin/);
 assert.equal(calls.length,0);
});
test('owner designates Admin; only designated Admin can edit lower hierarchy, and whitelist, never Admin',async()=>{
 const {guild,actor,other,boss,cfg,store}=fixture();
 assert.equal(canConfigure(boss,guild,cfg),true);assert.equal(canConfigure(actor,guild,cfg),true);assert.equal(canConfigure(other,guild,cfg),false);
 await savePolicy({store,guild,member:actor,next:{staff:role1,mod:role2,minutes:20},expected:0});
 assert.equal(policyOf(cfg).staff,role1);assert.equal(policyOf(cfg).minutes,20);
 await assert.rejects(savePolicy({store,guild,member:actor,next:{admin:role2}}),/Solo el dueño/);
 await savePolicy({store,guild,member:actor,next:{whitelist:[normal,normal]}});
 assert.deepEqual(policyOf(cfg).whitelist,[normal]);
 await assert.rejects(savePolicy({store,guild,member:other,next:{whitelist:[]}}),/Solo el dueño/);
 await savePolicy({store,guild,member:actor,next:{whitelist:[]}});
 assert.deepEqual(policyOf(cfg).whitelist,[]);
 await assert.rejects(savePolicy({store,guild,member:actor,next:{whitelist:['invalid']}}),/Whitelist/);
 actor.roles.cache.clear();assert.equal(canConfigure(actor,guild,cfg),false);
});
test('Gemini returns validated proposal only, and frees active counter',async()=>{
 const ai={available:true,active:0,model:'test',cooldown:new Map(),generate:async()=>({text:JSON.stringify({kind:'plan',actions:[{type:'create_role',name:'Fotos',permissions:['AttachFiles']}]})})};
 const p=await propose(ai,admin,'crea un rol Fotos para imágenes');
 assert.equal(p.actions[0].name,'Fotos');assert.equal(ai.active,0);
});
