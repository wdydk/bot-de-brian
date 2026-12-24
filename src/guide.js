'use strict';

const { MILESTONES, roleName } = require('./rewards');
const {featureGroups,groupItems,icon}=require('./web-design');
const escape = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const modules = [
    ['sorteos', 'Sorteos y eventos', 'Prepara un sorteo, abre las entradas y anuncia el resultado.'],
    ['musica', 'Música', 'Pon una canción o una playlist desde un canal de voz.'],
    ['cumpleanos', 'Cumpleaños', 'Elige el mensaje, la hora y el rol de celebración.'],
    ['niveles', 'Niveles', 'Gana XP al conversar y consigue roles por tus hitos.'],
    ['boosts', 'Boosts', 'Da las gracias y muestra los beneficios de impulsar el servidor.'],
    ['verificacion', 'Verificación', 'Revisa solicitudes en tickets privados y entrega el rol de acceso.'],
    ['proteccion', 'Protección', 'Detecta oleadas, consulta registros y controla cuándo bloquear un canal.'],
    ['bienvenidas', 'Bienvenidas y tickets', 'Recibe a los nuevos miembros y dales un lugar para pedir ayuda.'],
    ['ask', 'Ask', 'Pregunta por tu nivel, tus permisos o las reglas de tu comunidad.'],
    ['staff','Jerarquía de Staff','Configura rangos y whitelist.'],
    ['embeds','Diseños de embeds','Personaliza mensajes automáticos y anuncios.'],
    ['custom','Comandos personalizados','Crea respuestas o timeouts con permisos.'],
    ['securityplus','Security Center+','Casos, verificación y seguridad.'],
    ['communityplus','Roles y Starboard','Respuestas automáticas, roles voluntarios y mensajes destacados.'],
    ['voicesocial','Salas de voz e interacciones','Crea una sala temporal, juega con Timmy y consulta tu familia virtual.'],
    ['integraciones','Roblox, traducción y soporte','Consulta perfiles y usa las herramientas de IA.'],
    ['errores','Preguntas frecuentes','Resuelve problemas comunes.']
];
function sample(code) {
    const text = escape(code);
    return '<div class="guide-code"><code>' + text + '</code><button type="button" class="copy" data-copy="' + text + '">Copiar</button></div>';
}
function sampleTabs() {
    const examples = [
        ['Tickets', 'Nuevo ticket de soporte', 'Un miembro abre una solicitud en un canal privado para el equipo de soporte.', 'Soporte privado', 'bienvenidas'],
        ['Eventos', 'Torneo de la comunidad', 'El evento aparece en Discord. Los miembros pueden marcar Interesado para recibir un aviso cuando empiece.', 'Agenda del servidor', 'agenda'],
        ['Música', 'Tu música, en Discord', 'Reproduce pistas disponibles y consulta lo que sigue en la cola de voz.', 'Cola de reproducción', 'musica'],
        ['Niveles', '¡Subiste de nivel!', 'Los miembros ganan XP al conversar y reciben recompensas al llegar a ciertos niveles.', 'Nivel 5 · 510 XP', 'niveles'],
        ['Voz', 'Tu propia sala de voz', 'Los miembros pueden crear una sala temporal y elegir su nombre y límite.', 'Canal temporal', 'voicesocial']
    ];
    return `<div class="event-demo home-demo">
        <div class="demo-head"><span>Timmy en acción</span><small>Vista previa</small></div>
        <div role="tablist" aria-label="Flujos de ejemplo" class="demo-tabs">
            ${examples.map(([label], n) => `<button type="button" id="tab-${n}" role="tab" aria-controls="example-${n}" aria-selected="${n === 0}" tabindex="${n === 0 ? '0' : '-1'}">${label}</button>`).join('')}
        </div>
        <div class="demo-message">
            <div class="demo-author"><span class="mark tm-brand-avatar"><img src="/bot-avatar" data-bot-avatar alt="" width="36" height="36"></span><strong>Timmy Max</strong></div>
            ${examples.map(([, title, description, note, anchor], n) => `
                <section class="demo-panel demo-${n}" id="example-${n}" role="tabpanel" aria-labelledby="tab-${n}"${n ? ' hidden' : ''}>
                    <div class="home-demo-message">
                        ${icon(anchor)}
                        <div><h3>${title}</h3><p>${description}</p></div>
                    </div>
                    <div class="home-demo-actions"><span>${note}</span><a href="/guia#${anchor}">Ver cómo funciona <span aria-hidden="true">→</span></a></div>
                </section>`).join('')}
        </div>
    </div>`;
}

