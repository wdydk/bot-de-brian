'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { searchIntent, gifIntent } = require('../src/visual-intent');

test('MSE se activa como filtro completo de imágenes, incluso sin indicar el formato', () => {
    for (const request of ['búscame mse', 'busca MSE', 'buscame “mSe”', '¿me puedes buscar mse?',
        'búscame imágenes de mse sin texto', 'busca mse en HD', 'dame fotos de MSE sin frases', 'busca mse sin el texto con buena calidad',
        'búscame “mse”, sin texto y en alta calidad', 'busca mse en hd sin texto']) {
        assert.deepEqual(searchIntent(request), { kind: 'mse', query: 'MSE' }, request);
    }
    assert.deepEqual(searchIntent('búscame mse gif'), { kind: 'gif', query: 'mse' });
    assert.deepEqual(searchIntent('busca imágenes de mse123'), { kind: 'image', query: 'mse123' });
    for (const request of ['qué significa MSE', 'busca una canción de mse', 'búscame el precio de mse',
        'busca imágenes de cálculo del MSE', 'crea una imagen de mse', 'quiero una imagen de mse', 'busca mse nsfw']) {
        assert.notEqual(searchIntent(request)?.kind, 'mse', request);
    }
});

test('admite el medio al principio o al final y conserva el nombre de búsqueda', () => {
    for (const [request, kind, query] of [
        ['búscame a zero two gif', 'gif', 'zero two'],
        ['buscame gifs de Zero Two sonriendo', 'gif', 'Zero Two sonriendo'],
        ['¿Me podrías buscar un GIF de Kiki y Jiji?', 'gif', 'Kiki y Jiji'],
        ['Encuéntrame a Lúcio en GIF, por favor.', 'gif', 'Lúcio'],
        ['Muéstrame gifs animados de 猫', 'gif', '猫'],
        ['busca imágenes de referencia de X', 'image', 'X'],
        ['buscame a zero two', 'image', 'zero two'],
        ['búscame zero two', 'image', 'zero two'],
        ['búscame zero', 'image', 'zero'],
        ['buscame zero two gif', 'gif', 'zero two'],
        ['quiero un gif de Zero Two', 'gif', 'Zero Two'],
        ['busca Zero Two', 'image', 'Zero Two'],
        ['Busca una foto del Monte Fuji', 'image', 'Monte Fuji'],
        ['Búscame una imagen de «José María»', 'image', 'José María']
    ]) {
        assert.deepEqual(searchIntent(request), { kind, query }, request);
        assert.equal(gifIntent(request), null, request);
    }
    const query = 'A'.repeat(101);
    assert.equal(searchIntent('busca gifs de ' + query).query, query);
});

test('no intercepta otras búsquedas, comandos ni consultas de conversación', () => {
    for (const request of [
        '', 'busca', 'búscame un gif', 'busca imágenes', 'busca fotos de',
        'busca emojis de gatos', 'búscame una canción de Queen', 'busca a Queen en Spotify',
        'busca a un usuario del servidor', 'busca a <@210000000000000002>', 'busca el rol GIF',
        'busca la capital de Italia', 'búscame a qué hora sale el sol', 'busca información de Zero Two',
        'quién es Zero Two', '¿cómo busco gifs de gatos?', 'no busques imágenes', '«busca fotos de Luna»',
        'crea una imagen de un gato', 'haz este gif más rápido', 'pon una canción',
        'busca un gif de https://example.org/cat.gif', 'quiero un gif de esta foto',
        'quiero una imagen de un gato', 'busca imágenes de referencia', 'busca a @Pablo'
    ]) assert.equal(searchIntent(request), null, request);
});

const local = { effect: 'normal', speed: 1, format: 'image', ai: false };

