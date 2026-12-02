'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { P } = require('../src/permissions');
const { parseRoleCreation, parseRoleAssignment, requireConfiguredAdmin, createRequestedRole, resolveAssignmentRole } = require('../src/ai-role-actions');

test('natural language creates an exact attachment-only role plan', () => {
    const plan = parseRoleCreation('<@123> hazme un role llamado perm y que tenga solo permiso de mandar imágenes', { botId: '123', requireAddress: true });
    assert.equal(plan.name, 'perm');
    assert.deepEqual(plan.permissions, [P.AttachFiles]);
    assert.equal(parseRoleCreation('Oye Timmy, crea un rol llamado VIP con permisos de ver canales y enviar mensajes').name, 'VIP');
});
test('reject dangerous, ambiguous or unaddressed requests', () => {
    assert.ok(parseRoleCreation('Timmy crea un rol llamado test con administrador').problem);
    assert.ok(parseRoleCreation('Timmy crea un rol llamado test con mandar imágenes y banear miembros').problem);
    assert.equal(parseRoleCreation('crea un rol llamado test con mandar imágenes', {requireAddress:true}), null);
    assert.equal(parseRoleCreation('<@456> crea un rol llamado test con mandar imágenes', {botId:'123', requireAddress:true}), null);
});
function fixture(hasRole) {
    const created = [];
    const replies = [];
    const role = {id:'admin-id',name:'Admin',permissions:{has: p => p === P.Administrator}};
    const ctx = {
        user:{id:'user'},
        guild:{id:'guild',ownerId:'user',roles:{
            fetch:async id=>id ? role : Object.assign(new Map([[role.id,role]]), {some: fn => fn(role)}),
            create:async data=>{created.push(data);return {id:'new-role'};}
        },members:{
            fetch:async()=>({roles:{cache:new Map(hasRole?[[role.id,role]]:[])}}),
            fetchMe:async()=>({permissions:{has:()=>true}})
        }},
        reply:async data=>replies.push(data)
    };
    return {ctx,created,replies,cfg:{staffPolicy:{admin:role.id}}};
}
test('actual guild owner can execute without an Admin role; non-owners still require one', async () => {
    const {ctx,cfg,created} = fixture(false);
    await requireConfiguredAdmin(ctx,{});
    await createRequestedRole(ctx,{name:'perm',permissions:[P.AttachFiles]},{});
    assert.equal(created.length,1);
    ctx.guild.ownerId='other-owner';
    await assert.rejects(requireConfiguredAdmin(ctx,cfg), /rol Admin configurado/);
    await assert.rejects(requireConfiguredAdmin(ctx,{}), /rol Admin configurado/);
    const delegated=fixture(true);
    delegated.ctx.guild.ownerId='other-owner';
    await requireConfiguredAdmin(delegated.ctx,delegated.cfg);
});
test('executor sets exact role bits and confirms only after Discord creation', async () => {
    const {ctx,cfg,created,replies}=fixture(true);
    await createRequestedRole(ctx,{name:'perm',permissions:[P.AttachFiles]},cfg);
    assert.deepEqual(created[0].permissions,[P.AttachFiles]);
    assert.equal(created[0].mentionable,false);
    assert.match(replies[0].content,/Creé el rol/);
    await assert.rejects(createRequestedRole(ctx,{name:'bad',permissions:[P.Administrator]},cfg));
    assert.equal(created.length,1);
});

test('assignment parser accepts self and both mention orders, refuses ambiguity', () => {
    const roleId = '310000000000000001', targetId = '210000000000000003', botId = '210000000000000002';
    const r = '<@&' + roleId + '>', u = '<@' + targetId + '>', wake = '<@' + botId + '> ';
    const opts = {botId, requireAddress:true};
    assert.deepEqual(parseRoleAssignment(wake + 'dame el role ' + r, opts), {roleId,self:true});
    assert.deepEqual(parseRoleAssignment('Oye Timmy, dale el rol ' + r + ' a ' + u, opts), {roleId,targetId});
    assert.deepEqual(parseRoleAssignment('Timmy, asignale a ' + u + ' el rol ' + r, opts), {roleId,targetId});
    assert.ok(parseRoleAssignment('Timmy dame el rol ' + r + ' y ' + r, opts).problem);
    assert.ok(parseRoleAssignment('Timmy dame el rol ' + r + ' si gano', opts).problem);
    assert.equal(parseRoleAssignment('dame el rol ' + r, opts), null);
    assert.equal(parseRoleAssignment('Timmy no me des el rol ' + r, opts), null);
});

test('AI accepts exact role names and numeric IDs without guessing the recipient', async () => {
    const id='310000000000000001', target='210000000000000003';
    assert.deepEqual(parseRoleAssignment('Timmy dame el rol '+id),{roleId:id,self:true});
    assert.deepEqual(parseRoleAssignment('Timmy dale el rol Fotos a <@'+target+'>'),{roleName:'fotos',targetId:target});
    assert.deepEqual(parseRoleAssignment('Timmy asignale a <@'+target+'> el rol "Miembros y Amigos"'),{roleName:'miembros y amigos',targetId:target});
    assert.ok(parseRoleAssignment('Timmy dale el rol Fotos').problem);
    assert.ok(parseRoleAssignment('Timmy dame el rol Fotos si gano').problem);
    const list=new Map([[id,{id,name:'Fótos'}]]);
    const guild={roles:{fetch:async()=>list}};
    assert.equal(await resolveAssignmentRole(guild,{roleName:'fotos'}),id);
    await assert.rejects(resolveAssignmentRole(guild,{roleName:'no existe'}),/No encontré/);
    list.set('another',{id:'another',name:'Fotos'});
    await assert.rejects(resolveAssignmentRole(guild,{roleName:'fotos'}),/varios roles/);
    assert.equal(await resolveAssignmentRole(guild,{roleId:id}),id);
});
