'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,PermissionsBitField}=require('discord.js');
const {P}=require('../src/permissions');
const {parseStaffBundle,parseStaffPreset,executeStaffBundle,roleSpecs}=require('../src/admin-staff-bundle');
const example='<@123> creame un canal llamado Timmy y crea 1 roles uno llamado staff :\n• Gestionar mensajes (borrar mensajes inapropiados o spam).\n• Acceso a canales de staff y reportes.\n• Evitar expulsiones o baneos directos al inicio.\n• Moderador:\n• Aislar temporalmente / mutear miembros (Timeout).\n• Expulsar (Kick) y banear (Ban) usuarios.\n• Gestionar mensajes (incluyendo borrar en masa o fijar mensajes) y gestionar hilos.\n• Ver el registro de auditoría (Audit Log) para rastrear acciones. Y agrégalos en ese canal que solo lo puedan ver ellos y aparte admins y owners';
test('recognize screenshot instruction and simple staff preset without mentioning nonexistent roles',()=>{
    const opts={botId:'123',requireAddress:true};
    assert.deepEqual(parseStaffBundle(example,opts),{kind:'staffBundle',channel:'timmy'});
    assert.deepEqual(parseStaffPreset('Timmy, crea un canal privado llamado Equipo con roles Staff y Moderador',opts),{kind:'staffBundle',channel:'equipo'});
    assert.equal(parseStaffBundle(example.replace('<@123>','<@456>'),opts),null);
    assert.ok(parseStaffBundle(example+' y concede Administrador',opts).problem);
    assert.equal(parseStaffPreset('Timmy, no crea un canal privado llamado Equipo con roles Staff y Moderador',opts),null);
});
function fixture(){
    const adminId='410000000000000001',guildId='110000000000000001',uid='210000000000000001';
    const admin={id:adminId,name:'Admin',managed:false,permissions:new PermissionsBitField([P.Administrator])};
    const roles=new Collection([[adminId,admin]]),channels=new Collection(),created=[],made=[];
    const actor={id:uid,roles:{cache:new Collection([[adminId,admin]])},permissions:new PermissionsBitField([P.Administrator])};
    const me={id:'210000000000000099',permissions:new PermissionsBitField([P.Administrator])};
    const guild={id:guildId,roles:{everyone:{permissions:new PermissionsBitField()},fetch:async id=>id?roles.get(id):roles,create:async opts=>{
        const r={id:String(410000000000000010n+BigInt(created.length)),...opts};created.push(r);roles.set(r.id,r);return r;
    }},channels:{cache:channels,fetch:async()=>channels,create:async opts=>{made.push(opts);return {id:'310000000000000001'};}},members:{fetch:async()=>actor,fetchMe:async()=>me}};
    const cfg={staffPolicy:{admin:adminId}},ctx={guild,user:{id:uid},reply:async p=>p};
    return {ctx,cfg,actor,roles,channels,created,made};
}
test('confirmed bundle creates only two distinct roles and a private channel, not assignments',async()=>{
    const {ctx,cfg,created,made}=fixture();
    const result=await executeStaffBundle(ctx,{kind:'staffBundle',channel:'timmy'},cfg);
    assert.equal(created.length,2);
    assert.deepEqual(created[0].permissions,[P.ManageMessages]);
    assert.ok(created[1].permissions.includes(P.BanMembers));
    assert.ok(created[1].permissions.includes(P.KickMembers));
    assert.ok(created[1].permissions.includes(P.ModerateMembers));
    assert.ok(roleSpecs().every(s=>!s.permissions.includes(P.Administrator)&&!s.permissions.includes(P.ManageRoles)));
    const overwrites=made[0].permissionOverwrites;
    assert.deepEqual(overwrites[0].deny,[P.ViewChannel]);
    assert.deepEqual(overwrites.map(x=>x.id),[ctx.guild.id,...created.map(r=>r.id),'210000000000000099']);
    assert.match(result.content,/No asigné roles/);
});
test('non-admin and name conflicts never create roles or channels',async()=>{
    const {ctx,cfg,actor,roles,created,made}=fixture();
    actor.roles.cache.clear();
    await assert.rejects(executeStaffBundle(ctx,{channel:'timmy'},cfg),/Admin/);
    actor.roles.cache.set(cfg.staffPolicy.admin,true);
    roles.set('staff',{id:'staff',name:'Staff'});
    await assert.rejects(executeStaffBundle(ctx,{channel:'timmy'},cfg),/Ya existe/);
    assert.equal(created.length,0);assert.equal(made.length,0);
});
