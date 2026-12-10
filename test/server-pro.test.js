'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {PermissionsBitField,ChannelType,Collection,AuditLogEvent}=require('discord.js');
const {P}=require('../src/permissions');
const {snapshot,diff,activitySummary,permissionReport,recordActivity,restoreMissing,designPlan}=require('../src/server-pro');
const {SecurityExpansion}=require('../src/security-expansion');
const admin=require('../src/admin-actions');
const id=n=>String(410000000000000000n+BigInt(n));
const guildId=id(1),owner=id(2),botId=id(3);
const role=(n,name,bits=[])=>({id:id(n),name,position:n,permissions:new PermissionsBitField(bits),managed:false});
const channel=(n,name,parentId=null,type=ChannelType.GuildText)=>({id:id(n),name,type,parentId,position:n,permissionOverwrites:{cache:new Collection()}});
const coll=arr=>new Collection(arr.map(x=>[x.id,x]));
test('server snapshot serializes roles and access rules, excludes integrations and reports differences',()=>{
 const roles=coll([role(1,'@everyone'),role(4,'Staff',[P.ManageMessages]),{...role(5,'Integration'),managed:true}]);
 const c=channel(6,'private');c.permissionOverwrites.cache.set(guildId,{id:guildId,type:0,allow:new PermissionsBitField(),deny:new PermissionsBitField(P.ViewChannel)});
 const saved=snapshot({id:guildId},roles,coll([c]),owner,123);
 assert.equal(saved.roles.length,1);assert.equal(saved.channels[0].overwrites[0].deny,String(P.ViewChannel));
 assert.equal(saved.at,123);assert.doesNotThrow(()=>JSON.stringify(saved));
 assert.equal(diff(saved,coll([]),coll([])).missingRoles.length,1);
 assert.equal(diff(saved,roles,coll([{...c,name:'new'}])).changedChannels.length,1);
});
test('non-destructive restoration recreates only ordinary roles without grants and channels in private review',async()=>{
 const normal=role(4,'Normal',[P.SendMessages]),danger=role(5,'Administrator',[P.Administrator]);
 const c=channel(6,'general'),saved=snapshot({id:guildId},coll([normal,danger]),coll([c]),owner);
 const currentRoles=coll([]),currentChannels=coll([]),writes=[];
 const guild={id:guildId,roles:{fetch:async()=>currentRoles,create:async options=>{writes.push(options);return{id:id(10)};}},channels:{fetch:async()=>currentChannels,create:async options=>{writes.push(options);return{id:id(11)};}},members:{fetchMe:async()=>({id:botId,permissions:new PermissionsBitField(P.Administrator)})}};
 const r=await restoreMissing(guild,saved,owner);
 assert.equal(r.created.length,2);assert.equal(r.skipped.length,1);
 assert.deepEqual(writes[0].permissions,[]);
 assert.equal(writes[1].permissionOverwrites[0].id,guildId);
 assert.deepEqual(writes[1].permissionOverwrites[0].deny,[P.ViewChannel]);
 assert.equal(writes[1].permissionOverwrites[1].id,botId);
});
test('activity is deduplicated and reports rolling window by actor',()=>{
 const cfg={},store={guild:()=>cfg,patchGuild:(_g,p)=>Object.assign(cfg,p)},now=Date.now();
 const event={id:'x',actor:owner,title:'Rol modificado',at:now};
 recordActivity(store,guildId,event);recordActivity(store,guildId,event);
 recordActivity(store,guildId,{id:'y',actor:owner,title:'Canal creado',at:now});
 recordActivity(store,guildId,{id:'z',actor:botId,title:'Timeout',at:now-8*86400000});
 assert.equal(cfg.serverActivity.length,3);
 assert.deepEqual(activitySummary(cfg.serverActivity,7,now),[{actor:owner,total:2,roles:1,channels:1,moderation:0}]);
});
test('permissions diagnostic flags unconfigured and overprivileged roles',()=>{
 const cfg={staffPolicy:{staff:[id(4)],admin:[id(6)]}};
 const rows=permissionReport({id:guildId},coll([role(1,'@everyone',[P.ManageRoles]),role(4,'Staff',[P.Administrator]),role(5,'NativeAdmin',[P.Administrator])]),{permissions:new PermissionsBitField(),roles:{highest:{comparePositionTo:()=>1}}},cfg);
 assert.ok(rows.some(x=>x.includes('@everyone')));
 assert.ok(rows.some(x=>x.includes('Staff/Mod')));
 assert.ok(rows.some(x=>x.includes('Admin inválido')));
 assert.ok(rows.some(x=>x.includes('Administrador nativo')));
});
test('anti-nuke warns immediately about a newly granted dangerous permission',async()=>{
 const cfg={securityExpansion:{nuke:true,threshold:10}},store={guild:()=>cfg,patchGuild:(_g,p)=>Object.assign(cfg,p)},alerts=[];
 const s=new SecurityExpansion(store,async(...a)=>alerts.push(a),()=>1000);
 const entry={id:'e',executorId:id(4),targetId:id(5),createdTimestamp:1000,action:AuditLogEvent.RoleUpdate,changes:[{key:'permissions',old:'0',new:String(P.Administrator)}]};
 await s.audit(entry,{id:guildId,ownerId:owner},botId);
 await s.audit(entry,{id:guildId,ownerId:owner},botId);
 assert.equal(alerts.length,1);assert.match(alerts[0][2].detail,/permisos sensibles/);
 assert.equal(cfg.moderationCases.length,1);
});
test('new natural commands keep destructive actions confirmed and informational ban questions stay conversational',async()=>{
 for(const t of ['¿Puedes banear?','Timmy, ¿puedes banear?']){assert.equal(admin.request(t,'123',false),null);assert.equal(admin.candidate(t,'123',false),false);}
 const ctx={};
 const a=await admin.resolve(ctx,admin.request('Timmy bloquea este canal','123',true),'123');
 assert.equal(a.command,'lock');assert.equal(a.confirm,true);
 const b=await admin.resolve(ctx,admin.request('Timmy pon el modo lento a 10 segundos','123',true),'123');
 assert.deepEqual(b.args,['10']);assert.equal(b.confirm,true);
});