function demoResult(question) {
    if (question === null || question === undefined) return '';
    const q = String(question).slice(0, 200).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (/\bcanal\b/u.test(q) && /\bprivad\w*\b/u.test(q) && /\b(?:staff|moderadores?|equipo)\b/u.test(q)) {
        return '<div role="status" class="demo-reward"><strong>Vista previa: #staff-chat</strong><p>El staff puede ver, leer y escribir en el canal. El dueño y los administradores conservan acceso.</p></div>';
    }
    return '<p role="status">Elige una de las vistas previas para ver cómo funciona Timmy.</p>';
}

function homeContent(configured, canInvite = false, stats = {}, demo) {
    const features = groupItems([['agenda', 'Eventos programados', 'Organiza un torneo o encuentro y comparte el evento de Discord.'], ...modules], featureGroups);
    const install = canInvite ? '<a class="button primary" href="/instalar">Agregar a Discord <span aria-hidden="true">→</span></a>' : '';
    const panel = configured ? '<a class="button home-panel-link" href="/servers">Abrir mi panel</a>' : '';
    const count = value => Number.isSafeInteger(value) ? value.toLocaleString('es') : '—';
    return `<div class="home-page">
        <section class="home-hero" aria-labelledby="home-title">
            <div class="home-hero-copy">
                <p class="home-kicker">BOT PARA DISCORD</p>
                <h1 id="home-title">Tu servidor,<br><em>a tu manera.</em></h1>
                <p class="home-description">Recibe a tus miembros, organiza eventos y atiende a tu comunidad con Timmy Max.</p>
                <div class="home-actions">${install}${panel}<a class="home-text-link" href="#modulos">Explorar funciones <span aria-hidden="true">↓</span></a></div>
            </div>
            <div class="home-art" aria-hidden="true"><img src="/timmy-hero.webp" alt="" width="896" height="896" fetchpriority="high"></div>
        </section>

        <section class="home-stats" aria-label="Estado y alcance de Timmy">
            <div><strong>${count(stats.servers)}</strong><span>Servidores conectados</span></div>
            <div><strong>${count(stats.members)}</strong><span>Miembros en servidores <small>(suma total)</small></span></div>
            <a href="/status" class="home-status-link"><span class="home-status-dot${stats.online ? ' is-online' : ''}" aria-hidden="true"></span><div><strong>${stats.online ? 'Timmy conectado' : 'Estado no disponible'}</strong><span>Ver estado del servicio <span aria-hidden="true">→</span></span></div></a>
        </section>

        <section class="home-start tm-workflow" aria-labelledby="home-start-title">
            <div><h2 id="home-start-title">¿Qué quieres hacer?</h2><p>Encuentra el punto de partida para tu tarea.</p></div>
            <div class="home-paths">
                <a href="${canInvite ? '/instalar' : '/guia#inicio'}">${icon('comunidad')}<strong>${canInvite ? 'Instalar Timmy' : 'Primeros pasos'}</strong><span>${canInvite ? 'Elige las funciones y revisa sus permisos.' : 'Consulta cómo configurar Timmy.'}</span></a>
                <a href="/commands">${icon('custom')}<strong>Buscar un comando</strong><span>Consulta cómo usarlo y copia su sintaxis.</span></a>
                <a href="${configured ? '/servers' : '/guia#inicio'}">${icon('proteccion')}<strong>${configured ? 'Administrar mi servidor' : 'Configurar mi servidor'}</strong><span>${configured ? 'Entra con Discord y abre los ajustes.' : 'Sigue los primeros pasos en Discord.'}</span></a>
            </div>
        </section>

        <section id="probar-timmy" class="home-showcase" aria-labelledby="home-demo-title">
            <div><h2 id="home-demo-title">Conoce a Timmy en acción.</h2><p>Explora ejemplos de tickets, eventos, música y más.</p></div>
            ${sampleTabs()}${demoResult(demo)}
        </section>

        <section class="module-section home-modules" id="modulos" aria-labelledby="home-modules-title">
            <div class="module-heading"><div><h2 id="home-modules-title">Funciones de Timmy</h2><p>Elige un tema para abrir su guía.</p></div><a href="/guia">Guía completa <span aria-hidden="true">→</span></a></div>
            <div class="tm-explorer" hidden data-feature-explorer>
                <label class="tm-explorer-search"><span>Buscar funciones</span><input type="search" placeholder="Música, seguridad, roles…" autocomplete="off" data-feature-search></label>
                <div class="tm-explorer-filters" role="group" aria-label="Categorías de funciones"><button type="button" data-feature-filter="all" aria-pressed="true">Todas</button>${features.map(([label], n) => `<button type="button" data-feature-filter="${n}" aria-pressed="false">${escape(label)}</button>`).join('')}</div>
                <p class="tm-explorer-count" role="status" data-feature-count></p>
            </div>
            ${features.map(([label, items], n) => `<section class="tm-feature-group" data-feature-group="${n}">
                <h3>${escape(label)}</h3>
                <div class="module-index">${items.map(([anchor, title, description]) => `<a href="/guia#${anchor}">${icon(anchor)}<b aria-hidden="true">→</b><strong>${escape(title)}</strong><p>${escape(description)}</p></a>`).join('')}</div>
            </section>`).join('')}
        </section>

        <section class="tm-faq home-faq">
            <h2>Preguntas frecuentes</h2>
            <details><summary>¿Cómo agrego Timmy a mi servidor?</summary><p>Abre ${canInvite ? '<a href="/instalar">Instalar Timmy</a>' : 'la guía de instalación'}, elige las funciones que quieres usar y autoriza la aplicación en Discord desde una cuenta con permiso para agregar aplicaciones al servidor.</p></details>
            <details><summary>¿Quién puede entrar al panel?</summary><p>El dueño y los administradores de un servidor donde está Timmy. El sitio comprueba su acceso al abrir los ajustes.</p></details>
            <details><summary>¿Dónde puedo pedir ayuda?</summary><p>Consulta la <a href="/guia">guía</a> o entra al <a href="/support">servidor oficial de Timmy</a>.</p></details>
        </section>
    </div>`;
}

