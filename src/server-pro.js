'use strict';
const { randomUUID }=require('node:crypto');
const { ChannelType, PermissionsBitField, AttachmentBuilder, EmbedBuilder }=require('discord.js');
const { UserError, Serial }=require('./core');
const { P,hasSensitivePermissions }=require('./permissions');
const { automaticRoleIds,ticketRoleIds }=require('./role-policy');
const { isReservedRole }=require('./delegation');
const { canConfigure,roleIds,policyOf }=require('./staff-policy');
const {canUse,canShow}=require('./access');
const serial=new Serial();
const kinds=new Set([ChannelType.GuildText,ChannelType.GuildVoice,ChannelType.GuildCategory,ChannelType.GuildAnnouncement,ChannelType.GuildStageVoice,ChannelType.GuildForum]);
const bit=x=>String(x?.bitfield??x??0);
const entries=x=>Array.from(x?.values?.()||[]);
const dangerous=new PermissionsBitField([P.Administrator,P.ManageGuild,P.ManageRoles,P.ManageChannels,P.ManageWebhooks,P.BanMembers,P.KickMembers,P.ModerateMembers,P.ManageMessages,P.ManageThreads,P.MentionEveryone,P.ViewAuditLog]);
function snapshot(guild,roles,channels,actor,at=Date.now()){
 const rs=entries(roles).filter(r=>r.id!==guild.id&&!r.managed).map(r=>({id:r.id,name:r.name,position:r.position,permissions:bit(r.permissions),color:r.color||0,hoist:!!r.hoist,mentionable:!!r.mentionable}));
 const cs=entries(channels).filter(c=>kinds.has(c.type)).map(c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId||null,position:c.rawPosition??c.position??0,topic:typeof c.topic==='string'?c.topic.slice(0,4096):undefined,nsfw:!!c.nsfw,rateLimitPerUser:c.rateLimitPerUser||0,overwrites:entries(c.permissionOverwrites?.cache).map(o=>({id:o.id,type:o.type,allow:bit(o.allow),deny:bit(o.deny)}))}));
 return {version:1,id:randomUUID().slice(0,8),guildId:guild.id,actor,at,roles:rs,channels:cs};
}
function diff(saved,roles,channels){
 const r=entries(roles),c=entries(channels),rs=new Map(r.map(x=>[x.id,x])),cs=new Map(c.map(x=>[x.id,x]));
 return {missingRoles:saved.roles.filter(x=>!rs.has(x.id)),missingChannels:saved.channels.filter(x=>!cs.has(x.id)),changedRoles:saved.roles.filter(x=>rs.has(x.id)&&(rs.get(x.id).name!==x.name||bit(rs.get(x.id).permissions)!==x.permissions)),changedChannels:saved.channels.filter(x=>cs.has(x.id)&&(cs.get(x.id).name!==x.name||(cs.get(x.id).parentId||null)!==x.parentId))};
}
const sanctions = new Set(['ban','kick','timeout','warn']);
const historicalOperations = new Map([
 ['ban','ban'],['kick','kick'],['Miembro baneado','ban'],['Miembro expulsado','kick'],
 ['Timeout','timeout'],['Timeout aplicado','timeout'],['Advertencia','warn'],['Advertencia registrada','warn'],
 ['Timeout retirado','untimeout'],['Advertencia eliminada','clearwarn'],['Miembro desbaneado','unban'],
 // Older Discord audit entries didn't distinguish removal from imposition.
 ['Timeout modificado','timeout-change']
]);
const operationOf = event => event.operation || historicalOperations.get(event.title);
function activitySummary(events,days,now=Date.now()){
 const out=new Map();
 for(const e of events||[]){
  if(!e.actor||e.at<now-days*86400000||e.at>now)continue;
  const v=out.get(e.actor)||{actor:e.actor,total:0,roles:0,channels:0,moderation:0};
  v.total++;
  if(/\brol(?:es)?\b/i.test(e.title))v.roles++;
  if(/\bcanal(?:es)?\b/i.test(e.title))v.channels++;
  if(sanctions.has(operationOf(e)))v.moderation++;
  out.set(e.actor,v);
 }
 return [...out.values()].sort((a,b)=>b.total-a.total||a.actor.localeCompare(b.actor));
}
function recordActivity(store,guildId,event){
 if(!event.actor||!event.id)return;
 const cfg=store.guild(guildId),list=cfg.serverActivity||[];
 if(list.some(x=>x.id===event.id))return;
 store.patchGuild(guildId,{serverActivity:[...list.filter(e=>e.at>=Date.now()-30*86400000),event].slice(-1000)});
}
function permissionReport(guild,roles,bot,cfg,tickets){
 const all=entries(roles),admin=roleIds(policyOf(cfg).admin),staff=[...roleIds(policyOf(cfg).staff),...roleIds(policyOf(cfg).mod)];
 const problems=[];
 const ticketRoles=ticketRoleIds(cfg,guild.id,tickets);
 for(const id of automaticRoleIds(cfg)){
  const role=all.find(r=>r.id===id);
  if(isReservedRole(cfg,id,ticketRoles)||role&&hasSensitivePermissions(role)){
   problems.push('Rol automático o voluntario con acceso reservado ('+id+'). Entrega bloqueada. Revisa sus miembros y su configuración.');
  }
 }
 for(const id of admin){const r=all.find(x=>x.id===id);if(!r||!r.permissions.has(P.Administrator))problems.push('Admin inválido o eliminado: '+id);}
 for(const id of staff){const r=all.find(x=>x.id===id);if(!r)problems.push('Rango eliminado: '+id);else if(r.permissions.has(P.Administrator))problems.push('Staff/Mod tiene Administrador: '+r.name);else if(bot.roles.highest.comparePositionTo(r)<=0)problems.push('Timmy está debajo de '+r.name);}
 const everyone=all.find(x=>x.id===guild.id);
 if(everyone?.permissions.any(dangerous))problems.push('@everyone tiene permisos sensibles.');
 for(const name of ['ViewAuditLog','ManageRoles','ManageChannels','ModerateMembers','ManageMessages','CreateGuildExpressions'])if(P[name]&&!bot.permissions.has(P[name]))problems.push('Permiso ausente en Timmy: '+name);
 if(!cfg.logChannel)problems.push('No hay canal de logs configurado.');
 const native=all.filter(r=>r.id!==guild.id&&!r.managed&&r.permissions.has(P.Administrator)&&!admin.includes(r.id));
 for(const r of native.slice(0,15))problems.push('Administrador nativo no designado: '+r.name);
 return problems;
}
function securityReport(cfg,now=Date.now()){
 const security=require('./security-expansion').settings(cfg),alerts=(cfg.moderationCases||[]).filter(c=>c.kind==='audit-alert'&&c.at>=now-7*86400000&&c.at<=now);
 return {nuke:Boolean(security.nuke),raid:Boolean(cfg.protection?.enabled&&cfg.protection?.gate),captcha:Boolean(security.captcha),gate:cfg.gateUntil>now,logs:Boolean(cfg.logChannel),backups:(cfg.serverBackups||[]).length,locks:Object.keys(cfg.locks||{}).length,alerts:alerts.length,pendingAppeals:(cfg.moderationCases||[]).filter(c=>c.appeal?.status==='pending').length,risk:alerts.length?'Revisar alertas':!security.nuke||!cfg.protection?.enabled||!cfg.logChannel?'Configuración incompleta':'Sin alertas registradas'};
}
function simulatePermission(def,ctx,cfg,member,ticket){
 const simulated={...ctx,user:member.user||{id:member.id},member,staffPolicy:policyOf(cfg),delegatedRoles:cfg.delegatedRoles,supportRole:cfg.supportRole,snipeRole:cfg.snipeRole};
 return {name:def.name,allowed:canUse(def,simulated)&&canShow(def,simulated,ticket)&&(def.name!=='serverpro'||canConfigure(member,ctx.guild,cfg))};
}
function assertOwner(member,guild){if(member?.id!==guild.ownerId)throw new UserError('Solo el dueño real puede gestionar copias estructurales.');}
async function restoreMissing(guild,saved,actor){
 const roles=await guild.roles.fetch(),channels=await guild.channels.fetch(),me=await guild.members.fetchMe({force:true}),d=diff(saved,roles,channels);
 if(!me.permissions.has([P.ManageRoles,P.ManageChannels]))throw new UserError('Timmy necesita Gestionar roles y canales.');
 if(d.missingRoles.length+d.missingChannels.length>30)throw new UserError('Máximo 30 elementos faltantes por restauración. Consulta la copia JSON para reconstruir el resto manualmente.');
 const roleMap=new Map(entries(roles).map(r=>[r.id,r.id])),channelMap=new Map(entries(channels).map(c=>[c.id,c.id])),result={created:[],skipped:[]};
 roleMap.set(guild.id,guild.id);
 for(const r of d.missingRoles){
  const bits=new PermissionsBitField(BigInt(r.permissions));
  if(bits.any(dangerous)||!me.permissions.has(bits)||entries(roles).some(x=>x.name===r.name)){result.skipped.push('Rol '+r.name+' (privilegiado, duplicado o sin permisos)');continue;}
  try{const next=await guild.roles.create({name:r.name,permissions:[],color:r.color,hoist:r.hoist,mentionable:r.mentionable,reason:'Restauración estructural por '+actor});roleMap.set(r.id,next.id);result.created.push('Rol '+r.name+' (sin permisos; revisar)');}catch{result.skipped.push('Rol '+r.name+' (Discord rechazó la creación)');}
 }
 for(const c of [...d.missingChannels].sort((a,b)=>(a.type===ChannelType.GuildCategory?0:1)-(b.type===ChannelType.GuildCategory?0:1)||a.position-b.position)){
  if(![ChannelType.GuildText,ChannelType.GuildVoice,ChannelType.GuildCategory].includes(c.type)||c.parentId&&!channelMap.has(c.parentId)||entries(channels).some(x=>x.name===c.name&&x.type===c.type)){result.skipped.push('Canal '+c.name+' (tipo, categoría o duplicado)');continue;}
  const overwrites=[];
  let valid=true;
  for(const o of c.overwrites){
   // Never silently drop a private channel's original access restrictions.
   if(o.type!==0||!roleMap.has(o.id)){valid=false;break;}
   const allow=new PermissionsBitField(BigInt(o.allow)),deny=new PermissionsBitField(BigInt(o.deny));
   if(allow.any(dangerous)||!me.permissions.has(allow)){valid=false;break;}
   overwrites.push({id:roleMap.get(o.id),type:0,allow,deny});
  }
  // Preserve only explicit access rules. New private category membership may have changed.
  if(!valid){result.skipped.push('Canal '+c.name+' (permisos requieren revisión)');continue;}
  try{const next=await guild.channels.create({name:c.name,type:c.type,parent:c.parentId?channelMap.get(c.parentId):undefined,permissionOverwrites:[{id:guild.id,type:0,deny:[P.ViewChannel]},{id:me.id,type:1,allow:[P.ViewChannel]}],...(c.type===ChannelType.GuildText?{topic:c.topic,nsfw:c.nsfw,rateLimitPerUser:c.rateLimitPerUser}:{}),reason:'Restauración estructural por '+actor});channelMap.set(c.id,next.id);result.created.push('Canal '+c.name+' (privado; revisar acceso)');}catch{result.skipped.push('Canal '+c.name+' (Discord rechazó la creación)');}
 }
 return result;
}
function designPlan(kind){
 const category=(name,visibility='public')=>({type:'create_channel',name,channelType:'category',visibility,access:[],category:null,topic:''});
 const text=(name,parent,topic,visibility='public')=>({type:'create_channel',name,channelType:'text',visibility,access:[],category:parent,topic});
 const voice=(name,parent)=>({type:'create_channel',name,channelType:'voice',visibility:'public',access:[],category:parent,topic:''});
 const plans={
  community:[category('Community'),text('bienvenida','Community','Bienvenida y orientación'),text('reglas','Community','Reglas de la comunidad'),text('general','Community','Conversación general'),voice('Social','Community')],
  competitive:[category('Competitive'),text('reglas-competitivas','Competitive','Reglas y requisitos de retos'),text('leaderboard','Competitive','Clasificación competitiva'),text('top-logs','Competitive','Resultados oficiales'),voice('Arena','Competitive'),category('Referees','private')],
  support:[category('Support'),text('ayuda','Support','Información y asistencia'),category('Staff Support','private'),text('staff-reportes','Staff Support','Revisión de incidencias','private')]
 };
 if(!Object.hasOwn(plans,kind))throw new UserError('Elige community, competitive o support.');
 return {kind:'plan',actions:plans[kind]};
}
function installServerPro({add,store,log,privateReply,previewAdminPlan,analytics,lookupCommand,tickets}){
 add('serverpro','Centro de administración, copias, actividad y diagnóstico','>serverpro check | staff [7|30] | history @user | backup create|list|export|preview|restore | design community|competitive|support | analytics [7|30|on|off] | security | test comando [@usuario]', {adminOnly:true,category:'Configuración',private:true,params:[{type:3,name:'opciones',description:'check, staff, history, backup o design',required:false}]},async(ctx,args)=>{
  const {guild}=ctx,member=await guild.members.fetch({user:ctx.user.id,force:true}),cfg=store.guild(guild.id);
  if(!canConfigure(member,guild,cfg))throw new UserError('Solo el dueño o el Admin designado.');
  const [command='check',action,id,confirm]=args;
  const card=(title,description)=>privateReply(ctx,{embeds:[new EmbedBuilder().setColor(0x5865f2).setAuthor({name:'TIMMY MAX · SERVER PRO'}).setTitle(title).setDescription(description.slice(0,3900)).setTimestamp()]});
  if(command==='design')return previewAdminPlan(ctx,designPlan(action));
  if(command==='analytics'){
   if(!analytics)throw new UserError('Estadísticas no disponibles.');
   if(action==='on'||action==='off'){
    assertOwner(member,guild);
    const enabled=action==='on';
    store.patchGuild(guild.id,{analytics:{enabled}});
    if(!enabled)analytics.clear(guild.id);
    return card('Server Analytics',enabled?'Recopilación activada. Solo actividad de canales públicos; no se almacena contenido.':'Recopilación desactivada y estadísticas activas eliminadas.');
   }
   if(!cfg.analytics?.enabled)return card('Server Analytics','El dueño puede activar la recopilación con >serverpro analytics on.');
   const s=analytics.summary(guild.id,action==='30'?30:7);
   return card('Actividad real · '+s.days+' días','**Mensajes:** '+s.total+'\n**Miembros activos únicos:** '+s.active+'\n\n'+s.series.map(x=>x.day+': '+x.count).join('\n')+'\n\nSolo canales públicos observados. No se guardan contenidos.');
  }
  if(command==='security'){
   const report=securityReport(cfg);
   const active=value=>value?'Configurado':'Desactivado';
   const description='**Estado:** '+report.risk+'\n**Alertas de Anti-Nuke registradas (7 días):** '+report.alerts+'\n\nAnti-Nuke (detección): '+active(report.nuke)+'\nAnti-Raid (control de entrada): '+active(report.raid)+'\nCAPTCHA: '+active(report.captcha)+'\nCanal de registros: '+active(report.logs)+'\nCopias estructurales: '+report.backups+'\nCanales con bloqueo registrado: '+report.locks+'\nApelaciones pendientes: '+report.pendingAppeals+'\n\nLas alertas no equivalen a ataques bloqueados. Utiliza el diagnóstico de permisos para revisar riesgos.';
   return card('Security Center',description);
  }
  if(command==='test'){
   const name=String(action||'').replace(/^[>/,]/u,'').toLowerCase();
   if(!/^[a-z0-9_-]{1,40}$/u.test(name))throw new UserError('Indica el nombre de un comando, por ejemplo >serverpro test ban @Usuario.');
   const def=lookupCommand?.(name);
   if(!def)throw new UserError('Ese comando no está en el registro nativo.');
   const m=id&&/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(id);
   if(id&&!m)throw new UserError('Menciona un miembro válido.');
   const target=m?await guild.members.fetch({user:m[1]||m[2],force:true}):member;
   if(!target)throw new UserError('Miembro no encontrado.');
   const result=simulatePermission(def,ctx,cfg,target,tickets?.get(ctx.channel.id));
   return card('Command Tester · '+def.name,'**Miembro:** <@'+target.id+'>\n**Canal:** <#'+ctx.channel.id+'>\n**Acceso inicial:** '+(result.allowed?'Permitido':'Denegado')+'\n\nNo se ejecutó el comando. La ejecución real puede requerir argumentos, permisos específicos, jerarquía o comprobaciones adicionales.\n\n**Uso:** '+def.usage);
  }
  if(command==='check'){
   const problems=permissionReport(guild,await guild.roles.fetch(),await guild.members.fetchMe({force:true}),cfg,store.data?.tickets);
   return card('Diagnóstico de permisos',problems.length?problems.map(x=>'• '+x).join('\n'):'No detecté problemas en las comprobaciones disponibles.');
  }
  if(command==='staff'){
   const days=action==='30'?30:7,rows=activitySummary(cfg.serverActivity,days);
   return card('Actividad administrativa · '+days+' días',rows.slice(0,15).map((r,i)=>'**'+(i+1)+'.** <@'+r.actor+'> · '+r.total+' acciones · '+r.roles+' roles · '+r.channels+' canales · '+r.moderation+' sanciones').join('\n')||'Todavía no hay actividad registrada. Solo incluye acciones observadas desde la activación.');
  }
  if(command==='history'){
   const uid=/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(action||'');
   if(!uid)throw new UserError('Usa >serverpro history @usuario.');
   const target=uid[1]||uid[2];
   const cases=[...(cfg.moderationCases||[]).filter(c=>c.target===target&&c.kind!=='audit-alert'),...(cfg.serverActivity||[]).filter(e=>e.native&&e.target===target&&['ban','kick','unban','timeout','untimeout','timeout-change'].includes(operationOf(e))).map(e=>({...e,kind:e.title,reason:e.reason||'Sin motivo registrado'}))].sort((a,b)=>b.at-a.at).slice(0,15);
   return card('Historial de moderación',cases.map(c=>'**'+c.kind+'** · <@'+c.actor+'> · <t:'+Math.floor(c.at/1000)+':d>\n'+String(c.reason).slice(0,180)+' · Caso '+c.id).join('\n\n')||'No hay casos guardados para este usuario.');
  }
  if(command!=='backup')throw new UserError('Usa >serverpro check, staff 7, history @user o backup list.');
  assertOwner(member,guild);
  return serial.run(guild.id,async()=>{
   const list=store.guild(guild.id).serverBackups||[];
   if(action==='create'){
    const saved=snapshot(guild,await guild.roles.fetch(),await guild.channels.fetch(),ctx.user.id);
    if(Buffer.byteLength(JSON.stringify(saved))>350000)throw new UserError('La estructura supera el tamaño de copia permitido.');
    store.patchGuild(guild.id,{serverBackups:[...list,saved].slice(-3)});
    await log(guild,'Copia estructural creada',{actor:ctx.user,detail:saved.id});
    return card('Copia creada',saved.id+' · '+saved.roles.length+' roles · '+saved.channels.length+' canales. Se guardan las últimas 3 copias.');
   }
   if(action==='list')return card('Copias estructurales',list.map(x=>'**'+x.id+'** · <t:'+Math.floor(x.at/1000)+':f> · '+x.roles.length+' roles / '+x.channels.length+' canales').join('\n')||'Sin copias. Usa >serverpro backup create.');
   const saved=list.find(x=>x.id===id&&x.guildId===guild.id&&x.version===1);
   if(!saved)throw new UserError('No encontré esa copia en este servidor.');
   if(action==='export')return privateReply(ctx,{files:[new AttachmentBuilder(Buffer.from(JSON.stringify(saved,null,2)),{name:'timmy-backup-'+saved.id+'.json'})]});
   if(action==='preview'){
    const d=diff(saved,await guild.roles.fetch(),await guild.channels.fetch());
    return card('Vista previa de restauración','Roles faltantes: '+d.missingRoles.length+'\nCanales faltantes: '+d.missingChannels.length+'\nRoles modificados: '+d.changedRoles.length+'\nCanales renombrados o movidos: '+d.changedChannels.length+'\nSolo se recrean elementos faltantes compatibles. Los roles se recrean sin permisos y los canales se recrean privados para que el dueño revise sus permisos antes de abrirlos. No se sobrescriben elementos actuales.\nPara confirmar: >serverpro backup restore '+saved.id+' CONFIRMAR');
   }
   if(action==='restore'&&confirm==='CONFIRMAR'){
    const fresh=await guild.members.fetch({user:ctx.user.id,force:true});assertOwner(fresh,guild);
    const result=await restoreMissing(guild,saved,ctx.user.id);
    await log(guild,'Restauración estructural',{actor:ctx.user,detail:saved.id+' · Creados: '+result.created.length+' · Omitidos: '+result.skipped.length});
    return card('Restauración parcial segura','Creados ('+result.created.length+'): '+(result.created.join(', ')||'ninguno')+'\nOmitidos ('+result.skipped.length+'): '+(result.skipped.join(', ')||'ninguno'));
   }
   throw new UserError('Usa backup create, list, export ID, preview ID o restore ID CONFIRMAR.');
  });
 });
}
module.exports={snapshot,diff,activitySummary,permissionReport,recordActivity,installServerPro,restoreMissing,designPlan,securityReport,simulatePermission};
