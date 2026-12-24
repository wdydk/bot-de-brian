'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { searchGifs, validGifURL, validGifPage } = require('../src/reference-gifs');
const { readWeb, safeTerms } = require('../src/reference-web');

const preview = 'https://media1.tenor.com/Abcd1234AAAAe/gato.gif';
const original = 'https://media.tenor.com/m/Abcd1234AAAAC/gato.gif';
const tenor = '/view/gato-789012';
const giphy = 'https://giphy.com/gifs/cat-dancing-IJK123';
const gif = 'https://media2.giphy.com/media/v1.Y2lkPTc3/IJK123/giphy.gif?cid=test';
const card = (page, url, title = '') => '<a href="' + page + '"><img alt="' + title + '" src="' + url + '"></a>';
const html = body => new Response(body, { headers: { 'content-type': 'text/html; charset=UTF-8' } });

test('consulta Tenor y GIPHY, traduce la acción y prioriza la coincidencia más completa', async () => {
    const calls = [];
    const signal = AbortSignal.timeout(3000);
    const items = await searchGifs('Gato bailando!', { signal, fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return url.startsWith('https://tenor.com/')
            ? html('<meta property="og:image" content="' + original + '">' + card(tenor, preview, 'Gato &amp; pez'))
            : html(card(giphy, gif, 'Dancing cat'));
    } });
    assert.deepEqual(calls.map(c => c.url).sort(), ['https://giphy.com/search/cat-dancing', 'https://tenor.com/search/gato-bailando-gifs']);
    for (const { options } of calls) {
        assert.equal(options.signal, signal);
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.accept, 'text/html');
    }
    assert.equal(items.length, 2);
    assert.equal(items[0].provider, 'GIPHY');
    assert.equal(items[0].url, gif);
    assert.equal(items[0].page, giphy);
    assert.deepEqual(items[1], { provider: 'Tenor', title: 'Gato & pez', url: original,
        preview, page: 'https://tenor.com' + tenor });
});

test('si un sitio falla, conserva la alternativa y descarta una imagen principal ajena a la tarjeta', async () => {
    const items = await searchGifs('gato', { fetchImpl: async url => {
        if (url.startsWith('https://giphy.com/')) throw new Error('Unavailable');
        return html('<meta property="og:image" content="' + original.replace('Abcd', 'Other') + '">' +
            card(tenor, preview) + card('/search/gato-gifs', original) + card('/view/video-123', preview + '.mp4'));
    } });
    assert.deepEqual(items.map(item => item.url), [preview]);
    assert.deepEqual(await searchGifs('gato', { fetchImpl: async () => new Response(null, { status: 429 }) }), []);
});

test('excluye duplicados tanto por archivo como por publicación y limita la lista a diez GIFs', async () => {
    const first = card(tenor, preview, 'gato');
    const more = Array.from({ length: 14 }, (_, i) => card('/view/gato-' + i, preview.replace('gato.gif', 'gato-' + i + '.gif'))).join('');
    const items = await searchGifs('gato', { fetchImpl: async url => html(url.startsWith('https://tenor.com/')
        ? first + card(tenor, original) + card('/view/gato-123', preview) + more : '') });
    assert.equal(items.length, 10);
    assert.equal(items[0].url, preview);
    assert.equal(new Set(items.map(i => i.page)).size, 10);
    assert.equal(new Set(items.map(i => i.url)).size, 10);
});

test('filtra términos sensibles antes de buscar y revisa títulos, enlaces y nombres de los archivos', async () => {
    let calls = 0;
    const fetchImpl = async url => {
        calls++;
        return url.startsWith('https://tenor.com/')
            ? html(card(tenor, preview, 'NSFW') + card('/view/gore-123', original))
            : html(card(giphy, gif.replace('giphy.gif', 'hentai.gif')));
    };
    for (const query of ['NSFW', 'erótico', 'rule_34', 'GATO-DESNUDO', 'gore']) {
        assert.equal(safeTerms(query), false);
        assert.deepEqual(await searchGifs(query, { fetchImpl }), []);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await searchGifs('gato', { fetchImpl }), []);
    assert.equal(calls, 2);
});

test('solo admite páginas de GIF individuales y archivos de las CDN autorizadas', () => {
    for (const media of [preview, original, gif, 'https://media.giphy.com/media/IJK123/200w.gif']) assert.ok(validGifURL(media));
    for (const value of [null, 'https://example.org/abcd1234/image.gif', preview.replace('https:', 'http:'),
        preview.replace('media1.', 'user@media1.'), preview.replace('com/', 'com:6666/'), preview.replace('com/', 'com.evil/'),
        original.replace('.gif', '.webp'), gif.replace('media/', 'stickers/'), gif + '#redirect', giphy]) {
        assert.equal(validGifURL(value), false, String(value));
    }
    assert.ok(validGifPage('https://tenor.com' + tenor));
    assert.ok(validGifPage(giphy));
    for (const value of [gif, tenor, 'https://tenor.com/search/gato-gifs', 'https://tenor.com/view/gato',
        'https://giphy.com/stickers/cat', giphy + '?next=evil', giphy.replace('.com/', '.com.evil/')]) {
        assert.equal(validGifPage(value), false, value);
    }
});

test('readWeb comprueba tipo, estado y límite tanto declarado como recibido', async () => {
    const read = response => readWeb(gif, { fetchImpl: async () => response, limit: 6, accept: 'image/gif,image/png' });
    const headers = { 'content-type': 'image/gif' };
    assert.deepEqual(await read(new Response('GIF89a', { headers })), Buffer.from('GIF89a'));
    await assert.rejects(read(html('GIF89a')));
    await assert.rejects(read(new Response('GIF89a', { headers, status: 302 })));
    await assert.rejects(read(new Response('GIF89a', { headers: { ...headers, 'content-length': '7' } })));
    const body = new ReadableStream({ start(controller) {
        controller.enqueue(Buffer.from('GIF89a'));
        controller.enqueue(Buffer.from('!'));
        controller.close();
    } });
    await assert.rejects(read(new Response(body, { headers })));
});

test('omite páginas de búsqueda demasiado grandes sin perder los resultados del otro sitio', async () => {
    const items = await searchGifs('gato', { fetchImpl: async url => url.startsWith('https://tenor.com/')
        ? html(card(tenor, preview) + ' '.repeat(2 * 1024 * 1024)) : html(card(giphy, gif, 'Cat')) });
    assert.deepEqual(items.map(i => i.url), [gif]);
});

test('revisa el título completo antes de acortarlo y no sustituye una vista previa segura por un original inapropiado', async () => {
    const unsafe = original.replace('gato.gif', 'nsfw.gif');
    const second = preview.replace('Abcd', 'Efgh');
    const items = await searchGifs('gato', { fetchImpl: async url => html(url.startsWith('https://tenor.com/')
        ? '<meta property="og:image" content="' + unsafe + '">' + card(tenor, preview, 'Gato')
            + card('/view/gato-234', second, 'Gato '.repeat(30) + 'NSFW')
        : '') });
    assert.deepEqual(items.map(item => item.url), [preview]);
});

test('las rutas de los GIFs no aceptan separadores codificados', () => {
    for (const part of ['%2f', '%2F', '%5c', '%5C']) {
        assert.equal(validGifURL(preview.replace('gato.gif', 'carpeta' + part + 'gato.gif')), false);
    }
});
