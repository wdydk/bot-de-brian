'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {topic,GuidedCommunity}=require('../src/guided-community');
const {voluntaryText}=require('../src/community-expansion');

test('routes reaction-role requests including conversational clarification',()=>{
    for(const text of ['no tipo reaccionar a un mensaje y dar el rol automático','Timmy, crea roles por reacción','reaction roles']) assert.equal(topic(text),'reaction');
    assert.equal(topic('Timmy, créame una bienvenida morada'),'welcome');
    assert.equal(topic('configura despedidas'),'goodbye');
    assert.equal(topic('Timmy asigna un rol a @persona'),null);
});
test('preview does not allow publish without channel and role',()=>{
    const guided=new GuidedCommunity({}, {}, ()=>{});
    const d={kind:'reaction',channel:'123456789012345678',role:null};
    const pending=guided.view('token',d);
    assert.equal(pending.components.at(-1).toJSON().components[0].disabled,true);
    assert.equal(pending.embeds.length,0);
    d.role='223456789012345678';d.roleName='Miembro';
    const ready=guided.view('token',d);
    assert.equal(ready.components.at(-1).toJSON().components[0].disabled,false);
    assert.equal(ready.embeds[0].description,voluntaryText('Miembro','reaction'));
    assert.deepEqual(ready.allowedMentions,{parse:[]});
});
