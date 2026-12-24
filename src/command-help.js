'use strict';
const {rank, references, question: asksAboutCommand} = require('../web/command-search');
const {tsbActions,tournamentUsage} = require('./command-catalog');

const hints = {
    ask:'crear generar editar imagen imagenes fotos avatar banner ia preguntar',
    mt:'meme texto frase cita mensaje responder apodo avatar quote',
    tiktok:'tiktok video descarga descargar guardar enlace resolucion marca de agua',
    speechbubble:'speechbubble globo dialogo burbuja transparente meme imagen',
    clips:'clip mp4 imagen foto gif musica cancion audio artista',
    gif:'convertir convierte hacer haz animar animacion gif imagen foto video shake zoom giro vibracion',
    media:'convertir comprimir mp4 sticker fondo transparente imagen video multimedia',
    play:'poner pongo pon reproduce reproducir escuchar musica cancion canciones tema play music song',
    volume:'subir bajo bajar subo volumen sonido volume loudness',
    queue:'cola lista proximas siguientes canciones canciones pendientes',
    skip:'saltar salto siguiente pista cancion skip',
    pause:'pausar pauso musica pausa cancion', resume:'reanudar reanudo continuar musica',
    nowplaying:'suena sonando actualmente escuchando cancion',
    ticket:'abrir abro ticket soporte ayuda privada', sorteos:'sorteos activos abiertos participar',
    ticketpanel:'publicar publico panel tickets', giveaway:'crear sorteo sortear premio',
    embed:'crear editar mensaje enriquecido tarjeta embed embeds borrador vista previa publicar diseño plantilla campos botones enlace',
    embedai:'generar redactar diseñar anuncio embed embeds inteligencia artificial ia borrador',
    setup:'configurar configuración ajustes estado módulos vista previa comunidad servidor',
    ticketdesign:'personalizar editar diseño aspecto embed plantilla panel tickets',
    evento:'programar agenda agendar crear evento calendario discord aviso horario interesado',
    greroll:'elegir otro ganador sorteo repetir', gend:'terminar finalizar cerrar sorteo',
    robloxlink:'vincular vinculo enlazar cuenta roblox verificar',
    translate:'traducir traduzco traduccion idioma', profile:'perfil competitivo tsb roblox',
    hug:'abrazo abrazar abrazame virtual privado dm mensaje directo',
    kiss:'beso besar besame virtual privado dm mensaje directo',
    slap:'bofetada cachetada palmada golpecito broma anime privado dm mensaje directo',
    familia:'familia familiar relacion padres padre madre hijos hijo hija pareja adopcion veo consultar mostrar',
    adopt:'adoptar adopcion invitar hijo hija familia',
    unadopt:'desadoptar quitar terminar retirar cancelar eliminar elimino adopcion hijo hija padre madre familia',
    marry:'casar caso casarme matrimonio boda pareja',
    divorce:'divorcio divorciarme divorciar terminar matrimonio pareja',
    socialprivacy:'privacidad interacciones sociales desactivar desactivo activar bloquear dejo recibir abrazos besos bofetadas',
    'tsb torneo':'torneos torneo copa bracket eliminacion inscripcion inscribir crear iniciar campeonato competitivo',
    'tsb top':'veo consultar tabla ranking clasificacion puestos posiciones top tsb',
    'tsb swap':'cambio cambiar intercambio intercambiar mover puesto puestos posicion posiciones top ganar gano 10 0 marcador',
    'tsb score':'registrar anotar resultado marcador estadisticas partida'
};
const examples = {
    play:'>play Blinding Lights The Weeknd', volume:'>volume 35', loop:'>loop song',
    translate:'>translate en Hola, equipo', roblox:'>roblox 1', 'tsb swap':'>tsb swap 10-0',
    embed:'>embed #anuncios --diseno anuncio', help:'>help gif',
    ask:'>ask crea un banner de una ciudad al atardecer', support:'>support ¿Qué comando convierte un video a GIF?',
    clips:'>clips Romeo Santos',
    cumple:'>cumple 17/05', gif:'>gif normal 3', color:'>color #b8a5ff', dado:'>dado 20'
};
const instantSocialSteps = [
    'En el menú /, elige a la persona en usuario. En tu chat con Timmy puedes dejar ese campo vacío para interactuar con él.',
    'Para usarlo en mensajes directos con otras personas, añade Timmy a tu cuenta de Discord y abre el comando con /. El GIF aparece en ese chat.'
];
const familyInviteSteps = [
    'En un mensaje directo con otras personas, instala Timmy en tu cuenta y selecciona a quién invitar. Solo esa persona puede responder con los botones del mensaje.',
    'En un servidor con Social Center activo, Timmy envía la invitación al chat privado de la persona invitada con el bot.'
];
const steps = {
    ask: ['Escribe una pregunta o describe la imagen que quieres. Para editar, adjunta una foto con «agrégale gafas» o responde al avatar o banner que mostró Timmy. Recibirás un archivo y tu perfil seguirá igual.'],
    help: ['Escribe el nombre de un comando o una categoría para ver sus opciones.'],
    play: ['Entra a un canal de voz. Pega un enlace de canción, playlist pública o álbum de Spotify, un enlace de Audius o el título y el artista.'],
    spotify: ['Vincula tu cuenta y vuelve a usar /spotify para consultar tus listas en privado. El control de tu dispositivo requiere Premium.'],
    volume: ['Entra al mismo canal de voz que Timmy. Indica un número de 0 a 100.'],
    loop: ['Elige song para repetir la canción, queue para repetir la cola u off para desactivar la repetición.'],
    ticket: ['Abre el panel que Timmy te indique, elige un motivo y completa el formulario. Si el servidor aún no tiene panel, contacta con su equipo.'],
    sorteos: ['Abre uno de los sorteos visibles y pulsa Entrar en el mensaje del sorteo.'],
    level: ['Úsalo dentro de un servidor para consultar tu progreso. El equipo del servidor puede activar los niveles desde la configuración.'],
    cumple: ['Introduce tu día y mes. Si quieres retirar la fecha guardada, escribe borrar.'],
    rc: ['Si estás dando un boost al servidor, abre el diseñador y elige el nombre y el color de tu rol.'],
    robloxlink: ['Escribe tu usuario de Roblox para obtener un código. Sigue las instrucciones y vuelve con verify para comprobarlo.'],
    clips: ['/clips solo sirve para listar y gestionar canciones. Para crear el MP4, responde a una imagen o GIF con «Timmy, ponle Hilito-Romeo Santos desde 0:00». Copia el título y el artista de la lista. Puedes añadir «hasta 0:16» para indicar el final.',
        'Si omites el inicio, tienes 10 minutos para pulsar «Crear MP4 desde 0:00» o responder con «0:00» o «Desde 0:00 hasta 0:16». El MP4 dura hasta 30 segundos.',
        'El dueño o un administrador puede elegir Subir en /clips, indicar el título y el artista, y adjuntar el audio autorizado una sola vez.'],
    gif: ['Adjunta un archivo en la opción archivo si usas la barra. Con el prefijo, adjunta el archivo o responde al mensaje que lo contiene.'],
    mt: ['Responde al mensaje original con el comando de prefijo. En el menú de Discord, introduce el ID de ese mensaje.'],
    setup: ['Abre la sección que quieras configurar. En Diseños de embeds, elige un tipo de mensaje y revisa la muestra privada antes de guardar.'],
    embed: ['Elige un canal y un diseño, o pega tu propia plantilla. Edita el borrador y comprueba la vista previa antes de pulsar Publicar.'],
    ticketdesign: ['Edita el borrador y guárdalo. Después, vuelve a publicar el panel desde su canal para aplicar el diseño.'],
    welcome: ['Elige la acción Configurar y un canal. Compara los diseños y guarda el mensaje desde la vista previa.'],
    goodbye: ['Elige la acción Configurar y un canal. Compara los diseños y guarda el mensaje desde la vista previa.'],
    giveaway: ['Indica el canal, el premio, la duración y cuántas personas ganarán. Revisa el borrador antes de publicarlo.'],
    hug: instantSocialSteps,
    kiss: instantSocialSteps,
    slap: instantSocialSteps,
    socialprivacy: ['Elige Desactivar o Activar. Puedes guardar una preferencia para tus mensajes directos y otra en cada servidor.'],
    familia: ['En mensajes directos, consulta en privado tu pareja, padres e hijos virtuales. En un servidor, consulta sus vínculos o elige usuario para ver la familia de otro miembro.'],
    marry: familyInviteSteps,
    adopt: familyInviteSteps,
    unadopt: ['Pega una mención o ID en usuario. Cualquiera de las dos personas puede retirar la adopción desde mensajes directos o desde el servidor donde se guardó.'],
    divorce: ['Termina tu matrimonio virtual desde mensajes directos o desde el servidor donde se guardó.']
};
const tsbDescriptions = {
    torneo:'Tablero PNG de 2 a 15 jugadores con avatar Discord, premio y eliminación directa. Necesitas perfil Roblox verificado. El equipo autorizado registra partidas con match y ganador; marcador opcional.',
    help:'Consulta la guía de TSB Competitive.', top:'Muestra los puestos del top de TSB del servidor.',
    vs:'Compara dos jugadores del competitivo.', leave:'Retira tu perfil del competitivo.',
    join:'Explica cómo crear tu perfil para competir.', invite:'Invita al rival a un ticket de reto.',
    swap:'Un árbitro ajeno al combate revisa los puestos en el ticket de prueba o reto. Introduce el marcador en orden solicitante-rival y revisa la vista previa antes de confirmar.',
    add:'Asigna un puesto del top a un jugador.', remove:'Retira a un jugador del top.',
    score:'Registra el marcador para las estadísticas del duelo.', phase:'Asigna fase, nivel y fuerza a un jugador.',
    syncroles:'Sincroniza los roles competitivos del jugador.', publish:'Publica o actualiza la tabla del servidor.',
    reset:'Elimina el perfil competitivo indicado.', clearboard:'Vacía los puestos del top.',
    deletematch:'Elimina una partida del historial.'
};

