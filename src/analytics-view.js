'use strict';
const {P}=require('./permissions');
function analyticsView(guild,data,cfg,escape){
 if(!cfg.analytics?.enabled)return '<section id="analytics" class="tm-overview"><h2>Server Analytics</h2><p>Recopilación desactivada. El dueño puede activar <code>'+escape(cfg.prefix||'>')+'serverpro analytics on</code> en Discord. No se guardan mensajes privados ni su contenido.</p></section>';
 if(!data)return '<section id="analytics" class="tm-overview"><h2>Server Analytics</h2><p>Estadísticas temporalmente no disponibles.</p></section>';
 const fmt=n=>Number(n||0).toLocaleString('es');
 const max=Math.max(1,...data.series.map(x=>x.count)),points=data.series.map((x,i)=>[12+i*296/Math.max(1,data.series.length-1),116-100*x.count/max]);
 const line=points.map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join(' ');
 const labels=[data.series[0]?.day,data.series.at(-1)?.day].map(x=>escape(x||''));
 const rows=data.channels.flatMap(row=>{
  const ch=guild.channels?.cache?.get(row.channel);
  if(!ch||!ch.permissionsFor?.(guild.roles.everyone)?.has(P.ViewChannel))return [];
  return ['<li><span>#'+escape(ch.name)+'</span><strong>'+fmt(row.count)+'</strong></li>'];
 });
 return '<section id="analytics" class="tm-overview tm-analytics"><div class="tm-overview-head"><div><span class="eyebrow">ACTIVIDAD REAL · UTC</span><h2>Server Analytics</h2><p>Últimos '+data.days+' días · únicamente canales públicos observados desde la activación.</p></div></div><div class="tm-metrics"><div class="tm-metric"><span>Miembros actuales</span><strong>'+fmt(guild.memberCount)+'</strong></div><div class="tm-metric"><span>Mensajes observados</span><strong>'+fmt(data.total)+'</strong></div><div class="tm-metric"><span>Miembros activos únicos</span><strong>'+fmt(data.active)+'</strong></div></div><svg class="tm-analytics-chart" role="img" aria-label="Mensajes diarios, máximo '+fmt(max)+'" viewBox="0 0 320 136"><line x1="12" y1="116" x2="308" y2="116" stroke="currentColor" opacity=".22"/><polyline points="'+line+'" fill="none" stroke="#38a9ee" stroke-width="2.5" stroke-linejoin="round"/><text x="12" y="132" fill="currentColor" font-size="9">'+labels[0]+'</text><text x="308" y="132" text-anchor="end" fill="currentColor" font-size="9">'+labels[1]+'</text></svg><h3>Canales más activos</h3><ul class="tm-analytics-list">'+(rows.join('')||'<li>Sin actividad de canales públicos disponible.</li>')+'</ul><p class="micro">No incluye bots, tickets, canales privados ni mensajes anteriores a la activación. Conservación máxima de 30 días en almacenamiento activo.</p></section>';
}
module.exports={analyticsView};
