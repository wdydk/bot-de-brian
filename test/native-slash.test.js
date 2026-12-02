'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {nativeParams,nativeArgs,schema}=require('../src/native-slash');
const get=v=>({get:k=>v[k]===undefined?null:{value:v[k]}});
const role='410000000000000001',channel='310000000000000001',user='210000000000000001';
test('native parameters never use generic opciones; choice limits and required order are valid',()=>{
 for(const [name,s] of Object.entries(schema)){
  assert.ok(s.params.length<=25,name);
  assert.equal(new Set(s.params.map(p=>p.name)).size,s.params.length,name);
  let optional=false;
  for(const p of s.params){assert.notEqual(p.name,'opciones',name);if(!p.required)optional=true;if(optional)assert.equal(p.required,false,name);assert.ok(!p.choices||p.choices.length<=25,name);}
 }
 assert.equal(nativeParams('autorole',[])[0].type,8);
 assert.equal(nativeParams('logs',[])[0].type,7);
 assert.equal(nativeParams('color',[])[0].type,6);
});
test('selectors translate exact values into the same prefix handler arguments',()=>{
 assert.deepEqual(nativeArgs('autorole',get({rol:role})),[role]);
 assert.deepEqual(nativeArgs('autorole',get({estado:'off'})),['off']);
 assert.throws(()=>nativeArgs('autorole',get({rol:role,estado:'off'})));
 assert.throws(()=>nativeArgs('autorole',get({})));
 assert.deepEqual(nativeArgs('automod',get({estado:'on'})),['on']);
 assert.throws(()=>nativeArgs('automod',get({estado:'bad'})));
 assert.deepEqual(nativeArgs('autoreact',get({accion:'add',frase:'hola mundo',emoji:'✨'})),['add','hola mundo','✨']);
 assert.throws(()=>nativeArgs('autoreact',get({accion:'add',frase:'hola mundo'})));
 assert.deepEqual(nativeArgs('welcome',get({accion:'add',canal:channel,plantilla:'{embed}$v{description: Hola mundo}'})),['add',channel,'{embed}$v{description: Hola mundo}']);
 assert.deepEqual(nativeArgs('reactionrole',get({canal:channel,rol:role})),['<#'+channel+'>','<@&'+role+'>']);
 assert.deepEqual(nativeArgs('vc',get({accion:'limit',limite:0})),['limit','0']);
 assert.deepEqual(nativeArgs('staffconfig',get({accion:'staff',rol:role,rol_2:'410000000000000002'})),['staff',role,'410000000000000002']);
 assert.deepEqual(nativeArgs('staffconfig',get({accion:'whitelist',whitelist:'add',usuario:user})),['whitelist','add',user]);
 assert.throws(()=>nativeArgs('lockdownall',get({accion:'lock',canal:channel})));
 assert.deepEqual(nativeArgs('lockdownall',get({accion:'lock',confirmacion:'CONFIRMAR',canal:channel})),['lock','CONFIRMAR',channel]);
 assert.deepEqual(nativeArgs('ticketoption',get({accion:'add',clave:'help',etiqueta:'Ayuda',pregunta:'¿Qué necesitas?'})),['add','help','Ayuda','-','¿Qué necesitas?']);
 assert.deepEqual(nativeArgs('color',get({rol:role})),['<@&'+role+'>']);
 assert.throws(()=>nativeArgs('color',get({rol:role,usuario:user})));
});

test('old cached generic fields cannot silently select a default action',()=>{assert.throws(()=>nativeArgs('embed',get({opciones:'old text'})),/menú.*antiguo/);});
