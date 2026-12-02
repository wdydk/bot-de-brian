'use strict';
const {UserError}=require('./core');
const {randomUUID}=require('node:crypto');
const fail=msg=>{throw new UserError(msg);};
const usage='>tsb torneo ver | unir | salir · Staff/Mod/Admin/Árbitro: crear "nombre" 2-15 "premio", iniciar, match @A vs @B winner=@B [marcador ganador-perdedor], resultado <partida> <A-B>, quitar @jugador, cancelar CONFIRMAR';
const capacity=t=>t?.capacity??8;
const userId=x=>/^<@!?(\d{17,20})>$/u.exec(x||'')?.[1];
function parseCreate(args){
 const index=args.length===3&&/^\d+$/u.test(args[1])?1:args.findIndex(x=>/^\d+$/u.test(x));
 const name=(index<0?args:args.slice(0,index)).join(' ').trim();
 const count=index<0?8:Number(args[index]),prize=index<0?'Sin premio anunciado':args.slice(index+1).join(' ').trim()||'Sin premio anunciado';
 if(!name||name.length>80||!Number.isInteger(count)||count<2||count>15||prize.length>160)fail('Uso: >tsb torneo crear "Copa HD" 2-15 "premio". Nombre hasta 80 caracteres y premio hasta 160.');
 return {name,capacity:count,prize};
}
function pair(players){const matches=[];for(let i=0;i<players.length;i+=2){const a=players[i],b=players[i+1]||null;matches.push({a,b,winner:b?null:a,score:b?null:'BYE'});}return matches;}
function advance(t){const round=t.rounds.at(-1);if(round.some(m=>!m.winner))return;const winners=round.map(m=>m.winner);if(winners.length===1){t.status='finished';t.winner=winners[0];return;}t.rounds.push(pair(winners));}
function transition(current,action,{uid,verified,referee,args=[]}){
 const t=current?structuredClone(current):null;
 if(action==='crear'){if(!referee)fail('Solo el equipo autorizado puede crear torneos.');if(t&&['registration','running'].includes(t.status))fail('Ya hay un torneo activo.');return {id:randomUUID(),...parseCreate(args),status:'registration',players:[],rounds:[],createdAt:Date.now(),createdBy:uid};}
 if(!t)fail('Todavía no hay torneo.');
 if(action==='unir'||action==='salir'){if(t.status!=='registration')fail('Inscripción cerrada.');if(action==='unir'){if(!verified(uid))fail('Crea tu perfil TSB con >profile y verifica Roblox primero.');if(t.players.includes(uid))fail('Ya estás inscrito.');if(t.players.length>=capacity(t))fail('Torneo lleno.');t.players.push(uid);}else{if(!t.players.includes(uid))fail('No estás inscrito.');t.players=t.players.filter(x=>x!==uid);}return t;}
 if(!referee)fail('Solo el equipo autorizado puede gestionar el torneo.');
 if(action==='quitar'){const target=userId(args[0]);if(t.status!=='registration'||args.length!==1||!target||!t.players.includes(target))fail('Uso: >tsb torneo quitar @jugador inscrito, antes de iniciar.');t.players=t.players.filter(x=>x!==target);return t;}
 if(action==='iniciar'){if(args.length)fail('Uso: >tsb torneo iniciar.');if(t.status!=='registration'||t.players.length!==capacity(t))fail('Necesitas exactamente '+capacity(t)+' inscritos y un torneo abierto.');if(t.players.some(x=>!verified(x)))fail('Hay perfiles sin verificar; deben salir antes de iniciar.');const size=2**Math.ceil(Math.log2(t.players.length)),slots=[];for(let i=0;i<size/2;i++)slots.push(t.players[i],t.players[size-1-i]||null);t.rounds=[pair(slots)];t.status='running';advance(t);return t;}
 if(action==='resultado'||action==='match'){
  if(t.status!=='running')fail('No hay ronda activa.');
  const round=t.rounds.at(-1);let m,winner,score=null;
  if(action==='resultado'){
   const n=Number(args[0]);m=round[n-1];
   const s=/^(\d{1,2})-(\d{1,2})$/u.exec(args[1]||'');
   if(args.length!==2||!/^[1-8]$/u.test(args[0]||'')||!m||!s||Number(s[1])===Number(s[2]))fail('Uso: >tsb torneo resultado <partida> <A-B>, sin empate.');
   winner=Number(s[1])>Number(s[2])?m.a:m.b;score=Number(s[1])+'-'+Number(s[2]);
  }else{
   const a=userId(args[0]),b=userId(args[2]);
   let tail=args.slice(3);if(tail[0]==='winner='||tail[0]==='winner'){tail=tail.slice(1);if(tail[0]==='=')tail=tail.slice(1);}else if(tail[0]?.startsWith('winner=')){tail=[tail[0].slice(7),...tail.slice(1)];}else fail('Indica winner=@ganador.');
   winner=userId(tail[0]);
   if(!a||!b||a===b||args[1]?.toLowerCase()!=='vs'||!winner||![a,b].includes(winner)||tail.length>2)fail('Uso: >tsb torneo match @A vs @B winner=@B [10-0].');
   m=round.find(x=>x.a===a&&x.b===b||x.a===b&&x.b===a);
   if(!m)fail('Esos jugadores no tienen un cruce en la ronda actual.');
   if(tail.length===2){
    const s=/^(\d{1,2})-(\d{1,2})$/u.exec(tail[1]);if(!s||Number(s[1])===Number(s[2]))fail('Marcador inválido o empate.');
    // match uses winner-loser order; persistence keeps A-B order.
    if(Number(s[1])<Number(s[2]))fail('En match escribe primero los puntos del ganador y luego los del perdedor, por ejemplo 10-0.');
    score=(m.a===winner?[Number(s[1]),Number(s[2])]:[Number(s[2]),Number(s[1])]).join('-');
   }
  }
  if(!m||m.winner||!m.b)fail('Elige una partida pendiente de la ronda actual.');
  if(m.a===uid||m.b===uid)fail('Otro miembro del equipo debe registrar tu combate.');
  m.score=score;m.winner=winner;m.referee=uid;m.at=Date.now();advance(t);return t;
 }
 if(action==='cancelar'){if(!['registration','running'].includes(t.status)||args.length!==1||args[0]!=='CONFIRMAR')fail('Usa cancelar CONFIRMAR en un torneo activo.');t.status='cancelled';return t;}fail(usage);
}
const labels={registration:'Inscripción abierta',running:'En curso',finished:'Finalizado',cancelled:'Cancelado'};
function summary(t){if(!t)return 'No hay torneo. '+usage;return ['**'+String(t.name).replace(/[*_~\x60\\]/g,'')+'** · '+(labels[t.status]||t.status),t.players.length+'/'+capacity(t)+' inscritos','Premio: '+(t.prize||'Sin premio anunciado'),...(t.winner?['Campeón: <@'+t.winner+'>']:[])].join('\n').slice(0,800);}
function panel(t){return {content:summary(t),allowedMentions:{parse:[]},components:t?.status==='registration'&&t.players.length<capacity(t)?[{type:1,components:[{type:2,style:3,label:'Inscribirme',custom_id:'tm:tsbtournament:'+t.id}]}]:[]};}
function canManage(member,guild,cfg){
 const {isAdmin}=require('./access'),{rank}=require('./staff-policy');
 return Boolean(member&&!member.user?.bot&&(isAdmin(member,guild)||['staff','mod','admin','owner'].includes(rank(member,guild,cfg?.staffPolicy))||cfg?.tsb?.refereeRole&&cfg.tsb.refereeRole!==guild.id&&member.roles?.cache?.has(cfg.tsb.refereeRole)));
}
function bracket(t,players,esc){
 if(!t)return '<section class="tm-tournament"><h2>Torneos TSB</h2><p>No hay torneo registrado.</p></section>';
 const name=id=>esc(players[id]?.displayName||players[id]?.username||'Jugador');
 return '<section class="tm-tournament"><h2>Torneo: '+esc(t.name)+'</h2><p>'+esc(labels[t.status]||'Desconocido')+' · '+t.players.length+'/'+capacity(t)+' inscritos</p><p>Inscripción: <code>&gt;tsb torneo unir</code> · <a href="">Actualizar cuadro</a></p>'+(t.winner?'<p><strong>Campeón: '+name(t.winner)+'</strong></p>':'')+'<div class="tm-tournament-rounds">'+t.rounds.map((r,i)=>'<section class="tm-tournament-round"><h3>'+esc(['Final','Semifinal','Cuartos','Octavos'][Math.max(0,Math.ceil(Math.log2(capacity(t)))-1-i)]||'Ronda '+(i+1))+'</h3><ol>'+r.map(m=>'<li>'+name(m.a)+' vs '+(m.b?name(m.b):'Pase libre')+' · '+esc(m.score||'Pendiente')+(m.winner?' · Ganador: '+name(m.winner):'')+'</li>').join('')+'</ol></section>').join('')+'</div></section>';
}

module.exports={transition,summary,usage,panel,bracket,capacity,canManage,parseCreate};
