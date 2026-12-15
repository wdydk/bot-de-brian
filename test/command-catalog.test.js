'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {catalog,guide,validateAnswer}=require('../src/command-catalog');
const defs=[
 {name:'help',usage:'>help [categoría]',description:'Ayuda',aliases:['ayuda']},
 {name:'play',usage:'>play canción',description:'Reproducir',aliases:['p']},
 {name:'serverpro',usage:'>serverpro design competitive',description:'Administración',adminOnly:true},
 {name:'timeout',usage:'>timeout @usuario 10m motivo',description:'Moderación',adminOnly:true}
];
const slashes=[{name:'help',options:[]},{name:'play',options:[{name:'cancion',description:'Canción',required:true}]},{name:'server',options:[{type:1,name:'serverpro',description:'Administración',options:[{name:'opciones',description:'Acción'}]}]},{name:'tsb',options:[{type:1,name:'score',description:'Registrar marcador'}]}];
function make({admin=false,owner=false,referee=false,thread=false,dm=false}={}){
 const cfg=dm?null:{tsb:{refereeRole:'ref'},custom:{hola:'hola'},customActions:{castigo:{type:'timeout'}}};
 const ctx={user:{id:'u'},guild:dm?null:{id:'g',ownerId:owner?'u':'o'},member:{roles:{cache:new Set(referee?['ref']:[])}},channel:{isThread:()=>thread}};
 return catalog({definitions:defs,slashDefinitions:slashes,ctx,cfg,canShow:d=>!d.adminOnly||admin||owner,canConfigure:()=>admin||owner,isAdmin:()=>admin||owner});
}
test('catalog keeps live registered command names, aliases and actual slash paths',()=>{
 const c=make({admin:true,owner:true,referee:true});
 for(const d of defs){assert.ok(c.prefix.has(d.name));for(const a of d.aliases||[])assert.ok(c.prefix.has(a));}
 for(const name of ['help','play','server serverpro','tsb score'])assert.ok(c.slash.has(name));
 assert.ok(!c.slash.has('serverpro'));assert.match(guide(c),/>serverpro design community/);
 const ok='Usa `>serverpro design competitive` o `/server serverpro`. Para el marcador, `/tsb score`.';
 assert.equal(validateAnswer(ok,c),ok);
});
test('hallucinated design is repaired; other nonexistent roots and subcommands fail closed',()=>{
 const c=make({admin:true});
 assert.match(validateAnswer('Usa `>design competitive`.',c),/>serverpro design competitive/);
 for(const cmd of ['>inventado','>serverpro fake','>serverpro design magic','/serverpro','/server fake','>tsb score','>serverpro backup create'])
  assert.match(validateAnswer('Usa `'+cmd+'`.',c),/No puedo confirmar/);
});
test('member cannot receive admin/Referee recommendations and custom actions inherit permissions',()=>{
 const c=make();
 for(const cmd of ['>serverpro design competitive','>design competitive','>phase 1 low weak @usuario','/tsb score','>castigo @usuario motivo'])assert.match(validateAnswer('Usa `'+cmd+'`.',c),/No puedo confirmar/);
 for(const cmd of ['>profile','>tsb top','>hola','>p canción','/help'])assert.equal(validateAnswer(cmd,c),cmd);
 assert.ok(!make({dm:true}).prefix.has('tsb'));assert.ok(!make({thread:true}).prefix.has('play'));
});
test('URLs, mentions and ordinary language remain intact',()=>{
 const answer='Hola <@123456789012345678>. Mira https://example.com/profile o usa `>help`.';
 assert.equal(validateAnswer(answer,make()),answer);
});

test('generated recommendations check comma aliases, the guild prefix, and bold Markdown',()=>{
 const c=make();c.prefixes=['!','>',','];
 for(const command of [',inventado','!inventado','**>inventado**','**/falso**'])
  assert.match(validateAnswer('Usa '+command,c),/No puedo confirmar/);
 for(const command of [',p','!play','**/play**'])assert.equal(validateAnswer(command,c),command);
 c.prefixes=['$','>',',']; assert.match(validateAnswer('Usa `$inventado`',c),/No puedo confirmar/);
});

test('tournament commands are documented and validated according to referee access',()=>{
 const {helpEntries}=require('../src/command-help');
 const member=make(),ref=make({referee:true});
 const usage=c=>helpEntries(c).find(e=>e.name==='tsb torneo').usage;
 assert.match(usage(member),/>tsb torneo unir/);assert.doesNotMatch(usage(member),/crear/);
 assert.match(usage(ref),/>tsb torneo resultado/);
 assert.equal(validateAnswer('>tsb torneo crear Copa',ref),'>tsb torneo crear Copa');
 assert.match(validateAnswer('>tsb torneo crear Copa',member),/No puedo confirmar/);
 assert.match(validateAnswer('>tsb torneo inventado',ref),/No puedo confirmar/);
});

