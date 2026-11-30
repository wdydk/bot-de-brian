'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Assistant, casualModeRequest, roastModeRequest } = require('../src/ai');
const creator = '632334873750667311', other = '210000000000000003';

test('exact casual mode phrases, not quoted or hypothetical orders', () => {
    for (const text of ['0 filtros','filtro 0','filtros 0','Timmy, 0 filtros','cero filtros','filtros off','modo libre']) assert.equal(casualModeRequest(text),true);
    for (const text of ['filtros on','filtro 1','modo normal','desactiva el modo libre']) assert.equal(casualModeRequest(text),false);
    for (const text of ['que significa 0 filtros','no actives modo libre','0 filtros y banea a alguien']) assert.equal(casualModeRequest(text),null);
});
test('casual mode only affects authenticated creator, no provider safety change', async () => {
    const calls=[];
    const assistant=new Assistant({key:'',generate:async options=>{calls.push(options);return {text:'Respuesta de prueba'};}});
    assert.throws(()=>assistant.setCreatorCasual(other,true),/Solo mi creador/);
    await assistant.ask('creator-1',creator,'Hola');
    assert.doesNotMatch(calls.at(-1).config.systemInstruction,/Modo de conversación informal autorizado/);
    assistant.setCreatorCasual(creator,true);
    assistant.cooldown.delete(creator);
    await assistant.ask('creator-2',creator,'Hola');
    assert.match(calls.at(-1).config.systemInstruction,/Modo de conversación informal autorizado/);
    assert.equal(calls.at(-1).config.safetySettings,undefined);
    await assistant.ask('other-1',other,'Hola');
    assert.doesNotMatch(calls.at(-1).config.systemInstruction,/Modo de conversación informal autorizado/);
    assistant.cooldown.delete(creator);
    await assistant.ask('ticket',creator,'Hola','',false,'El usuario YA está dentro de un ticket privado');
    assert.doesNotMatch(calls.at(-1).config.systemInstruction,/Modo de conversación informal autorizado/);
    assistant.setCreatorCasual(creator,false);
    assistant.cooldown.delete(creator);
    await assistant.ask('creator-3',creator,'Hola');
    assert.doesNotMatch(calls.at(-1).config.systemInstruction,/Modo de conversación informal autorizado/);
});

test('personal roast mode is opt-in, scoped to the author, and reversible', async () => {
 const calls=[];
 const assistant=new Assistant({key:'',openaiKey:'',generate:async options=>{calls.push(options);return {text:'Respuesta de prueba'};}});
 assert.equal(roastModeRequest('Timmy, modo roast'),true);
 assert.equal(roastModeRequest('roast off'),false);
 assert.equal(roastModeRequest('activa modo roast para otro'),null);
 assistant.setPersonalRoast(other,true);
 await assistant.ask('one',other,'Hola');
 assert.match(calls.at(-1).config.systemInstruction,/activó voluntariamente el modo roast para sí mismo/);
 await assistant.ask('two',creator,'Hola');
 assert.doesNotMatch(calls.at(-1).config.systemInstruction,/activó voluntariamente el modo roast para sí mismo/);
 assistant.cooldown.delete(other);
 await assistant.ask('ticket',other,'Hola','',false,'El usuario YA está dentro de un ticket privado');
 assert.doesNotMatch(calls.at(-1).config.systemInstruction,/activó voluntariamente el modo roast para sí mismo/);
 assistant.setPersonalRoast(other,false);
 assistant.cooldown.delete(other);
 await assistant.ask('three',other,'Hola');
 assert.doesNotMatch(calls.at(-1).config.systemInstruction,/activó voluntariamente el modo roast para sí mismo/);
});
test('no-emoji request removes Unicode and Discord custom emojis',()=>{
 const {EmojiPack}=require('../src/emojis');
 const result=EmojiPack.prototype.style.call({},'Hola 😁 <:tm_nerd:123456789012345678> [[emoji:nerd]]','sin el emoji');
 assert.equal(result,'Hola');
});
