'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { imageIntent, shouldClassifyEdit, bustEdit } = require('../src/image-intent');

const userId = '210000000000000001';
const edit = { action: 'edit', format: 'image' };
const generate = { action: 'generate', format: 'image' };
const photo = { hasImage: true };

test('reconoce ajustes del busto sin activar ediciones por preguntas o frases citadas', () => {
    for (const text of [
        'Agrégale más busto', 'Auméntale el busto', '¿Puedes agrandarle el busto?',
        'Timmy agrégale más bulto alos pechos', 'Agrégale más bulto a los pechos',
        'Añade volumen al busto', '¿Podrías añadirle un poco de volumen a sus pechos?',
        'Ajusta el volumen del busto conservando la ropa',
        'Aumenta el tamaño de los pechos', 'Haz que el busto sea más grande',
        'Ajusta las proporciones del busto conservando la ropa y la postura'
    ]) {
        assert.deepEqual(imageIntent(text, photo), edit, text);
        assert.equal(bustEdit(text), true, text);
    }
    assert.equal(bustEdit('Dibuja un busto de mármol'), false);
    assert.equal(bustEdit('Ponle el texto «más busto»'), false);
    assert.equal(imageIntent('¿Cómo aumento el busto?', photo), null);
    assert.equal(imageIntent('No agrandes el busto', photo), null);
});

test('distingue el volumen de audio, preguntas y subtítulos de los retoques corporales', () => {
    for (const text of [
        'Agrégale más volumen a la canción', 'Sube el volumen al 50%', 'Baja el volumen de la música',
        '¿Cómo puedo añadir volumen al busto?', '¿Qué significa un bulto en el pecho?',
        'Explícame cómo agregar más bulto a los pechos', 'No añadas volumen al busto'
    ]) {
        assert.equal(bustEdit(text), false, text);
        assert.equal(imageIntent(text, photo), null, text);
        assert.equal(shouldClassifyEdit(text), false, text);
    }
    const caption = 'Agrégale el texto «añade volumen al busto»';
    assert.equal(bustEdit(caption), false);
    assert.deepEqual(imageIntent(caption, photo), edit);
    assert.equal(imageIntent('Añade volumen al busto y baja el volumen al 50%', photo), null);
});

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
        assert.equal(shouldClassifyEdit(request), false, request);
    }
    for (const request of ['hazlo', 'hazlo mañana', 'hazlo mejor', 'hazlo de nuevo', 'hazlo por favor']) {
        assert.equal(imageIntent(request), null, request);
    }
});

test('la solicitud completa de reencuadre entra directamente al editor con la foto', () => {
    const request = 'Amplía un poco el encuadre para mostrar una mano sosteniendo una flor. Conserva el ángulo desde arriba y la iluminación original.';
    assert.deepEqual(imageIntent(request, photo), edit);
});

test('distingue los cambios visuales de los detalles que se deben conservar', () => {
    for (const request of [
        'Por favor, recorta un poco por la derecha', '¿Me podrías ampliar el encuadre?',
        'Timmy, ¿podrías, por favor, extender el lienzo hacia abajo?',
        'Reencuádralo en vertical sin cambiar la cara', 'Quiero que amplíes los márgenes',
        'Aleja un poco la cámara para que se vea el cuerpo completo.',
        'Retoca las sombras, pero no cambies mi cara', 'Ajusta la iluminación y conserva el ángulo',
        'No cambies la cara, solo amplía el encuadre', 'Sin tocar el rostro, sube el brillo.',
        'Conserva el fondo y la luz. Extiende el encuadre a la izquierda.',
        'Me gustaría que suavizaras la luz, sin modificar la cara.',
        'Deja el rostro igual y aleja la cámara', 'Conserva el rostro y haz que el cielo se vea azul',
        'Amplía el encuadre sin editar el rostro', 'Mantén el ángulo y la luz pero amplía el encuadre',
        'Deja el resto igual pero ponle ropa roja'
    ]) assert.deepEqual(imageIntent(request, photo), edit, request);
});

test('las propuestas indirectas merecen interpretación antes de iniciar una edición', () => {
    for (const request of [
        'Que parezca que la tomaron al amanecer, con las mismas sombras',
        '¿Y si el cielo fuera violeta?', 'Más aire por arriba, misma pose',
        'Me gustaría verla en la playa', 'Vístelo de astronauta',
        'Dale un aire de película de los ochenta', 'Sustituye el fondo por una playa',
        'Un poco más de luz natural', '¿Puedes hacer que el cielo sea naranja?',
        'Quiero que en la foto se vea el coche completo', 'Dale más espacio a la derecha',
        'Me gustaría que esta foto tuviera fondo de playa', 'Me pones una chaqueta de cuero y lentes',
        'Aléjate un poco para que salga el cuerpo completo', 'Recrea esta escena como si fuera de noche'
    ]) {
        assert.equal(imageIntent(request, photo), null, request);
        assert.equal(shouldClassifyEdit(request), true, request);
    }
});

test('no manda consultas, órdenes citadas, negaciones o texto sin instrucción al clasificador', () => {
    for (const request of [
        'hola', '¿Qué ves?', '¿Cómo amplío el encuadre?', 'Describe esta foto',
        'No edites la foto', 'No amplíes el encuadre', 'Conserva la iluminación original',
        '¿Podrías explicarme cómo extender el lienzo?', '¿Me das ideas para cambiar el fondo?',
        'Amplía tu respuesta', 'Extiende tu explicación', 'Amplía la información del fondo',
        '¿Qué color tiene el cielo?', 'Lee el texto del fondo', 'Conviértelo a texto',
        '¿Puedes describirme la iluminación?', '¿Qué opinas del encuadre?',
        '«Amplía el encuadre»', '“Cambia el fondo”', 'Me dijeron «cambia el fondo»',
        'Este es el texto de la foto', '¿Me recomiendas cambiar el encuadre?',
        'Con esta foto dime cuántos años tengo', 'Quisiera saber cómo ampliar esta foto',
        'Haz una lista de las personas en la imagen', 'Pon en palabras lo que ves', '¿Puedes retocar fotos?',
        'Escribe un prompt para ampliar el encuadre', 'Quisiera que me describas el encuadre'
    ]) {
        assert.equal(imageIntent(request, photo), null, request);
        assert.equal(shouldClassifyEdit(request), false, request);
    }
});