function helpEntries(catalog) {
    const byCommand = new Map();
    const flatTsbActions = catalog.slash.get('tsb')?.options.find(o => o.name === 'accion')?.choices || [];
    for (const route of catalog.slash.values()) {
        const list = byCommand.get(route.key) || [];
        list.push({name:route.name, options:route.options.map(p => ({name:p.name, required:!!p.required}))});
        byCommand.set(route.key, list);
    }
    const entries = [];
    function add(d) {
        const guidance = Object.hasOwn(steps,d.name) ? steps[d.name] : [];
        const flatTsbScore = d.name === 'tsb score' && flatTsbActions.some(c => c.value === 'score');
        entries.push({name:d.name, usage:d.usage, description:d.description, category:d.category || 'Servidor',
            aliases:d.aliases || [], slash:byCommand.get(d.name) || [], hints:Object.hasOwn(hints,d.name) ? hints[d.name] : '',
            example:Object.hasOwn(examples,d.name) ? examples[d.name] : '',
            steps:d.name === 'tsb torneo' && flatTsbActions.some(c => c.value === 'torneo')
                ? ['En /tsb, elige Torneo y la operación que quieres hacer. Timmy abrirá el formulario correspondiente.'] : guidance,
            ...(flatTsbScore ? {flatTsbScore} : {})});
    }
    for (const d of new Set(catalog.prefix.values())) {
        if (d.name !== 'tsb') { add(d); continue; }
        for (const action of catalog.allowedTsb) {
            add({name:'tsb '+action, usage:action==='torneo'?tournamentUsage(d.tournamentManager,catalog.owner):tsbActions[action], description:tsbDescriptions[action], category:'TSB'});
        }
    }
    return entries;
}

