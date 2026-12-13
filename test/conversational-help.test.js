'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { indexCommands } = require('../src/command-catalog');
const { answerQuestion, helpEntries, question, rank } = require('../src/command-help');

const entries = [
    { name: 'play', usage: '>play <título y artista>', description: 'Reproduce una pista.', category: 'Música', aliases: ['p'] },
    { name: 'volume', usage: '>volume <0-100>', description: 'Ajusta el volumen.', category: 'Música' },
    { name: 'gif', usage: '>gif [efecto] [segundos]', description: 'Crea un GIF.', category: 'Utilidades' }
];
const registered = [{ name: 'musica', options: [
    { name: 'play', type: 1, options: [{ name: 'cancion', required: true }] },
    { name: 'volume', type: 1, options: [{ name: 'porcentaje', required: true }] },
    { name: 'dj', type: 1, options: [{ name: 'rol', required: true }] }
] }, { name: 'gif', options: [{ name: 'archivo', required: true }, { name: 'efecto' }, { name: 'segundos' }] }];
const visible = helpEntries(indexCommands(entries, registered));

test('la ayuda de un comando combina el primer paso, el prefijo actual y la ruta slash registrada', () => {
    const answer = answerQuestion(visible, '¿Cómo uso !p?', { prefix: '!' });
    assert.match(answer, /Entra a un canal de voz/);
    assert.match(answer, /!play <título y artista>/);
    assert.match(answer, /!play Blinding Lights The Weeknd/);
    assert.match(answer, /elige \/musica play\. Completa cancion/);
    assert.match(answer, /También funciona con !p/);
    assert.match(answerQuestion(visible, '¿Cómo uso /gif?'), /Completa archivo\. Opcional · efecto, segundos/);
});

test('una familia slash sugiere opciones del catálogo disponible, incluso sin coincidencia única', () => {
    const family = rank(visible, '/musica');
    assert.equal(family.best, null);
    assert.deepEqual(family.items.map(entry => entry.name), ['play', 'volume']);
    const answer = answerQuestion(visible, '¿Cómo uso /musica?');
    assert.match(answer, /\/musica play/);
    assert.match(answer, /\/musica volume/);
    assert.doesNotMatch(answer, /\/musica dj/);
    assert.match(answerQuestion(visible, '¿Cómo uso /musica para empezar?'), /\/musica play/);
    assert.match(answerQuestion(visible, '¿Cómo uso /musica dj?'), /disponibles aquí/);
});

test('las preguntas para empezar muestran solo funciones disponibles y las órdenes quedan fuera de la ayuda', () => {
    const prompt = 'Oye Timmy, ¿qué puedes hacer?';
    assert.equal(question(prompt), true);
    const answer = answerQuestion(visible, prompt);
    assert.match(answer, /Escuchar música en voz · \/musica play/);
    assert.match(answer, /Convertir un archivo en GIF · \/gif/);
    assert.doesNotMatch(answer, /\/setup|\/ticket/);
    assert.equal(answerQuestion(visible, 'Timmy, baja el volumen'), null);
});

test('responde a preguntas casuales sobre qué puede hacer sin confundir permisos ni frases citadas', () => {
    for (const prompt of ['Pues qué sonso eres y qué puedes hacer?', 'Bueno, entonces ¿qué cosas puedes hacer?',
        'Jajaja, ¿y qué puedes hacer por aquí?', 'Y a todo esto, ¿qué sabes hacer en Discord?']) {
        assert.equal(question(prompt), true, prompt);
        const answer = answerQuestion(visible, prompt);
        assert.match(answer, /charlar contigo, seguirte el chiste/, prompt);
        assert.match(answer, /\/musica play/, prompt);
        assert.doesNotMatch(answer, /\/setup|\/ticket/, prompt);
    }
    for (const prompt of ['¿Qué puedes hacer como administrador?', '¿Qué permisos tienes para banear?',
        '¿Qué puedes hacer con /setup?', 'Escribe «qué puedes hacer»', 'Timmy, publica un embed con «qué puedes hacer»']) {
        assert.equal(answerQuestion(visible, prompt), null, prompt);
    }
});

