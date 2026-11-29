'use strict';
const {UserError}=require('./core');
const slot=p=>Number.isInteger(p?.position)&&p.position>=1&&p.position<=10?p.position:null;
const label=n=>n==null?'Sin puesto':'Top #'+n;
function snapshot(s,t){
    const a=s.players[t.ownerId],b=s.players[t.targetId];
    if(!a||!b||!a.roblox||!b.roblox||t.ownerId===t.targetId)return null;
    return {a:t.ownerId,b:t.targetId,ar:a.roblox,br:b.roblox,ap:slot(a),bp:slot(b)};
}
function scoreValue(value){
    const m=/^(\d{1,2})-(\d{1,2})$/u.exec(String(value||'').trim());
    if(!m||Number(m[1])===Number(m[2]))throw new UserError('Indica el marcador sin empate, en orden solicitante-rival (ej. 10-7).');
    return {score:Number(m[1])+'-'+Number(m[2]),won:Number(m[1])>Number(m[2])};
}
function plan(s,t,claim,score){
    if(!s.enabled||!claim)throw new UserError('No hay perfiles verificados o TSB está desactivado.');
    const current=snapshot(s,t);
    if(!current||Object.keys(current).some(k=>current[k]!==claim[k]))throw new UserError('Los perfiles o puestos cambiaron desde la solicitud. No se modificó la tabla; abre un caso nuevo o pide una corrección al staff.');
    const {won,score:normalized}=scoreValue(score);
    if(claim.ap!=null&&Object.entries(s.players).some(([id,p])=>id!==claim.a&&slot(p)===claim.ap)||
       claim.bp!=null&&Object.entries(s.players).some(([id,p])=>id!==claim.b&&slot(p)===claim.bp))throw new UserError('Hay posiciones duplicadas. Revisa la tabla.');
    const swap=won&&claim.ap!=null&&claim.bp!=null&&claim.ap>claim.bp;
    return {...claim,score:normalized,winner:won?claim.a:claim.b,swap,
        reason:swap?'El solicitante ganó el puesto superior.':!won?'El solicitante no ganó.':claim.ap==null||claim.bp==null?'Ambos deben tener un puesto para intercambiar.':'El solicitante ya ocupa un puesto superior o igual.'};
}
function describe(p){
    if(!p)return 'El árbitro debe indicar el marcador y revisar los puestos.';
    const a='<@'+p.a+'>: '+label(p.ap),b='<@'+p.b+'>: '+label(p.bp);
    return '**Marcador declarado (solicitante-rival):** '+p.score+'\n**Ganador:** <@'+p.winner+'>\n**Puesto solicitado:** '+label(p.bp)+'\n'+a+(p.swap?' → '+label(p.bp):'')+'\n'+b+(p.swap?' → '+label(p.ap):'')+'\n'+p.reason;
}
function apply(s,p,reviewer,channelId,evidenceId){
    const audit={action:'approved-top-proof',by:reviewer,channelId,evidenceId,at:Date.now(),...p};
    return {...s,players:p.swap?{...s.players,[p.a]:{...s.players[p.a],position:p.bp},[p.b]:{...s.players[p.b],position:p.ap}}:s.players,audit:[...(s.audit||[]),audit].slice(-100)};
}
module.exports={snapshot,plan,describe,apply,scoreValue};