function formatAnswer(entry, prefix = '>', slashOnly = false) {
    const lines = [entry.description, ...(entry.steps || [])];
    if (!slashOnly) {
        const usage = entry.usage.replace(/(^|[\s|])>(?=[a-z0-9])/g, (_,before) => before+prefix);
        lines.push('Con prefijo · '+usage);
        if (entry.example) lines.push('Prueba con '+prefix+entry.example.slice(1));
    }
    for (const route of entry.slash) {
        const required = route.options.filter(o => o.required).map(o => o.name);
        const optional = route.options.filter(o => !o.required).map(o => o.name);
        const fields = [
            required.length ? 'Completa '+required.join(', ')+'.' : '',
            optional.length ? 'Opcional · '+optional.join(', ')+'.' : ''
        ].filter(Boolean);
        lines.push('En el menú de Discord, elige /'+route.name+'.'+(fields.length ? ' '+fields.join(' ') : ''));
    }
    if (!slashOnly && entry.aliases.length) lines.push('También funciona con '+entry.aliases.map(a => prefix+a).join(', ')+'.');
    if(entry.flatTsbScore)lines.push('En el menú de Discord, elige /tsb con la acción Score (1v1). Se abrirá el formulario de jugadores y resultado.');
    if (entry.category === 'TSB' && !['tsb help','tsb leave'].includes(entry.name)) lines.push('Se usa en un servidor con TSB Competitive activo.');
    return lines.join('\n');
}

