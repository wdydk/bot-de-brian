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

test('color and subject must both match, never star inside stare',()=>{
 const data=[...items,{title:'falco_stare',slug:'123_falco_stare'},{title:'staregg',slug:'124_staregg',description:'star egg'},{title:'Purple_Crown',slug:'125_purple_crown',image:'https://cdn3.emoji.gg/emojis/125-purple-crown.png'},{title:'red_crown',slug:'126_red_crown'},{title:'Purple_Stare',slug:'127_purple_stare'}];
 const found=select(data,'morados de estrellas y coronas');
 assert.deepEqual(found.map(x=>x.name),['Purple_Star','Purple_Crown']);
 assert.match(found[1].image,/cdn3\.emoji\.gg/);
 assert.equal(select(data,'verdes estrellas').length,0);
 assert.equal(require('../src/emoji-finder').imageURL('https://evil.invalid/emojis/a.png'),null);
});

test('aesthetic style does not replace subject, joined names match and references cover missing colors',async()=>{
 const {searchQuery,referenceFallback}=require('../src/emoji-finder');
 assert.equal(searchQuery('embed aesthetic con estrellas rojas y azules'),'red blue star');
 const found=select([{title:'redstar',slug:'100-redstar'},{title:'redstare',slug:'101-redstare'},{title:'blue_aesthetic',slug:'102-blue-aesthetic'}],'red blue star');
 assert.deepEqual(found.map(x=>x.name),['redstar']);
 const refs=referenceFallback(found,'red blue star');
 assert.ok(refs.some(x=>x.name==='blue_star'&&x.reference&&x.url==='https://emoji.gg/emoji/1105-blue-star'));
 const guild={emojis:{fetch:async()=>new Map()}};
 const finder=new EmojiFinder(async()=>new Response('[]'));
 const rows=await finder.find('red blue star',guild);
 assert.equal(rows.length,2);assert.ok(rows.every(x=>x.reference));
 assert.equal(referenceFallback([],'green crown').length,0);
});
