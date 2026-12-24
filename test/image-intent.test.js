'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { imageIntent } = require('../src/image-intent');

const userId = '210000000000000001';
const edit = { action: 'edit', format: 'image' };
const generate = { action: 'generate', format: 'image' };
const photo = { hasImage: true };

test('reconoce instrucciones de edición aunque la foto llegue después', () => {
    for (const request of [
        'Hazlo femboy', 'hazlo estilo anime', 'Timmy, conviértelo en un dragón',
        'Oye Timmy Max, agrégale el texto «Mi avatar»', 'ponle un fondo de playa',
        'Ponle una corona a la foto', 'cámbiale el pelo a rojo', 'Transforma esta imagen en acuarela'
    ]) {
        assert.deepEqual(imageIntent(request), edit, request);
        assert.deepEqual(imageIntent(request, photo), edit, request);
    }
    for (const request of ['en estilo anime', 'tipo cómic', 'añade dos lunas', 'ahora cambia el fondo',
        'haz que tenga los ojos azules', 'pon un sol detrás', 'ponlo en una playa']) {
        assert.equal(imageIntent(request), null, request);
        assert.deepEqual(imageIntent(request, photo), edit, request);
    }
});

test('genera desde texto y utiliza la referencia si se proporciona', () => {
    for (const [request, format] of [
        ['Genérame una imagen de un volcán', 'image'], ['crea una imagen de un avatar', 'image'],
        ['Dibuja un búho', 'image'], ['créame un avatar con ojos verdes', 'avatar'],
        ['¿Podrías hacerme una foto de perfil de un gato?', 'avatar'],
        ['Quiero que me crees un banner de neón', 'banner'], ['hazme un banner para mi servidor', 'banner'],
        ['genera una imagen para mi avatar con un zorro', 'avatar']
    ]) {
        assert.deepEqual(imageIntent(request), { ...generate, format }, request);
        assert.deepEqual(imageIntent(request, photo), { ...edit, format }, request);
    }
    assert.deepEqual(imageIntent('genera una imagen desde cero', photo), generate);
    assert.deepEqual(imageIntent('hazlo banner', photo), { ...edit, format: 'banner' });
    assert.deepEqual(imageIntent('convierte esta foto en un banner'), { ...edit, format: 'banner' });
    assert.deepEqual(imageIntent('haz un avatar con esta imagen'), { ...edit, format: 'avatar' });
});

test('distingue el perfil de origen del formato solicitado', () => {
    assert.deepEqual(imageIntent('agrégale una gorra a mi avatar'), { ...edit, format: 'avatar', profile: 'avatar' });
    assert.deepEqual(imageIntent('haz mi banner azul'), { ...edit, format: 'banner', profile: 'banner' });
    assert.deepEqual(imageIntent('convierte mi foto de perfil en banner'), { ...edit, format: 'banner', profile: 'avatar' });
    assert.deepEqual(imageIntent('convierte el avatar de <@!' + userId + '> en un banner'),
        { ...edit, format: 'banner', profile: 'avatar', userId });
    assert.deepEqual(imageIntent('genera una imagen con el avatar de <@' + userId + '>'),
        { ...edit, profile: 'avatar', userId });
    assert.deepEqual(imageIntent('hazme un avatar con mi banner'), { ...edit, format: 'avatar', profile: 'banner' });
    assert.deepEqual(imageIntent('ponle gafas a la foto de <@' + userId + '>'), edit);
});

test('respeta consultas, negaciones y otras acciones de Timmy incluso con foto', () => {
    for (const request of [
        '', '¿Qué ves?', 'lee el texto', 'describe mi avatar', '¿Cómo edito mi banner?',
        '¿puedes generar una imagen?', '¿puedes editar fotos?', '¿sabes editar fotos?', '¿Qué dice la imagen?',
        'Haz una descripción de esta foto', 'haz una transcripción de la imagen',
        'Dame un prompt para dibujar un gato', 'crea un prompt para generar una imagen',
        '«hazlo femboy»', 'no lo conviertas en anime', 'Timmy, no generes un avatar',
        'hazlo más corto', 'hazlo en inglés', 'ponle atención', 'ponle nombre', 'hazlo privado',
        'ponle el rol fotos', 'agrégale permisos', 'crea un canal de fotos', 'cambia el volumen',
        'pon una canción', 'ponle música', 'ponla', 'hazlo gif', 'conviértelo en mp4'
    ]) {
        assert.equal(imageIntent(request), null, request);
        assert.equal(imageIntent(request, photo), null, request);
    }
    for (const request of ['hazlo', 'hazlo mañana', 'hazlo mejor', 'hazlo de nuevo', 'hazlo por favor']) {
        assert.equal(imageIntent(request), null, request);
    }
});
