'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,PermissionsBitField,ChannelType}=require('discord.js');
const {P}=require('../src/permissions');
const {candidate,validate,inspect,execute,propose,description,parsePreset}=require('../src/admin-intent');
const {canConfigure,savePolicy,policyOf}=require('../src/staff-policy');
const g='110000000000000001',owner='210000000000000001',admin='210000000000000002',normal='210000000000000003',adminRole='410000000000000001',botId='210000000000000004',role1='410000000000000002',role2='410000000000000003';
function fixture(){
 const roles=new Collection(),channels=new Collection(),calls=[];
 const role=(id,name,position,permissions=[])=>({id,name,position,editable:true,managed:false,permissions:new PermissionsBitField(permissions),comparePositionTo(other){return this.position-other.position;},async setPosition(pos){calls.push(['move',id,pos]);this.position=pos;},async setPermissions(bits){calls.push(['permissions',id,bits]);this.permissions=new PermissionsBitField(bits);}});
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
test('apagar no admite otros cambios sin validar, revisiones vencidas ni una delegación revocada',async()=>{
 const {guild,actor,other,cfg,store}=fixture();
 cfg.staffPolicy={...policyOf(cfg),mode:'enforce',staff:'410000000000000099',mod:role2,channel:'310000000000000099',revision:1};
 const stop=(next={mode:'off'})=>savePolicy({store,guild,member:actor,next,expected:1});
 await assert.rejects(stop({mode:'off',minutes:20}),/roles normales/);
 guild.members.fetch=async()=>other;
 await assert.rejects(stop(),/Ya no tienes el rol Admin/);
 guild.members.fetch=async()=>{
    cfg.staffPolicy={...cfg.staffPolicy,revision:2,minutes:45};
    return actor;
 };
 await assert.rejects(stop(),/configuración cambió/);
 await assert.rejects(stop(),/configuración cambió/);
 assert.equal(cfg.staffPolicy.mode,'enforce');
 assert.equal(cfg.staffPolicy.minutes,45);
});

test('Gemini returns validated proposal only, and frees active counter',async()=>{
 const ai={available:true,active:0,model:'test',cooldown:new Map(),generate:async()=>({text:JSON.stringify({kind:'plan',actions:[{type:'create_role',name:'Fotos',permissions:['AttachFiles']}]})})};
 const p=await propose(ai,admin,'crea un rol Fotos para imágenes');
 assert.equal(p.actions[0].name,'Fotos');assert.equal(ai.active,0);
});

test('screenshot request parses directly and replaces excessive permissions only after confirmation',async()=>{
 const {ctx,cfg,roles,calls}=fixture(),r=roles.get(role1);
 r.name='Trail Staff';r.permissions=new PermissionsBitField([P.Administrator,P.BanMembers,P.ManageRoles]);
 const text='Timmy modifica el rol <@&'+role1+'> con permisos de un staff';
 assert.equal(candidate(text,{requireAddress:true}),true);
 const plan=validate(parsePreset(text,{requireAddress:true}));
 await inspect(ctx,plan,cfg);assert.equal(calls.length,0);
 assert.match(description(plan),/Retirar:.*Administrador/);
 assert.match(description(plan),/Moderar miembros/);
 const result=await execute(ctx,plan,cfg);
 assert.equal(result.error,null);
 assert.deepEqual(calls,[['permissions',role1,P.ManageMessages|P.ModerateMembers]]);
 assert.equal(r.permissions.has(P.Administrator),false);
});
test('role edit cannot grant admin, modify designated admin, modify automatic roles, or execute a stale preview',async()=>{
 const {ctx,cfg,roles,calls}=fixture();
 const p=(role,operation,permissions)=>validate({kind:'plan',actions:[{type:'edit_role_permissions',role,operation,permissions}]});
 assert.throws(()=>p(role1,'add',['Administrator']),/no permitidos/);
 await assert.rejects(inspect(ctx,p(adminRole,'remove',['Administrator']),cfg),/Admin designados/);
 await assert.rejects(inspect(ctx,p(role1,'add',['ManageMessages']),{...cfg,autorole:role1}),/autorroles/);
 await assert.rejects(inspect(ctx,p(role1,'add',['KickMembers']),{staffPolicy:{admin:adminRole,staff:role1}}),/supera el nivel/);
 const plan=p(role1,'add',['AttachFiles']);
 await inspect(ctx,plan,cfg);
 roles.get(role1).permissions.add(P.ViewChannel);
 await assert.rejects(execute(ctx,plan,cfg),/cambiaron desde la vista previa/);
 assert.equal(calls.length,0);
});
test('custom role edits retain unrelated permissions, reject mixed plans and preserve the native admin safeguard',async()=>{
 const {ctx,cfg,roles,calls}=fixture(),r=roles.get(role1);
 r.permissions=new PermissionsBitField(P.ViewChannel);
 const plan=validate({kind:'plan',actions:[{type:'edit_role_permissions',role:role1,operation:'add',permissions:['AttachFiles']}]});
 await inspect(ctx,plan,cfg);await execute(ctx,plan,cfg);
 assert.equal(r.permissions.has([P.ViewChannel,P.AttachFiles]),true);
 assert.equal(calls.length,1);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'edit_role_permissions',role:role1,operation:'preset',preset:'staff'},{type:'create_role',name:'Test',permissions:[]}]}),/por solicitud/);
 assert.equal(parsePreset('Timmy cómo modifico el rol Staff con permisos de staff'),null);
});