test('edita velocidad y efectos del GIF sin encargar imágenes nuevas', () => {
    for (const [request, effect, speed = 1] of [
        ['Ponlo en reversa', 'reverse'], ['Hazlo al revés y más rápido', 'reverse', 2],
        ['hazlo gif en reversa', 'reverse'],
        ['Rebote', 'bounce'], ['agrégale zoom', 'zoom'], ['Ponle vibración', 'shake'],
        ['Haz que gire', 'rotate'], ['Hazlo boomerang y más lento', 'pingpong', 0.5],
        ['que vaya de ida y vuelta', 'pingpong'], ['Efecto espejo', 'mirror'],
        ['Pásalo a blanco y negro', 'gray'], ['Ponle un filtro sepia', 'sepia'],
        ['Invierte los colores', 'invert'], ['Pixélalo', 'pixel'], ['ponle flash', 'flash'],
        ['Acelera este GIF', 'normal', 2], ['Haz que vaya a media velocidad', 'normal', 0.5],
        ['Ponlo a 0.5x', 'normal', 0.5], ['Aumenta la velocidad al doble', 'normal', 2]
    ]) assert.deepEqual(gifIntent(request), { ...local, effect, speed }, request);
});

test('la frase conserva acentos y mayúsculas y no se interpreta como un efecto', () => {
    assert.deepEqual(gifIntent('ponle el texto Hola'), { ...local, text: 'Hola' });
    assert.deepEqual(gifIntent('¿Le puedes poner el texto Hola?'), { ...local, text: 'Hola' });
    assert.deepEqual(gifIntent('Ponle de texto Luna'), { ...local, text: 'Luna' });
    assert.deepEqual(gifIntent('Hazlo más lento y ponle el texto «¡ZOOM Rápido!»'),
        { ...local, speed: 0.5, text: '¡ZOOM Rápido!' });
    assert.deepEqual(gifIntent('Agrégale el texto "Reversa" y ponle efecto espejo'),
        { ...local, effect: 'mirror', text: 'Reversa' });
    assert.deepEqual(gifIntent('Ponlo en reversa y con el texto: Día Uno'),
        { ...local, effect: 'reverse', text: 'Día Uno' });
    assert.equal(gifIntent('ponle texto ' + 'X'.repeat(161)).text.length, 161);
});

test('distingue un cambio de formato de una transformación creativa', () => {
    assert.deepEqual(gifIntent('Hazlo avatar animado'), { ...local, format: 'avatar' });
    assert.deepEqual(gifIntent('Convierte este gif en un banner en reversa'), { ...local, format: 'banner', effect: 'reverse' });
    for (const request of ['conviértelo en acuarela', 'agrégale una gorra', 'agrégale una gorra gris', 'haz que esté nevando',
        'convierte este gif en anime y que siga moviéndose']) {
        assert.deepEqual(gifIntent(request), { ...local, ai: true }, request);
    }
    assert.deepEqual(gifIntent('Ponle una gorra y hazlo más rápido'), { ...local, speed: 2, ai: true });
    assert.deepEqual(gifIntent('conviértelo en acuarela y hazlo más rápido'), { ...local, speed: 2, ai: true });
    assert.deepEqual(gifIntent('agrégale una gorra y conviértelo en banner'), { ...local, format: 'banner', ai: true });
    assert.deepEqual(gifIntent('hazlo un avatar estilo anime'), { ...local, format: 'avatar', ai: true });
    assert.deepEqual(gifIntent('ponle una corona con efecto zoom'), { ...local, effect: 'zoom', ai: true });
});

test('el GIF puede ser una referencia para una consulta, sin activar efectos', () => {
    for (const request of [
        '', 'hola', '¿quién es mi avatar?', '¿Cómo hago un boomerang?', '¿Por qué se ve tan rápido?',
        '¿Puedes leer el texto?', 'Transcribe este GIF', 'convierte el gif a texto',
        '¿qué significa boomerang?', 'Me gusta ese efecto de zoom', '¿Tiene efecto espejo?',
        'No le pongas el texto Hola', 'no lo hagas más rápido', '«ponle zoom»',
        'dime si es gris', 'hazlo MP4', 'conviértelo en sticker', 'hazlo GIF', 'ponle música',
        '¿Está en blanco y negro?', '¿Qué velocidad tiene?', 'genera una imagen desde cero'
    ]) assert.equal(gifIntent(request), null, request);
});
