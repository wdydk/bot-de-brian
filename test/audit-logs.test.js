'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildAuditLog}=require('../src/audit-logs');
const actor='210000000000000001',target='210000000000000002',channel='310000000000000001',role='410000000000000001';
const guild={members:{cache:new Map([[actor,{displayName:'Moderator'}],[target,{displayName:'Player',displayAvatarURL:()=> 'https://cdn.discordapp.com/avatars/'+target+'/abc.png'}]])},channels:{cache:new Map([[channel,{name:'general'}]])},roles:{cache:new Map([[role,{name:'Staff'}]])}};
test('compact cleanup log includes named responsible user, channel, message count and timestamp',()=>{
 const e=buildAuditLog(guild,'Limpieza',{actor,channel,count:7},new Date('2026-11-29T12:00:00Z')).toJSON();
 assert.equal(e.title,'Mensajes eliminados');assert.equal(e.author.name,'TIMMY MAX · MODERACIÓN');
 assert.match(e.description,new RegExp('Moderator · <@'+actor+'>'));
 assert.match(e.description,new RegExp('<#'+channel+'>'));
 assert.ok(e.description.split('\n').includes('**Mensajes eliminados:** 7'));
 assert.equal(e.timestamp,'2026-11-29T12:00:00.000Z');
});
test('verification and sanctions have distinguishable colors and real avatar, no untrusted mention syntax',()=>{
 const a=buildAuditLog(guild,'Verificación aprobada',{actor,target}).toJSON();
 const b=buildAuditLog(guild,'ban',{actor,target,reason:'spam @everyone <@'+actor+'> **fake**'}).toJSON();
 assert.notEqual(a.color,b.color);assert.ok(a.thumbnail.url.includes(target));
 assert.ok(b.description.includes('‹@'+actor+'>'));assert.ok(!b.description.includes('@everyone'));
});
test('deleted channels retain name and ID; role uses correct Discord syntax; legacy events remain readable',()=>{
 const e=buildAuditLog(guild,'Ticket cerrado',{actor,target,channel:{id:channel,name:'ticket-player',deleted:true},detail:'Transcripción guardada.'}).toJSON();
 assert.ok(e.description.includes(channel));assert.ok(e.description.includes('ticket-player'));assert.ok(!e.description.includes('<#'+channel+'>'));
 const r=buildAuditLog(guild,'Rol actualizado',{actor,target,role,action:'Asignar rol'}).toJSON();
 assert.ok(r.description.includes('<@&'+role+'>'));
 assert.equal(buildAuditLog(guild,'Entradas rápidas','Al menos 5 personas entraron.').toJSON().description,'Al menos 5 personas entraron.');
});