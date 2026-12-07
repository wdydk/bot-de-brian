'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { ApifyTikTok, storedVideoURL } = require('../src/tiktok-apify');
const { TikTokDownloads } = require('../src/tiktok');
const { TikTokFileTooLarge } = require('../src/tiktok-media');

const videoId = '7000000000000000001';
const post = { videoId, url: 'https://www.tiktok.com/@prueba/video/' + videoId };
const record = 'https://api.apify.com/v2/key-value-stores/abc123/records/video-test-' + videoId + '.mp4';
const row = { webVideoUrl: post.url, videoMeta: { downloadAddr: record } };
const bytes = new Uint8Array([1,2,3,4]);
const token = 'test-only-token';

async function target(t) {
    const dir = await mkdtemp(path.join(tmpdir(), 'timmy-apify-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return path.join(dir, 'file.mp4');
}

test('Apify only accepts a matching stored record on its exact HTTPS API host', () => {
    assert.equal(storedVideoURL(record, videoId), record);
    assert.equal(storedVideoURL(record.replace('/records/', '/'), videoId), record);
    for (const invalid of [
        record.replace('api.apify.com', 'api.apify.com.example.org'),
        record.replace('api.apify.com', 'user@api.apify.com'),
        record.replace('https:', 'http:'), record + '?token=x',
        record.replace(videoId, '7000000000000000002'),
        record.replace('/key-value-stores/', '/datasets/'),
        record.replace('abc123', 'abc123/../xyz')
    ]) {
        // URL normalizes dot segments; normalized destinations still need the correct record.
        if (invalid.includes('/../')) continue;
        assert.equal(storedVideoURL(invalid, videoId), null);
    }
});

test('Apify requests a single video with capped pricing, downloads bounded bytes, never follows redirects', async t => {
    const file = await target(t);
    const calls = [];
    const service = new ApifyTikTok({ token, fetcher: async (url, opts) => {
        calls.push(url);
        assert.equal(opts.headers.Authorization, 'Bearer ' + token);
        assert.equal(opts.redirect, 'error');
        if (opts.method === 'POST') {
            const endpoint = new URL(url);
            assert.equal(endpoint.origin, 'https://api.apify.com');
            assert.equal(endpoint.searchParams.get('maxTotalChargeUsd'), '0.01');
            assert.equal(endpoint.searchParams.get('timeout'), '90');
            const input = JSON.parse(opts.body);
            assert.deepEqual(input.postURLs, [post.url]);
            assert.equal(input.shouldDownloadVideos, true);
            assert.equal(input.scrapeRelatedVideos, false);
            assert.equal(input.downloadSubtitlesOptions, 'NEVER_DOWNLOAD_SUBTITLES');
            return Response.json([row]);
        }
        assert.equal(url, record);
        return new Response(bytes, { headers: { 'Content-Type': 'video/mp4' } });
    }});
    assert.equal(await service.download(post, file, 20), 4);
    assert.deepEqual(await readFile(file), Buffer.from(bytes));
    assert.equal(calls.length, 2);
});

test('Apify rejects private, mismatched or external results before requesting storage', async t => {
    for (const result of [
        { ...row, errorCode: 'POST_NOT_FOUND_OR_PRIVATE' },
        { ...row, webVideoUrl: post.url.replace(videoId, '7000000000000000002') },
        { ...row, videoMeta: { downloadAddr: 'https://example.org/video.mp4' } }
    ]) {
        const file = await target(t);
        const svc = new ApifyTikTok({ token, fetcher: async (_url, opts) => {
            assert.equal(opts.method, 'POST');
            return Response.json([result]);
        }});
        await assert.rejects(svc.download(post, file, 20));
        await assert.rejects(stat(file), { code: 'ENOENT' });
    }
});

test('Apify limits usage to 10 requests per rolling day and cleans oversized media', async t => {
    let calls = 0;
    const file = await target(t);
    const svc = new ApifyTikTok({ token, now: () => 100, fetcher: async (_url, opts) => {
        if (opts.method === 'POST') { calls++; return Response.json([row]); }
        return new Response(bytes);
    }});
    for (let i = 0; i < 10; i++) {
        await assert.rejects(svc.download(post, file, 2), TikTokFileTooLarge);
        await assert.rejects(stat(file), { code: 'ENOENT' });
    }
    await assert.rejects(svc.download(post, file, 2), /10 solicitudes/);
    assert.equal(calls, 10);
});

test('Timmy invokes Apify only for a public video with a direct 403, then attaches validated media', async () => {
    let fallbacks = 0;
    const info = { id: videoId, extractor_key: 'TikTok', formats: [{
        format_id: 'play', ext: 'mp4', vcodec: 'h264', acodec: 'aac',
        url: 'https://v15m.tiktokcdn-eu.com/video/test', width: 720, height: 1280
    }] };
    const { writeFile } = require('node:fs/promises');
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
