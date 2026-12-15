'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {slashOptions,actions,form,formArgs}=require('../src/tsb-menu');
test('only one /tsb command: static action/operation choices; each modal has only relevant fields',()=>{
 assert.deepEqual(slashOptions.map(o=>o.name),['accion','operacion']);assert.equal(Object.keys(actions).length,10);
 const expected={crear:['nombre','jugadores','premio'],match:['jugador_a','jugador_b','ganador','resultado'],score:['jugador_a','jugador_b','resultado','nota'],quitar:['jugador'],resultado:['partida','resultado'],cancelar:['confirmacion']};
 expected.trasladar=['confirmacion'];
 for(const [op,names] of Object.entries(expected)){const json=form(op,'a').toJSON();assert.equal(json.components.length,names.length);assert.deepEqual(json.components.map(c=>c.component.custom_id),names);assert.ok(json.components.every(c=>c.type===18));}
 assert.equal(form('iniciar','a'),null);
});
test('modal validates number and native selected user before invoking competitive logic',()=>{
 const fields=v=>({getTextInputValue:k=>v[k]||'',getSelectedUsers:k=>new Map([[v[k],{}]])});
 assert.throws(()=>formArgs('crear',fields({nombre:'Copa',jugadores:'16'})),/2 y 15/);
 assert.deepEqual(formArgs('crear',fields({nombre:'Copa',jugadores:'2'})),['torneo','crear','Copa','2','Sin premio anunciado']);
 assert.throws(()=>formArgs('quitar',fields({jugador:'invalid'})),/jugador válido/);
});

test('el menú reserva el traslado al dueño y lo vuelve a validar al confirmar',async()=>{
 const {createTsbMenu}=require('../src/tsb-menu');
 const cfg={tsbTournament:{id:'cup',channelId:'anterior'},tsb:{refereeRole:'ref'}};
 const guild={id:'guild',ownerId:'owner',members:{fetch:async({user})=>({id:user,roles:{cache:new Set(['ref'])}})}};
 const service=createTsbMenu({store:{guild:()=>cfg},competitive:{run:()=>assert.fail('sin autoridad')}});
 const interaction=(user,op)=>({guild,user:{id:user},channel:{id:'nuevo'},reply:async d=>d,
  options:{getString:key=>key==='accion'?'torneo':op},showModal:async m=>m.toJSON()});
 for(const user of ['owner','referee']){
  const menu=await service.slash(interaction(user));
  assert.equal(menu.components[0].components[0].options.some(o=>o.value==='trasladar'),user==='owner');
 }
 await assert.rejects(service.slash(interaction('referee','trasladar')),/dueño/);
 const form=await service.slash(interaction('owner','trasladar'));
 guild.ownerId='new-owner';
 await assert.rejects(service.handle({...interaction('owner'),customId:form.custom_id,isModalSubmit:()=>true}),/dueño/);
 assert.deepEqual(formArgs('trasladar',{getTextInputValue:()=> 'CONFIRMAR'}),['torneo','trasladar','CONFIRMAR']);
});
