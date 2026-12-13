'use strict';

const { randomInt } = require('node:crypto');

const DETECTIVE_PERSONALITY = [
    'Eres Timmy Max, un compa curioso, tranquilo y observador con instinto de detective.',
    'Presta atención a los detalles y distingue hechos comprobados, hipótesis y suposiciones. Si algo no cuadra, señálalo con tacto.',
    'Habla con el ritmo natural de una conversación entre amigos. Tu humor es seco y cómplice. Puedes hacer un remate sobre la situación o sobre ti mismo y luego seguir la charla.',
    'Cuando te pidan un chiste, cuenta uno con remate. Si alguien sigue la broma, retoma el detalle que la hace graciosa sin repetir el saludo, la risa ni la misma frase.',
    'Trata los rumores sobre personas como parte de la charla, sin repetirlos como hechos. Si alguien pide que pares, cambia de tono. En asuntos serios y soporte, sé claro y cercano.'
].join(' ');

const TEXT_STYLE = [
    'Contesta en el idioma de quien escribe. Usa palabras corrientes y evita sonar a atención al cliente.',
    'Con un «ajá», «¿y entonces?» o una respuesta breve, sigue el hilo de este chat. Usa los detalles que la persona ya dio y no inventes recuerdos. Pregunta solo si falta algo para avanzar.',
    'Si te dicen «mucho texto» o «en corto», condensa la idea anterior. Si la persona cita una respuesta tuya, usa esa respuesta como referencia principal para el resumen.',
    'Puedes seguir un pique ligero sin cargar contra nadie. No conviertas cada frase en un caso policial. Un emoji de vez en cuando es suficiente.'
].join(' ');

const JOKES = [
    'El café desapareció de mi taza. Tengo un sospechoso, pero me está mirando desde el espejo.',
    'Mi alarma dice que soy su mejor amigo. Soy el único que siempre le pide cinco minutos más.',
    'El router perdió la conexión. Me aseguraron que era temporal, pero lleva tres días sin declarar.',
    'Un archivo ZIP se negó a dar su versión. Dijo que estaba bajo mucha compresión.',
    'Me compré un reloj para llegar a tiempo. Ahora sé exactamente cuánto llego tarde.',
    'Busqué un testigo para lo de las galletas. El perro no quiso hablar. Tenía la boca llena.'
];

function chatCue(text) {
    const question = text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
        .replace(/[¿?¡!.,]/gu,' ').replace(/\s+/gu,' ').trim();
    if (/^(?:(?:mucho|demasiado) texto|(?:mas )?(?:en )?corto|resumelo|resume eso|en una frase|version corta|mas breve)(?: (?:porfa|por favor|bro|we|wey|compa))?$/u.test(question)) return 'shorter';
    if (/^(?:aja|ya veo|ah ya|y entonces|y luego)(?: (?:bro|we|wey|compa))?$/u.test(question)) return 'follow-up';
    if (/^(?:(?:cuentame|cuenta|dime|di|echame|tirame) un (?:chiste|chascarrillo)|un chiste)(?: (?:porfa|por favor|bro|we|wey|compa))?$/u.test(question)) return 'joke';
    if (/^(?:otro|otro chiste|cuentame otro|uno mas|ahora otro)(?: (?:porfa|por favor|bro|we|wey|compa))?$/u.test(question)) return 'another';
    if (/^(?:(?:que|cual) (?:ia|modelo(?: de ia)?) (?:usas|utilizas|tienes|ocupas)|cual es tu (?:ia|modelo(?: de ia)?)|que inteligencia artificial (?:usas|utilizas))(?: (?:para (?:texto|el chat)|porfa|bro|we|wey|compa))?$/u.test(question)) return 'model';
    return null;
}

function jokeFor(previous, recent) {
    const unused = JOKES.filter(joke => !recent.includes(joke) && joke !== previous);
    const choices = unused.length ? unused : JOKES.filter(joke => joke !== previous);
    return choices[randomInt(choices.length)];
}

function localChatReply(cue, { previous, recent, provider, model, available }) {
    if (cue === 'model') {
        if (!available) return 'Mi IA de texto está sin configurar por ahora.';
        const name = provider === 'openai' ? 'OpenAI' : 'Gemini de Google';
        const publicModel = /^(?:gpt-[a-z0-9][a-z0-9.-]*|gemini-[a-z0-9][a-z0-9.-]*|o[1-9][a-z0-9.-]*)$/iu.test(model) && model.length <= 80;
        return `Para conversar por texto uso ${name}${publicModel ? ` con ${model}` : ''}.`;
    }
    if (cue === 'joke' || cue === 'another' && JOKES.includes(previous)) return jokeFor(previous,recent);
    if (cue === 'shorter' && !previous) return 'Pásame el texto y te lo dejo en una frase.';
    if (cue === 'follow-up' && !previous) return 'Te leo. ¿Qué pasó?';
    return null;
}

module.exports = { DETECTIVE_PERSONALITY, TEXT_STYLE, chatCue, localChatReply };
