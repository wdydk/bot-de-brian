'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {embedRequest,sanitizeDraftEmojis,installDesignCommands}=require('../src/design-commands');
const {Studio}=require('../src/studio');
const {PermissionsBitField}=require('discord.js');
test('Spanish natural creation routes include the reported phrase and do not match questions',()=>{
 const phrase='Timmy créame un embed bonito con emojis de Estrellas con rojo y azules diciendo las reglas de un servidor de respeto y amor';
 assert.match(embedRequest(phrase,{requireAddress:true}),/^créame/);
 for(const text of ['Timmy hazme un embed','Timmy diseña un embed','Timmy quiero que me hagas un embed'])assert.ok(embedRequest(text,{requireAddress:true}));
 for(const text of ['Timmy cómo creo un embed','Timmy no crees un embed','créame un embed'])assert.equal(embedRequest(text,{requireAddress:true}),null);
});
test('AI draft edits the original thinking message into an actual studio embed with publish controls',async()=>{
 const guild={id:'110000000000000001',ownerId:'210000000000000001',name:'Prueba',emojis:{fetch:async()=>new Map()},members:{fetch:async()=>member}};
 const member={id:guild.ownerId,guild,user:{id:guild.ownerId,username:'Owner'},permissions:new PermissionsBitField(),roles:{cache:new Map()}};
 const sends=[],edits=[],studio=new Studio();
 const ctx={guild,member,user:member.user,channel:{id:'310000000000000001'},reply:async p=>{sends.push(p);return {edit:async p=>edits.push(p)};}};
 const {draftAI}=installDesignCommands({add:()=>{},store:{guild:()=>({ai:true})},studio,ai:{draft:async(_u,prompt)=>{assert.match(prompt,/🔴✦/);return '{embed}$v{title: Reglas}$v{description: 🔴✦ Respeta a todos.\\n\\n🔵✦ Cuida tus palabras.}$v{color: #3355cc}';}},optConfig:()=>({}),emojiFinder:{find:async()=>[]}});
 await draftAI(ctx,'créame un embed con emojis de estrellas rojas y azules',{natural:true});
 assert.equal(sends.length,1);assert.equal(sends[0].content,'Timmy is thinking...');
 assert.equal(edits.length,1);assert.equal(edits[0].embeds[0].title,'Reglas');
 assert.equal(edits[0].embeds[0].description,'🔴✦ Respeta a todos.\n\n🔵✦ Cuida tus palabras.');
 assert.match(edits[0].content,/Vista previa/);
 assert.ok(edits[0].components.flatMap(row=>row.toJSON().components).some(c=>c.label==='Publicar'));
});
test('AI invented custom emoji ids are replaced by actual local ids or neutral symbols',()=>{
 const model={content:'',embeds:[{description:'<:red_star:123456789012345678> <:invented:123456789012345679>'}],buttons:[]};
 sanitizeDraftEmojis(model,[{name:'red_star',id:'987654321012345678'}]);
 assert.equal(model.embeds[0].description,'<:red_star:987654321012345678> ✦');
});

test('generated escaped newlines are normalized in text, without touching URLs',()=>{
 const {normalizeDraftText}=require('../src/design-commands');
 const model={content:'a\\nb',embeds:[{description:'uno\\r\\ndos\\n\\ntres',url:'https://example.com/a',fields:[{name:'Regla',value:'x\\ny'}]}]};
 normalizeDraftText(model);
 assert.equal(model.content,'a\nb');
 assert.equal(model.embeds[0].description,'uno\ndos\n\ntres');
 assert.equal(model.embeds[0].fields[0].value,'x\ny');
 assert.equal(model.embeds[0].url,'https://example.com/a');
});
