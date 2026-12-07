'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm, stat } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { TikTokDownloads, resolveTikTokPost } = require('../src/tiktok');
const { parseTikTokLink, selectCleanFormats, summarizeFormats, downloadVideo, TikTokFileTooLarge } = require('../src/tiktok-media');

const videoId = '7000000000000000001';
const post = `https://www.tiktok.com/@prueba/video/${videoId}`;
const cdn = 'https://v15m.tiktokcdn-eu.com/video/';

function format(format_id, width, height, properties = {}) {
    return { format_id, width, height, url: cdn + format_id, ext: 'mp4', vcodec: 'h264', acodec: 'aac', ...properties };
}

function info(formats, properties = {}) {
    return { id: videoId, extractor_key: 'TikTok', formats, ...properties };
}

async function makeClip(t, width, height) {
    const directory = await mkdtemp(path.join(tmpdir(), 'timmy-tiktok-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const clip = path.join(directory, 'clip.mp4');
    execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-v', 'error', '-f', 'lavfi', '-i', `color=s=${width}x${height}:r=10`,
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '0.2',
        '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast', '-c:a', 'aac', clip
    ]);
    return readFile(clip);
}

test('TikTok acepta enlaces de video y limita las redirecciones cortas a TikTok', async () => {
    assert.deepEqual(parseTikTokLink(post + '?_t=seguimiento#video'), { url: post, videoId });
    const short = parseTikTokLink('https://vm.tiktok.com/Zabc12345/?_r=1');
    assert.equal(short.url, 'https://vm.tiktok.com/Zabc12345/');
    const visited = [];
    const resolved = await resolveTikTokPost(short, async (url, options) => {
        visited.push(url);
        assert.equal(options.redirect, 'manual');
        return Response.redirect(visited.length === 1 ? 'https://www.tiktok.com/t/Zabc1234/' : post, 302);
    });
    assert.deepEqual(resolved, { url: post, videoId });
    assert.equal(visited.length, 2);
    await assert.rejects(resolveTikTokPost(short, async url => {
        assert.equal(url, short.url);
        return Response.redirect('https://example.org/video.mp4', 302);
    }), /enlace corto/);
    for (const invalid of [post.replace('www.tiktok.com', 'www.tiktok.com.example.org'), post.replace('/video/', '/photo/'),
        post.replace('https:', 'http:'), 'https://www.tiktok.com/@prueba', post.replace('www.tiktok.com', 'user@www.tiktok.com')]) {
        assert.throws(() => parseTikTokLink(invalid), /enlace HTTPS/);
    }
});

test('TikTok adjunta el MP4 original y etiqueta 4K según las dimensiones medidas', async t => {
    const bytes = await makeClip(t, 2160, 3840);
    const best = format('bytevc1_2160p_12000000', 2160, 3840, { vcodec: 'h265' });
    const marked = format('download', 2880, 5120, { format_note: 'watermarked' });
    const videoOnly = format('bytevc1_2880p_15000000', 2880, 5120, { vcodec: 'h265', acodec: 'none' });
    const fromOtherSite = format('play', 2880, 5120, { url: 'https://tiktokcdn.com.example.org/video' });
    const small = format('h264_720p_1500000', 720, 1280);
    const downloader = new TikTokDownloads({
        metadata: async url => { assert.equal(url, post); return info([small, marked, videoOnly, fromOtherSite, best]); },
        fetcher: async (url, options) => {
            assert.equal(url, best.url);
            assert.equal(options.redirect, 'error');
            return new Response(bytes);
        }
    });
    let delivered;
    await downloader.command({ user: { id: 'requester' }, async reply(payload) {
        assert.match(payload.content, /2160 × 3840 \(4K\)/);
        assert.equal(payload.files[0].name, `tiktok-${videoId}.mp4`);
        delivered = payload.files[0].attachment;
        assert.deepEqual(await readFile(delivered), bytes);
    } }, [post]);
    assert.ok(delivered);
    await assert.rejects(stat(delivered), { code: 'ENOENT' });
});

