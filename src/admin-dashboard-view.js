'use strict';
const {securityReport,activitySummary}=require('./server-pro');
function adminDashboardView(cfg,escape){
 const r=securityReport(cfg);
 const item=(name,active)=>'<div class="tm-module-row"><span>'+name+'</span><span class="tm-module-state">'+(active?'Configurado':'Desactivado')+'</span></div>';
 const staff=activitySummary(cfg.serverActivity,7).slice(0,10);
 return '<section class="tm-overview" id="security"><span class="eyebrow">SEGURIDAD / DATOS REGISTRADOS</span><h2>Security Center</h2><p>'+escape(r.risk)+'</p><div class="tm-metrics"><div class="tm-metric"><span>Alertas registradas · 7 días</span><strong>'+r.alerts+'</strong></div><div class="tm-metric"><span>Copias estructurales</span><strong>'+r.backups+'</strong></div><div class="tm-metric"><span>Apelaciones pendientes</span><strong>'+r.pendingAppeals+'</strong></div></div><div class="tm-module-status">'+item('Anti-Nuke (detección)',r.nuke)+item('Control de entrada',r.raid)+item('CAPTCHA',r.captcha)+item('Registros',r.logs)+'</div><p class="micro">Una alerta no significa que Timmy haya bloqueado un ataque.</p></section><section class="tm-overview" id="staff-analytics"><span class="eyebrow">EQUIPO / ÚLTIMOS 7 DÍAS</span><h2>Staff Analytics</h2><p>Acciones administrativas registradas; no es una puntuación de calidad.</p><ul class="tm-analytics-list">'+(staff.map(row=>'<li><span>ID '+escape(row.actor)+' · '+row.roles+' roles · '+row.channels+' canales · '+row.moderation+' sanciones</span><strong>'+row.total+'</strong></li>').join('')||'<li>No hay actividad administrativa registrada.</li>')+'</ul></section>';
}
module.exports={adminDashboardView};
