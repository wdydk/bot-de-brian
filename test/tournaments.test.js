'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {transition,panel}=require('../src/tournaments');
test('exactly eight entrants, independent referee, no duplicate registration, champion',()=>{
 const verified=()=>true,referee=true,uid='ref';
 let t=transition(null,'crear',{uid,verified,referee,args:['Copa']});
 assert.equal(panel(t).components[0].components[0].custom_id,'tm:tsbtournament:'+t.id);
 const players=Array.from({length:8},(_,i)=>String(100000000000000000n+BigInt(i)));
 for(const player of players){t=transition(t,'unir',{uid:player,verified,referee:false});assert.throws(()=>transition(t,'unir',{uid:player,verified,referee:false}));}
 assert.throws(()=>transition(t,'unir',{uid:'extra',verified,referee:false}));assert.equal(panel(t).components.length,0);
 t=transition(t,'iniciar',{uid,verified,referee});
 assert.throws(()=>transition(t,'resultado',{uid:t.rounds[0][0].a,verified,referee,args:['1','10-0']}));
 for(const n of [4,2,1])for(let i=1;i<=n;i++)t=transition(t,'resultado',{uid,verified,referee,args:[String(i),'10-7']});
 assert.equal(t.status,'finished');assert.equal(t.winner,players[0]);
});

test('strict argument validation prevents accidental tournament transitions',()=>{
 const verified=()=>true,uid='ref',referee=true;
 let t=transition(null,'crear',{uid,verified,referee,args:['Copa']});
 for(let i=0;i<8;i++)t=transition(t,'unir',{uid:String(i),verified,referee:false});
 assert.throws(()=>transition(t,'iniciar',{uid,verified,referee,args:['extra']}));
 assert.throws(()=>transition(t,'cancelar',{uid,verified,referee,args:['CONFIRMAR','extra']}));
 t=transition(t,'iniciar',{uid,verified,referee});
 for(const args of [['1','10-0','extra'],['1.0','10-0'],['01','10-0']])assert.throws(()=>transition(t,'resultado',{uid,verified,referee,args}));
});
