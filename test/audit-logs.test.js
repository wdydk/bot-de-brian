'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {AuditLogEvent}=require('discord.js');
const {Store}=require('../src/core');
const {buildBot}=require('../index');
const {buildAuditLog,auditLogStyle,auditLogStyles,auditLogExamples,previewAuditLog}=require('../src/audit-logs');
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

test('los estilos mantienen el motivo, los datos de auditoría y el color de la sanción',()=>{
 const now=new Date('2026-12-12T12:00:00Z');
 const data={actor,target,channel,reason:'spam @everyone <@'+actor+'>',detail:'x'.repeat(1500)};
 const classic=buildAuditLog(guild,'ban',data,now).toJSON();
 const card=buildAuditLog(guild,'ban',data,now,'ficha').toJSON();
 const compact=buildAuditLog(guild,'ban',data,now,'compacto').toJSON();
 assert.deepEqual(buildAuditLog(guild,'ban',data,now,'inexistente').toJSON(),classic);
 for(const record of [card,compact]){
  assert.equal(record.title,classic.title);
  assert.equal(record.color,classic.color);
  assert.equal(record.timestamp,classic.timestamp);
 }
 assert.equal(card.author.name,classic.author.name);
 assert.equal(card.thumbnail.url,classic.thumbnail.url);
 for(const {name,value} of card.fields) assert.ok(classic.description.includes('**'+name+':** '+value));
 assert.deepEqual(card.fields.map(f=>f.name),['Responsable','Usuario','Canal','Motivo']);
 assert.equal(card.fields.at(-1).inline,false);
 assert.ok(!card.fields.at(-1).value.includes('@everyone'));
 assert.ok(card.description.includes(data.detail));
 assert.equal(compact.description,classic.description);
 assert.match(compact.footer.text,/MODERACIÓN/);
 assert.equal(compact.thumbnail,undefined);
});

test('cada vista previa usa datos ficticios y renderiza el estilo elegido',()=>{
 for(const {value:style} of auditLogStyles){
  assert.equal(auditLogStyle(style),style);
  for(const {value:sample} of auditLogExamples){
   const preview=previewAuditLog(style,sample).toJSON();
   assert.match(JSON.stringify(preview),/Ari/);
   assert.doesNotMatch(JSON.stringify(preview),/<[@#]\d+>/);
   assert.equal(Boolean(preview.fields),style==='ficha');
  }
 }
 assert.match(previewAuditLog('ficha','ticket').toJSON().fields[1].name,/Solicitante/);
 assert.equal(previewAuditLog('clasico','inexistente').toJSON().title,'Advertencia registrada');
});

test('los registros de Discord aplican el estilo guardado del servidor', {timeout:2000}, async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-log-style-'));
 const store=new Store(directory);
 const client=Object.assign(new EventEmitter(),{user:{id:'210000000000000098'},destroy:async()=>{}});
 const app=buildBot({client,store});
 t.after(async()=>{await app.shutdown();fs.rmSync(directory,{recursive:true,force:true});});
 let send;
 const message=new Promise(resolve=>{send=resolve;});
 const server={...guild,id:'110000000000000001',channels:{...guild.channels,fetch:async id=>{
  assert.equal(id,channel);
  return {isTextBased:()=>true,send};
 }}};
 store.patchGuild(server.id,{logChannel:channel,logStyle:'ficha'});
 client.emit('guildAuditLogEntryCreate',{
  action:AuditLogEvent.RoleDelete,id:'510000000000000001',executorId:actor,targetId:role,target:{name:'Staff'},reason:'Rol antiguo'
 },server);
 const payload=await message;
 const record=payload.embeds[0].toJSON();
 assert.equal(record.title,'Rol eliminado');
 assert.ok(record.fields.some(f=>f.name==='Rol'&&f.value.includes('Staff · ID '+role)));
 assert.ok(record.fields.some(f=>f.name==='Motivo'&&f.value==='Rol antiguo'));
 assert.deepEqual(payload.allowedMentions,{parse:[],repliedUser:false});
});
