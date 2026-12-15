'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { DatabaseSync } = require('node:sqlite');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { ApifyTikTok } = require('../src/tiktok-apify');
const { TikTokDownloads } = require('../src/tiktok');
const { TikTokFileTooLarge } = require('../src/tiktok-media');

const videoId = '7000000000000000001';
const post = { videoId, url: 'https://www.tiktok.com/@prueba/video/' + videoId };
const api = 'https://api.apify.com/v2';
const run = { id: 'testRun', status: 'SUCCEEDED', defaultDatasetId: 'testDataset', defaultKeyValueStoreId: 'abc123' };
const dataset = api + '/datasets/testDataset/items?limit=1';
const store = api + '/key-value-stores/abc123';
const keys = store + '/keys?limit=1000';
const record = store + '/records/video-test-' + videoId + '.mp4';
const row = { id: videoId, webVideoUrl: post.url, videoMeta: { downloadAddr: record } };
const bytes = new Uint8Array([1,2,3,4]);
const token = 'test-only-token';

async function target(t) {
    const dir = await mkdtemp(path.join(tmpdir(), 'timmy-apify-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return path.join(dir, 'file.mp4');
}

function provider(file, onRead, { start = run, now } = {}) {
    const calls = [];
    const service = new ApifyTikTok({ token, now, directory: path.dirname(file), fetcher: async (url, options) => {
        calls.push({ url, method: options.method });
        assert.equal(new URL(url).origin, 'https://api.apify.com');
        assert.equal(options.headers.Authorization, 'Bearer ' + token);
        assert.equal(options.redirect, 'error');
        if (options.method === 'GET') return onRead(url);
        assert.equal(options.method, 'POST');
        const endpoint = new URL(url);
        assert.equal(endpoint.pathname, '/v2/actors/clockworks~tiktok-video-scraper/runs');
        assert.equal(endpoint.searchParams.get('maxTotalChargeUsd'), '0.01');
        assert.equal(endpoint.searchParams.get('timeout'), '90');
        assert.equal(endpoint.searchParams.get('waitForFinish'), '60');
        const input = JSON.parse(options.body);
        assert.deepEqual(input.postURLs, [post.url]);
        assert.equal(input.shouldDownloadVideos, true);
        assert.equal(input.scrapeRelatedVideos, false);
        assert.equal(input.downloadSubtitlesOptions, 'NEVER_DOWNLOAD_SUBTITLES');
        return Response.json({ data: start });
    }});
    return { service, calls };
}

test('Apify waits for the same capped run and reads its MP4 as an attachment', async t => {
    const file = await target(t);
    const poll = api + '/actor-runs/testRun?waitForFinish=60';
    const { service, calls } = provider(file, url => {
        if (url === poll) return Response.json({ data: run });
        if (url === dataset) return Response.json([row]);
        assert.equal(url, record + '?attachment=1');
        return new Response(bytes, { headers: { 'Content-Type': 'video/mp4' } });
    }, { start: { id: run.id, status: 'RUNNING' } });
    assert.equal(await service.download(post, file, 20), 4);
    assert.deepEqual(await readFile(file), Buffer.from(bytes));
    assert.deepEqual(calls.map(c => c.method), ['POST', 'GET', 'GET', 'GET']);
});

test('Apify stops on an unsuccessful run or invalid storage IDs before requesting further data', async t => {
    for (const start of [{ ...run, status: 'FAILED' }, { ...run, defaultKeyValueStoreId: '../anotherStore' }]) {
        const file = await target(t);
        const { service, calls } = provider(file, () => assert.fail('unexpected read'), { start });
        await assert.rejects(service.download(post, file, 20), /no terminó|no identificó el almacenamiento/);
        assert.equal(calls.length, 1);
    }
});

test('Apify reads signed and extensionless video records from mediaUrls without forwarding their query', async t => {
    const shortRecord = store + '/records/video-' + videoId;
    for (const mediaUrls of [shortRecord + '?signature=example', [store + '/records/cover-' + videoId + '.jpg', shortRecord + '?signature=example']]) {
        const file = await target(t);
        const { service } = provider(file, url => {
            if (url === dataset) return Response.json([{ ...row, videoMeta: { downloadAddr: 'https://www.tiktok.com/' }, mediaUrls }]);
            assert.equal(url, shortRecord + '?attachment=1');
            return new Response(bytes);
        });
        assert.equal(await service.download(post, file, 20), bytes.length);
    }
});

test('Apify accepts an opaque MP4 filename only when the matching post links to it in its own store', async t => {
    const file = await target(t);
    const clip = store + '/records/clip.mp4';
    const { service } = provider(file, url => {
        if (url === dataset) return Response.json([{ ...row, videoMeta: { downloadAddr: clip + '?signature=example' } }]);
        assert.equal(url, clip + '?attachment=1');
        return new Response(bytes);
    });
    assert.equal(await service.download(post, file, 20), bytes.length);
});

test('Apify recovers missing or stale links from the same run without a second paid call', async t => {
    const key = 'video-@user.name-' + videoId;
    for (const item of [{ ...row, videoMeta: null }, row]) {
        const file = await target(t);
        const { service, calls } = provider(file, url => {
            if (url === dataset) return Response.json([item]);
            if (url === record + '?attachment=1') return new Response(null, { status: 404 });
            if (url === keys) return Response.json({ data: { items: [
                { key: 'INPUT' }, { key: 'cover-' + videoId + '.jpeg' }, { key: 'video-7000000000000000002.mp4' },
                { key, recordPublicUrl: 'https://example.org/ignored.mp4' }
            ] } });
            assert.equal(url, store + '/records/' + encodeURIComponent(key) + '?attachment=1');
            return new Response(bytes);
        });
        await service.download(post, file, 20);
        assert.equal(calls.filter(c => c.method === 'POST').length, 1);
    }
});

test('Apify rejects private or mismatched results before accessing storage', async t => {
    for (const result of [
        { ...row, errorCode: 'POST_NOT_FOUND_OR_PRIVATE' },
        { ...row, webVideoUrl: post.url.replace(videoId, '7000000000000000002') },
        { ...row, id: '7000000000000000002' }
    ]) {
        const file = await target(t);
        const { service, calls } = provider(file, url => {
            assert.equal(url, dataset);
            return Response.json([result]);
        });
        await assert.rejects(service.download(post, file, 20), /no encontró|no confirmó/);
        assert.equal(calls.length, 2);
        await assert.rejects(stat(file), { code: 'ENOENT' });
    }
});

test('Apify never reads foreign stores, unrelated IDs or non-video records', async t => {
    const file = await target(t);
    const badLinks = [
        record.replace('api.apify.com', 'example.org'), record.replace('api.apify.com', 'user@api.apify.com'),
        record.replace('https:', 'http:'), record.replace('abc123', 'anotherStore'),
        record.replace(videoId, videoId + '2'), record.replace('.mp4', '.jpg'),
        record.replace('/records/video', '/records/hidden%2Fvideo')
    ];
    const { service, calls } = provider(file, url => {
        if (url === dataset) return Response.json([{ ...row, videoMeta: null, mediaUrls: badLinks }]);
        assert.equal(url, keys);
        return Response.json({ data: { items: [{ key: 'INPUT' }, { key: 'clip.mp4' }, { key: 'video-' + videoId + '.jpg' }, { key: 'video-' + videoId + '2.mp4' }] } });
    });
    await assert.rejects(service.download(post, file, 20), /no tiene un archivo de video/);
    assert.equal(calls.length, 3);
    await assert.rejects(stat(file), { code: 'ENOENT' });
});

test('Apify limits usage to 10 requests per rolling day and cleans oversized media', async t => {
    const file = await target(t);
    const { service, calls } = provider(file, url => {
        if (url === dataset) return Response.json([row]);
        assert.equal(url, record + '?attachment=1');
        return new Response(bytes);
    }, { now: () => 100 });
    for (let i = 0; i < 10; i++) {
        await assert.rejects(service.download(post, file, 2), TikTokFileTooLarge);
        await assert.rejects(stat(file), { code: 'ENOENT' });
    }
    await assert.rejects(service.download(post, file, 2), /10 solicitudes/);
    assert.equal(calls.filter(c => c.method === 'POST').length, 10);
});

test('Apify shares the last daily reservation across instances, restarts and failed requests', async t => {
    const file = await target(t);
    let time = 100;
    const create = () => provider(file, () => assert.fail('unexpected read'), {
        now: () => time, start: { ...run, status: 'FAILED' }
    });
    const first = create(), second = create();
    for (let i = 0; i < 9; i++) {
        await assert.rejects(first.service.download(post, file, 20), /no terminó/);
        time++;
    }
    const results = await Promise.allSettled([first, second].map(p => p.service.download(post, file, 20)));
    assert.equal(results.filter(r => /10 solicitudes/.test(r.reason?.message)).length, 1);
    assert.equal(results.filter(r => /no terminó/.test(r.reason?.message)).length, 1);
    assert.equal(first.calls.length + second.calls.length, 10);
    const restarted = create();
    time = 100 + 24 * 60 * 60 * 1000 - 1;
    await assert.rejects(restarted.service.download(post, file, 20), /10 solicitudes/);
    assert.equal(restarted.calls.length, 0);
    time++;
    await assert.rejects(restarted.service.download(post, file, 20), /no terminó/);
    await assert.rejects(restarted.service.download(post, file, 20), /10 solicitudes/);
    assert.equal(restarted.calls.length, 1);
});

test('Apify never calls the provider without a writable, unlocked usage database', async t => {
    const file = await target(t);
    let posts = 0;
    const fetcher = async () => { posts++; throw new Error('unexpected network request'); };
    const check = async directory => {
        const service = new ApifyTikTok({ token, directory, fetcher });
        await assert.rejects(service.download(post, file, 20), /No pude confirmar el límite/);
    };
    await check(undefined);
    await check(path.join(path.dirname(file), 'missing'));
    const ledger = path.join(path.dirname(file), 'tiktok-apify.sqlite');
    const locked = new DatabaseSync(ledger);
    try {
        locked.exec('BEGIN IMMEDIATE');
        await check(path.dirname(file));
    } finally { locked.close(); }
    await writeFile(ledger, 'corrupt SQLite database');
    await check(path.dirname(file));
    assert.equal(posts, 0);
});

test('Timmy invokes Apify only for a public video with a direct 403, then attaches validated media', async () => {
    let fallbacks = 0;
    const info = { id: videoId, extractor_key: 'TikTok', formats: [{
        format_id: 'play', ext: 'mp4', vcodec: 'h264', acodec: 'aac',
        url: 'https://v15m.tiktokcdn-eu.com/video/test', width: 720, height: 1280
    }] };
    const apify = { enabled: true, async download(p, file) {
        assert.deepEqual(p, post); fallbacks++; await writeFile(file, bytes);
    }};
    const ctx = { user: { id: 'user' }, async reply(payload) {
        assert.match(payload.content, /Apify/);
        assert.match(payload.content, /marca de agua no verificada/);
        assert.deepEqual(await readFile(payload.files[0].attachment), Buffer.from(bytes));
        return payload;
    }};
    const bot = new TikTokDownloads({ metadata: async () => info,
        fetcher: async () => new Response(null, { status: 403 }), apify,
        probe: async () => ({ width: 720, height: 1280 }) });
    const payload = await bot.command(ctx, [post.url]);
    assert.equal(payload.files[0].name, 'tiktok-' + videoId + '.mp4');
    await assert.rejects(stat(payload.files[0].attachment), { code: 'ENOENT' });
    const privateBot = new TikTokDownloads({ metadata: async () => ({ ...info, availability: 'private' }), apify });
    const denied = await privateBot.command({ user: { id: 'user' }, reply: p => p }, [post.url]);
    assert.equal(denied.files, undefined);
    assert.equal(fallbacks, 1);
});
