'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { installSetup } = require('../src/setup');
const { P } = require('../src/permissions');

test('setup displays and saves autorole, then disables it, with isolated owner panel', async () => {
    const cfg = {autorole:null};
    const guild = {id:'110000000000000001',name:'Test',ownerId:'210000000000000001'};
    const user = {id:guild.ownerId};
    const member = {id:user.id, permissions:{has: p=>p===P.Administrator}};
    guild.members = {fetch: async()=>member};
    const writes = [], replies = [];
    const handle = installSetup({
        add:()=>{}, store:{guild:()=>cfg},
        setAutorole:async(ctx,input)=>{writes.push(input);cfg.autorole=input==='off'?null:input;}
    });
    const role = '310000000000000001';
    function interaction(action, overrides={}) {
        return {customId:'tm:setup:'+guild.id+':'+user.id+':'+action,guild,user,
            deferUpdate:async()=>{},editReply:async payload=>replies.push(payload),
            reply:async payload=>replies.push(payload),isRoleSelectMenu:()=>false,isButton:()=>true,
            ...overrides};
    }
    await handle(interaction('autorole'));
    assert.match(replies.at(-1).embeds[0].data.description,/Desactivado/);
    await handle(interaction('set-autorole',{values:[role],isRoleSelectMenu:()=>true,isButton:()=>false}));
    assert.equal(cfg.autorole,role);
    assert.match(replies.at(-1).embeds[0].data.description,/Activado/);
    await handle(interaction('remove-autorole'));
    assert.equal(cfg.autorole,null);
    assert.deepEqual(writes,[role,'off']);
    await handle(interaction('set-autorole',{user:{id:'210000000000000002'},values:[role],isRoleSelectMenu:()=>true}));
    assert.equal(writes.length,2);
    guild.members.fetch=async()=>({id:user.id,permissions:{has:()=>false}});
    guild.ownerId='210000000000000003';
    await handle(interaction('set-autorole',{values:[role],isRoleSelectMenu:()=>true}));
    assert.equal(writes.length,2);
});
