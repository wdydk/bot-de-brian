'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EmojiFinder,request,select,localMatches,describe}=require('../src/emoji-finder');
const items=[{title:'Purple_Star',slug:'100_purple_star'},{title:'Blue_Star',slug:'200_blue_star'},{title:'Bad',slug:'https://evil.invalid'},{title:'Purple_Star',slug:'300_purple_star'},{title:'Purple_Heart',slug:'400_purple_heart'}];
test('emoji finder parses directed requests, ranks themes and returns original safe URLs',()=>{
 assert.equal(request('Timmy busca emojis morados en emoji.gg',{requireAddress:true}),'morados');
 assert.equal(request('Timmy cómo busco emojis morados',{requireAddress:true}),null);
 const rows=select(items,'estrellas moradas');
 assert.ok(rows.every(r=>r.url.startsWith('https://emoji.gg/emoji/')));
 assert.equal(rows.filter(r=>r.name==='Purple_Star').length,1);
 const purple=select(items,'morado estrellas');assert.equal(purple[0].name,'Purple_Star');
 const local=localMatches(purple,[{name:'Purple_Star',id:'123456789012345678',animated:true}]);
 assert.equal(local[0].local,'<a:Purple_Star:123456789012345678>');
 assert.match(describe(local),/Ver y descargar/);
});
test('finder deduplicates external requests and reuses bounded cache',async()=>{
 let calls=0;
 const finder=new EmojiFinder(async(url,options)=>{calls++;assert.equal(url,'https://emoji.gg/api');assert.equal(options.redirect,'error');return new Response(JSON.stringify(items));});
 const guild={emojis:{fetch:async()=>new Map()}};
 const [a,b]=await Promise.all([finder.find('purple',guild),finder.find('star',guild)]);
 assert.ok(a.length&&b.length);await finder.find('purple',guild);assert.equal(calls,1);
 const bad=new EmojiFinder(async()=>new Response('{}'));
 await assert.rejects(bad.find('star',guild),/No pude consultar/);
});
