'use strict';
const id=/^\d{17,20}$/u;
function oldest(entries){
    return entries.filter(([key])=>id.test(key)).map(([id])=>({id})).sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:BigInt(a.id)>BigInt(b.id)?1:0);
}
function staffQueues(guildId,cfg,tickets){
    return {tickets:oldest(Object.entries(tickets||{}).filter(([,t])=>t?.guildId===guildId&&!t.closedAt&&t.status!=='closed')),verifications:oldest(Object.entries(cfg.verificationTickets||{}).filter(([,t])=>t&&!t.closedAt&&['pendiente','aprobando'].includes(t.status)))};
}
module.exports={staffQueues};
