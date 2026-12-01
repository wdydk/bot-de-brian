'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ChannelType}=require('discord.js');
const {request,build}=require('../src/server-builder');
const {validate}=require('../src/admin-intent');
test('reuse opts in, preserves existing exact category and child, rejects ambiguity',()=>{
 const spec=request('Timmy crea un servidor competitivo reutilizando canales existentes sin duplicar');
 assert.equal(spec.reuse,true);
 const category={id:'100000000000000001',name:'INFORMATION',type:ChannelType.GuildCategory,parentId:null};
 const channel={id:'100000000000000002',name:'welcome',type:ChannelType.GuildText,parentId:category.id};
 const p=build(spec,{roles:[],channels:[category,channel]});
 assert.ok(p.actions.some(a=>a.type==='reuse_channel'&&a.channel===category.id));
 assert.ok(p.actions.some(a=>a.type==='reuse_channel'&&a.channel===channel.id));
 assert.ok(!p.actions.some(a=>a.type==='create_channel'&&a.name==='welcome-2'));
 assert.doesNotThrow(()=>validate(p,{builder:true}));
 assert.throws(()=>build(spec,{roles:[],channels:[category,channel,{...channel,id:'100000000000000003'}]}),/ambiguo/);
});

test('new Discord server: text general and voice General in default categories do not block blueprint',()=>{
 const spec=request('Timmy, crea un servidor competitivo reutilizando los canales existentes sin duplicar.');
 const text={id:'100000000000000011',name:'general',type:ChannelType.GuildText,parentId:'100000000000000013'};
 const voice={id:'100000000000000012',name:'General',type:ChannelType.GuildVoice,parentId:'100000000000000014'};
 const categories=[{id:text.parentId,name:'Canales de texto',type:ChannelType.GuildCategory,parentId:null},{id:voice.parentId,name:'Canales de voz',type:ChannelType.GuildCategory,parentId:null}];
 const plan=validate(build(spec,{roles:[],channels:[...categories,text,voice]}),{builder:true});
 for(const ch of [text,voice]){
  const a=plan.actions.find(a=>a.type==='reuse_channel'&&a.channel===ch.id);
  assert.equal(a.expectedParent,ch.parentId);assert.equal(a.expectedType,ch.type);
 }
 assert.ok(!plan.actions.some(a=>a.type==='create_channel'&&/^general(?:-\d+)?$/i.test(a.name)));
 assert.ok(plan.actions.some(a=>a.type==='create_channel'&&a.name==='tournaments'));
});
test('uncategorized general is preserved and genuine same-type ambiguity is rejected',()=>{
 const spec=request('Timmy crea un servidor competitivo reutilizando canales existentes');
 const general={id:'100000000000000021',name:'general',type:ChannelType.GuildText,parentId:null};
 const plan=build(spec,{roles:[],channels:[general]});
 assert.ok(plan.actions.some(a=>a.type==='reuse_channel'&&a.channel===general.id));
 assert.throws(()=>build(spec,{roles:[],channels:[general,{...general,id:'100000000000000022'}]}),/ambiguo/);
});