test('server design templates stay in the existing six-action validated builder',()=>{
 const {validate}=require('../src/admin-intent');
 for(const key of ['community','competitive','support']){const p=validate(designPlan(key));assert.equal(p.kind,'plan');assert.ok(p.actions.length<=6);}
 assert.throws(()=>designPlan('unknown'),/Elige/);
});

test('security report never labels observed alerts as blocked attacks and filters by window',()=>{
 const {securityReport}=require('../src/server-pro');
 const now=Date.now(),cfg={securityExpansion:{nuke:true,captcha:true},protection:{enabled:true,gate:true},logChannel:id(10),serverBackups:[{}],moderationCases:[{kind:'audit-alert',at:now},{kind:'audit-alert',at:now-8*86400000},{kind:'ban',at:now,appeal:{status:'pending'}}]};
 const report=securityReport(cfg,now);assert.equal(report.alerts,1);assert.equal(report.risk,'Revisar alertas');assert.equal(report.raid,true);assert.equal(report.pendingAppeals,1);
});
test('command tester uses real access rules without invoking command handlers',()=>{
 const {simulatePermission}=require('../src/server-pro');
 const guild={id:guildId,ownerId:owner},member={id:id(44),permissions:new PermissionsBitField(),roles:{cache:new Collection()}};
 const ctx={guild,channel:{permissionsFor:m=>m.permissions}},cfg={staffPolicy:{mode:'off'},delegatedRoles:{}};
 const def={name:'ban',guild:true,adminOnly:true,handler:()=>{throw new Error('must not execute');}};
 assert.equal(simulatePermission(def,ctx,cfg,member,null).allowed,false);
 assert.equal(simulatePermission(def,ctx,cfg,{...member,id:owner},null).allowed,true);
});