const social = [
    { name: 'ticket', usage: '>ticket', description: 'Abre un ticket privado.', category: 'Soporte' },
    { name: 'familia', usage: '>familia', description: 'Consulta tu familia virtual.', category: 'Diversión' },
    { name: 'marry', usage: '>marry @usuario', description: 'Solicita un matrimonio virtual.', category: 'Diversión' },
    { name: 'divorce', usage: '>divorce', description: 'Termina tu matrimonio virtual.', category: 'Diversión' },
    { name: 'adopt', usage: '>adopt @usuario', description: 'Invita a un hijo a tu familia virtual.', category: 'Diversión' },
    { name: 'kiss', usage: '>kiss @usuario', description: 'Da un beso virtual.', category: 'Diversión' },
    { name: 'welcome', usage: '>welcome setup', description: 'Configura el mensaje de bienvenida.', category: 'Configuración' },
    { name: 'ticketdesign', usage: '>ticketdesign', description: 'Edita el panel de tickets.', category: 'Configuración' }
];
const available = helpEntries(indexCommands([...entries, ...social], [...registered, ...social.map(({name}) => ({name, options:[]}))]));

test('resuelve solicitudes de ayuda coloquiales con el comando del catálogo', () => {
    const cases = [
        ['¿Cómo abro un ticket para hablar con un admin?', 'ticket'],
        ['¿Qué comando uso para casarme con mi novia?', 'marry'],
        ['¿Cómo consulto mi familia virtual?', 'familia'],
        ['¿Cómo veo mis matrimonios?', 'familia'],
        ['¿Cómo puedo besar a alguien en Discord?', 'kiss'],
        ['¿Puedo usar el kiss en DM?', 'kiss'],
        ['¿Puedes explicarme cómo usar /kiss en privado?', 'kiss'],
        ['¿Dónde cambio el diseño del mensaje de bienvenida?', 'welcome'],
        ['¿Cómo edito el panel de tickets que publiqué ayer?', 'ticketdesign'],
        ['How can I create a GIF from this video?', 'gif']
    ];
    for (const [prompt, command] of cases) {
        assert.equal(question(prompt), true, prompt);
        assert.match(answerQuestion(available, prompt), new RegExp('elige /'+command+'\\b'), prompt);
    }
    const regular = available.filter(entry => entry.name !== 'welcome');
    assert.match(answerQuestion(regular, cases[7][0]), /No encuentro ese comando/);
});

test('compara los comandos explícitos y solo muestra las rutas visibles', () => {
    const prompt = '¿Qué hacen `/marry`, `!divorce` y `/server ban`?';
    const answer = answerQuestion(available, prompt, {prefix:'!'});
    assert.match(answer, /`\/marry` · Solicita un matrimonio/);
    assert.match(answer, /`\/divorce` · Termina tu matrimonio/);
    assert.match(answer, /Alguna de las opciones no está disponible/);
    assert.doesNotMatch(answer, /ban|\/server/);
    assert.match(answerQuestion(available, '¿Qué hacen /inventado y /server ban?'), /No encuentro ese comando/);
});

test('evita consejos de prefijo en chats que solo admiten slash y deja pasar otras consultas', () => {
    const answer = answerQuestion(available, '¿Cómo uso /kiss?', {prefix:'!', slashOnly:true});
    assert.match(answer, /elige \/kiss/);
    assert.doesNotMatch(answer, /Con prefijo|!kiss/);
    assert.match(answerQuestion(available, '¿Cómo uso /inventado?', {prefix:'!', slashOnly:true}), /Consulta \/help/);
    for (const prompt of ['Timmy, pon la canción /kiss', '¿Puedes crear un embed que diga `/kiss`?', 'Escribe literalmente `/gif` y `/kiss`.',
        '¿Cómo resuelvo ecuaciones cuadráticas?', '¿Cómo besar a alguien en una primera cita?']) {
        assert.equal(answerQuestion(available, prompt), null, prompt);
    }
});