test('TikTok prueba una variante menor si la descarga real supera el límite de Discord', async t => {
    const bytes = await makeClip(t, 160, 284);
    const large = format('h264_2160p_12000000', 2160, 3840);
    const small = format('h264_720p_1500000', 720, 1280);
    const limit = bytes.length + 4;
    const requested = [];
    const downloader = new TikTokDownloads({
        metadata: async () => info([small, large]),
        fetcher: async url => {
            requested.push(url);
            return new Response(url === large.url ? new Uint8Array(limit + 1) : bytes);
        }
    });
    let delivered;
    await downloader.command({ user: { id: 'requester' }, isSlash: true, source: { attachmentSizeLimit: limit }, async reply(payload) {
        delivered = payload.files[0].attachment;
        assert.match(payload.content, /160 × 284\*\*/);
        assert.deepEqual(await readFile(delivered), bytes);
    } }, [post]);
    assert.deepEqual(requested, [large.url, small.url]);
    await assert.rejects(stat(delivered), { code: 'ENOENT' });
});

test('TikTok devuelve el enlace oficial si el post es restringido o solo ofrece una variante marcada', async () => {
    for (const details of [info([format('play', 720, 1280)], { availability: 'private' }),
        info([format('download', 720, 1280, { format_note: 'watermarked' })])]) {
        const downloader = new TikTokDownloads({ metadata: async () => details, fetcher: async () => assert.fail('Descarga no autorizada') });
        const received = await downloader.command({ user: { id: 'requester' }, reply: payload => payload }, [post]);
        assert.ok(received.content.endsWith(`<${post}>`));
        assert.equal(received.files, undefined);
    }
});

test('la descarga rechaza destinos externos y borra un archivo parcial que exceda el límite', async t => {
    const directory = await mkdtemp(path.join(tmpdir(), 'timmy-tiktok-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const file = path.join(directory, 'partial.mp4');
    await assert.rejects(downloadVideo({ url: 'https://example.org/video' }, file, 5, {
        fetcher: async () => assert.fail('No debe consultar un host externo')
    }), /dirección multimedia/);
    const body = new ReadableStream({ start(controller) {
        controller.enqueue(new Uint8Array(4));
        controller.enqueue(new Uint8Array(4));
        controller.close();
    } });
    await assert.rejects(downloadVideo({ url: cdn + 'large' }, file, 5, {
        fetcher: async () => new Response(body)
    }), TikTokFileTooLarge);
    await assert.rejects(stat(file), { code: 'ENOENT' });
});

test('TikTok admite CDN webapp oficial sin aceptar la web, API ni dominios imitadores', async t => {
    const bytes = await makeClip(t, 160, 284);
    const videoPath = '/video/tos/useast2a/clip/';
    const official = [
        'https://v16-webapp-prime.us.tiktok.com' + videoPath,
        'https://v19-webapp-prime.us.tiktok.com' + videoPath,
        'https://v16-webapp-prime.tiktok.com' + videoPath,
        'https://v16-webapp.tiktok.com/hash/expiry' + videoPath
    ];
    const denied = [
        'https://www.tiktok.com' + videoPath,
        'https://v16-webapp-prime.us.tiktok.com.example.org' + videoPath,
        'https://v16-webapp-prime.us.tiktok.com/api/video/',
        'https://v16-webapp-prime.us.tiktok.com:8443' + videoPath,
        'https://user@v16-webapp-prime.us.tiktok.com' + videoPath
    ];
    const good = official.map(url => format('play', 160, 284, { url }));
    const bad = denied.map(url => format('play', 160, 284, { url }));
    const marked = format('download', 160, 284, { url: official[0], format_note: 'watermarked' });
    const details = info([...good, ...bad, marked]);
    assert.deepEqual(selectCleanFormats(details, Infinity), good);
    assert.deepEqual(summarizeFormats(details, Infinity), { total: 10, trustedCdn: 5, eligible: 4, withinLimit: 4 });
    const downloader = new TikTokDownloads({
        metadata: async () => details,
        fetcher: async url => {
            assert.equal(url, official[0]);
            return new Response(bytes);
        }
    });
    let delivered = false;
    await downloader.command({ user: { id: 'requester' }, async reply(payload) {
        assert.equal(payload.files[0].name, `tiktok-${videoId}.mp4`);
        assert.deepEqual(await readFile(payload.files[0].attachment), bytes);
        delivered = true;
    } }, [post]);
    assert.equal(delivered, true);
});
