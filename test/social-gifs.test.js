'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { attachment, createAnimeGifLoader } = require('../src/social-gifs');

const id = '586f02c9-0a19-4f51-951f-341836ea2f86';
const collection = verb => `https://nekos.best/api/v2/${verb}`;
const clip = verb => `${collection(verb)}/${id}.gif`;
const gifResponse = verb => new Response(attachment(verb).attachment, { headers: { 'content-type': 'image/gif' } });
const title = 'Anime de prueba';

test('anime GIF lookup uses only the three approved routes, coalesces requests and credits the source', async () => {
    const calls = [];
    const load = createAnimeGifLoader({ fetchImpl: async (url, options) => {
        calls.push(url);
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal instanceof AbortSignal);
        const verb = url.split('/')[5];
        if (url === collection(verb)) return Response.json({ results: [{ url: clip(verb), anime_name: title }] });
        assert.equal(url, clip(verb));
        return gifResponse(verb);
    } });
    for (const verb of ['hug', 'kiss', 'slap']) {
        const [first, second] = await Promise.all([load(verb), load(verb)]);
        assert.equal(first.attachment.name, `timmy-${verb}-anime.gif`);
        assert.deepEqual(first.attachment.attachment, attachment(verb).attachment);
        assert.equal(first.credit, `Nekos.best · ${title}`);
        assert.deepEqual(second, first);
        assert.deepEqual(await load(verb), first);
    }
    for (const verb of ['kill', 'ship', 'https://example.com']) assert.equal(await load(verb), null);
    assert.deepEqual(calls, ['hug', 'kiss', 'slap'].flatMap(verb => [collection(verb), clip(verb)]));
});

test('invalid URLs and oversized metadata stay within the approved source and retry after a cooldown', async () => {
    let tick = 0;
    const calls = [];
    const load = createAnimeGifLoader({ now: () => tick, fetchImpl: async url => {
        calls.push(url);
        if (url === collection('hug')) return Response.json({ results: [{ url: 'https://example.com/hug.gif' }] });
        if (url === collection('kiss')) return Response.json({ results: [{ url: clip('slap') }] });
        if (url === collection('slap')) return new Response(new ReadableStream({ start(controller) {
            controller.enqueue(new Uint8Array(16385));
            controller.close();
        } }), { headers: { 'content-type': 'application/json' } });
        assert.fail('Unexpected GIF request');
    } });
    for (const verb of ['hug', 'kiss', 'slap']) {
        assert.equal(await load(verb), null);
        assert.equal(await load(verb), null);
    }
    assert.deepEqual(calls, ['hug', 'kiss', 'slap'].map(collection));
    tick = 60_000;
    assert.equal(await load('hug'), null);
    assert.equal(calls.at(-1), collection('hug'));
    assert.equal(calls.length, 4);
});

test('an invalid download keeps the previously verified clip available', async () => {
    let tick = 0;
    let downloads = 0;
    const load = createAnimeGifLoader({ now: () => tick, fetchImpl: async url => {
        if (url === collection('hug')) return Response.json({ results: [{ url: clip('hug') }] });
        assert.equal(url, clip('hug'));
        if (++downloads === 1) return gifResponse('hug');
        return new Response('not a gif', { headers: { 'content-type': 'image/gif' } });
    } });
    const original = await load('hug');
    assert.ok(original);
    tick = 5 * 60_000;
    assert.deepEqual(await load('hug'), original);
    assert.deepEqual(await load('hug'), original);
    assert.equal(downloads, 2);
});