const builder=require('../src/server-builder');
const {topic}=require('../src/guided-community');
test('server request with welcome channel is routed to builder, not greeting editor',()=>{
 const text='Timmy, quiero un servidor competitivo de The Strongest Battlegrounds con un diseño profesional y minimalista.\nCrea canales welcome, rankings, match-results y roles.';
 const req=builder.request(text,{requireAddress:true});
 assert.equal(req.kind,'server');assert.equal(req.theme,'competitive');
 assert.equal(topic(text),null);
 assert.equal(topic('Timmy, crea un canal llamado welcome'),null);
 assert.equal(topic('Timmy, créame una bienvenida morada'),'welcome');
 assert.equal(builder.request('Timmy, cómo creo un servidor competitivo'),null);
 assert.equal(builder.request('Timmy, no crees un servidor competitivo'),null);
 assert.equal(builder.request('Timmy, crea un canal en mi servidor competitivo'),null);
 assert.equal(builder.request('crea un servidor competitivo',{requireAddress:true}),null);
 assert.equal(builder.request('Timmy, crea un rol Staff y dale Administrador'),null);
});
test('builder preflights complete competitive blueprint, creates channels under new categories and does not overwrite existing roles',async()=>{
 const {ctx,cfg,calls,roles,channels,other}=fixture();
 const req=builder.request('Timmy créame un servidor competitivo con canales, roles y permisos');
 const raw=builder.build(req,{roles:[...roles.values()],channels:[...channels.values()]});
 assert.ok(raw.actions.length>30&&raw.actions.length<=40);
 assert.throws(()=>validate(raw),/seis acciones/);
 const plan=validate(raw,{builder:true});
 const existing=[...roles.values()].map(r=>[r.id,r.name,String(r.permissions.bitfield)]);
 await inspect(ctx,plan,cfg);assert.equal(calls.length,0);
 await assert.rejects(inspect({...ctx,user:{id:other.id}},plan,cfg),/Admin/);
 const result=await execute(ctx,plan,cfg);
 assert.equal(result.error,null);assert.equal(result.done.length,plan.actions.length);
 for(const [id,n,p] of existing){assert.equal(roles.get(id).name,n);assert.equal(String(roles.get(id).permissions.bitfield),p);}
 const newRoles=calls.filter(c=>c[0]==='role').map(c=>c[1]);
 assert.ok(newRoles.every(r=>!r.permissions.includes(P.Administrator)&&!r.permissions.includes(P.ManageRoles)));
 assert.deepEqual(newRoles.find(r=>r.name==='Staff').permissions,[P.ManageMessages,P.ModerateMembers]);
 assert.deepEqual(newRoles.find(r=>r.name==='Moderator').permissions,[P.ManageMessages,P.ModerateMembers,P.KickMembers]);
 assert.ok(newRoles.some(r=>r.name==='Admin-2'&&r.permissions.length===0));
 const board=calls.find(c=>c[0]==='channel'&&c[1].name==='rankings')[1];
 assert.ok(board.permissionOverwrites[0].deny.includes(P.SendMessages));
 assert.equal(channels.get(board.parent).name,'COMPETITIVE');
 const staff=calls.find(c=>c[0]==='channel'&&c[1].name==='staff-chat')[1];
 assert.deepEqual(staff.permissionOverwrites[0].deny,[P.ViewChannel]);
 assert.equal(staff.permissionOverwrites.some(o=>o.id===role1),false);
 const logs=calls.find(c=>c[0]==='channel'&&c[1].name==='moderation-logs')[1];
 assert.ok(logs.permissionOverwrites[1].deny.includes(P.SendMessages));
});
test('automatic staff role preset, style choice, custom scope and safety checks',()=>{
 const req=builder.request('Timmy créame un rol staff');
 assert.deepEqual(builder.build(req).actions[0].permissions,['ManageMessages','ModerateMembers']);
 assert.throws(()=>builder.build(builder.request('Timmy crea un rol administrador')),/Administrador/);
 const aesthetic=builder.build(builder.request('Timmy crea un servidor competitivo aesthetic'));
 assert.ok(aesthetic.actions.some(a=>a.name==='〔 ⚔ 〕 COMPETITIVE'));
 assert.throws(()=>builder.build(builder.request('Timmy crea un servidor competitivo\n- otro-canal')),/lista personalizada/);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'create_role',name:'Admin',permissions:['Administrator']}]},{builder:true}));
});

