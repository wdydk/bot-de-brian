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

test('all capacities 2 through 15: every real matchup recorded exactly once, no duplicate entrant',()=>{
 const verified=()=>true,uid='ref',referee=true;
 for(let n=2;n<=15;n++){
  let t=transition(null,'crear',{uid,verified,referee,args:['Copa HD',String(n),'500 Robux']});
  assert.equal(t.capacity,n);assert.equal(t.prize,'500 Robux');
  const players=Array.from({length:n},(_,i)=>String(100000000000000000n+BigInt(i)));
  for(const p of players)t=transition(t,'unir',{uid:p,verified,referee:false});
  assert.equal(panel(t).components.length,0);assert.throws(()=>transition(t,'unir',{uid:'extra',verified,referee:false}));
  t=transition(t,'iniciar',{uid,verified,referee});
  let games=0;
  while(t.status==='running'){
   const m=t.rounds.at(-1).find(x=>!x.winner);
   assert.ok(m?.a&&m.b);games++;
   t=transition(t,'match',{uid,verified,referee,args:['<@'+m.a+'>','vs','<@'+m.b+'>','winner=<@'+m.b+'>','10-0']});
  }
  assert.equal(games,n-1);assert.ok(players.includes(t.winner));
 }
});
test('optional score and reversed pair order are safe; rejects mismatched winner',()=>{
 const a='100000000000000001',b='100000000000000002',uid='ref',verified=()=>true,referee=true;
 let t=transition(null,'crear',{uid,verified,referee,args:['Copa','2','Premio']});
 for(const p of [a,b])t=transition(t,'unir',{uid:p,verified,referee:false});
 t=transition(t,'iniciar',{uid,verified,referee});
 const args=['<@'+b+'>','vs','<@'+a+'>','winner=','<@'+a+'>'];
 assert.throws(()=>transition(t,'match',{uid,verified,referee,args:[...args,'0-10']}),/ganador/);
 const done=transition(t,'match',{uid,verified,referee,args});assert.equal(done.winner,a);assert.equal(done.rounds[0][0].score,null);
 const scored=transition(t,'match',{uid,verified,referee,args:[...args,'10-0']});assert.equal(scored.rounds[0][0].score,'10-0');
});
test('limits, authorization and missing profiles are enforced',()=>{
 const uid='ref',verified=()=>false,referee=true;
 for(const n of ['1','16','0'])assert.throws(()=>transition(null,'crear',{uid,verified,referee,args:['Copa',n]}));
 const t=transition(null,'crear',{uid,verified,referee,args:['Copa','15']});
 assert.throws(()=>transition(t,'unir',{uid:'x',verified,referee:false}),/>profile/);
 assert.throws(()=>transition(t,'iniciar',{uid,verified,referee:false}),/autorizado/);
});

test('staff can remove departed entrant before start, but cannot remove after start',()=>{
 const uid='ref',verified=()=>true,referee=true,p='100000000000000001',q='100000000000000002';
 let t=transition(null,'crear',{uid,verified,referee,args:['Copa','2']});
 for(const id of [p,q])t=transition(t,'unir',{uid:id,verified,referee:false});
 assert.throws(()=>transition(t,'quitar',{uid:p,verified,referee:false,args:['<@'+q+'>']}));
 assert.deepEqual(transition(t,'quitar',{uid,verified,referee,args:['<@'+q+'>']}).players,[p]);
 t=transition(t,'iniciar',{uid,verified,referee});assert.throws(()=>transition(t,'quitar',{uid,verified,referee,args:['<@'+q+'>']}));
});