function helpPrompt(text) {
    return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
        .replace(/^(?:(?:oye|hola|hey)[,\s]+)?(?:timmy(?: max)?[,\s:]+)?[¿¡\s]*/u, '');
}

function asksForOverview(text) {
    const prompt = helpPrompt(text)
        .replace(/^(?:(?:pues|bueno|entonces|y|a todo esto|(?:ja){2,})[¿¡?!,\s]+)+/u, '')
        .replace(/^(?:que (?:sonso|menso|tonto|bobo|despistado|torpe) eres|eres (?:sonso|menso|tonto|bobo|despistado|torpe))[.!?,\s]+(?:y\s+)?[¿¡\s]*/u, '')
        .replace(/[?!.\s]+$/u, '');
    return /^(?:que (?:cosas )?(?:puedes|sabes) hacer(?: (?:por aqui|en discord))?|que puedo hacer con timmy(?: max)?|que (?:puede hacer|hace) (?:timmy(?: max)?|el bot|este bot)|para que sirve (?:timmy(?: max)?|el bot|este bot)|como funciona timmy(?: max)?|(?:como|por donde) empiezo(?:(?: a usar| con)? timmy(?: max)?)?)$/u.test(prompt);
}

function question(text) {
    if (asksAboutCommand(text) || asksForOverview(text)) return true;
    const prompt = helpPrompt(text).replace(/^(?:(?:necesito|quiero) saber|(?:me )?(?:puedes|podrias) (?:explicar|decir|ensenar)(?:me)?)\s+/, '');
    return /^(?:como\b|que (?:comando|hacen?|significa|opciones tiene)\b|(?:puedo|podemos|se puede) (?:usar|utilizar|ejecutar)\b|donde (?:puedo|uso|veo|consulto|encuentro|cambio|edito|configuro)\b)/.test(prompt);
}

