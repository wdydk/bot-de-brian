'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {clean,profile,parseCreate,channelRequest,createContext,profiles}=require('../src/admin-conversation');
const {validate}=require('../src/admin-intent');
test('role creation and moderator follow-up keep the requested role and least privilege',()=>{
 const draft=parseCreate(clean('Timmy ahora créame un rol llamado prueba','1',true));
 assert.deepEqual(draft,{name:'prueba',preset:null});
 assert.equal(profile('moderador'),'mod');
 assert.deepEqual(profiles.mod,['ManageMessages','ModerateMembers','KickMembers']);
 assert.equal(parseCreate('créame un rol llamado mod y permisos de moderador').preset,'mod');
 assert.throws(()=>validate({kind:'plan',actions:[{type:'create_role',name:'mod',permissions:['BanMembers']}]}));
});
test('context is isolated by guild, author and channel',()=>{
 const state=createContext(),ctx={guild:{id:'g'},channel:{id:'c'},user:{id:'u'}};
 state.pending.set(state.key(ctx),{kind:'role',name:'prueba'});
 assert.equal(state.pending.get(state.key(ctx)).name,'prueba');
 assert.equal(state.pending.get(state.key({...ctx,user:{id:'other'}})),undefined);
 assert.equal(state.pending.get(state.key({...ctx,channel:{id:'other'}})),undefined);
 assert.equal(state.pending.get(state.key({...ctx,guild:{id:'other'}})),undefined);
});
test('channel access resolves exact role references and only grants requested bits',()=>{
 const role='123456789012345678',channel='123456789012345679';
 assert.deepEqual(channelRequest('agrega el rol <@&'+role+'> a este canal que pueda ver canal y escribir'),{role,channel:null,permissions:['ViewChannel','SendMessages']});
 assert.deepEqual(channelRequest('agrega el rol a este canal'),{role:null,channel:null,permissions:[]});
 assert.equal(channelRequest('agrega el rol desconocido a este canal'),null);
 assert.equal(channelRequest('agrega el rol <@&'+role+'> a este canal solo lectura'),null);
 assert.throws(()=>validate({kind:'plan',actions:[{type:'channel_access',role,channel,permissions:['Administrator']}]}));
 assert.equal(validate({kind:'plan',actions:[{type:'channel_access',role,channel,permissions:['ViewChannel']}]}).actions[0].role,role);
});
