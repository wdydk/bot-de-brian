'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { searchMse, validMse } = require('../src/reference-mse');

const direct = 'https://safebooru.org/images/12/' + 'b'.repeat(40) + '.jpg';
const page = 'https://safebooru.org/index.php?page=post&s=view&id=123';

function post(href, id = 123) {
    const tags = new URL(href).searchParams.get('tags').replace(' rating:general', '');
    return { id, tags: tags + (tags.includes('1girl') ? '' : ' 1boy'), status: 'active', rating: 'general',
        file_url: direct.replace('/12/', '/' + id + '/'), width: 1500, height: 2000 };
}

test('MSE mezcla los tres estilos y limita los resultados sin repetir fotos o páginas', async () => {
    const requests = [];
    const items = await searchMse({ fetchImpl: async (href, options) => {
        const first = 100 * (requests.push({ href, options }));
        const posts = Array.from({ length: 12 }, (_, i) => post(href, first + i));
        return Response.json([...posts, ...posts, { ...posts[0], id: first + 12 }, { ...posts[1], file_url: direct }]);
    } });
    assert.equal(requests.length, 3);
    for (const { href, options } of requests) {
        const url = new URL(href);
        assert.equal(url.origin + url.pathname, 'https://safebooru.org/index.php');
        assert.equal(url.searchParams.get('page'), 'dapi');
        assert.match(url.searchParams.get('tags'), / solo rating:general$/);
        assert.doesNotMatch(href, /mse/i);
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
    }
    assert.equal(items.length, 10);
    assert.ok(items.every(validMse));
    assert.equal(new Set(items.map(x => x.page)).size, 10);
    assert.equal(new Set(items.map(x => x.url)).size, 10);
    assert.equal(new Set(items.slice(0, 3).map(x => x.page.split('=').at(-1)[0])).size, 3);
});

test('MSE exige etiquetas, clasificación general, formato vertical y resolución mínima aunque falle otra consulta', async () => {
    let calls = 0;
    const items = await searchMse({ fetchImpl: async href => {
        if (++calls === 1) throw Error('offline');
        if (calls === 2) return new Response('busy', { status: 503 });
        const ok = post(href);
        const invalid = [
            { rating: 'sensitive' }, { rating: null }, { status: 'deleted' }, { has_notes: true },
            { tags: '1boy solo' }, { tags: ok.tags.replace('solo', 'multiple_boys') },
            { width: 899 }, { height: 1199 }, { width: 3000 }, { height: 7000 }, { width: 4000, height: 5000 },
            { file_url: 'https://example.org/a.jpg' },
            ...['text', 'english_text', 'spanish_text', 'meme', 'signature', 'watermark', 'logo', 'character_name',
                'speech_bubble', 'comic', 'magazine_cover', 'translation_request', 'nsfw', 'gore', 'cosplay', 'blurry']
                .map(tag => ({ tags: ok.tags + ' ' + tag }))
        ];
        return Response.json([null, {}, ...invalid.map((changes, i) => ({ ...post(href, i + 1), ...changes })), ok]);
    } });
    assert.deepEqual(items.map(x => x.page), [page]);
});

test('MSE solo admite originales de Safebooru, limita la descarga y respeta la cancelación', async () => {
    assert.ok(validMse({ page, url: direct }));
    for (const url of [direct.replace('https:', 'http:'), direct.replace('.org/', '.org.evil/'), direct.replace('safebooru', 'x@safebooru'),
        direct + '?x=1', direct.replace('.jpg', '.gif'), direct.replace('images', 'thumbnails'), direct.replace('/12/', '/../')]) {
        assert.equal(validMse({ page, url }), false, url);
    }
    assert.equal(validMse({ url: direct, page: page + '&url=evil' }), false);
    assert.deepEqual(await searchMse({ fetchImpl: async href => Response.json([post(href)], {
        headers: { 'content-length': '600000' }
    }) }), []);
    await assert.rejects(searchMse({ signal: AbortSignal.abort() }), { name: 'AbortError' });
});
