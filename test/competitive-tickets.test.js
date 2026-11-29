'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,PermissionsBitField,ChannelType}=require('discord.js');
const {CompetitiveTickets,validateChallenge,inviteRequest}=require('../src/competitive-tickets');
const {ensureRankRoles,syncRankRoles,names}=require('../src/competitive-ranks');
const {Competitive}=require('../src/competitive');
const {P}=require('../src/permissions');
const a='210000000000000001',b='210000000000000002',ref='210000000000000003',g='110000000000000001',roleId='410000000000000001',cat='310000000000000001',panel='310000000000000002',chId='310000000000000003',msgId='510000000000000001';
test('challenge requires saved phase and an available occupied top slot',()=>{
    const s={challengePhase:2,players:{[a]:{phase:2,tier:'low',strength:'weak'},[b]:{phase:1,tier:'high',position:4}}};
    assert.equal(validateChallenge(s,a,b).position,4);
    s.players[a].phase=3;assert.throws(()=>validateChallenge(s,a,b),/Phase 2/);
    s.players[a].phase=null;assert.throws(()=>validateChallenge(s,a,b),/evaluación/);
    s.players[a].phase=0;s.players[b].position=null;assert.throws(()=>validateChallenge(s,a,b),/Top 10/);
    s.players[b].position=4;s.players[b].status='No disponible';assert.throws(()=>validateChallenge(s,a,b),/disponible/);
    assert.throws(()=>validateChallenge(s,a,a),/ti mismo/);
});
test('rank roles create only zero-permission roles, replace previous rank and reject privileged roles',async()=>{
    const roles=new Collection(),held=new Collection(),channels=new Collection();
    const guild={id:g,channels:{cache:channels,fetch:async()=>channels},roles:{fetch:async()=>roles,create:async opts=>{
        assert.deepEqual(opts.permissions,[]);
        const r={id:String(410000000000000010n+BigInt(roles.size)),name:opts.name,guild,editable:true,managed:false,permissions:new PermissionsBitField()};
        roles.set(r.id,r);return r;
    }}};
    const me={permissions:new PermissionsBitField([P.ManageRoles]),roles:{highest:{comparePositionTo:()=>1}}};
    const member={id:a,user:{bot:false},manageable:true,roles:{cache:held,add:async id=>held.set(id,roles.get(id)),remove:async id=>held.delete(id)}};
    guild.members={fetchMe:async()=>me,fetch:async()=>member};
    const s={},cfg={tsb:s,delegatedRoles:{}},store={guild:()=>cfg,patchGuild:(id,x)=>Object.assign(cfg,x)};
    await ensureRankRoles(guild,store,s);assert.equal(roles.size,names.length);
    await syncRankRoles(guild,store,s,a,{phase:1,tier:'low',strength:'weak'});
    assert.deepEqual([...held.values()].map(r=>r.name).sort(),['Low','Phase 1','Weak']);
    await syncRankRoles(guild,store,s,a,{phase:0,tier:'high',strength:'strong'});
    assert.deepEqual([...held.values()].map(r=>r.name).sort(),['High','Phase 0','Strong']);
    await syncRankRoles(guild,store,s,a,null);assert.equal(held.size,0);
    roles.get(s.rankRoles.low).permissions=new PermissionsBitField([P.ManageRoles]);
    await assert.rejects(syncRankRoles(guild,store,s,a,{phase:1,tier:'low',strength:'weak'}));
    assert.equal(held.size,0);
});
test('owner confirmation corrects a score and clears the top without deleting profiles',async()=>{
    const match={id:'12345678-abcd-1234-1234-123456789abc',a,b,winner:a,score:'10-7'};
    const cfg={tsb:{enabled:true,players:{[a]:{roblox:'42',position:1,wins:1,losses:0},[b]:{roblox:'43',position:2,wins:0,losses:1}},matches:[match]}};
    const store={guild:()=>cfg,patchGuild:(id,x)=>Object.assign(cfg,x)},competitive=new Competitive(store,{linked:()=>null});
    const ctx=id=>({guild:{id:g,ownerId:ref},user:{id},reply:async()=>{}});
    await assert.rejects(competitive.run(ctx(a),['deletematch','12345678','CONFIRMAR']),/dueño/);
    await assert.rejects(competitive.run(ctx(ref),['deletematch','12345678']),/Confirma/);
    await competitive.run(ctx(ref),['deletematch','12345678','CONFIRMAR']);
    assert.equal(cfg.tsb.players[a].wins,0);assert.equal(cfg.tsb.players[b].losses,0);
    await competitive.run(ctx(ref),['clearboard','CONFIRMAR']);
    assert.equal(cfg.tsb.players[a].position,null);assert.equal(Object.keys(cfg.tsb.players).length,2);
    await competitive.run(ctx(ref),['reset',a,'CONFIRMAR']);assert.equal(cfg.tsb.players[a],undefined);
    assert.equal(cfg.tsb.audit.length,3);
});
test('private challenge ticket validates the top, evidence is referred to staff, and only referee can accept',async()=>{
    const cfg={ai:true,tsb:{enabled:true,refereeRole:roleId,ticketCategory:cat,ticketPanelChannel:panel,ticketPanelMessage:msgId,challengePhase:2,
        players:{[a]:{phase:2,tier:'low',strength:'weak',roblox:'42'},[b]:{phase:1,tier:'high',position:4,roblox:'43'}}}};
    const store={data:{tickets:{}},guild:()=>cfg,save:()=>{}};
    const replies=[],sent=[],created=[],overwrites=[];
    const channel={id:chId,send:async p=>{sent.push(p);return {id:msgId};},delete:async()=>{},permissionsFor:()=>new PermissionsBitField([P.Administrator]),permissionOverwrites:{edit:async(id,flags)=>overwrites.push({id,flags}),delete:async()=>{}}};
    const guild={id:g,roles:{fetch:async()=>({id:roleId,managed:false})},members:{fetch:async({user})=>({id:user,roles:{cache:new Collection(user===ref?[[roleId,true]]:[])}}),fetchMe:async()=>({id:'410000000000000099',permissions:new PermissionsBitField([P.Administrator])})},
        channels:{fetch:async id=>id===cat?{id:cat,type:ChannelType.GuildCategory}:null,create:async opts=>{created.push(opts);return channel;}}};
    const competitive=new Competitive(store,{linked:uid=>({roblox:uid===a?'42':'43'})});
    const tickets={get:id=>store.data.tickets[id],staff:m=>m.id===ref,row:()=>new (require('discord.js').ActionRowBuilder)().addComponents(new (require('discord.js').ButtonBuilder)().setCustomId('close').setLabel('Cerrar').setStyle(2))};
    let generated=0;
    const manager=new CompetitiveTickets(store,tickets,competitive,{available:true,active:0,generate:async()=>{generated++;return {text:'Test'};}});
    const interaction={guild,channelId:panel,user:{id:a},fields:{getTextInputValue:k=>({target:b,detail:'Quiero retarlo'})[k]},editReply:async p=>replies.push(p)};
    await manager.open(interaction,'challenge');
    assert.equal(store.data.tickets[chId].challenge.position,4);
    assert.ok(created[0].permissionOverwrites.find(x=>x.id===g).deny.includes(P.ViewChannel));
    assert.ok(created[0].permissionOverwrites.find(x=>x.id===roleId).allow.includes(P.ViewChannel));
    const message={id:msgId,guild,channel,author:{id:a},url:'https://discord.com/channels/'+g+'/'+chId+'/'+msgId,content:'no analizar video',attachments:new Collection([['file',{name:'test.mp4'}]])};
    await manager.evidence(message);assert.equal(store.data.tickets[chId].evidence,undefined);
    const ctx={guild,channel,user:{id:a},reply:async p=>replies.push(p)};
    await manager.challengeReply(ctx,'soy phase 0');assert.match(replies.at(-1),/Phase 2 Low Weak/);
    await manager.challengeReply(ctx,'quiero retar al 4');assert.match(replies.at(-1),/No necesitas video/);
    await assert.rejects(manager.invite({...ctx,user:{id:b}},null),/solicitante/);
    await assert.rejects(manager.invite(ctx,a),/rival registrado/);
    await manager.invite(ctx,b);assert.equal(overwrites.length,1);assert.equal(overwrites[0].id,b);assert.equal(overwrites[0].flags.ViewChannel,true);
    assert.equal(store.data.tickets[chId].challengeStatus,'invited');
    const response=id=>({guild,channel,channelId:chId,user:{id},customId:'tm:tsbticket:accept',isButton:()=>true,deferReply:async()=>{},editReply:async p=>replies.push(p),message:{edit:async()=>{}}});
    await assert.rejects(manager.handle(response(a)),/rival invitado/);
    await manager.handle(response(b));assert.equal(store.data.tickets[chId].challengeStatus,'accepted');
    await manager.evidence({...message,author:{id:b}});assert.equal(generated,0);
    assert.equal(store.data.tickets[chId].evidence.status,'pending');
    const button=id=>({guild,channel,channelId:chId,user:{id},customId:'tm:tsbticket:approve:'+msgId,isButton:()=>true,deferReply:async()=>{},editReply:async p=>replies.push(p),message:{edit:async()=>{}}});
    await assert.rejects(manager.handle(button(a)),/árbitro/);
    await manager.handle(button(ref));assert.equal(store.data.tickets[chId].evidence.status,'approved');
    assert.equal(cfg.tsb.matches,undefined);
});

test('natural invitation is explicit, addressed and preserves the target',()=>{
    assert.deepEqual(inviteRequest('<@123> agregar en el ticket a <@210000000000000002>','123'),{target:'<@210000000000000002>'});
    assert.deepEqual(inviteRequest('Timmy añade a Player al ticket','123'),{target:'Player'});
    assert.deepEqual(inviteRequest('>tsb invite','123'),{target:null});
    assert.equal(inviteRequest('Timmy no agregues a Player al ticket','123'),null);
    assert.equal(inviteRequest('agrega a Player al ticket','123'),null);
    assert.equal(inviteRequest('<@456> agrega a Player al ticket','123'),null);
});
