'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {transition,bracket}=require('../src/tournaments');
const opts={uid:'ref',referee:true,verified:()=>true};
test('registration, byes, referee results and champion',()=>{
 let t=transition(null,'crear',{...opts,args:['Copa']});for(const uid of ['a','b','c'])t=transition(t,'unir',{...opts,uid,referee:false});
 const before=structuredClone(t);t=transition(t,'iniciar',opts);assert.equal(before.status,'registration');assert.equal(t.rounds[0].length,2);
 assert.throws(()=>transition(t,'resultado',{...opts,uid:'b',args:['2','10-0']}));
 t=transition(t,'resultado',{...opts,args:['2','10-0']});assert.equal(t.rounds.length,2);
 t=transition(t,'resultado',{...opts,args:['1','10-7']});assert.equal(t.winner,'a');assert.equal(t.status,'finished');assert.match(bracket(t,{a:{username:'Alice'}},String),/Campeón: Alice/);
});
test('permissions and verification',()=>{assert.throws(()=>transition(null,'crear',{...opts,referee:false,args:['X']}));let t=transition(null,'crear',{...opts,args:['X']});assert.throws(()=>transition(t,'unir',{...opts,uid:'a',verified:()=>false}));t=transition(t,'unir',{...opts,uid:'a'});assert.throws(()=>transition(t,'unir',{...opts,uid:'a'}));assert.throws(()=>transition(t,'iniciar',opts));});