test('nested tournament slash paths are role-filtered and validated',()=>{
 const definition={name:'tsb',options:[{type:2,name:'torneo',options:[{type:1,name:'ver',description:'Ver'},{type:1,name:'crear',description:'Crear'}]}]};
 const {indexCommands}=require('../src/command-catalog');
 const publicEntry={name:'tsb',usage:'>tsb torneo ver',description:'TSB'};
 const member=indexCommands([publicEntry],[definition],new Set(['torneo']));
 assert.ok(member.slash.has('tsb torneo ver'));
 assert.ok(!member.slash.has('tsb torneo crear'));
 assert.match(validateAnswer('/tsb torneo crear',member),/No puedo confirmar/);
 const manager=indexCommands([{...publicEntry,tournamentManager:true}],[definition],new Set(['torneo']));
 assert.equal(validateAnswer('/tsb torneo crear',manager),'/tsb torneo crear');
});

test('existing nested access commands stay in the help catalog',()=>{
 const {indexCommands}=require('../src/command-catalog');
 const def={name:'access',options:[{type:2,name:'fakepermissions',options:[{type:1,name:'add',description:'Add'}]}]};
 const entries=[{name:'access',usage:'>access fakepermissions add',description:'Access'}];
 const admin=indexCommands(entries,[def]);
 assert.equal(admin.slash.get('access fakepermissions add').key,'access');
 assert.equal(validateAnswer('/access fakepermissions add',admin),'/access fakepermissions add');
 assert.match(validateAnswer('/access fakepermissions inventado',admin),/No puedo confirmar/);
 assert.match(validateAnswer('/access fakepermissions add',indexCommands([],[def])),/No puedo confirmar/);
});

test('flat TSB choices respect catalog authority and reject obsolete paths',()=>{
 const {indexCommands,validateAnswer}=require('../src/command-catalog');
 const {slashOptions}=require('../src/tsb-menu');
 const definition={name:'tsb',options:slashOptions};
 const entry={name:'tsb',usage:'>tsb torneo ver',description:'TSB'};
 const c=indexCommands([entry],[definition],new Set(['torneo']));
 assert.equal(validateAnswer('/tsb accion:torneo operacion:unir',c),'/tsb accion:torneo operacion:unir');
 for(const bad of ['/tsb torneo crear','/tsb accion:score','/tsb accion:torneo operacion:crear','/tsb accion:inventado','/tsb top'])assert.match(validateAnswer(bad,c),/No puedo confirmar/);
 const a=indexCommands([{...entry,tournamentManager:true}],[definition],new Set(['torneo','score']));
 assert.equal(validateAnswer('/tsb accion:score',a),'/tsb accion:score');
 assert.equal(validateAnswer('/tsb accion:torneo operacion:crear',a),'/tsb accion:torneo operacion:crear');
});

test('las recomendaciones slash verifican campos y opciones con el esquema registrado',()=>{
 const {indexCommands}=require('../src/command-catalog');
 const {nativeParams}=require('../src/native-slash');
 const {installAccess}=require('../src/delegation');
 const names=['embed','socialprivacy','evento','access'];
 const entries=names.map(name=>({name,usage:'>'+name,description:name}));
 const command=name=>({name,options:nativeParams(name,[])});
 const access=[];
 installAccess({add:(name,description,usage,{params})=>access.push({name,description,options:params})});
 const c=indexCommands(entries,[command('embed'),command('socialprivacy'),{name:'server',options:[{type:1,...command('evento')}]},...access]);
 for(const answer of [
    'Abre `/embed potencia:alta`.',
    'Abre `/embed potencia: alta`.',
    'Abre /embed diseno:inventado.',
    'Abre `/socialprivacy estado:inventado`.',
    'Usa `/server evento inicio:2026-12-19T18:00-06:00 hora:12:30`.',
    'Usa `/access fakepermissions list permiso:inventado`.'
 ]) assert.match(validateAnswer(answer,c),/No puedo confirmar/,answer);
 for(const answer of [
    'Usa /embed diseno:evento.',
    'Abre `/embed diseno: Evento`.',
    'Elige `/socialprivacy estado:Desactivar`.',
    'Elige `/socialprivacy estado:[on|off|status]`.',
    'Abre `/embed plantilla:"Título: anuncio con enlace https://example.com/video" canal:<#123456789012345678>`.',
    'Usa `/server evento inicio:2026-12-19T18:00-06:00 nombre:"Reto: noche"`.',
    'Usa `/access fakepermissions list role:<@&123456789012345678>`.',
    'Elige /embed y completa el diseño: abre https://example.com/evento.',
    'Elige /embed Canal: escoge un destino si quieres publicarlo.',
    'Abre /embed https://example.com/evento o consulta /guia.'
 ]) assert.equal(validateAnswer(answer,c,{webPaths:['/guia']}),answer);
});

test('solo el dueño recibe instrucciones para trasladar un torneo',()=>{
 const {helpEntries}=require('../src/command-help');
 const {slashOptions}=require('../src/tsb-menu');
 const {indexCommands}=require('../src/command-catalog');
 for(const owner of [false,true]){
  const c=make({owner,admin:true,referee:true});
  assert.equal(helpEntries(c).find(e=>e.name==='tsb torneo').usage.includes('trasladar'),owner);
  const slash=indexCommands([...c.prefix.values()],[{name:'tsb',options:slashOptions}],c.allowedTsb,owner);
  const choices=slash.slash.get('tsb').options.find(o=>o.name==='operacion').choices;
  assert.equal(choices.some(c=>c.value==='trasladar'),owner);
  for(const text of ['>tsb torneo trasladar CONFIRMAR','/tsb accion:torneo operacion:trasladar']){
   assert.equal(validateAnswer(text,slash)===text,owner);
  }
 }
});
