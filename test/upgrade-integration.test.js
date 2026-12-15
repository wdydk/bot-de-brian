'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {staffQueues}=require('../src/staff-queues');
const {request,summary}=require('../src/support-plan');
const {bracket}=require('../src/tournaments');
const {demoResult}=require('../src/guide');
test('staff queues are scoped to guild and oldest first',()=>{
 const a='100000000000000001',b='100000000000000002',c='100000000000000003';
 const result=staffQueues('g',{verificationTickets:{[b]:{status:'pendiente'},[a]:{status:'aprobando'},[c]:{status:'aprobado'}}},{[b]:{guildId:'g'},[a]:{guildId:'g'},[c]:{guildId:'other'}});
 assert.deepEqual(result.tickets.map(x=>x.id),[a,b]);assert.deepEqual(result.verifications.map(x=>x.id),[a,b]);
});
test('support only accepts explicit exact role and channel mentions',()=>{
 const role='100000000000000001',channel='100000000000000002';
 const text='Timmy, prepara soporte con <@&'+role+'> y usa mi canal <#'+channel+'>';
 assert.deepEqual(request(text,{requireAddress:true}),{role,channel});
 assert.equal(request('Timmy, no '+text),null);assert.equal(request('Timmy, cómo preparo soporte'),null);
 assert.match(summary({role,channel,category:channel,access:'solo miembros'}),/No se cambia el canal/);
});
test('tournament HTML escapes names and renders real round state',()=>{
 const esc=s=>String(s).replace(/</g,'&lt;');
 const html=bracket({name:'<script>',status:'running',players:['a','b'],rounds:[[{a:'a',b:'b',winner:'a',score:'10-0'}]]},{a:{username:'<b>'},b:{username:'B'}},esc);
 assert.match(html,/10-0/);assert.match(html,/&lt;script>/);assert.doesNotMatch(html,/<script>/);
});
test('demo never reflects arbitrary HTML or acts on a real server',()=>{
 assert.match(demoResult('quiero un canal privado para staff'),/staff-chat/);
 assert.doesNotMatch(demoResult('<script>alert(1)</script>'),/<script>/);
});

test('support preview, confirmation and repeat reuse the same channel; stale config and auto roles are rejected',async()=>{
 const {inspect,apply}=require('../src/support-plan');
 const {ChannelType,PermissionsBitField}=require('discord.js'),{P}=require('../src/permissions');
 const roleId='100000000000000001',channelId='100000000000000002',categoryId='100000000000000003',guildId='100000000000000004';
 const normal={id:roleId,name:'Junior Team',managed:false,permissions:new PermissionsBitField(0n)};
 const everyone={id:guildId,permissions:new PermissionsBitField(P.ViewChannel)};
 const me={id:'100000000000000005'},member={id:'100000000000000006'};
 const overwrite={cache:new Map()};
 const permissions=new PermissionsBitField([P.ViewChannel,P.ReadMessageHistory,P.SendMessages,P.ManageChannels,P.ManageRoles,P.EmbedLinks]);
 const channel={id:channelId,name:'tickets',parentId:categoryId,type:ChannelType.GuildText,permissionsFor:()=>permissions,permissionOverwrites:overwrite};
 const category={id:categoryId,name:'Soporte',type:ChannelType.GuildCategory,permissionsFor:()=>permissions,permissionOverwrites:overwrite};
 const roleMap=new Map([[roleId,normal],[guildId,everyone]]);
 const guild={id:guildId,roles:{everyone,fetch:async id=>id?roleMap.get(id):roleMap},channels:{fetch:async id=>id===channelId?channel:id===categoryId?category:null},members:{fetchMe:async()=>me}};
 const cfg={roleButtons:{},supportRole:null,ticketCategory:null,ticketPanelChannel:null,ticketPanelMessage:null};
 const store={data:{tickets:{}},guild:()=>cfg,patchGuild:(id,patch)=>Object.assign(cfg,patch)};
 const seen=[];const tickets={panel:async ch=>{seen.push(ch.id);store.patchGuild(guildId,{ticketPanelChannel:ch.id,ticketPanelMessage:'100000000000000007'});}};
 const plan=await inspect(guild,member,cfg,store.data,{role:roleId,channel:channelId});
 assert.equal(cfg.supportRole,null);assert.match(plan.access,/@everyone/);
 store.data.tickets.fresh={guildId};
 await assert.rejects(apply({guild,member,store,tickets,plan}),/Cierra los tickets/);
 assert.deepEqual(seen,[]);assert.equal(cfg.supportRole,null);
 delete store.data.tickets.fresh;
 await assert.rejects(apply({guild,member,store,tickets:{panel:async()=>{throw new Error('sin permiso para publicar');}},plan}),/sin permiso/);
 assert.equal(cfg.supportRole,null);assert.equal(cfg.ticketCategory,null);
 await apply({guild,member,store,tickets,plan});
 assert.equal(cfg.ticketCategory,categoryId);assert.equal(cfg.supportRole,roleId);
 const repeat=await inspect(guild,member,cfg,store.data,{role:roleId,channel:channelId});
 await apply({guild,member,store,tickets,plan:repeat});assert.deepEqual(seen,[channelId,channelId]);
 await assert.rejects(apply({guild,member,store,tickets,plan}),/Cambió/);
 cfg.autorole=roleId;await assert.rejects(inspect(guild,member,cfg,store.data,{role:roleId,channel:channelId}),/automáticamente/);
});
test('last playback records start and failure per guild without tone tests or leaked URL',()=>{
 const {Music}=require('../src/music');const music=Object.create(Music.prototype);music.sessions=new Map();music.lavaCatalog=true;
 const s={guildId:'a',backend:'lavalink'},track={title:'Plastic Beach',url:'https://secret.invalid'};
 music.recordPlayback(s,track,'starting');assert.equal(music.playbackStatus({id:'a'}).last.started,false);
 music.recordPlayback(s,track,'started');music.recordPlayback(s,track,'failed');
 assert.equal(music.playbackStatus({id:'a'}).last.started,true);
 assert.equal(music.playbackStatus({id:'a'}).catalog,'LavaSrc');assert.equal(music.playbackStatus({id:'b'}).last,null);
 music.recordPlayback(s,{title:'tone',lavaTest:true},'started');
 assert.equal(music.playbackStatus({id:'a'}).last.title,'Plastic Beach');
 assert.doesNotMatch(JSON.stringify(music.playbackStatus({id:'a'})),/secret.invalid/);
});
test('shared exact command selects one public entry and preserves its full syntax',()=>{
 const {commandDirectory}=require('../src/command-directory');const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const make=name=>({name,category:'TSB',description:'test',usage:'>'+name,aliases:[],slash:[],hints:'',example:''});
 const html=commandDirectory([make('tsb torneo'),make('tsb top')],new URLSearchParams('cmd=tsb+torneo'),esc);
 assert.match(html,/1 resultado/);assert.match(html,/cmd=tsb%20torneo#cmd-tsb-torneo/);
});