function guideContent() {
    const anchors = [['inicio', 'Primeros pasos'], ['miembros', 'Para miembros'], ['administracion', 'Para administradores'], ...modules.flatMap(([id, title]) =>
        id === 'sorteos' ? [[id, title], ['agenda', 'Eventos de Discord']] :
        id === 'ask' ? [[id, title], ['mse', 'MSE e imágenes de anime'], ['clips', 'Clips con música']] : [[id, title]])];
    const section = (id, title, body) => '<section class="guide-section" id="' + id + '"><h2>' + title + '</h2>' + body + '</section>';
    return '<div class="guide-shell"><details class="tm-guide-topics"><summary>Temas de la guía</summary><nav class="guide-index" aria-label="Índice de la guía"><label class="tm-guide-search" hidden><span>Buscar tema</span><input type="search" data-guide-search placeholder="Buscar en el índice…" autocomplete="off"></label><p data-guide-empty role="status" hidden>No hay temas con ese nombre.</p>' +
        anchors.map(([id, label]) => '<a href="#' + id + '">' + label + '</a>').join('') +
        '</nav></details><article class="guide-article"><div class="guide-title"><h1>Guía rápida</h1><p>Aprende a usar Timmy en Discord o configura las funciones de tu comunidad.</p></div>' +
        '<nav class="guide-paths" aria-label="Elige cómo usar Timmy"><a href="#miembros"><strong>Quiero usar Timmy</strong><span>Pedir soporte, escuchar música o ver mi nivel.</span></a><a href="#administracion"><strong>Administro un servidor</strong><span>Instalar el bot y configurar mensajes, tickets y registros.</span></a><a href="/commands"><strong>Buscar un comando</strong><span>Ver qué hace y qué opciones necesita.</span></a></nav>' +
        section('inicio', 'Cómo escribir un comando', '<ol><li>En un canal de texto de Discord, escribe <code>/</code>, selecciona <code>/help</code> de <strong>Timmy Max</strong> y envíalo.</li><li>Cuando quieras probar otro comando, selecciónalo en el mismo menú. Discord te mostrará qué campos puedes completar.</li><li>Si ves un ejemplo con <code>&gt;</code>, como <code>&gt;help</code>, envíalo como mensaje con el prefijo de tu servidor. En los ejemplos, selecciona el canal o el rol real de Discord en lugar de <code>#canal</code> o <code>@Rol</code>.</li></ol>') +
        section('miembros', 'Usar Timmy como miembro', '<dl><dt>Hablar con el equipo de tu servidor</dt><dd>Usa <code>/ticket</code>, abre el enlace al panel y elige un motivo. Sigue la conversación en el canal privado que crea Timmy.</dd>' +
            '<dt>Consultar tu progreso</dt><dd>Usa <code>/level</code> para saber cuánta XP te falta para el siguiente nivel, si el servidor activó esa función.</dd>' +
            '<dt>Escuchar música con otras personas</dt><dd>Entra a un canal de voz y usa <code>/musica play</code>. En <code>cancion</code> escribe el título y el artista o pega el enlace. <a href="#musica">Ver pasos de música</a></dd>' +
            '<dt>Jugar en un mensaje directo</dt><dd>Agrega Timmy a tu cuenta y prueba <code>/hug</code> en un chat con otra persona. <a href="#voicesocial">Ver cómo usar Timmy en tus chats</a></dd>' +
            '<dt>Hacer una pregunta</dt><dd>Abre <code>/ask</code> y escribe en <code>pregunta</code> algo como «¿Cuáles son las reglas del servidor?». Timmy solo puede explicar las reglas que el equipo haya cargado.</dd></dl>' +
            '<p>Para ver los sorteos activos que puedes consultar, usa <code>/sorteos</code>. Para ayuda sobre el bot, usa <code>/support</code>.</p>') +
        section('administracion', 'Configurar Timmy para tu servidor', '<ol><li><strong>Instala Timmy.</strong> En el <a href="/instalar">planificador de instalación</a> elige los módulos que necesitas y revisa los permisos que pedirá Discord.</li><li><strong>Abre <code>/setup</code>.</strong> El dueño y cualquier persona con el permiso <strong>Administrador</strong> de Discord pueden abrir el panel sin un rol adicional de Timmy. También puedes escribir <code>&gt;setup</code> y pulsar <em>Abrir configuración</em>.</li><li><strong>Configura el primer módulo.</strong> En Niveles, Boosts y Verificación, puedes avanzar con <em>Siguiente</em> y revisar el resumen antes de pulsar <em>Guardar</em>.</li></ol>' +
            '<ul><li><a href="#bienvenidas">Recibir miembros y abrir tickets de soporte</a></li><li><a href="#embeds">Elegir un estilo para mensajes y registros</a></li><li><a href="#proteccion">Configurar alertas y moderación</a></li></ul>') +
        section('sorteos', 'Organiza un sorteo o anuncia un evento', '<p>Como dueño o administrador, menciona a Timmy y selecciona los canales en Discord.</p>' +
            sample('@Timmy Max créame un giveaway en #giveaway de 5 horas, premio: 5k Robux, ganadores: 2 y anúncialo en #evento') +
            '<p>Revisa el premio, la duración, los ganadores y ambos destinos. Al pulsar <strong>Publicar</strong> empieza el reloj. El aviso en el otro canal enlaza al sorteo. Cada persona pulsa <strong>Entrar</strong> una vez y ve su recibo en privado. Al cerrar, el mensaje del sorteo muestra a quienes ganaron.</p>' +
            sample('>giveaway #giveaway minutes: 30 prize: Pase VIP winners: 1') +
            '<p>Para preparar un anuncio como mensaje, describe el evento y elige el canal.</p>' +
            sample('>ask hazme un evento en #evento diciendo que el torneo TSB empieza el sábado a las 6') +
            '<h3 id="agenda">Programa un evento en Discord</h3>' +
            '<ol><li>Como dueño o administrador, abre <code>/server evento</code>. Completa <code>nombre</code>, <code>inicio</code> y <code>fin</code>. Elige un solo destino entre <code>lugar</code> y <code>voz</code>.</li>' +
            '<li>Escribe la fecha y hora con su diferencia respecto de UTC, como <code>2026-12-19T18:00-06:00</code>, o usa <code>Z</code> para UTC, como <code>2026-12-20T00:00Z</code>. Si quieres compartir el enlace en otro canal, selecciónalo en <code>aviso</code>. Para un canal de voz restringido, deja <code>aviso</code> vacío.</li>' +
            '<li>Revisa las horas en la vista previa y pulsa <strong>Crear evento</strong>. Los miembros pueden abrirlo desde <strong>Eventos</strong> y pulsar <strong>Interesado</strong> para recibir una notificación cuando empiece.</li></ol>' +
            '<p>Discord inicia y termina automáticamente los eventos con <code>lugar</code>. Para un evento de voz, inicia el evento desde <strong>Eventos</strong> cuando llegue la hora.</p>') +
        section('musica','Pon una canción o playlist','<ol><li>Entra al canal de voz.</li><li>Usa <code>/musica play</code> con un enlace de canción, playlist pública o álbum de Spotify, una pista de Audius o el título y el artista. También puedes pegar el enlace en el chat de voz o en tu canal de música.</li><li>Timmy agrega las canciones disponibles en su catálogo en el orden de la lista. Consulta las siguientes con <code>/musica queue</code> o <code>&gt;queue 2</code> para ver la segunda página.</li></ol><p>Para ver tus listas en privado, <a href="/musica/spotify">vincula tu Spotify</a> y usa <code>/spotify</code>. Con Premium también puedes escucharlas en tu dispositivo activo.</p>') +
        section('cumpleanos','Configura los cumpleaños','<ol><li>Entra por <code>&gt;panel</code> y abre <strong>Experiencia y ajustes → Cumpleaños</strong>.</li><li>Activa la celebración, elige el canal y un rol. Puedes elegir <em>Crear rol Cumpleaños 🎂</em>. Selecciona la zona horaria, la hora local y el texto. Usa <code>{user}</code> para mencionar a la persona. Revisa el ejemplo y guarda.</li><li>Cada miembro registra su propio día y mes con <code>/cumple</code>. El rol dura 24 horas. Puede quitar su fecha con <code>/cumple fecha:borrar</code>.</li></ol>') +
        section('niveles', 'Niveles y mensajes de XP', '<p>En <strong>/setup → Niveles</strong>, pulsa <em>Activar Niveles</em>. Elige dónde anunciar las subidas. Si dejas el canal vacío, Timmy responde donde la persona ganó el nivel.</p><p>Escribe el anuncio en <em>Editar mensaje</em>. La vista previa usa datos de ejemplo y al guardar Timmy crea estos cinco roles acumulables.</p><ul class="guide-ranks">' +
            MILESTONES.map(m => '<li><i class="rank-' + m.level + '"></i>' + roleName(m.level) + ' <small>' + m.label + '</small></li>').join('') +
            '</ul><p>Timmy necesita <strong>Gestionar roles</strong> y su rol debe estar por encima de los roles que entrega. Cada mensaje válido da 15 XP, con un minuto de espera por persona. Cada 100 XP subes un nivel. Los comandos, los bots y los tickets no suman XP.</p><p>Personaliza el aviso como una bienvenida. Sustituye <code>#niveles</code> por una mención real al canal.</p>' +
            sample('>levelmessage add #niveles {embed}$v{message: {user.mention}}$v{title: ¡Llegaste al nivel {level}!}$v{description: Ya tienes **{xp} XP** en {guild.name}.}$v{thumbnail: {user.avatar}}') +
            '<p>Usa <code>&gt;levelmessage test</code> para ver una muestra. Para consultar tu progreso real, usa <code>/level</code>. El panel web muestra la clasificación en <strong>Experiencia</strong>. Pulsa <em>Editar</em> junto a un miembro para ajustar su XP. En <em>Avisos de nivel</em> puedes usar también <code>{level.new_rank}</code> para el nivel y <code>{level.user_xp}</code> para la XP total.</p>') +
        section('boosts', 'Boosts y beneficios', '<ol><li>Abre <strong>/setup → Boosts</strong>, actívalo y elige el canal de agradecimientos.</li><li>En <em>Editar beneficios</em>, escribe lo que ofrece tu servidor. Puedes elegir un rol temporal de recompensa. Si promete acceso a un canal, configura ese acceso en los permisos del canal.</li><li>Edita el anuncio con <code>{boost.perks}</code>, revisa la muestra y pulsa <em>Guardar</em>. Prueba el diseño con <code>&gt;boostmessage test</code>.</li></ol>' +
            sample('>boostmessage add #boosts {embed}$v{title: ¡Gracias, {user.name}!}$v{description: {boost.perks}}$v{thumbnail: {user.avatar}}') +
            '<p>Timmy agradece el inicio del boost y los impulsos adicionales que Discord anuncie. Cuando termina el boost, retira el rol que él mismo entregó. Un booster activo puede usar <code>&gt;rc</code>, pulsar <em>Diseñar mi rol</em> y elegir nombre y color. Si pregunta cómo hacerlo, Timmy le envía los pasos por privado.</p>' +
            sample('>knowledge add beneficios-boost Con un boost activo puedes crear tu rol con >rc y entrar al canal de boosters.') + sample('>knowledge add reclamar-boost Escribe >rc para diseñar tu rol. Para reclamar los otros beneficios, abre un ticket de canje.')) +
        section('verificacion', 'Verificación en un ticket', '<ol><li>Elige <strong>/setup → Verificación</strong> y activa el módulo. Selecciona el canal del panel y la categoría para los tickets privados.</li><li>Elige el rol que se entregará, el rol que se retirará si corresponde y quién puede solicitar. En <em>Editar panel y preguntas</em> puedes cambiar el texto, el color, el banner y hasta tres preguntas.</li><li>Pulsa <em>Guardar</em> en el resumen. El miembro pulsa <em>Solicitar verificación</em> en el panel publicado. El dueño o un administrador revisa las respuestas, aprueba o deniega y puede cerrar el ticket con transcripción.</li></ol>') +
        section('proteccion', 'Protección, Snipe y Lockdown', '<dl><dt>Protección</dt><dd>Primero elige el canal de registros en <strong>Moderación → Siguiente</strong>. Activa <em>Protección</em> para recibir una alerta desde 5 entradas o 3 eliminaciones de canales o roles en 10 segundos. La pausa opcional retrasa el autorrol de bienvenida hasta que pase un minuto de calma.</dd><dt>Snipe</dt><dd>Si lo activas, el staff autorizado puede consultar en privado el último texto eliminado o editado de un canal durante cinco minutos.</dd><dt>Lockdown</dt><dd>Elige el canal y revisa la acción antes de guardar. Bloquear modifica <em>Enviar mensajes</em> de @everyone. Desbloquear restaura su valor anterior.</dd></dl>') +
        section('bienvenidas', 'Bienvenidas y tickets de soporte', '<p>Abre <strong>/setup → Mensajes y embeds</strong> para revisar los canales y ver en privado una muestra de un diseño guardado. Variables como <code>{user.mention}</code>, <code>{user.avatar}</code> y <code>{guild.name}</code> también funcionan en anuncios de niveles y boosts.</p>' +
            sample('>welcome add #bienvenidas ¡Hola {user.mention}! Bienvenido a {guild.name}.') +
            '<h3>Publicar el panel de tickets</h3><ol><li>Ejecuta <code>/ticketsetup</code> y selecciona la <code>categoria</code> donde se abrirán los tickets y el rol de <code>soporte</code> que los revisará.</li><li>Ejecuta <code>/ticketpanel</code> en el canal donde los miembros deben encontrar el panel.</li><li>Comparte <code>/ticket</code> con tus miembros. En el canal privado del ticket pueden explicar qué pasó y adjuntar pruebas para el equipo.</li></ol>') +
        section('ask', 'Qué puedes pedirle a Timmy', '<p>Un miembro puede preguntar <em>«¿Qué me dan si boosteo?»</em> o <em>«¿Cuánto XP me falta?»</em>. Un administrador puede preguntar <em>«¿Cómo configuro los niveles?»</em>. Timmy usa tu identidad y los ajustes del servidor para darte el siguiente paso.</p><p>Si eres el dueño y quieres revisar la moderación, prueba <code>&gt;ask ¿Puedo solicitar un baneo?</code>. Para pedir información del servidor, pregunta dentro de ese servidor.</p>' +
            '<h3>Buscar imágenes y editar GIFs</h3><p>Busca un GIF o una foto y usa <strong>Anterior</strong> y <strong>Siguiente</strong> para elegir durante cinco minutos. El botón de la fuente abre la publicación original.</p>' +
            sample('Timmy búscame un GIF de un gato bailando') +
            sample('>ask búscame imágenes de referencia de un faro') +
            '<h3 id="mse">MSE e imágenes de anime</h3><p>Usa MSE para buscar retratos de anime gótico, emo y fantasía oscura en alta resolución. Timmy descarta las imágenes en las que detecta texto superpuesto.</p>' +
            sample('@timmy búscame mse') +
            '<p>Repite la búsqueda para cambiar de selección. Timmy da prioridad a imágenes nuevas y recuerda las que viste con los botones. Si ya las viste todas, empieza por las que abriste hace más tiempo. El historial se borra tras 30 minutos de inactividad o con <code>&gt;forget</code>.</p>' +
            '<p>Para añadir una canción al resultado, consulta <a href="#clips">Clips con música</a>.</p>' +
            '<h3>Editar un GIF</h3>' +
            '<p>Responde al GIF con «hazlo más lento», «ponlo en reversa» o «ponle el texto Hola». Para cambiar solo el color del pelo, prueba esta frase.</p>' +
            sample('Cámbiale el pelo a rojo') +
            '<p>La IA localiza el pelo y Timmy aplica el color sobre los fotogramas originales. También puedes adjuntar un GIF a <code>/ask</code> y pedir «conviértelo en acuarela». Para cambios de estilo, la IA transforma hasta 25 fotogramas y el movimiento puede variar. La edición de alta calidad puede tardar varios minutos.</p>' +
            '<h3>Crear un sticker animado</h3><p>Como dueño o Admin configurado, responde a un GIF adjunto de hasta 5 segundos con este comando. El emoji es opcional y se asocia al sticker. Timmy necesita permiso para crear expresiones y un espacio libre en el servidor.</p>' +
            sample('>stealsticker saludo 😳') +
            '<p>Si faltan espacios para stickers, Timmy te avisa y te entrega el archivo convertido si puede adjuntar archivos. El GIF animado se guarda como APNG con extensión .png. Cuando haya un espacio libre, vuelve a responder al GIF original con el mismo comando.</p>' +
            '<h3>Imágenes, avatares y banners</h3><p>Adjunta una foto en <code>/ask</code> y escribe «conviértela en un banner». También puedes responder al resultado de <code>&gt;avatar</code> o <code>&gt;banner</code> con «agrégale una corona». Timmy envía una copia al chat y conserva tu perfil.</p>' +
            sample('>ask Amplía el encuadre hacia la derecha. Conserva el ángulo y la luz original.') +
            '<p>Si Timmy te pregunta si quieres aplicar el cambio, responde a esa pregunta con <code>hazlo</code> o <code>cancelar</code> en los próximos 2 minutos. No hace falta volver a subir la foto.</p>' +
            sample('>ask crea un avatar de un gato con gafas de sol')) +
        section('clips', 'Clips con música',
            '<p><code>/clips</code> solo sirve para listar y gestionar las canciones del servidor. Para filtrar por título o artista, usa <code>/clips cancion:Hilito</code> o <code>&gt;clips Hilito</code>. Timmy no descarga canciones de Spotify.</p>' +
            '<h3>Crear el MP4 en un mensaje</h3><p>Responde a la imagen o al GIF con el título y el artista tal como aparecen en la biblioteca. Indica dónde empezar y, si quieres, añade <code>hasta 0:16</code> para terminar en el segundo 16.</p>' +
            sample('Timmy, ponle Hilito-Romeo Santos desde 0:00') +
            '<h3>Elegir el inicio después</h3><p>Responde a una imagen o GIF de Discord con la canción. También puedes adjuntar la imagen o el GIF al mensaje.</p>' +
            sample('Timmy, ponle Hilito-Romeo Santos') +
            '<p>Si acabas de hacer una búsqueda, puedes escribir la frase en el mismo canal. Timmy recuerda tu último resultado durante 10 minutos.</p>' +
            '<p>Cuando Timmy te pregunte dónde empezar, tienes 10 minutos para pulsar <strong>Crear MP4 desde 0:00</strong> o responder con <code>0:00</code>, otro inicio como <code>1:25</code> o un intervalo como <code>Desde 0:00 hasta 0:16</code>. Escribe <code>cancelar</code> para salir.</p>' +
            '<p>El MP4 dura hasta 30 segundos o hasta que termine la canción. Si la solicitud caduca, vuelve a responder a la imagen o al GIF con la canción y el inicio.</p>' +
            '<h3>Subir y quitar canciones</h3><p>El dueño del servidor o alguien con permiso de Administrador puede gestionar la biblioteca desde <code>/clips</code>. Timmy responde en privado. Para subir una canción, elige el archivo en Discord y confirma que tienes permiso para usarlo en clips.</p>' +
            sample('/clips accion:subir cancion:Hilito - Romeo Santos audio:[archivo]') +
            '<p>Usa MP3, WAV, OGG o FLAC de hasta 25 MiB y 30 minutos. Cada servidor admite 100 canciones. Para quitar una, indica el título y el artista.</p>' +
            sample('/clips accion:quitar cancion:Hilito - Romeo Santos')) +
        section('staff','Jerarquía Staff y whitelist','<p>En <code>/setup</code>, el dueño y los administradores designados en Timmy pueden configurar Staff, Mod, el canal de avisos, el modo de protección y la whitelist. Solo el dueño puede elegir los roles Admin o editar la jerarquía desde la web. Revisa los permisos y prueba el modo de auditoría antes de activar sanciones.</p>') +
        section('embeds','Diseños de embeds','<h3>Mensajes automáticos</h3><p>Abre <strong>/setup → Diseños de embeds</strong>. Elige Registros, Panel de tickets, Mensaje de apertura del ticket, Bienvenidas, Despedidas, Avisos de nivel, Agradecimientos por boost, Panel de verificación, Sorteos o Avisos de eventos.</p>' +
            '<p>Compara estilos en la vista previa privada y guarda el que prefieras. En Registros puedes cambiar el ejemplo entre una advertencia, una limpieza y un cierre de ticket. Después de guardar el diseño del panel de tickets, ejecuta <code>/ticketpanel</code> en el canal del panel para actualizarlo.</p>' +
            '<h3>Mensajes puntuales</h3><ol><li>Abre <code>/embed</code> como dueño o administrador. Elige el canal y un <code>diseno</code> de Anuncio, Evento o Reglas, o pega tu propia <code>plantilla</code>.</li><li>Edita el borrador. En <strong>Campos</strong> puedes añadir secciones como el horario de un evento. En <strong>Enlaces</strong> puedes añadir botones que abren una URL.</li><li>Comprueba el canal y el resultado. Pulsa <strong>Publicar</strong> para enviar el mensaje.</li></ol>' +
            sample('>embed #anuncios --diseno anuncio') +
            '<p>Para generar un borrador con IA, describe lo que necesitas con <code>/embedai</code>.</p>') +
        section('custom','Comandos personalizados','<p>En el panel privado, abre Comandos personalizados. Elige una respuesta de texto o un timeout de duración fija. Puedes solicitar un borrador a la IA y probarlo antes de guardar. Timmy comprueba los permisos cuando se ejecuta un timeout.</p>') +
        section('integraciones','Roblox, traducción y soporte','<p>Usa /roblox ID para perfiles públicos y /robloxlink para vincular tu cuenta con OAuth oficial. /translate traduce el texto que le das y detecta idioma. /support explica comandos públicos y enlaza a soporte humano; no realiza acciones de moderación.</p>') +
        section('voicesocial','Salas de voz e interacciones','<h3>Usa Timmy en tus mensajes directos</h3>' +
            '<p>Para usar Timmy en un chat privado con otra persona o en un grupo, añádelo a tu cuenta de Discord una vez. <a href="/instalar/cuenta">Añadir Timmy a mi cuenta</a></p>' +
            '<h3>Abrazo, beso y bofetada de broma</h3><p>Abre el menú <code>/</code> y elige <code>/hug</code>, <code>/kiss</code> o <code>/slap</code>. Selecciona a la persona en <code>usuario</code>. En tu chat directo con Timmy, puedes omitir el destinatario para interactuar con él. El GIF aparece en el chat donde usaste el comando.</p>' +
            '<p>Usa <code>/socialprivacy</code> y elige <strong>Desactivar</strong> o <strong>Activar</strong>. En mensajes directos, el ajuste se aplica a todos tus DMs con Timmy y otras personas. Cada servidor guarda su propio ajuste.</p>' +
            '<h3>Familia virtual</h3><p>En un chat con otras personas, abre <code>/marry</code> o <code>/adopt</code> y elige a quién invitar. Timmy publica la invitación en ese chat. Solo la persona invitada puede aceptarla para guardar el vínculo.</p>' +
            '<p>En un servidor, el dueño habilita estas solicitudes y <code>/ship</code> desde Social Center o con <code>/socialconfig</code>. Timmy envía las solicitudes de matrimonio y adopción al chat privado de la persona invitada con el bot.</p>' +
            '<ul><li><code>/familia</code> muestra tus vínculos de mensajes directos en privado. En un servidor muestra los vínculos de ese servidor y puedes elegir <code>usuario</code> para consultar a otro miembro.</li><li>Usa <code>/divorce</code> para terminar un matrimonio virtual o <code>/unadopt</code> con una mención o un ID para retirar una adopción. Ejecuta el comando en mensajes directos o en el servidor según dónde se creó el vínculo.</li><li>Con Social Center activo, <code>/ship</code> muestra una pareja ficticia de juego en el canal.</li></ul>' +
            '<h3>Salas de voz temporales</h3><p>Configura un canal de entrada y una categoría pública en VoiceMaster. Usa <code>/vc</code> para controlar tu sala temporal.</p>') +
        section('communityplus','Autoresponders, roles y Starboard',
            '<h3>Avisar a alguien con una regla</h3><p>Como dueño o administrador, elige a la persona en el menú de menciones de Discord al escribir la respuesta.</p>' +
            sample('>recuerda si alguien dice árbitro, dile te llaman @persona') +
            '<p>Timmy confirma la regla en silencio. Cuando alguien diga «árbitro», Timmy avisará a la persona mencionada. Espera cinco segundos entre avisos a la misma persona en el servidor. Los roles, @everyone y @here quedan silenciados.</p>' +
            '<p>Abre Autoresponders para editar reglas de frases existentes. Button &amp; Reaction Roles publica un rol por botón, menú o reacción. Starboard enlaza mensajes de un canal público con suficientes estrellas. Booster Center reutiliza /rc y la configuración de beneficios.</p>') +
        section('securityplus','Security Center+','<p>En el panel privado activa el desafío de verificación y las alertas Anti-Nuke. Casos muestra sanciones registradas desde la actualización y apelaciones. Permisos internos reutiliza /access. Usa /lockdownall con confirmación para hasta 30 canales; revisa conflictos de permisos.</p>') +
        section('errores','Solución de problemas','<div class="guide-troubleshooting">' +
            '<details><summary>No encuentro el comando</summary><p>Escribe <code>/</code> y busca la aplicación Timmy Max. Si estás en un chat privado con otra persona, comprueba que <a href="#voicesocial">añadiste Timmy a tu cuenta</a>. En un servidor, revisa si tienes acceso al comando y si el equipo activó su módulo. Consulta la sintaxis en el <a href="/commands">directorio</a>.</p></details>' +
            '<details><summary>Timmy dice que faltan permisos</summary><p>Lee qué permiso menciona el aviso. El equipo puede revisar tus permisos y los del bot en el canal elegido. Para entregar roles, el rol de Timmy también debe estar por encima del rol que va a entregar.</p></details>' +
            '<details><summary>No recibo la ayuda por mensaje privado</summary><p>Prueba <code>/help</code> en Discord para recibir la ayuda ahí. Si prefieres usar <code>&gt;help</code>, revisa si tienes permitidos los mensajes directos del servidor.</p></details>' +
            '<details><summary>Timmy no responde o no se escucha</summary><p>Consulta el <a href="/status">estado de Timmy</a>. Para problemas de audio, entra a un canal de voz y prueba un enlace directo de Audius con <code>/musica play</code>. El equipo del servidor puede ejecutar <code>&gt;audiotest</code> para comprobar la conexión de voz.</p></details>' +
            '</div><p>Si necesitas ayuda del equipo de Timmy, visita <a href="/support">Soporte oficial</a> e indica el comando y el mensaje que recibiste.</p>') +
        '</article></div>';
}
module.exports = { homeContent, guideContent, demoResult };