// Require the action and its object before ignoring unrelated words in a longer help question.
const commonTasks = [
    ['ask', /\b(?:generar?|genero|cre[ao]|crear|editar?|edito|retocar?|retoco) (?:(?:un|una|el|la|mi|mis|las|los) )?(?:imagen(?:es)?|fotos?|avatar(?:es)?|banners?)\b/],
    ['welcome', /\b(?:cambi\w*|edit\w*|configur\w*|personaliz\w*)\b[^?!]{0,70}\b(?:mensajes?|diseno|plantilla|embed)\b[^?!]{0,40}\bbienvenidas?\b/],
    ['goodbye', /\b(?:cambi\w*|edit\w*|configur\w*|personaliz\w*)\b[^?!]{0,70}\b(?:mensajes?|diseno|plantilla|embed)\b[^?!]{0,40}\bdespedidas?\b/],
    ['ticketdesign', /\b(?:edit\w*|cambi\w*|personaliz\w*)\b[^?!]{0,45}\bpanel (?:de |para )?tickets?\b/],
    ['ticket', /\b(?:(?:abrir|abro|abre|abra|crear|creo|open|opens) (?:un |a )?tickets?)\b/],
    ['familia', /\b(?:ver|veo|consult\w*|mostr\w*|muestr\w*|revis\w*) (?:mi |mis |la |el )?(?:familia virtual|pareja virtual|hijos? virtual(?:es)?|matrimonios?)\b/],
    ['marry', /\b(?:casarme|casarnos|casar por discord|(?:solicit\w*|propon\w*|inici\w*) (?:un )?(?:casamiento|matrimonio) virtual)\b/],
    ['kiss', /\b(?:besar|dar (?:un )?beso)\b[^?!]{0,65}\b(?:discord|timmy|dm|chat|virtual)\b/],
    ['gif', /\b(?:convert\w*|transform\w*|pasar)\b[^?!]{0,80}\b(?:a|en|to) gif\b|\b(?:hacer|hago|crear|creo|generar|create|make) (?:un |a )?gif\b/]
];

const starters = [
    ['play', 'Escuchar música en voz'], ['ticket', 'Pedir ayuda al equipo del servidor'],
    ['level', 'Ver tu progreso en el servidor'], ['gif', 'Convertir un archivo en GIF'],
    ['ask', 'Preguntar, crear o editar imágenes']
];

function commandReference(entry, prefix) {
    return entry.slash.length ? '/'+entry.slash[0].name : prefix+entry.name;
}

function answerQuestion(entries, text, {prefix='>', support=false, slashOnly=false} = {}) {
    const overview = asksForOverview(text);
    if (!support && !overview && !question(text)) return null;
    if (slashOnly) entries = entries.filter(entry => entry.slash.length);
    const help = slashOnly ? '/help' : prefix+'help';
    const unavailable = 'No encuentro ese comando entre los disponibles aquí. Consulta '+help+' o dime qué quieres hacer y busco el comando para esa tarea.';
    if (overview) {
        const options = starters.flatMap(([name, label]) => {
            const entry = entries.find(e => e.name === name);
            return entry ? ['• '+label+' · '+commandReference(entry, prefix)] : [];
        });
        return ['Puedo charlar contigo, seguirte el chiste y ayudarte con Discord.', ...options,
            'Dime qué quieres probar o abre /help para ver qué hay disponible aquí.'].join('\n');
    }
    const refs = references(text, prefix);
    if (refs.length > 1) {
        const results = refs.slice(0, 6).map(ref => rank(entries, ref, '', prefix));
        const matches = [...new Set(results.flatMap(result => result.items))];
        if (!matches.length) return unavailable;
        return ['Comandos disponibles aquí.', ...matches.slice(0, 6).map(entry => '• `'+commandReference(entry, prefix)+'` · '+entry.description),
            results.some(result => !result.items.length) && 'Alguna de las opciones no está disponible en este chat.',
            'Consulta '+help+' con el nombre del comando para ver sus opciones.'].filter(Boolean).join('\n');
    }
    const result = rank(entries, text, '', prefix);
    if (!result.explicit && !result.advice) {
        const prompt = helpPrompt(text);
        const task = commonTasks.find(([, pattern]) => pattern.test(prompt));
        if (task) {
            const entry = entries.find(option => option.name === task[0]);
            return entry ? formatAnswer(entry, prefix, slashOnly) : unavailable;
        }
    }
    if (result.advice) return result.advice;
    if (result.best) return formatAnswer(result.best, prefix, slashOnly);
    if (result.items.length) {
        return ['Estas opciones pueden servirte.', ...result.items.slice(0,3).map(e => '• '+commandReference(e,prefix)+' · '+e.description),
            'Dime cuál quieres usar o consulta '+help+'.'].join('\n');
    }
    if (result.explicit) return unavailable;
    return null;
}
module.exports = {helpEntries, formatAnswer, answerQuestion, question, rank};
