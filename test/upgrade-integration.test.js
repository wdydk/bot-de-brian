'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {staffQueues}=require('../src/staff-queues');
const {request,summary}=require('../src/support-plan');
const {bracket}=require('../src/tournaments');
const {demoResult}=require('../src/guide');
test('staff queues are scoped to guild and oldest first',()=>{
 const a='100000000000000001',b='100000000000000002',c='100000000000000003';
 const result=staffQueues('g',{verificationTickets:{[b]:{status:'pendiente'},[a]:{status:'aprobando'},[c]:{status:'aprobado'}}},{[b]:{guildId:'g'},[a]:{guildId:'g'},[c]:{guildId:'other'}});
 assert.deepEqual(result.tickets.map(x=>x.id),[a,b]);assert.deepEqual(result.verifications.map(x=>x.id),[a,b]);
});
test('support only accepts explicit exact role and channel mentions',()=>{
 const role='100000000000000001',channel='100000000000000002';
 const text='Timmy, prepara soporte con <@&'+role+'> y usa mi canal <#'+channel+'>';
 assert.deepEqual(request(text,{requireAddress:true}),{role,channel});
 assert.equal(request('Timmy, no '+text),null);assert.equal(request('Timmy, cómo preparo soporte'),null);
 assert.match(summary({role,channel,category:channel,access:'solo miembros'}),/No se cambia el canal/);
});
test('tournament HTML escapes names and renders real round state',()=>{
 const esc=s=>String(s).replace(/</g,'&lt;');
 const html=bracket({name:'<script>',status:'running',players:['a','b'],rounds:[[{a:'a',b:'b',winner:'a',score:'10-0'}]]},{a:{username:'<b>'},b:{username:'B'}},esc);
 assert.match(html,/10-0/);assert.match(html,/&lt;script>/);assert.doesNotMatch(html,/<script>/);
});
test('demo never reflects arbitrary HTML or acts on a real server',()=>{
 assert.match(demoResult('quiero un canal privado para staff'),/staff-chat/);
 assert.doesNotMatch(demoResult('<script>alert(1)</script>'),/<script>/);
});
