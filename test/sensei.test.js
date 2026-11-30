'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {creatorTrigger,createSensei,CREATOR_ID}=require('../src/sensei');
const {candidate}=require('../src/admin-intent');
const {EmojiPack}=require('../src/emojis');

test('detects only standalone Brian and exact Discord mention',()=>{
 for(const text of ['Brian','oye Brian sabía de esto','¿Brian?','brian','hola, BRIAN.'])assert.equal(creatorTrigger(text),'name',text);
 for(const text of ['brians','briaans','oyebriansabia','oye briansabia','Brian2','_Brian','Brian_','xBrian','https://example.com/Brian','\x60Brian\x60'])assert.equal(creatorTrigger(text),null,text);
 assert.equal(creatorTrigger('<@'+CREATOR_ID+'>'),'mention');
 assert.equal(creatorTrigger('<@!'+CREATOR_ID+'>'),'mention');
 assert.equal(creatorTrigger(CREATOR_ID),null);
});
test('clarifies another Brian without pinging and isolates users and servers',async()=>{
 const sensei=createSensei(),sent=[];
 const message=(content,author='one',guild='guild')=>({content,author:{id:author},guild:{id:guild},channel:{id:'channel'},reply:async payload=>{sent.push(payload);return {id:'reply-id'};}});
 const emojis={style:x=>x.replace(/\[\[emoji:[^\]]+\]\]/g,'').trim()};
 assert.equal(await sensei.respond(message('Brian'),emojis),true);
 assert.match(sent.at(-1).content,/Qué Brian/);
 assert.equal(await sensei.respond(message('un jugador','two'),emojis),false);
 assert.equal(await sensei.respond(message('un jugador','one','other-guild'),emojis),false);
 assert.equal(await sensei.respond(message('Brian un jugador'),emojis),true);
 assert.match(sent.at(-1).content,/mi sensei/);
 assert.match(sent.at(-1).content,new RegExp(CREATOR_ID));
 assert.deepEqual(sent.at(-1).allowedMentions,{parse:[],repliedUser:false});
 assert.equal(await sensei.respond(message('<@'+CREATOR_ID+'>','two'),emojis),true);
 assert.match(sent.at(-1).content,/Qué pasa con mi sensei/);
});
test('general questions about channels do not request administrative permissions',()=>{
 assert.equal(candidate('Puedes crear canales? Y categorías'),false);
 assert.equal(candidate('crear un canal'),true);
});
test('new app emojis are discoverable and selected by validated alias',()=>{
 const wut={name:'tm_wut',toString:()=>'<:tm_wut:123456789012345678>'};
 const custom={name:'Nonosimporta',toString:()=>'<:Nonosimporta:123456789012345679>'};
 const cache=new Map([['1',wut],['2',custom]]);
 cache.find=fn=>[...cache.values()].find(fn);
 const pack=new EmojiPack({application:{emojis:{cache}}});
 assert.match(pack.guide(),/wut/);
 assert.match(pack.guide(),/nonosimporta/);
 assert.equal(pack.style('¿Qué? [[emoji:wut]]','Brian'),'¿Qué? '+wut.toString());
 assert.equal(pack.style('Hola 😁 [[emoji:wut]]','sin el emoji'),'Hola');
 assert.equal(pack.style('Hola [[emoji:unknown]]','hola'),'Hola');
 assert.match(pack.list(),/Nonosimporta/);
});
