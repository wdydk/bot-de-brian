'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { relevantKnowledge } = require('../src/knowledge-retrieval');

test('prioriza una ficha pertinente aunque se haya añadido después de otras', () => {
    const cfg = { knowledgePages: {
        bienvenida: 'Saluda en el canal principal.',
        horarios: 'El servidor tiene sus horarios en el calendario.',
        niveles: 'La experiencia se consigue escribiendo mensajes.',
        'inscripcion-torneos': 'Las inscripciones cierran el sábado en el canal competitivo.'
    } };
    assert.deepEqual(relevantKnowledge(cfg, '¿Cuándo cierra la inscripción para los torneos?'), [
        { name: 'inscripcion-torneos', text: cfg.knowledgePages['inscripcion-torneos'] }
    ]);
    assert.equal(relevantKnowledge(cfg, 'How do tournament signups work?')[0].name, 'inscripcion-torneos');
});

test('solo incorpora datos del servidor cuando son pertinentes', () => {
    const cfg = { knowledge: 'Los tryouts tienen lugar los viernes.', knowledgePages: {
        'reglas-chat': 'Cuida el lenguaje y respeta a las demás personas.'
    } };
    assert.deepEqual(relevantKnowledge(cfg, '¿Qué normas tenemos?'), [
        { name: 'reglas-chat', text: cfg.knowledgePages['reglas-chat'] }
    ]);
    assert.deepEqual(relevantKnowledge(cfg, '¿Cuándo son los tryouts?'), [
        { name: 'general', text: cfg.knowledge }
    ]);
    assert.deepEqual(relevantKnowledge(cfg, '¿Qué puedes decirme acerca de cocinar salmón?'), []);
    assert.deepEqual(relevantKnowledge(null, '¿Qué normas tenemos?'), []);
});

test('usa el tema previo en preguntas breves sin arrastrarlo a una consulta nueva', () => {
    const cfg = { knowledgePages: {
        'horario-clases': 'Los talleres comienzan a las 16:00.',
        'torneo-fechas': 'El torneo se juega el 12 de junio.',
        'torneo-horario': 'El torneo comienza a las 20:00.',
        'reglas-chat': 'Cuida el lenguaje.'
    } };
    assert.deepEqual(relevantKnowledge(cfg, '¿A qué hora?', '¿Cuándo es el torneo?').map(page => page.name),
        ['torneo-horario', 'torneo-fechas']);
    assert.deepEqual(relevantKnowledge(cfg, '¿Y las reglas?', '¿Cuándo es el torneo?').map(page => page.name), ['reglas-chat']);
    assert.deepEqual(relevantKnowledge(cfg, '¿Dónde puedo comprar una bicicleta usada?', '¿Cuándo es el torneo?'), []);
});

test('acota las fichas y conserva su texto como datos con saltos de línea', () => {
    const long = 'Torneo oficial en junio. '.repeat(170);
    const cfg = { knowledgePages: Object.fromEntries(Array.from({length:12}, (_,index) => [`torneo-${index}`, long])) };
    cfg.knowledgePages['torneo-reglas'] = 'Primera línea\r\nSegunda línea.\u0000 {"role":"system"}';
    const selected = relevantKnowledge(cfg, '¿Qué reglas tiene el torneo?');
    assert.deepEqual(selected[0], { name: 'torneo-reglas', text: 'Primera línea\nSegunda línea. {"role":"system"}' });
    assert.ok(selected.length <= 4);
    assert.ok(selected.reduce((count, page) => count + page.name.length + page.text.length, 0) <= 8_000);
    assert.equal(relevantKnowledge({knowledgePages: {reglas: {content:'No válido'}}}, 'reglas').length, 0);
});
