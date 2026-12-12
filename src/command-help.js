'use strict';
const {rank, question} = require('../web/command-search');
const {tsbActions,tournamentUsage} = require('./command-catalog');

const hints = {
    mt:'meme texto frase cita mensaje responder apodo avatar quote',
    tiktok:'tiktok video descarga descargar guardar enlace resolucion marca de agua',
    speechbubble:'speechbubble globo dialogo burbuja transparente meme imagen',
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
    'tsb torneo':'torneos torneo copa bracket eliminacion inscripcion inscribir crear iniciar campeonato competitivo',
    'tsb top':'veo consultar tabla ranking clasificacion puestos posiciones top tsb',
    'tsb swap':'cambio cambiar intercambio intercambiar mover puesto puestos posicion posiciones top ganar gano 10 0 marcador',
    'tsb score':'registrar anotar resultado marcador estadisticas partida'
};
const examples = {
    play:'>play Blinding Lights The Weeknd', volume:'>volume 35', loop:'>loop song',
    translate:'>translate en Hola, equipo', roblox:'>roblox 1', 'tsb swap':'>tsb swap 10-0',
    embed:'>embed #anuncios --diseno anuncio'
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
    for (const route of catalog.slash.values()) {
        const list = byCommand.get(route.key) || [];
        list.push({name:route.name, options:route.options.map(p => ({name:p.name, required:!!p.required}))});
        byCommand.set(route.key, list);
    }
    const entries = [];
    function add(d) {
        entries.push({name:d.name, usage:d.usage, description:d.description, category:d.category || 'Servidor',
            aliases:d.aliases || [], slash:byCommand.get(d.name) || [], hints:Object.hasOwn(hints,d.name) ? hints[d.name] : '',
            example:Object.hasOwn(examples,d.name) ? examples[d.name] : ''});
    }
    for (const d of new Set(catalog.prefix.values())) {
        if (d.name !== 'tsb') { add(d); continue; }
        for (const action of catalog.allowedTsb) {
            add({name:'tsb '+action, usage:action==='torneo'?tournamentUsage(d.tournamentManager):tsbActions[action], description:tsbDescriptions[action], category:'TSB'});
        }
    }
    return entries;
}

function formatAnswer(entry, prefix = '>') {
    const usage = entry.usage.replace(/(^|[\s|])>(?=[a-z0-9])/g, (_,before) => before+prefix);
    const lines = [entry.description, 'En Discord: '+usage];
    if (entry.example) lines.push('Por ejemplo: '+prefix+entry.example.slice(1));
    for (const route of entry.slash) {
        const args = route.options.map(o => o.required ? o.name : '['+o.name+']').join(', ');
        lines.push('En el menú /: /'+route.name+(args ? ' · Opciones: '+args : ''));
    }
    if (entry.aliases.length) lines.push('Alias: '+entry.aliases.map(a => prefix+a).join(', '));
    if(entry.name==='tsb score')lines.push('En el menú /: /tsb accion:score. Se abrirá el formulario de jugadores y resultado.');
    if(entry.name==='tsb torneo'&&entry.slash.some(s=>s.name==='tsb'))lines.push('Selecciona accion:torneo y la operación. Timmy mostrará solo sus campos.');
    if (entry.category === 'TSB' && !['tsb help','tsb leave'].includes(entry.name)) lines.push('Se usa en un servidor con TSB Competitive activo.');
    return lines.join('\n');
}

function answerQuestion(entries, text, {prefix='>', support=false} = {}) {
    if (!support && !question(text)) return null;
    const result = rank(entries, text, '', prefix);
    if (result.advice) return result.advice;
    if (result.best) return formatAnswer(result.best, prefix);
    if (result.explicit) return 'No encuentro ese comando entre los disponibles aquí. Consulta '+prefix+'help para ver tus opciones.';
    if (result.items.length && (support || /\b(?:cmd|comandos?)\b/i.test(text))) {
        return 'Encontré varias opciones. ¿Cuál necesitas?\n'+result.items.slice(0,3).map(e => prefix+e.name+' — '+e.description).join('\n');
    }
    return null;
}
module.exports = {helpEntries, formatAnswer, answerQuestion, question, rank};
