'use strict';
const {randomUUID}=require('node:crypto');
const {ModalBuilder,MessageFlags}=require('discord.js');
const {ExpiringCache,UserError}=require('./core');
const {canManage}=require('./tournaments');
const actions={crear:'Crear torneo',iniciar:'Iniciar torneo',match:'Registrar ganador',quitar:'Quitar inscrito',resultado:'Registrar marcador',salir:'Salir del torneo',unir:'Inscribirme',ver:'Ver tablero',cancelar:'Cancelar torneo',trasladar:'Trasladar aquí (solo dueño)'};
const publicOps=new Set(['salir','unir','ver']);
const choice=(name,description,choices,required)=>({type:3,name,description,required,choices});
const slashOptions=[
 choice('accion','Selecciona el apartado',[{name:'Torneo',value:'torneo'},{name:'Score (1v1)',value:'score'}],true),
 choice('operacion','Opcional: acción del torneo; si falta, abre el menú',Object.entries(actions).map(([value,name])=>({name,value})),false)
];
const label=(title,component)=>({type:18,label:title,component});
const text=(id,title,max,required=true,placeholder)=>label(title,{type:4,custom_id:id,style:1,required,max_length:max,...(placeholder?{placeholder}:{})});
const user=(id,title)=>label(title,{type:5,custom_id:id,min_values:1,max_values:1,required:true});
function form(op,token){
 let fields;
 if(op==='crear')fields=[text('nombre','Nombre del torneo',80),text('jugadores','Cantidad de jugadores (2–15)',2,true,'8'),text('premio','Premio (opcional)',160,false)];
 if(op==='match')fields=[user('jugador_a','Jugador A'),user('jugador_b','Jugador B'),user('ganador','Ganador'),text('resultado','Marcador ganador-perdedor (opcional)',5,false,'10-0')];
 if(op==='score')fields=[user('jugador_a','Jugador A'),user('jugador_b','Jugador B'),text('resultado','Marcador A-B',5,true,'10-7'),text('nota','Nota (opcional)',300,false)];
 if(op==='resultado')fields=[text('partida','Número de partida (1–8)',1),text('resultado','Marcador A-B',5,true,'10-7')];
 if(op==='quitar')fields=[user('jugador','Jugador inscrito')];
 if(op==='cancelar'||op==='trasladar')fields=[text('confirmacion','Escribe CONFIRMAR',9)];
 return fields?new ModalBuilder({custom_id:'tm:tsbmenu:form:'+token,title:op==='score'?'TSB · Score 1v1':'TSB · '+actions[op],components:fields}):null;
}
function formArgs(op,fields){
 const t=k=>fields.getTextInputValue(k).trim(),u=k=>{const ids=[...fields.getSelectedUsers(k,true).keys()];if(ids.length!==1||!/^\d{17,20}$/u.test(ids[0]))throw new UserError('Selecciona un jugador válido.');return ids[0];},mention=k=>'<@'+u(k)+'>';
 if(op==='crear'){const n=t('jugadores');if(!/^(?:[2-9]|1[0-5])$/u.test(n))throw new UserError('Elige entre 2 y 15 jugadores.');return ['torneo',op,t('nombre'),n,t('premio')||'Sin premio anunciado'];}
 if(op==='match')return ['torneo',op,mention('jugador_a'),'vs',mention('jugador_b'),'winner='+mention('ganador'),...(t('resultado')?[t('resultado')]:[])];
 if(op==='score')return ['score',u('jugador_a'),u('jugador_b'),t('resultado'),t('nota')];
 if(op==='resultado')return ['torneo',op,t('partida'),t('resultado')];
 if(op==='quitar')return ['torneo',op,mention('jugador')];
 if(op==='cancelar'||op==='trasladar')return ['torneo',op,t('confirmacion')];
 throw new UserError('Operación desconocida.');
}
function createTsbMenu({store,competitive,makeContext}){
 const sessions=new ExpiringCache(5*60000,500);
 const guildCheck=i=>{if(!i.guild||i.channel?.isThread?.())throw new UserError('Usa /tsb en un canal de texto normal del servidor.');};
 const cfg=i=>store.guild(i.guild.id);
 const snapshot=i=>{const t=cfg(i).tsbTournament;return t?{id:t.id,channelId:t.channelId,round:t.rounds?.length||0}:null;};
 const remember=(i,kind,op)=>{const token=randomUUID();sessions.set(token,{kind,op,user:i.user.id,guild:i.guild.id,channel:i.channel.id,expected:snapshot(i)});return token;};
 const take=(i,token,kind)=>{const s=sessions.get(token);if(!s||s.kind!==kind||s.user!==i.user.id||s.guild!==i.guild.id||s.channel!==i.channel.id)throw new UserError('Este menú caducó o pertenece a otra persona. Abre /tsb de nuevo.');sessions.delete(token);return s;};
 async function authorize(i,op){
  const config=cfg(i),member=await i.guild.members.fetch({user:i.user.id,force:true});
  if(op==='trasladar'&&i.user.id!==i.guild.ownerId)throw new UserError('Solo el dueño puede trasladar un torneo si se eliminó su canal.');
  if(op==='score'){if(!config.tsb?.refereeRole||config.tsb.refereeRole===i.guild.id||!member.roles.cache.has(config.tsb.refereeRole))throw new UserError('Solo el rol de árbitro configurado puede registrar resultados.');}
  else if(!publicOps.has(op)&&!canManage(member,i.guild,config))throw new UserError('Solo Staff, Mod, Admin, árbitro configurado o dueño pueden gestionar torneos.');
 }
 async function run(i,args,expected){
  await i.deferReply(args[0]==='score'?{}:{flags:MessageFlags.Ephemeral});
  return competitive.run(await makeContext(i,true),args,{expectedTournament:expected});
 }
 async function open(i,op,expected=snapshot(i)){
  if(op!=='score'&&!Object.hasOwn(actions,op))throw new UserError('Selecciona una operación de torneo válida.');
  await authorize(i,op);
  if(publicOps.has(op)||op==='iniciar')return run(i,['torneo',op],expected);
  const token=remember(i,'form',op),session=sessions.get(token);session.expected=expected;
  return i.showModal(form(op,token));
 }
 async function slash(i){
  guildCheck(i);const section=i.options.getString('accion'),op=i.options.getString('operacion');
  if(section==='score'){if(op)throw new UserError('Score no utiliza operaciones de torneo.');return open(i,'score');}
  if(section!=='torneo')throw new UserError('Selecciona Torneo o Score.');
  if(op)return open(i,op);
  const member=await i.guild.members.fetch({user:i.user.id,force:true}),manager=canManage(member,i.guild,cfg(i));
  const token=remember(i,'menu',null);
  const options=Object.entries(actions).filter(([value])=>value==='trasladar'
   ? member.id===i.guild.ownerId&&cfg(i).tsbTournament&&cfg(i).tsbTournament.channelId!==i.channel.id
   : manager||publicOps.has(value)).map(([value,label])=>({value,label}));
  return i.reply({content:'**TSB · Torneo**\nElige una operación. Solo aparecerán los campos necesarios.',flags:MessageFlags.Ephemeral,components:[{type:1,components:[{type:3,custom_id:'tm:tsbmenu:menu:'+token,placeholder:'Selecciona una operación',options}]}],allowedMentions:{parse:[]}});
 }
 async function handle(i){
  const id=i.customId||'';if(!id.startsWith('tm:tsbmenu:'))return false;
  guildCheck(i);const match=/^tm:tsbmenu:(menu|form):([a-f0-9-]{36})$/u.exec(id);
  if(!match)throw new UserError('Menú inválido.');
  const [,kind,token]=match;
  if(kind==='menu'&&i.isStringSelectMenu?.()){const s=take(i,token,kind);if(i.values.length!==1||!Object.hasOwn(actions,i.values[0]))throw new UserError('Selecciona una operación válida.');await open(i,i.values[0],s.expected);return true;}
  if(kind==='form'&&i.isModalSubmit?.()){const s=take(i,token,kind);await authorize(i,s.op);await run(i,formArgs(s.op,i.fields),s.expected);return true;}
  throw new UserError('Interacción TSB inválida.');
 }
 return {slash,handle};
}
module.exports={slashOptions,actions,publicOps,form,formArgs,createTsbMenu};
