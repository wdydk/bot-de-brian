'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { searchImages, validImageURL, validImagePage } = require('../src/reference-images');

const direct = 'https://upload.wikimedia.org/wikipedia/en/7/71/Franxx_Zero_Two.jpg';
const thumb = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/Cosplay_Zero_Two.jpg/60px-Cosplay_Zero_Two.jpg';
const wiki = (...pages) => Response.json({ query: { pages } });
const image = (title, source, id = 1) => ({ title, pageid: id, index: id, thumbnail: { source } });

test('encuentra al personaje antes que el cosplay y omite coincidencias de otras obras', async () => {
    const calls = [];
    const items = await searchImages('Zero Two', { fetchImpl: async (href, options) => {
        const url = new URL(href);
        calls.push({ url, options });
        if (url.hostname === 'es.wikipedia.org') return wiki(image('Zero Two', thumb));
        if (url.hostname === 'en.wikipedia.org') return wiki(
            { ...image('Zero Two', direct + '?utm_source=en.wikipedia.org'), description: 'Fictional character in Darling in the Franxx' },
            image('Moon Zero Two', direct.replace('Franxx_Zero_Two', 'MoonFilm'), 2)
        );
        return Response.json({ pages: [] });
    } });
    assert.equal(calls.length, 3);
    for (const { url, options } of calls) {
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
        assert.equal(url.searchParams.get('gsrsearch') || url.searchParams.get('q'), 'Zero Two');
        assert.ok(['https://es.wikipedia.org', 'https://en.wikipedia.org', 'https://commons.wikimedia.org'].includes(url.origin));
    }
    assert.equal(items.length, 2);
    assert.deepEqual(items[0], { title: 'Zero Two', url: direct, provider: 'Wikipedia (en)', page: 'https://en.wikipedia.org/?curid=1' });
    assert.equal(items[1].url, thumb);
});

test('prioriza el artículo en español para búsquedas generales y elimina duplicados', async () => {
    const cat = 'https://upload.wikimedia.org/wikipedia/commons/4/4c/Blackcat-Lilith.jpg';
    const items = await searchImages('gato negro', { fetchImpl: async href => {
        if (href.startsWith('https://es.')) return wiki(image('Gato negro', cat));
        if (href.startsWith('https://en.')) return wiki(image('Gato Negro', direct.replace('Franxx_Zero_Two', 'Gato_Negro_cover')));
        return Response.json({ pages: [{ title: 'File:Gato negro.jpg', id: 7, thumbnail: { url: cat } }] });
    } });
    assert.equal(items[0].url, cat);
    assert.equal(items.length, 2);
});

test('Commons sigue disponible si Wikipedia falla y devuelve como máximo ocho miniaturas de 960 px', async () => {
    const items = await searchImages('atardecer en la playa', { fetchImpl: async href => {
        if (href.startsWith('https://en.')) throw new Error('provider unavailable');
        if (href.startsWith('https://es.')) return new Response('not JSON', { status: 503 });
        return Response.json({ pages: Array.from({ length: 12 }, (_, n) => ({
            title: 'File:Playa ' + n + '.jpg', id: n + 1,
            thumbnail: { url: thumb.replaceAll('Cosplay_Zero_Two', 'Playa_' + n).replace('https:', '') + '?utm_source=commons' }
        })) });
    } });
    assert.equal(items.length, 8);
    for (const item of items) {
        assert.match(item.url, /\/960px-Playa_\d+\.jpg$/);
        assert.ok(validImageURL(item.url) && validImagePage(item.page));
    }
});

test('bloquea consultas sensibles, enlaces y resultados con metadatos inapropiados', async () => {
    let calls = 0;
    const fetchImpl = async () => {
        calls++;
        return wiki(image('Desnudo', direct), image('Obra', direct.replace('Franxx_Zero_Two', 'NSFW_photo')),
            { ...image('Obra', direct), description: 'Adult entertainment' }, image('Obra', 'https://example.org/abc.jpg'));
    };
    for (const q of ['NSFW', 'contenido explícito XXX', 'https://example.org', ' ', 'a'.repeat(161)]) {
        assert.deepEqual(await searchImages(q, { fetchImpl }), []);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await searchImages('obra', { fetchImpl }), []);
});

test('rechaza metadatos sobredimensionados y respeta la cancelación del solicitante', async () => {
    const page = image('Zero Two', direct);
    const fetchImpl = async href => href.startsWith('https://en.')
        ? Response.json({ query: { pages: [page] } }, { headers: { 'content-length': '500000' } })
        : Response.json({ query: { pages: [page] }, padding: 'A'.repeat(300000) });
    assert.deepEqual(await searchImages('Zero Two', { fetchImpl }), []);
    await assert.rejects(searchImages('Zero Two', { fetchImpl, signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('solo admite rutas directas de imágenes y enlaces de artículo de Wikimedia', () => {
    for (const url of [direct, thumb, direct.replace('.jpg', '.WEBP'), direct.replace('.jpg', '.png')]) assert.ok(validImageURL(url));
    for (const url of [null, direct.replace('https:', 'http:'), direct.replace('upload.', 'evil@upload.'),
        direct.replace('.org/', '.org.evil/'), direct.replace('.org/', '.org:5000/'), direct.replace('/en/', '/en/../en/'),
        direct.replace('Franxx', 'foo%2fbar'), direct.replace('Franxx', 'foo%252fbar'), direct + '?next=evil',
        direct.replace('.jpg', '.gif'), direct.replace('.jpg', '.svg'), thumb.replace('/thumb/', '/wrong/')]) {
        assert.equal(validImageURL(url), false, String(url));
    }
    assert.ok(validImagePage('https://es.wikipedia.org/?curid=123'));
    for (const value of ['https://es.wikipedia.org/?curid=1&url=evil', 'https://en.wikipedia.org.evil/?curid=2', 'https://commons.wikimedia.org/?curid=0']) {
        assert.equal(validImagePage(value), false);
    }
});
