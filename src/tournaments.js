'use strict';
const {UserError}=require('./core');
const {randomUUID}=require('node:crypto');
const fail=msg=>{throw new UserError(msg);};
const usage='>tsb torneo ver | unir | salir · Árbitros: crear <nombre>, iniciar, resultado <partida> <A-B>, cancelar CONFIRMAR';
function pair(players){const matches=[];for(let i=0;i<players.length;i+=2){const a=players[i],b=players[i+1]||null;matches.push({a,b,winner:b?null:a,score:b?null:'BYE'});}return matches;}
function advance(t){const round=t.rounds.at(-1);if(round.some(m=>!m.winner))return;const winners=round.map(m=>m.winner);if(winners.length===1){t.status='finished';t.winner=winners[0];return;}t.rounds.push(pair(winners));}
function transition(current,action,{uid,verified,referee,args=[]}){
 const t=current?structuredClone(current):null;
 if(action==='crear'){if(!referee)fail('Solo árbitros pueden crear torneos.');if(t&&['registration','running'].includes(t.status))fail('Ya hay un torneo activo.');const name=args.join(' ').trim();if(!name||name.length>80)fail('Nombre de 1 a 80 caracteres.');return {id:randomUUID(),name,status:'registration',players:[],rounds:[],createdAt:Date.now()};}
 if(!t)fail('Todavía no hay torneo.');
 if(action==='unir'||action==='salir'){if(t.status!=='registration')fail('Inscripción cerrada.');if(action==='unir'){if(!verified(uid))fail('Crea tu perfil TSB y verifica Roblox primero.');if(t.players.includes(uid))fail('Ya estás inscrito.');if(t.players.length>=32)fail('Torneo lleno.');t.players.push(uid);}else{if(!t.players.includes(uid))fail('No estás inscrito.');t.players=t.players.filter(x=>x!==uid);}return t;}
 if(!referee)fail('Solo árbitros pueden gestionar el torneo.');
 if(action==='iniciar'){if(t.status!=='registration'||t.players.length<2)fail('Necesitas al menos dos inscritos y un torneo abierto.');if(t.players.some(x=>!verified(x)))fail('Hay perfiles sin verificar; deben salir antes de iniciar.');const size=2**Math.ceil(Math.log2(t.players.length)),slots=[];for(let i=0;i<size/2;i++)slots.push(t.players[i],t.players[size-1-i]||null);t.rounds=[pair(slots)];t.status='running';advance(t);return t;}
 if(action==='resultado'){if(t.status!=='running')fail('No hay ronda activa.');const round=t.rounds.at(-1),n=Number(args[0]),m=round[n-1],score=/^(\d{1,2})-(\d{1,2})$/.exec(args[1]||'');if(!Number.isInteger(n)||!m||m.winner||!m.b||!score||Number(score[1])===Number(score[2]))fail('Elige partida pendiente y marcador sin empate, ejemplo 10-7.');if(m.a===uid||m.b===uid)fail('Otro árbitro debe registrar tu combate.');m.score=score[0];m.winner=Number(score[1])>Number(score[2])?m.a:m.b;m.referee=uid;m.at=Date.now();advance(t);return t;}
 if(action==='cancelar'){if(!['registration','running'].includes(t.status)||args[0]!=='CONFIRMAR')fail('Usa cancelar CONFIRMAR en un torneo activo.');t.status='cancelled';return t;}fail(usage);
}
const labels={registration:'Inscripción abierta',running:'En curso',finished:'Finalizado',cancelled:'Cancelado'};
function summary(t){if(!t)return 'No hay torneo. '+usage;const lines=[t.name+' · '+labels[t.status],t.players.length+'/32 inscritos'];const round=t.rounds.at(-1);if(round)lines.push(...round.map((m,i)=>(i+1)+'. <@'+m.a+'>'+(m.b?' vs <@'+m.b+'>':' · pase libre')+(m.score?' · '+m.score:'')));if(t.winner)lines.push('Campeón: <@'+t.winner+'>');return lines.join('\n').slice(0,1900);}
function bracket(t,players,esc){if(!t)return '<section><h2>Torneos TSB</h2><p>No hay torneo registrado.</p></section>';const name=id=>esc(players[id]?.displayName||players[id]?.username||'Jugador');return '<section class="tm-tournament"><h2>Torneo: '+esc(t.name)+'</h2><p>'+esc(labels[t.status])+' · '+t.players.length+'/32 inscritos</p><p>Inscripción en Discord: <code>&gt;tsb torneo unir</code></p>'+(t.winner?'<p><strong>Campeón: '+name(t.winner)+'</strong></p>':'')+t.rounds.map((r,i)=>'<div class="tm-round"><h3>Ronda '+(i+1)+'</h3><ol>'+r.map(m=>'<li>'+name(m.a)+' vs '+(m.b?name(m.b):'Pase libre')+' · '+esc(m.score||'Pendiente')+(m.winner?' · Ganador: '+name(m.winner):'')+'</li>').join('')+'</ol></div>').join('')+'</section>';}
module.exports={transition,summary,bracket,usage};
