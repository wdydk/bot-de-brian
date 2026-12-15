'use strict';
const {groups,groupItems}=require('./web-design');
const { createHash } = require('node:crypto');
const { ChannelType } = require('discord.js');
const { UserError, integer, idOf, Serial, updateKnowledge } = require('./core');
const { P } = require('./permissions');
const { policyOf, roleIds, savePolicy } = require('./staff-policy');
const { guardSelfAssignable } = require('./delegation');
const { validateCustom,saveCustom,removeCustom } = require('./custom-commands');
const { design,validateDesign,presets }=require('./dashboard-design');
const {libraryView}=require('./music-library-view');
const publicCenter=require('./public-center');
const { greetings, parseTemplate, renderTemplate, serializeTemplate, validateTemplate } = require('./templates');
const { DEFAULT_MESSAGES, XP_PER_LEVEL, levelOf } = require('./rewards');

const esc = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tabs = { welcome:'Bienvenidas', goodbye:'Despedidas', levels:'Avisos de nivel', xp:'Experiencia', snipe:'Snipe y roles', boosts:'Boosts', birthday:'Cumpleaños', knowledge:'Información de la IA',custom:'Comandos personalizados',staff:'Jerarquía Staff',design:'Personalización',music:'Música','public-page':'Página pública',securityPlus:'Security Center+',cases:'Casos de moderación',delegation:'Permisos internos',responders:'Autoresponders',volunteer:'Button & Reaction Roles',starboard:'Starboard',boosterCenter:'Booster Center',voiceMaster:'VoiceMaster',social:'Social Center',integrations:'Roblox, traducción y soporte' };
const hidden = (k,v) => `<input type="hidden" name="${k}" value="${esc(v)}">`;
const input = (name,label,value,max=100) => `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="${max}"></label>`;
const area = (name,label,value,max=4000) => `<label>${label}<textarea rows="4" name="${name}" maxlength="${max}">${esc(value)}</textarea></label>`;
const versions = list => createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0,24);
const captures = new Serial();
function choices(name,label,items,value,empty) {
    return `<label>${label}<select name="${name}"><option value="">${empty}</option>${items.map(i=>`<option value="${esc(i.id)}" ${i.id===value?'selected':''}>${esc(i.name)}</option>`).join('')}</select></label>`;
}
function rankChoices(name,label,roles,value) {
    const selected=roleIds(value);
    const items=new Map(roles.map(role=>[role.id,role.name]));
    const ids=new Set([...selected,...items.keys()]);
    const checks=[...ids].map(id=>
        '<label class="checkline"><input type="checkbox" name="'+name+'" value="'+esc(id)+'"'+(selected.includes(id)?' checked':'')+'> '+
        esc(items.get(id) ?? 'Rol no disponible · '+id)+'</label>'
    );
    return '<fieldset class="rank-choices"><legend>'+label+'</legend><div>'+(checks.join('')||'Sin roles disponibles')+'</div></fieldset>';
}
function collection(kind,label,rows) {
    const field=kind==='field';
    function row(item) {
        return `<div class="form-pair" data-row>${input(kind+'Name',field?'Nombre':'Texto del botón',item.name || item.label,field?256:80)}${input(kind+'Value',field?'Valor':'URL',item.value || item.url,field?1024:2048)}
        ${field?`<label>Disposición<select name="fieldInline"><option value="false">En bloque</option><option value="true" ${item.inline?'selected':''}>En línea</option></select></label>`:input('linkEmoji','Emoji opcional',item.emoji,80)}
        <button type="button" class="quiet" data-remove>Quitar</button></div>`;
    }
    return `<fieldset data-collection data-limit="${field?25:5}"><legend>${label}</legend><div data-rows>${rows.map(row).join('')}</div><template>${row({})}</template><button type="button" class="quiet" data-add>Añadir ${field?'campo':'botón'}</button><input type="hidden" name="${kind}Editor" value="1"></fieldset>`;
}
const upload = target => `<label>Subir imagen<input type="file" data-upload="${target}" accept="image/png,image/jpeg,image/gif,image/webp"></label><small role="status"></small>`;
function editor(source) {
    const model = parseTemplate(source || 'Escribe tu mensaje.');
    const first = model.embeds[0];
    const simpleImage=model.content && model.embeds.length===1 && Object.keys(first).every(k=>k==='image') && !model.buttons.length;
    const card=!model.content && model.embeds.length===1 && first.image && Object.keys(first).every(k=>['image','title','description'].includes(k)) && !model.buttons.length;
    // Plain text cannot store buttons. The visual editor only displays one embed
    // and its single-line inputs would strip line breaks on an unchanged save.
    const singleLine=[first?.title,first?.author?.text,first?.footer?.text,
        ...(first?.fields||[]).flatMap(f=>[f.name,f.value]),...model.buttons.map(b=>b.label)];
    const needsRaw=(!first&&model.buttons.length>0)||model.embeds.length>1||singleLine.some(s=>/[\r\n]/.test(s));
    const format=needsRaw?'raw':(!first||simpleImage)?'simple':card?'card':'embed';
    const selected=key=>format===key?'selected':'';
    return `<section class="editor-block"><h2>Mensaje</h2><label>Formato<select name="format"><option value="simple" ${selected('simple')}>Texto simple</option><option value="embed" ${selected('embed')}>Embed enriquecido</option><option value="card" ${selected('card')}>Tarjeta con imagen</option><option value="raw" ${selected('raw')}>Plantilla completa</option></select></label>
        <div data-edit="simple">${area('plain','Mensaje de texto',model.content,2000)}${input('plainImage','Imagen opcional (URL)',simpleImage?first.image:'',2048)}${upload('plainImage')}</div>
        <div data-edit="embed">${area('outside','Mensaje encima del embed',model.content,2000)}${input('author','Nombre del autor',first?.author?.text,256)}${input('title','Título',first?.title,256)}${area('description','Descripción',first?.description,4096)}
        <div class="form-pair"><label>Color<input type="color" name="color" value="${esc('#'+(first?.color || 'aa93ff').replace(/^#/,''))}"></label>${input('image','Imagen o GIF (URL)',first?.image,2048)}${upload('image')}</div>
        ${input('thumbnail','Miniatura (URL o {user.avatar})',first?.thumbnail,2048)}${input('footer','Pie del embed',first?.footer?.text,2048)}
        ${collection('field','Campos',first?.fields || [])}${collection('link','Botones de enlace',model.buttons)}</div>
        <div data-edit="card">${input('cardTitle','Título de la tarjeta',first?.title,256)}${area('cardText','Mensaje',first?.description)}${input('cardImage','Imagen de la tarjeta (URL)',first?.image,2048)}${upload('cardImage')}</div><div data-edit="raw">${area('raw','Código de la plantilla',source,12000)}</div></section>`;
}
function valueFromForm(form,original) {
    const get=k=>(form.get(k)||'').trim(), format=get('format');
    if (format==='raw') return get('raw');
    if (format==='simple') {
        if (!get('plain')) throw new UserError('Escribe el texto del mensaje.');
        return get('plainImage') ? serializeTemplate({content:get('plain'),embeds:[{image:get('plainImage')}],buttons:[]}) : get('plain');
    }
    if (format==='card') {
        if (!get('cardImage')) throw new UserError('Elige una imagen para la tarjeta.');
        return serializeTemplate({content:'',buttons:[],embeds:[{title:get('cardTitle'),description:get('cardText'),image:get('cardImage')}]});
    }
    if (format!=='embed') throw new UserError('Selecciona un formato válido.');
    const model=original ? parseTemplate(original) : {content:'',embeds:[],buttons:[]};
    if (!model.embeds.length) { model.content=''; model.embeds.push({}); }
    if (form.has('outside')) model.content=get('outside');
    Object.assign(model.embeds[0],{title:get('title'),description:get('description'),color:get('color'),image:get('image'),thumbnail:get('thumbnail')});
    if (form.has('author')) model.embeds[0].author={...model.embeds[0].author,text:get('author')};
    if (form.has('fieldEditor')) model.embeds[0].fields=form.getAll('fieldName').map((name,i)=>({name,value:form.getAll('fieldValue')[i],inline:form.getAll('fieldInline')[i]==='true'}));
    if (form.has('linkEditor')) model.buttons=form.getAll('linkName').map((label,i)=>({label,url:form.getAll('linkValue')[i],emoji:form.getAll('linkEmoji')[i]}));
    if (form.has('footer')) model.embeds[0].footer = {...model.embeds[0].footer,text:get('footer')};
    return serializeTemplate(model);
}
function translationAndSupport(enabled,provider) {
    const name=provider==='openai'?'OpenAI':provider==='gemini'?'Google Gemini':null;
    const status=name?'El proveedor de IA configurado es '+name+'.':'No hay un proveedor de IA disponible.';
    if(!enabled) return '<p>'+status+' La IA está desactivada en este servidor. <code>/translate</code> está deshabilitado y <code>/support</code> muestra enlaces de ayuda.</p>';
    const support='<code>/support</code> intenta responder primero con el catálogo local de comandos.';
    if(!name) return '<p>'+status+' <code>/translate</code> está deshabilitado. '+support+'</p>';
    return '<p><code>/translate</code> envía el texto a '+name+' para traducirlo. '+support+' Si el catálogo no basta, Timmy puede enviar la pregunta y el catálogo a '+name+'.</p><p>Evita compartir secretos o datos personales. <a href="/privacy">Consulta la política de privacidad</a>.</p>';
}
function settingsView({guild,cfg,section,session,url,rewards,draft,music,musicOwner=false,security,communityExpansion,lavalinkStatus,aiProvider}) {
    const base='/servers/'+guild.id+'/panel';
    const go=k=>base+'?seccion='+k;
    const form=(content,revision,preview=false)=>`<form class="module-form" data-user="${esc(session.user.id)}" method="post" action="${base}" ${preview?'data-composer':''}>${hidden('csrf',session.csrf)}${hidden('section',section)}${hidden('revision',revision)}<div class="save-row">${preview?'<button class="quiet" type="button" data-jump>Vista previa</button>':''}<button class="button" type="submit">Guardar cambios</button><span role="status" data-save-status></span></div>${content}</form>`;
    const channels=[...(guild.channels?.cache?.values() || [])].filter(c=>c.type===ChannelType.GuildText).map(c=>({id:c.id,name:'#'+c.name}));
    const roles=[...(guild.roles?.cache?.values() || [])].filter(r=>r.id!==guild.id && !r.managed && r.editable);
    const selectCh=(value,empty='Elige un canal')=>choices('channel','Canal de anuncios',channels,value,empty);
    const selectRole=value=>choices('role','Rol de recompensa',roles,value,'Sin rol adicional');
    const toggle=value=>`<label class="checkline"><input name="enabled" type="checkbox" ${value?'checked':''}> Módulo activo</label>`;
    const preview=`<aside class="panel-preview"><h3>Vista previa</h3><div class="preview-author"><span class="tm-icon">T</span><strong>Timmy Max</strong></div><p data-preview-outside></p><div class="preview-body"><span data-preview-avatar hidden aria-label="Avatar de ejemplo">A</span><img data-preview-thumb alt="Miniatura" hidden referrerpolicy="no-referrer"><small data-preview-author></small><strong data-preview-title></strong><p data-preview-text></p><div data-preview-extras></div><img data-preview-image alt="Imagen del embed" hidden referrerpolicy="no-referrer"><small data-preview-footer></small></div><small>Ejemplo con Alex</small>${section==='birthday'?'':`<details><summary>Probar en Discord</summary>${choices('testChannel','Canal de prueba',channels,null,'Selecciona un canal')}<button class="quiet" type="button" data-test>Enviar prueba</button><p role="status" data-test-status></p></details>`}</aside>`;
    let body;
    if(section==='integrations')body='<section class="editor-block"><h2>Roblox Integration</h2><p>Consulta perfiles públicos con /roblox ID. Vinculación voluntaria mediante OAuth oficial, sin roles automáticos.</p><a href="/roblox">Administrar mi cuenta Roblox</a><h2>Traductor y soporte IA</h2>'+translationAndSupport(cfg.ai,aiProvider)+'<a href="/support">Soporte humano oficial</a></section>';
    else if(section==='voiceMaster'||section==='social'){
        const owner=session.user.id===guild.ownerId,p=require('./voice-master').config(cfg);
        const h=(content)=>'<form method="post" action="'+base+'" class="editor-block">'+hidden('csrf',session.csrf)+hidden('section',section)+content+'<button class="button">Guardar</button></form>';
        if(section==='voiceMaster'){
            const voices=[...(guild.channels?.cache?.values()||[])].filter(c=>c.type===ChannelType.GuildVoice),parents=[...(guild.channels?.cache?.values()||[])].filter(c=>c.type===ChannelType.GuildCategory);
            body='<section class="editor-block"><h2>Join to Create</h2><p>Salas temporales; el propietario puede usar /vc name, limit, lock, unlock, hide, show y transfer. Los canales vacíos registrados se eliminan. No modifica la radio oficial.</p><p>Salas registradas: '+Object.keys(cfg.temporaryVoice||{}).length+'</p></section>'+(owner?h(hidden('revision',p.revision)+toggle(p.enabled)+choices('lobby','Canal de entrada',voices,p.lobby,'Selecciona')+choices('category','Categoría pública',parents,p.category,'Selecciona')):'');
        }else body='<section class="editor-block"><h2>Social Center</h2><p><code>/hug</code>, <code>/kiss</code> y <code>/slap</code> muestran GIFs de anime. Usa <code>/socialprivacy</code> para elegir si quieres recibir estas interacciones en el servidor.</p><p>Matrimonio, adopción y otros juegos del servidor están '+(cfg.socialEnabled?'activados':'desactivados')+'. Las solicitudes de <code>/marry</code> y <code>/adopt</code> se aceptan en privado. <code>/familia</code> muestra los vínculos del servidor.</p><p><a href="/guia#voicesocial">Usa Timmy en tus mensajes directos con la instalación personal</a></p></section>'+(owner?h(toggle(cfg.socialEnabled)):'');
    }else if(['responders','volunteer','starboard','boosterCenter'].includes(section)){
        const owner=session.user.id===guild.ownerId,h=(action,content,label)=>'<form method="post" action="'+base+'" class="editor-block">'+hidden('csrf',session.csrf)+hidden('section',section)+hidden('action',action)+content+'<button class="button">'+label+'</button></form>';
        if(section==='responders')body='<section class="editor-block"><h2>Respuestas automáticas existentes</h2><p>Coincidencia de palabras/frases; reutiliza las reglas de &gt;recuerda.</p>'+cfg.chatRules.map(r=>'<p>'+esc(r.trigger)+' → '+esc(r.response||'')+' '+esc(r.reaction||'')+'</p>'+(owner?h('remove',hidden('trigger',r.trigger),'Quitar regla'):'')).join('')+'</section>'+(owner?h('save',input('trigger','Frase','',80)+area('response','Respuesta','',1500),'Guardar respuesta'):'');
        else if(section==='volunteer')body='<section class="editor-block"><h2>Paneles voluntarios</h2><p>Un rol por panel, mediante botones, menú o reacciones. Los roles privilegiados se rechazan.</p>'+Object.entries(cfg.voluntaryPanels||{}).map(([id,p])=>'<p>'+esc(p.role)+' · '+esc(p.kind)+'</p>'+(owner?h('retire',hidden('id',id),'Desactivar panel'):'')).join('')+'</section>'+(owner?h('publish',selectCh(null)+selectRole(null)+choices('kind','Tipo',[{id:'button',name:'Botones'},{id:'menu',name:'Menú'},{id:'reaction',name:'Reacciones'}],null,'Selecciona')+'<label><input type="checkbox" name="confirm" value="yes" required> Publicar panel</label>','Publicar'):'');
        else if(section==='starboard'){const s=require('./community-expansion').starConfig(cfg);body='<section class="editor-block"><h2>Mensajes destacados</h2><p>Publica solo enlaces a mensajes en un canal público designado. No copia texto ni archivos; cuenta estrellas de usuarios distintos.</p></section>'+(owner?h('save',hidden('revision',s.revision)+toggle(s.enabled)+choices('source','Canal de origen',channels,s.source,'Selecciona')+choices('destination','Canal de destacados',channels,s.destination,'Selecciona')+input('threshold','Estrellas (3–20)',s.threshold,2),'Guardar'):'');}
        else body='<section class="editor-block"><h2>Booster Center</h2><p>Boosts activos: '+esc(guild.premiumSubscriptionCount??'—')+' · Roles personales registrados: '+Object.keys(cfg.personalRoles||{}).length+'</p><p>'+esc(cfg.boosts?.perks||'Sin beneficios descritos')+'</p><p>Los boosters crean o editan su rol con <code>/rc</code>. El sistema existente retira recompensas al finalizar el boost.</p><a href="'+go('boosts')+'">Configurar mensajes, rol y beneficios</a></section>';
    }else if(['securityPlus','cases','delegation'].includes(section)){
        const p=require('./security-expansion').settings(cfg),owner=session.user.id===guild.ownerId;
        const h=(action,content,label)=>'<form method="post" action="'+base+'" class="editor-block">'+hidden('csrf',session.csrf)+hidden('section',section)+hidden('action',action)+content+'<button type="submit" class="button">'+label+'</button></form>';
        if(section==='securityPlus')body='<section class="editor-block"><h2>Verificación y Anti-Nuke</h2><p>El desafío aritmético refuerza el panel de tickets existente; no es un captcha externo ni aprueba automáticamente. Anti-Nuke avisa de cambios masivos; no castiga.</p></section>'+(owner?h('save',hidden('revision',p.revision)+'<label><input type="checkbox" name="captcha" '+(p.captcha?'checked':'')+'> Desafío de verificación</label>'+input('age','Edad reciente (días)',p.age,2)+'<label><input type="checkbox" name="nuke" '+(p.nuke?'checked':'')+'> Alertas Anti-Nuke</label>'+input('threshold','Acciones en 60 segundos',p.threshold,2),'Guardar'):'')+'<p>Bloqueo múltiple: <code>&gt;lockdownall lock CONFIRMAR all</code> (hasta 30 canales). Usa unlock para restaurar. Los permisos explícitos de roles pueden prevalecer.</p>';
        else if(section==='cases')body='<section class="editor-block"><h2>Últimos casos de Timmy</h2><p>Desde la instalación; hasta 200 registros. Los warns antiguos siguen en el sistema original. Una decisión de apelación no revierte una sanción.</p>'+(security?.cases(guild.id)||[]).slice().reverse().slice(0,50).map(c=>'<article><h3>'+esc(c.id)+' · '+esc(c.kind)+'</h3><p>'+esc(c.actor)+' → '+esc(c.target)+' · '+esc(c.reason)+'</p><p>'+esc(c.evidence||'Sin evidencia enlazada')+'</p>'+h('evidence',hidden('id',c.id)+input('value','Enlace de mensaje del servidor',c.evidence,200),'Guardar evidencia')+(c.appeal?'<p>'+esc(c.appeal.text)+' · '+esc(c.appeal.status)+'</p>'+(c.appeal.status==='pending'?h('accept',hidden('id',c.id),'Aceptar apelación')+h('reject',hidden('id',c.id),'Rechazar apelación'):''):'')+'</article>').join('')+'</section>';
        else body='<section class="editor-block"><h2>Permisos de comandos</h2><p>No concede permisos nativos de Discord. Respeta jerarquía Staff.</p>'+Object.entries(cfg.delegatedRoles||{}).map(([id,grants])=>'<p>'+esc(id)+' · '+esc(grants.join(', '))+'</p>').join('')+'</section>'+(owner?h('save',selectRole(null)+input('scopes','Permisos internos separados por coma','',250)+'<p>manage_messages, moderate_members, manage_nicknames, kick_members, manage_channels, manage_roles</p><label><input type="checkbox" name="remove"> Retirar delegación</label>','Guardar delegación'):'');
    }else if(section==='public-page'){
        const p=publicCenter.config(cfg);
        body=session.user.id!==guild.ownerId?'<section class="editor-block">Solo el dueño puede publicar esta página.</section>':form('<section class="editor-block"><h2>Comunidad pública</h2><p>Publicación opcional: cualquiera podrá ver el título, descripción, cantidad de miembros y enlace que elijas. No publica canales, roles ni datos privados.</p>'+toggle(p.enabled)+input('title','Título público',p.title,100)+area('description','Descripción pública',p.description,2000)+input('invite','Invitación Discord (opcional)',p.invite,100)+choices('language','Idioma de la página',[{id:'es',name:'Español'},{id:'en',name:'English'},{id:'pt',name:'Português'}],p.language,'Selecciona')+'<a href="/community/'+guild.id+'">Ver página pública</a></section>',p.revision);
    }else if(section==='music'){
        const s=music?.snapshot(guild);
        const control=(action,label,value)=>'<form class="music-control" method="post" action="'+base+'">'+hidden('csrf',session.csrf)+hidden('section','music')+hidden('action',action)+(value||'')+'<button type="submit" class="button">'+label+'</button></form>';
        if(!s)body='<section class="editor-block">Reproductor no disponible.</section>';
        else body='<section class="editor-block music-center"><h2>Reproductor</h2><p>Estado: '+esc(s.player)+' · Voz: '+esc(s.voice)+' · Volumen: '+s.volume+'%</p><h3>'+esc(s.current||'Sin pista activa')+'</h3><p>Para controlar música, inicia una sesión en Discord y entra al mismo canal de voz. Se aplican los permisos DJ.</p><a class="quiet" href="'+go('music')+'">Actualizar estado ↻</a>'+
        (s.active?'<div class="music-actions">'+[['pause','Pausar'],['resume','Reanudar'],['skip','Siguiente'],['shuffle','Mezclar'],['stop','Detener']].map(([a,l])=>control(a,l)).join('')+'</div>'+control('volume','Cambiar volumen','<label>Volumen 0–100<input type="number" name="value" min="0" max="100" value="'+s.volume+'" required></label>')+control('loop','Repetición',choices('value','Modo',[{id:'off',name:'Desactivada'},{id:'song',name:'Pista'},{id:'queue',name:'Cola'}],null,'Elige modo')):'')+'</section>'+
        '<section class="editor-block"><h2>Diagnóstico</h2><p>Control de Spotify en tu dispositivo: '+(s.spotify?'configurado':'pendiente')+' · Catálogo para &gt;play: '+esc(s.catalog||'No disponible')+' · Motor de voz: '+esc(s.backend||'sin sesión')+'</p><p>Lavalink: '+esc(lavalinkStatus||'Sin comprobar')+'</p><p>Último intento de audio (esta instancia): '+esc(s.last?s.last.title+' · '+({started:'inicio confirmado por motor',starting:'iniciando',failed:'error de audio'}[s.last.status]||'desconocido')+(s.last.status==='failed'&&s.last.started?' tras iniciar':''):'sin registro')+'</p><p>Último error: '+esc(s.diag.last||'ninguno')+' · Errores agrupados: '+s.diag.suppressed+'</p><p>Pega el enlace de la canción en el chat de voz. La disponibilidad depende del catálogo activo y la fuente de audio. El inicio confirmado por el motor no garantiza que alguien haya escuchado la pista.</p></section>'+
        '<section class="editor-block"><h2>Cola ('+s.total+')</h2>'+(s.queue.length?'<ol>'+s.queue.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ol>':'<p>Vacía.</p>')+'</section>'+
        (music?.legacyLocal ? libraryView({base,session,cfg,s,music,musicOwner,control,esc}) : '');
    } else if (section==='custom') {
        const actions=cfg.customActions||{}, names=[...new Set([...Object.keys(cfg.custom),...Object.keys(actions)])].sort();
        const key=url.searchParams.get('comando')||'', selected=actions[key];
        const item=draft||{name:key,type:selected?.type||'text',text:cfg.custom[key]||'',minutes:selected?.minutes||10};
        const links=names.map(n=>'<a class="pill" href="'+go(section)+'&amp;comando='+encodeURIComponent(n)+'">'+esc(cfg.prefix+n)+'</a>').join(' ');
        body='<section class="editor-block"><h2>Creador de comandos</h2><p>Respuestas y acciones de timeout. Los comandos de moderación siempre comprueban los permisos del usuario que los ejecuta.</p><div class="chips">'+links+' <a href="'+go(section)+'">Nuevo comando</a></div></section>'+
            form('<section class="editor-block"><h2>'+(draft?'Revisa el borrador de IA':'Editor manual')+'</h2>'+(!draft&&names.includes(key)?hidden('original',key)+'<p>Al cambiar el nombre y guardar, se renombra el comando seleccionado.</p>':'')+input('name','Nombre sin prefijo',item.name,24)+choices('type','Tipo',[{id:'text',name:'Respuesta de texto'},{id:'timeout',name:'Timeout de moderación'}],item.type,'Elige tipo')+area('copy','Respuesta (solo tipo texto)',item.text,1800)+input('minutes','Minutos (solo timeout)',item.minutes||10,4)+'<p>Para timeout: escribe el comando, menciona al usuario e indica el motivo. No se ejecutan scripts.</p><div class="custom-preview"><h3>Vista previa y prueba segura</h3><p>Comprueba el borrador sin publicar ni ejecutar sanciones.</p><button type="button" class="quiet" data-custom-test>Probar comando</button><pre data-custom-result role="status"></pre></div><label><input type="checkbox" name="remove"> Eliminar el comando seleccionado al guardar</label></section>',versions([cfg.custom,actions]))+
            '<form method="post" action="'+base+'" class="editor-block">'+hidden('csrf',session.csrf)+hidden('section','custom')+hidden('intent','custom-draft')+'<h2>Crear con IA</h2>'+area('prompt','Describe tu comando', '',1000)+'<button class="button" type="submit">Generar borrador</button><p>La IA no guarda ni ejecuta comandos. Revisa y guarda el resultado manualmente.</p></form>';
    } else if(section==='design') {
        const p=design(cfg);
        body=form('<section class="editor-block"><h2>Identidad del panel</h2><p>Personalización compartida de este servidor, independiente de tu preferencia del navegador.</p>'+choices('accent','Color',presets.map(x=>({id:x,name:x})),p.accent,'Elige color')+choices('theme','Tema',[{id:'auto',name:'Preferencia del navegador'},{id:'dark',name:'Oscuro'},{id:'light',name:'Claro'}],p.theme,'Elige tema')+input('banner','Banner (URL de imagen CDN de Discord)',p.banner,1000)+'<label><input type="checkbox" name="compact" '+(p.compact?'checked':'')+'> Diseño compacto</label></section>',p.revision);
    } else if(section==='staff') {
        const p=policyOf(cfg);
        const all=[...(guild.roles?.cache?.values()||[])].filter(r=>r.id!==guild.id&&!r.managed);
        if(session.user.id!==guild.ownerId) body='<section class="editor-block"><h2>Jerarquía protegida</h2><p>Solo el dueño puede cambiar los roles de Staff, Mod, Admin, la whitelist y las sanciones.</p><p>Modo actual: '+esc(p.mode)+'</p></section>';
        else {
            if(p.channel&&!channels.some(c=>c.id===p.channel)) channels.push({id:p.channel,name:'Canal no disponible · '+p.channel});
            const stopLabel=p.mode==='off'?'Apagado':'Apagar y conservar los ajustes guardados';
            body=form('<section class="editor-block"><h2>Jerarquía de moderación</h2>'+
                choices('mode','Protección',[{id:'off',name:stopLabel},{id:'audit',name:'Solo avisos'},{id:'enforce',name:'Avisos + timeout y retirar rango'}],p.mode,'Selecciona modo')+
                (p.mode==='off'?'':'<p>Al apagar la protección se mantienen los ajustes anteriores. Para modificarlos, guarda los cambios después de apagarla.</p>')+
                '<p>Selecciona hasta 10 roles por nivel. Staff permite aplicar timeout y gestionar mensajes. Mod añade expulsiones y gestión de roles sin privilegios. Admin requiere el permiso Administrador de Discord.</p>'+
                hidden('rankEditor','multiple')+rankChoices('staff','Roles Staff',all,p.staff)+rankChoices('mod','Roles Mod',all,p.mod)+rankChoices('admin','Roles Admin',all,p.admin)+
                choices('channel','Canal de avisos',channels,p.channel,'Sin seleccionar')+input('minutes','Duración del timeout en minutos',p.minutes,4)+
                area('whitelist','Whitelist (IDs de usuarios, separados por espacios o comas)',p.whitelist.join('\n'),1100)+
                '<p>La whitelist evita las sanciones automáticas. No concede permisos ni oculta el historial de Discord. Prueba primero el modo Solo avisos.</p></section>',p.revision);
        }
    } else if (section==='snipe') {
        const available=[...(guild.roles?.cache?.values() || [])].filter(r=>r.id!==guild.id && !r.managed);
        body=form(`<section class="editor-block"><h2>Mensajes eliminados y editados</h2><p>El staff puede consultar el último texto del canal durante cinco minutos. Puedes dar acceso a un rol adicional.</p>${toggle(cfg.snipe)}${choices('role','Rol con acceso a Snipe',available,cfg.snipeRole,'Solo staff con permisos')}</section>`,versions([cfg.snipe,cfg.snipeRole]));
    } else if (section==='xp') {
        const query=(url.searchParams.get('usuario') || '').trim();
        if (query && !/^\d{17,20}$/.test(query)) throw new UserError('Busca por el ID de Discord del miembro.');
        const page=integer(url.searchParams.get('p') || '0',0,1000000), board=rewards.leaderboard(guild.id,page,query);
        const table=board.rows.map((r,j)=>`<tr><td>${query?'—':page*25+j+1}</td><td>${esc(guild.members.cache?.get(r.user)?.displayName || 'Miembro')}<small>${esc(r.user)}</small></td><td>${levelOf(r.total)}</td><td>${r.total}</td><td><button type="button" class="quiet" data-xp-user="${r.user}" data-xp-total="${r.total}">Editar</button></td></tr>`).join('');
        body=`<section class="editor-block"><h2>Clasificación del servidor</h2><form class="find-member" method="get">${hidden('seccion','xp')}<label>ID de Discord<input name="usuario" value="${esc(query)}" placeholder="Buscar miembro"></label><button class="quiet">Buscar</button></form>
            <div class="xp-scroll"><table><thead><tr><th>Puesto</th><th>Miembro</th><th>Nivel</th><th>XP total</th><th></th></tr></thead><tbody>${table}</tbody></table></div>${table?'':'<p>Todavía no hay XP para esta consulta.</p>'}
            <nav class="page-nav">${page?`<a href="${go('xp')}&amp;p=${page-1}">Anterior</a>`:''}${board.more?`<a href="${go('xp')}&amp;p=${page+1}">Siguiente</a>`:''}</nav></section>`+
            form(`<section class="editor-block"><h2>Ajustar experiencia</h2><p>Cada ${XP_PER_LEVEL} XP equivalen a un nivel. El total que guardes actualizará los roles de nivel del miembro.</p><div class="form-pair">${input('user','ID del miembro',query,20)}<label>Nuevo total de XP<input type="number" name="total" min="0" max="2147483647" required></label></div>${hidden('expected','')}</section>`,'');
    } else if (section==='knowledge') {
        const key=url.searchParams.get('ficha') || '', pages=cfg.knowledgePages;
        const list=Object.keys(pages).map(k=>`<a class="pill" href="${go(section)}&amp;ficha=${encodeURIComponent(k)}">${esc(k)}</a>`).join(' ');
        body=form(`<section class="editor-block"><h2>Fichas de tu comunidad</h2><p>Para explicar cómo se reclaman los beneficios, guarda una ficha llamada <code>reclamar-boost</code>.</p><div class="chips">${list}</div>${input('name','Nombre de la ficha',key,32)}${area('copy','Lo que Timmy debe explicar',Object.hasOwn(pages,key)?pages[key]:'')}</section>`,cfg.knowledgeRevision);
    } else if (section==='birthday') {
        const s=cfg.birthday;
        body=form(`<section class="editor-block"><h2>Celebración automática</h2>${toggle(s.enabled)}<p>Los miembros registran su día y mes con <code>&gt;cumple 21/11</code>. El rol dura 24 horas.</p><div class="form-pair">${selectCh(s.channelId,'Solo entregar el rol')}${choices('role','Rol de cumpleaños',[...roles, {id:'create',name:'Crear rol Cumpleaños 🎂'}],s.roleId,'Solo enviar el mensaje')}</div><div class="form-pair">${input('timezone','Zona horaria',s.timezone)}<label>Hora local<input type="time" name="hour" value="${esc(s.hour)}" required></label></div></section><section class="editor-block"><h2>Mensaje de celebración</h2>${area('birthdayText','Texto para el canal',s.text,1800)}<small>Usa {user} para mencionar al cumpleañero.</small></section>${preview}`,s.revision,true);
    } else {
        const isGreeting=section==='welcome'||section==='goodbye', entries=isGreeting?greetings(cfg,section):[];
        const requested=url.searchParams.get('canal'), current=entries.find(e=>e.channelId===requested)||(!requested?entries[0]:null);
        const s=isGreeting?{}:cfg[section], source=isGreeting?current?.text:s.template || DEFAULT_MESSAGES[section];
        const links=entries.map(e=>`<a class="pill" href="${go(section)}&amp;canal=${e.channelId}">#${esc(guild.channels.cache.get(e.channelId)?.name || e.channelId)}</a>`).join(' ');
        const dest=isGreeting ? `<div class="chips">${links} <a href="${go(section)}&amp;canal=nuevo">Nuevo mensaje</a></div>${hidden('original',current?.channelId || '')}${selectCh(current?.channelId)}<label class="checkline"><input name="ignoreBots" type="checkbox" ${current?.ignoreBots?'checked':''}> Ignorar cuentas de bots</label>` :
            toggle(s.enabled)+selectCh(s.channelId,section==='levels'?'Canal donde se ganó la XP':'Elige un canal')+
            (section==='boosts'?selectRole(s.roleId)+area('perks','Beneficios que recibe el booster',s.perks,1000):'');
        const tokens=section==='levels'?'{user.mention} · {level.new_rank} · {level.user_xp}':section==='boosts'?'{user.mention} · {boost.perks}':'{user.mention} · {guild.name}';
        body=form(`<section class="editor-block"><h2>Destino del mensaje</h2>${dest}</section>${editor(source || '')}<p class="token-guide">Variables <code>${tokens}</code></p>${preview}`,isGreeting?versions(entries):s.revision,true);
    }
    const appearance=design(cfg);
    const banner=appearance.banner?'<img class="dashboard-banner" src="'+esc(appearance.banner)+'" alt="" referrerpolicy="no-referrer">':'';
    return `<div class="control-layout" data-panel-accent="${esc(appearance.accent)}" data-panel-theme="${esc(appearance.theme)}" data-compact="${appearance.compact}"><aside class="control-nav"><a class="back" href="/servers/${guild.id}">← Comandos</a><h2>${esc(guild.name)}</h2><button class="quiet control-menu-toggle" type="button" aria-expanded="false" aria-controls="control-menu">☰ Menú de módulos</button><nav id="control-menu" aria-label="Ajustes del servidor"><label class="tm-module-search" hidden><span>Buscar módulo</span><input type="search" placeholder="Nombre del módulo…" data-module-search autocomplete="off"></label><p class="tm-module-empty" role="status" hidden>No hay módulos con esa búsqueda.</p>${groupItems(Object.entries(tabs),groups).map(([label,items])=>`<div class="tm-nav-group"><h3>${esc(label)}</h3>${items.map(([k,v])=>`<a href="${go(k)}" ${k===section?'aria-current="page"':''}>${esc(v)}</a>`).join('')}</div>`).join('')}</nav></aside><section class="control-main">${banner}<div class="tm-panel-heading"><span class="eyebrow">PANEL PRIVADO / CONFIGURACIÓN</span><h1>${esc(tabs[section])}</h1><p>Los cambios se aplican únicamente a ${esc(guild.name)}.</p></div>${url.searchParams.get('guardado')==='1'?'<p class="saved" role="status">Cambios guardados en este servidor.</p>':''}${body}</section></div>`;
}
async function saveSettings({form,guild,member,store,community,birthdays,rewards,definitions=[]}) {
    const section=form.get('section'), get=k=>(form.get(k)||'').trim();
    if (!Object.hasOwn(tabs,section)) throw new UserError('Sección desconocida.');
    const ctx={guild,member,user:member.user || {id:member.id}};
    return captures.run(guild.id+':'+section, async()=>{
        const cfg=store.guild(guild.id), channelId=get('channel')||null, roleId=get('role')||null;
        const revision=get('revision');
        if(section==='design') {const old=design(cfg);if(String(old.revision)!==revision)throw new UserError('El diseño cambió. Recarga.');return store.patchGuild(guild.id,{dashboardDesign:{...validateDesign({accent:get('accent'),theme:get('theme'),banner:get('banner'),compact:form.has('compact')}),revision:old.revision+1}});}
        if(section==='custom') {
            if(revision!==versions([cfg.custom,cfg.customActions||{}])) throw new UserError('Los comandos cambiaron. Recarga la página.');
            const original=get('original');
            if(form.has('remove')) return removeCustom(store,guild.id,original||get('name'));
            const item=validateCustom(get('name'),get('type'),get('copy'),get('minutes'),definitions);
            return saveCustom(store,guild.id,item,original);
        }
        if(section==='staff') {
            if(member.id!==guild.ownerId) throw new UserError('Solo el dueño puede cambiar la jerarquía desde el panel web.');
            const mode=get('mode'), stopOnly=mode==='off'&&policyOf(cfg).mode!=='off';
            // Old tabs only submit a single role per rank and could silently erase the rest.
            if(!stopOnly&&get('rankEditor')!=='multiple') throw new UserError('El editor de roles cambió. Recarga el panel.');
            const next=stopOnly?{mode}:{
                staff:form.getAll('staff'),mod:form.getAll('mod'),admin:form.getAll('admin'),
                channel:channelId,mode,minutes:get('minutes'),whitelist:get('whitelist').split(/[\s,]+/).filter(Boolean)
            };
            return savePolicy({store,guild,member,expected:revision,next});
        }
        if (section==='snipe') {
            const role=roleId && guild.roles.cache.get(roleId);
            if (roleId && (!role || role.managed || role.id===guild.id)) throw new UserError('Elige un rol de este servidor.');
            if (roleId && (form.has('enabled') || roleId !== cfg.snipeRole)) guardSelfAssignable(roleId,cfg);
            if (revision!==versions([cfg.snipe,cfg.snipeRole])) throw new UserError('Snipe cambió. Recarga la página.');
            return community.save(ctx,'snipe',{enabled:form.has('enabled'),roleId},Number(cfg.snipe));
        }
        if (section==='xp') return rewards.setXp(guild,idOf(get('user')),integer(get('total'),0,2147483647),get('expected') ? integer(get('expected'),0,2147483647):null);
        if (section==='knowledge') {
            if (revision!==String(cfg.knowledgeRevision)) throw new UserError('Las fichas cambiaron. Recarga la página.');
            return updateKnowledge(store,guild.id,'add',get('name'),get('copy'));
        }
        if (section==='birthday') return birthdays.save(ctx,{enabled:form.has('enabled'),channelId,roleId,timezone:get('timezone'),hour:get('hour'),text:get('birthdayText')},Number(revision));
        if (section==='welcome'||section==='goodbye') {
            const entries=greetings(cfg,section), original=get('original');
            if (!channelId) throw new UserError('Selecciona un canal para el mensaje.');
            const ch=await guild.channels.fetch(idOf(channelId)), me=await guild.members.fetchMe();
            if (ch?.type!==ChannelType.GuildText || !ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks]) || !ch.permissionsFor(member)?.has(P.ViewChannel)) throw new UserError('Revisa los permisos del canal elegido.');
            if (versions(greetings(cfg,section))!==revision) throw new UserError('Los mensajes cambiaron. Recarga la página.');
            if (channelId!==original && entries.some(e=>e.channelId===channelId)) throw new UserError('Ya hay un mensaje en ese canal. Selecciónalo para editarlo.');
            const text=valueFromForm(form,entries.find(e=>e.channelId===original)?.text);
            validateTemplate(text,member);
            const list=entries.filter(e=>e.channelId!==original).concat({channelId,text,ignoreBots:form.has('ignoreBots')});
            if (list.length>5) throw new UserError('Puedes tener hasta cinco canales por tipo de mensaje.');
            return store.patchGuild(guild.id,{[section+'Messages']:list,[section]:list[0]});
        }
        const s=cfg[section], template=valueFromForm(form,s.template || DEFAULT_MESSAGES[section]);
        const next={...s,template,channelId,enabled:form.has('enabled')};
        if (section==='boosts') {
            next.perks=get('perks'); next.roleId=roleId;
            if (next.perks.length>1000) throw new UserError('Los beneficios admiten hasta 1000 caracteres.');
        }
        return community.save(ctx,section,next,Number(revision));
    });
}
async function testMessage({form,guild,member,cfg}) {
    const kind=form.get('section');
    if (!['welcome','goodbye','levels','boosts'].includes(kind)) throw new UserError('Elige un módulo de mensajes.');
    const channel=await guild.channels.fetch(idOf(form.get('testChannel')));
    const me=await guild.members.fetchMe();
    if (channel?.type!==ChannelType.GuildText || !channel.permissionsFor(member)?.has([P.ViewChannel,P.SendMessages]) || !channel.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks])) throw new UserError('Revisa los permisos del canal de prueba.');
    const source=['welcome','goodbye'].includes(kind)?greetings(cfg,kind).find(e=>e.channelId===form.get('original'))?.text:cfg[kind].template || DEFAULT_MESSAGES[kind];
    const values={level:5,xp:500,'boost.perks':form.get('perks') || ''};
    const payload=renderTemplate(validateTemplate(valueFromForm(form,source),member,{values}),member,{values});
    await channel.send({...payload,allowedMentions:{parse:[]}});
}
module.exports={testMessage,tabs,settingsView,saveSettings,esc};
