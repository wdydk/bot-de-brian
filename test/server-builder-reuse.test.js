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
