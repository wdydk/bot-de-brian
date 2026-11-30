'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');
const { P } = require('../src/permissions');
const { BulkRoles } = require('../src/bulk-roles');

const roleId = '310000000000000001', adminId = '310000000000000002';
function fixture() {
    const guild = {id:'110000000000000001',ownerId:'owner'};
    const role = {id:roleId,guild,editable:true,managed:false,permissions:new PermissionsBitField([P.AttachFiles]),position:1};
    const adminRole = {id:adminId,guild,permissions:new PermissionsBitField([P.Administrator]),position:5};
    const makeMember = (id, position, ids=[], isBot=false) => {
        const cache = new Map(ids.map(id=>[id,true]));
        return {id,guild,user:{bot:isBot},permissions:new PermissionsBitField([P.ManageRoles]),roles:{
            highest:{position,comparePositionTo:other=>position-other.position},cache,
            add:async r=>cache.set(r.id,true),remove:async r=>cache.delete(r.id)
        }};
    };
    const actor=makeMember('actor',5,[adminId]), bot=makeMember('bot',10,[],true);
    const other=makeMember('other',2), already=makeMember('already',2,[roleId]), owner=makeMember('owner',1), peer=makeMember('peer',5);
    const members=new Map([actor,bot,other,already,owner,peer].map(m=>[m.id,m]));
    guild.members={fetch:async opt=>opt?members.get(opt.user):members,fetchMe:async()=>bot};
    guild.roles={fetch:async id=>id===adminId?adminRole:role};
    const cfg={staffPolicy:{admin:adminId},delegatedRoles:{}};
    const mgr=new BulkRoles({guild:()=>cfg});
    const ctx={guild,user:{id:'actor'},channel:{id:'chat',isThread:()=>false}};
    return {mgr,ctx,role,actor,other,already,owner,peer,bot,cfg};
}
test('bulk role preview, confirmation, self and eligible members only', async()=>{
    const {mgr,ctx,actor,other,already,owner,peer,bot}=fixture();
    const plan=await mgr.prepare(ctx,'<@&'+roleId+'>');
    assert.equal(plan.count,2);
    assert.equal(plan.skipped,4);
    assert.equal(other.roles.cache.has(roleId),false);
    await assert.rejects(mgr.finish({...ctx,user:{id:'other'}},plan.token,false,async()=>{}),/pertenece/);
    const result=await mgr.finish(ctx,plan.token,false,async()=>{});
    assert.equal(result.added,2);
    assert.equal(result.remaining,0);
    assert.equal(actor.roles.cache.has(roleId),true);
    assert.equal(other.roles.cache.has(roleId),true);
    assert.equal(already.roles.cache.has(roleId),true);
    for(const m of [owner,peer,bot]) assert.equal(m.roles.cache.has(roleId),false);
    await assert.rejects(mgr.finish(ctx,plan.token,false,async()=>{}),/expiró/);
});
test('bulk role denies non-admin, dangerous roles, and revoked permission', async()=>{
    const {mgr,ctx,role,actor,other}=fixture();
    await assert.rejects(mgr.prepare({...ctx,user:{id:'other'}},roleId),/rol Admin configurado/);
    role.permissions=new PermissionsBitField([P.Administrator]);
    await assert.rejects(mgr.prepare(ctx,roleId));
    role.permissions=new PermissionsBitField([P.AttachFiles]);
    const plan=await mgr.prepare(ctx,roleId);
    actor.roles.cache.delete(adminId);
    await assert.rejects(mgr.finish(ctx,plan.token,false,async()=>{}),/rol Admin configurado/);
    assert.equal(other.roles.cache.has(roleId),false);
});
test('bulk role cancellation and changes after preview never assign roles', async()=>{
    const {mgr,ctx,role,other}=fixture();
    const plan=await mgr.prepare(ctx,roleId);
    assert.equal(await mgr.finish(ctx,plan.token,true,async()=>{}),null);
    const next=await mgr.prepare(ctx,roleId);
    role.permissions=new PermissionsBitField([P.SendMessages]);
    await assert.rejects(mgr.finish(ctx,next.token,false,async()=>{}),/rol cambió/);
    assert.equal(other.roles.cache.has(roleId),false);
});

test('bulk remove changes only members who actually hold the eligible role',async()=>{
 const {mgr,ctx,other,already,actor,owner}=fixture();
 actor.roles.cache.set(roleId,true);
 owner.roles.cache.set(roleId,true);
 const preview=await mgr.prepare(ctx,roleId,'remove');
 assert.equal(preview.count,2);
 assert.equal(already.roles.cache.has(roleId),true);
 const result=await mgr.finish(ctx,preview.token,false,async()=>{});
 assert.equal(result.removed,2);assert.equal(result.added,0);
 assert.equal(already.roles.cache.has(roleId),false);
 assert.equal(actor.roles.cache.has(roleId),false);
 assert.equal(other.roles.cache.has(roleId),false);
 assert.equal(owner.roles.cache.has(roleId),true);
});
