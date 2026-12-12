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
