'use strict';
const { MAX_CONFIGURED_TIMEOUT_MINUTES, MAX_APPEAL_LENGTH } = require('./moderation-records');
const {UserError}=require('./core');
const {embedPresets}=require('./embed-presets');
const o=(type,name,description,required=false,extra={})=>({type,name,description,required,...extra});
const t=(n,d,r=false,max=1800)=>o(3,n,d,r,{max_length:max});
const r=(n='rol',req=false)=>o(8,n,'Selecciona un rol',req);
const u=(n='usuario',req=false)=>o(6,n,'Selecciona un miembro',req);
const c=(n='canal',req=false,types=[0])=>o(7,n,'Selecciona un canal',req,{channel_types:types});
const i=(n,d,min,max,req=false)=>o(4,n,d,req,{min_value:min,max_value:max});
const q=(n,d,vs,req=true)=>o(3,n,d,req,{choices:vs.map(x=>typeof x==='string'?{name:x,value:x}:{name:x[0],value:x[1]})});
const a=(vs,req=true)=>q('accion','Selecciona la acción',vs,req);
const toggle=(status=false,req=true)=>q('estado','Selecciona el estado',[['Activar','on'],['Desactivar','off'],...(status?[['Consultar','status']]:[])],req);
const confirm=(req=false)=>q('confirmacion','Confirma la operación',['CONFIRMAR'],req);
const m=(kind,id)=>id?'<'+kind+id+'>':undefined;
const schema=Object.create(null);
const add=(names,params,decode)=>{for(const n of names.split(' '))schema[n]={params,decode};};
const fail=s=>{throw new UserError(s);};
const need=(v,k)=>v===undefined||v===null||v===''?fail('Completa el campo '+k+'.'):v;
const only=(v,...keys)=>{for(const k of Object.keys(v))if(!keys.includes(k))fail('El campo '+k+' no corresponde a esta acción.');};
const pick=(v,ks)=>ks.map(k=>v[k]).filter(x=>x!==undefined);
const simple=(names,params,ks)=>add(names,params,v=>pick(v,ks));
const selectOff=(v,k)=>{if(Boolean(v[k])===Boolean(v.estado))fail('Selecciona '+k+' o Desactivar, no ambos.');return [v[k]||v.estado];};
add('autorole djrole',[r(),q('estado','Desactivar rol',[['Desactivar','off']],false)],v=>selectOff(v,'rol'));
add('logs',[c(),q('estado','Desactivar registros',[['Desactivar','off']],false)],v=>selectOff(v,'canal'));
simple('automod aiconfig snipeconfig',[toggle()],['estado']);
simple('socialconfig',[toggle(true)],['estado']);
add('socialprivacy',[toggle(true,false)],v=>[v.estado||'status']);
simple('prefix',[t('prefijo','Nuevo prefijo',true,3)],['prefijo']);
add('autoreact',[a([['Añadir','add'],['Eliminar','remove'],['Listar','list']]),t('frase','Frase exacta',false,80),t('emoji','Emoji Unicode o personalizado',false,100)],v=>{if(v.accion==='list'){only(v,'accion');return ['list'];}const f=need(v.frase,'frase');if(v.accion==='remove'){only(v,'accion','frase');return ['remove',f];}return ['add',f,need(v.emoji,'emoji')];});
add('responder',[a(['add','remove','list']),t('nombre','Nombre del comando',false,24),t('respuesta','Respuesta del bot')],v=>{if(v.accion==='list'){only(v,'accion');return ['list'];}const n=need(v.nombre,'nombre');if(v.accion==='remove'){only(v,'accion','nombre');return ['remove',n];}return ['add',n,need(v.respuesta,'respuesta')];});
simple('rolebutton',[r('rol',true),t('etiqueta','Texto del botón',false,80)],['rol','etiqueta']);
add('reactionrole',[c(),r()],v=>[m('#',v.canal),m('@&',v.rol)].filter(Boolean));
add('welcome goodbye',[a([['Configurar','setup'],['Añadir','add'],['Editar','edit'],['Ver','view'],['Probar','test'],['Eliminar','remove'],['Listar','list'],['Desactivar','off']]),c(),t('plantilla','Texto, embed o instrucciones')],v=>{const x=v.accion;if(['list','off'].includes(x)){only(v,'accion');return [x];}if(x==='setup')return [x,m('#',v.canal),v.plantilla].filter(Boolean);if(x==='add')return [x,need(v.canal,'canal'),v.plantilla].filter(Boolean);only(v,'accion','canal');return [x,v.canal].filter(Boolean);});
add('levelmessage boostmessage',[a(['add','test','edit','view']),c(),t('plantilla','Plantilla del anuncio')],v=>{if(v.accion==='add')return ['add',need(v.canal,'canal'),need(v.plantilla,'plantilla')];only(v,'accion');return [v.accion];});
add('embed',[c(),t('plantilla','Contenido o código de embed'),q('diseno','Empieza con un diseño editable',embedPresets.map(p=>[p.name,p.value]),false)],v=>{
    if(v.diseno&&v.plantilla)fail('Elige un diseño o escribe tu propia plantilla.');
    const preset=embedPresets.find(p=>p.value===v.diseno);
    return [v.canal||'',preset?.source||v.plantilla||''];
});
add('embedai',[t('instrucciones','Describe el anuncio',true),c()],v=>[m('#',v.canal),v.instrucciones].filter(Boolean));
add('ticketdesign',[a([['Editar','edit'],['Restaurar','reset']],false),t('plantilla','Contenido o código del embed')],v=>{
    if(v.accion==='reset'){only(v,'accion');return ['reset'];}
    return ['edit',v.plantilla||''];
});
simple('ticketstyle',[q('estilo','Apertura de tickets',[['Menú desplegable','menu'],['Botones','buttons']])],['estilo']);
add('ticketoption',[a(['add','remove','list','reset']),t('clave','Identificador',false,24),t('etiqueta','Nombre visible',false,45),t('emoji','Emoji opcional',false,100),t('pregunta','Pregunta',false,45)],v=>{const x=v.accion;if(['list','reset'].includes(x)){only(v,'accion');return [x];}const k=need(v.clave,'clave');if(x==='remove'){only(v,'accion','clave');return [x,k];}return [x,k,need(v.etiqueta,'etiqueta'),v.emoji||'-',need(v.pregunta,'pregunta')];});
add('vc',[a(['name','limit','lock','unlock','hide','show','transfer']),t('nombre','Nuevo nombre',false,80),i('limite','Límite de usuarios (0 = libre)',0,99),u()],v=>{const x=v.accion,k={name:'nombre',limit:'limite',transfer:'usuario'}[x];if(!k){only(v,'accion');return [x];}only(v,'accion',k);return [x,need(v[k],k)];});
simple('socialreply',[a(['aceptar','rechazar']),t('id','ID de solicitud',true,100)],['accion','id']);
add('knowledge',[
    a(['add','remove','list','clear','general']),
    t('nombre','Nombre de ficha de 1 a 32 caracteres (a-z, 0-9, guion o guion bajo)',false,32),
    t('contenido','Información de la IA'),
    q('confirmacion','Solo para clear. Borra el texto general, las fichas y las notas del servidor.',['CONFIRMAR'],false)
],v=>{
    const x=v.accion;
    if(x==='list'){only(v,'accion');return [x];}
    if(x==='clear'){only(v,'accion','confirmacion');return [x,need(v.confirmacion,'confirmacion')];}
    if(x==='general'){only(v,'accion','contenido');return [x,need(v.contenido,'contenido')];}
    if(x==='remove'){only(v,'accion','nombre');return [x,need(v.nombre,'nombre')];}
    only(v,'accion','nombre','contenido');
    return [x,need(v.nombre,'nombre'),need(v.contenido,'contenido')];
});
add('customcmd',[
    a(['text','timeout','remove','ai','rename']),
    t('nombre','Nombre del comando',false,24), t('texto','Respuesta o instrucciones'),
    i('minutos','Duración del timeout',1,MAX_CONFIGURED_TIMEOUT_MINUTES),
    t('nuevo_nombre','Nombre nuevo para la acción rename',false,24)
],v=>{
    const x=v.accion;
    if(x==='ai'){only(v,'accion','texto');return [x,need(v.texto,'texto')];}
    const n=need(v.nombre,'nombre');
    const k={text:'texto',timeout:'minutos',rename:'nuevo_nombre'}[x];
    only(v,'accion','nombre',...(k?[k]:[]));
    return [x,n,...(k?[need(v[k],k)]:[])];
});
add('recuerda',[a([['Guardar','guardar'],['Listar','lista'],['Quitar','quitar']]),t('texto','Regla, nota o frase exacta')],v=>{
    if(v.accion==='lista'){only(v,'accion');return ['lista'];}
    return [v.accion,need(v.texto,'texto')];
});
const rs=Array.from({length:10},(_,j)=>r(j?'rol_'+(j+1):'rol'));
add('staffconfig',[a(['staff','mod','admin','channel','mode','minutes','whitelist','list']),...rs,c(),q('modo','Modo de protección',['off','audit','enforce'],false),i('minutos','Duración de sanción',1,MAX_CONFIGURED_TIMEOUT_MINUTES),q('whitelist','Acción de whitelist',['add','remove','list'],false),u(),q('estado','Quitar roles del nivel',['off'],false)],v=>{const x=v.accion;if(['staff','mod','admin'].includes(x)){const ks=rs.map(p=>p.name);only(v,'accion','estado',...ks);const ids=pick(v,ks);if(Boolean(ids.length)===Boolean(v.estado))fail('Selecciona roles o Desactivar, no ambos.');return [x,...(v.estado?[v.estado]:ids)];}if(x==='list'){only(v,'accion');return [x];}if(x==='whitelist'){only(v,'accion','whitelist','usuario');const w=v.whitelist||'list';return w==='list'?[x,w]:[x,w,need(v.usuario,'usuario')];}const k={channel:'canal',mode:'modo',minutes:'minutos'}[x];only(v,'accion',k);return [x,need(v[k],k)];});
add('cases',[a([['Consultar','list'],['Apelar','appeal']],false),t('id','ID del caso',false,100),t('motivo','Motivo de apelación',false,MAX_APPEAL_LENGTH)],v=>{if(v.accion==='appeal')return ['appeal',need(v.id,'id'),need(v.motivo,'motivo')];only(v,'accion');return [];});
const cs=Array.from({length:5},(_,j)=>c(j?'canal_'+(j+1):'canal'));
add('lockdownall',[a(['lock','unlock']),confirm(true),q('alcance','Todos los canales',['all'],false),...cs],v=>{const ids=pick(v,cs.map(p=>p.name));if(Boolean(v.alcance)===Boolean(ids.length))fail('Selecciona canales o Todos, no ambos.');return [v.accion,v.confirmacion,...(v.alcance?['all']:ids)];});
add('official',[a(['plan','create','publish','update','auto','voice'],false),confirm(),q('panel','Panel a publicar',['info','setup','directory','status'],false),t('texto','Anuncio confirmado'),q('modo','Estado del servicio',['on','off','status','clean'],false),c('canal',false,[0,2,5]),t('mensaje','ID de mensaje',false,100),t('playlist','ID de playlist local',false,100)],v=>{const x=v.accion||'plan';if(x==='plan'){only(v,'accion');return [x];}if(x==='create'){only(v,'accion','confirmacion');return [x,need(v.confirmacion,'confirmacion')];}if(x==='publish'){only(v,'accion','panel');return [x,need(v.panel,'panel')];}if(x==='update'){only(v,'accion','texto');return [x,need(v.texto,'texto')];}const k=need(v.modo,'modo');if(k==='on'){only(v,'accion','modo','canal',...(x==='voice'?['playlist']:[]));return [x,k,need(v.canal,'canal'),v.playlist].filter(Boolean);}if(k==='clean'&&x==='auto'){only(v,'accion','modo','mensaje');return [x,k,need(v.mensaje,'mensaje')];}only(v,'accion','modo');if(k==='clean')fail('Acción no disponible para voz.');return [x,k];});
add('serverpro',[a(['check','staff','history','backup','design','analytics','security','test'],false),t('comando','Comando que quieres comprobar',false,40),q('estado','Recopilación de estadísticas',['on','off'],false),q('dias','Periodo',['7','30'],false),u(),q('copia','Operación de respaldo',['create','list','export','preview','restore'],false),t('id','ID de copia',false,100),confirm(),q('diseno','Plantilla',['community','competitive','support'],false)],v=>{const x=v.accion||'check';if(['check','security'].includes(x)){only(v,'accion');return [x];}if(x==='test'){only(v,'accion','comando','usuario');return [x,need(v.comando,'comando'),v.usuario].filter(Boolean);}if(x==='analytics'){only(v,'accion','dias','estado');if(v.dias&&v.estado)fail('Selecciona periodo o estado, no ambos.');return [x,v.estado||v.dias||'7'];}if(x==='staff'){only(v,'accion','dias');return [x,v.dias||'7'];}if(x==='history'){only(v,'accion','usuario');return [x,need(v.usuario,'usuario')];}if(x==='design'){only(v,'accion','diseno');return [x,need(v.diseno,'diseno')];}const k=need(v.copia,'copia');if(['create','list'].includes(k)){only(v,'accion','copia');return [x,k];}if(k==='restore'){only(v,'accion','copia','id','confirmacion');return [x,k,need(v.id,'id'),need(v.confirmacion,'confirmacion')];}only(v,'accion','copia','id');return [x,k,need(v.id,'id')];});
add('evento', [
    t('nombre', 'Nombre del evento', true, 100),
    t('inicio', 'Inicio con zona horaria, por ejemplo 2026-12-19T18:00-06:00', true, 22),
    t('fin', 'Fin previsto con zona horaria, por ejemplo 2026-12-19T19:30-06:00', true, 22),
    t('lugar', 'Ubicación externa, por ejemplo Roblox. Elige lugar o voz.', false, 100),
    o(7, 'voz', 'Canal de voz del evento. Elige voz o lugar.', false, { channel_types: [2] }),
    o(7, 'aviso', 'Canal donde enviar un aviso con el enlace', false, { channel_types: [0, 5] }),
    t('descripcion', 'Detalles del evento', false, 1000)
], v => {
    if (Boolean(v.lugar?.trim()) === Boolean(v.voz)) fail('Completa lugar o selecciona voz. Usa solo una de las dos opciones.');
    return [v.nombre, v.inicio, v.fin, m('#', v.voz) || v.lugar, m('#', v.aviso) || '', v.descripcion || ''];
});
add('color',[u(),r(),t('valor','Hexadecimal, por ejemplo #a2d67c',false,7)],v=>{if(Object.keys(v).length>1)fail('Selecciona solo un usuario, rol o valor.');return [v.usuario?m('@',v.usuario):v.rol?m('@&',v.rol):v.valor].filter(Boolean);});
const fixed={loop:{modo:[['Sin repetir','off'],['Canción','song'],['Cola','queue']]},role:{accion:[['Añadir','add'],['Quitar','remove']]},translate:{idioma:['es','en','pt','fr','zh','ja','ko','de']},emojis:{accion:[['Ver','ver'],['Importar','importar']]}};
function nativeParams(name,params){if(schema[name])return schema[name].params;return params.map(p=>fixed[name]?.[p.name]?{...p,choices:q(p.name,p.description,fixed[name][p.name],p.required).choices}:p);}
function nativeArgs(name,options){const s=schema[name];if(!s)return null;if(options.get('opciones')?.value!==undefined&&options.get('opciones')?.value!==null)fail('Este menú / es antiguo. Cierra el selector y vuelve a abrir el comando con los campos nuevos.');const v={};for(const p of s.params){const x=options.get(p.name)?.value;if(x===undefined||x===null){if(p.required)fail('Completa el campo '+p.name+'.');continue;}if(p.choices&&!p.choices.some(c=>c.value===x))fail('Opción inválida: '+p.name+'.');if(p.type===4&&(!Number.isInteger(x)||x<p.min_value||x>p.max_value))fail('Número inválido: '+p.name+'.');v[p.name]=x;}return s.decode(v).map(String);}
module.exports={nativeParams,nativeArgs,schema};