test('explicit delete intent is narrow, requires an addressed request when configured and does not need AI',()=>{
 const id='310000000000000111',parse=require('../src/admin-intent').parseDelete;
 assert.deepEqual(parse('Timmy elimina el canal <#'+id+'>',{requireAddress:true}),{kind:'plan',actions:[{type:'delete_channel',channel:id}]});
 for(const t of ['Timmy no elimines el canal general','Timmy cómo elimino el canal general','Timmy elimina el canal general y otro','elimina el canal general'])assert.equal(parse(t,{requireAddress:true}),null);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'delete_channel',channel:id},{type:'create_role',name:'Test',permissions:[]}]}),/por solicitud/);
});
test('delete preview is read-only, checks authorization, configuration and stale target, then deletes just once',async()=>{
 const {ctx,cfg,channels,calls,other}=fixture(),id='310000000000000111';
 const ch={id,name:'ola-si',guild:ctx.guild,type:ChannelType.GuildText,deletable:true,parentId:null,permissionsFor:()=>new PermissionsBitField([P.ViewChannel,P.ManageChannels]),permissionOverwrites:{cache:new Collection()},async delete(reason){calls.push(['delete',id,reason]);channels.delete(id);}};
 channels.set(id,ch);const plan=()=>validate({kind:'plan',actions:[{type:'delete_channel',channel:id}]});
 await assert.rejects(inspect({...ctx,user:{id:other.id}},plan(),cfg),/Admin/);
 await assert.rejects(inspect(ctx,plan(),{...cfg,logChannel:id}),/vinculado/);
 await assert.rejects(inspect({...ctx,isProtectedAdminChannel:()=>true},plan(),cfg),/vinculado/);
 const p=plan();await inspect(ctx,p,cfg);assert.equal(calls.length,0);assert.match(description(p),/permanentemente/);
 ch.name='changed';await assert.rejects(execute(ctx,p,cfg),/cambió/);assert.equal(calls.length,0);
 ch.name='ola-si';const result=await execute(ctx,p,cfg);assert.equal(result.error,null);assert.equal(calls.length,1);assert.equal(calls[0][1],id);
 await assert.rejects(execute(ctx,p,cfg),/No encontré/);
});
