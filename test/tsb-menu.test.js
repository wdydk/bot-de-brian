'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {slashOptions,actions,form,formArgs}=require('../src/tsb-menu');
test('only one /tsb command: static action/operation choices; each modal has only relevant fields',()=>{
 assert.deepEqual(slashOptions.map(o=>o.name),['accion','operacion']);assert.equal(Object.keys(actions).length,9);
 const expected={crear:['nombre','jugadores','premio'],match:['jugador_a','jugador_b','ganador','resultado'],score:['jugador_a','jugador_b','resultado','nota'],quitar:['jugador'],resultado:['partida','resultado'],cancelar:['confirmacion']};
 for(const [op,names] of Object.entries(expected)){const json=form(op,'a').toJSON();assert.equal(json.components.length,names.length);assert.deepEqual(json.components.map(c=>c.component.custom_id),names);assert.ok(json.components.every(c=>c.type===18));}
 assert.equal(form('iniciar','a'),null);
});
test('modal validates number and native selected user before invoking competitive logic',()=>{
 const fields=v=>({getTextInputValue:k=>v[k]||'',getSelectedUsers:k=>new Map([[v[k],{}]])});
 assert.throws(()=>formArgs('crear',fields({nombre:'Copa',jugadores:'16'})),/2 y 15/);
 assert.deepEqual(formArgs('crear',fields({nombre:'Copa',jugadores:'2'})),['torneo','crear','Copa','2','Sin premio anunciado']);
 assert.throws(()=>formArgs('quitar',fields({jugador:'invalid'})),/jugador válido/);
});
