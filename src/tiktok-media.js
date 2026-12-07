'use strict';

const { execFile } = require('node:child_process');
const { open, rm } = require('node:fs/promises');
const { promisify } = require('node:util');
const { UserError } = require('./core');

const run = promisify(execFile);
const postHosts = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']);
const shortHosts = new Set(['vm.tiktok.com', 'vt.tiktok.com']);
const cdnDomains = ['tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com', 'tiktokcdn.net'];
const videoCodec = /^(?:h264|avc1|h265|hevc|hvc1|hev1|bytevc1)(?:\.[a-z\d.]+)?$/i;
const audioCodec = /^(?:aac|mp4a(?:\.[\d.]+)?)$/i;

class TikTokFileTooLarge extends UserError {
    constructor() {
        super('El video supera el límite de tamaño del adjunto.');
        this.name = 'TikTokFileTooLarge';
    }
}

function httpsURL(input, maxLength) {
    if (typeof input !== 'string' || input.length > maxLength || !/^https:\/\//i.test(input) || /[\s\\]/u.test(input)) return null;
    try {
        const url = new URL(input);
        if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
    } catch { /* A malformed address is not a media source. */ }
    return null;
}

function parseTikTokLink(input) {
    const url = httpsURL(typeof input === 'string' ? input.trim() : input, 2048);
    if (url && postHosts.has(url.hostname)) {
        const post = /^\/@([a-z\d_.-]{1,100})\/video\/(\d{17,22})\/?$/i.exec(url.pathname);
        if (post) return { url: `https://www.tiktok.com/@${post[1]}/video/${post[2]}`, videoId: post[2] };
        const short = /^\/t\/([a-z\d]{4,32})\/?$/i.exec(url.pathname);
        if (short) return { url: `https://www.tiktok.com/t/${short[1]}/`, videoId: null };
    }
    if (url && shortHosts.has(url.hostname)) {
        const short = /^\/([a-z\d]{4,32})\/?$/i.exec(url.pathname);
        if (short) return { url: `https://${url.hostname}/${short[1]}/`, videoId: null };
    }
    throw new UserError('Usa un enlace HTTPS de un video público de TikTok.');
}

function cdnURL(input) {
    const url = httpsURL(input, 8192);
    if (!url) return null;
    const legacyCdn = cdnDomains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain));
    // TikTok web playback also uses its own numbered webapp CDN hosts.
    // Restrict those hosts to video object paths, not the website or API.
    const webCdn = /^v\d{1,3}-webapp(?:-prime)?(?:\.(?:us|eu))?\.tiktok\.com$/i.test(url.hostname)
        && /(?:^|\/)video\/tos\//.test(url.pathname);
    return legacyCdn || webCdn ? url : null;
}

function isCleanFormat(format) {
    if (!format || format.ext !== 'mp4' || !videoCodec.test(format.vcodec) || !audioCodec.test(format.acodec)) return false;
    if (!cdnURL(format.url) || format.has_watermark || format.watermark || format.has_drm) return false;
    if (format.protocol && format.protocol !== 'https') return false;
    // yt-dlp 2026.12.06 identifies web playback as "play" or codec_resolution_bitrate.
    // Its app parser can overwrite a download ID with a bitrate ID, so also reject download notes.
    if (/watermark|download|unplayable|unsupported|\(api\)/i.test(format.format_note || '')) return false;
    return /^(?:play|(?:h264|h265|hevc|bytevc1)_\d+p_\d+)(?:-\d+)?$/i.test(format.format_id);
}

function selectCleanFormats(info, limit) {
    if (!info || (info._type && info._type !== 'video') || info.is_live || info.age_limit >= 18 ||
        (info.availability && info.availability !== 'public') || (info.live_status && info.live_status !== 'not_live')) {
        throw new UserError('Este enlace no corresponde a un video público disponible.');
    }
    const formats = Array.isArray(info.formats) ? info.formats : [];
    const pixels = format => (format.width || 0) * (format.height || 0);
    return formats.filter(format => isCleanFormat(format) && !(format.filesize > limit))
        .sort((a, b) => pixels(b) - pixels(a) || (b.tbr || 0) - (a.tbr || 0));
}

function summarizeFormats(info, limit) {
    const formats = Array.isArray(info?.formats) ? info.formats : [];
    return {
        total: formats.length,
        trustedCdn: formats.filter(format => cdnURL(format?.url)).length,
        eligible: formats.filter(isCleanFormat).length,
        withinLimit: formats.filter(format => isCleanFormat(format) && !(format.filesize > limit)).length
    };
}

// yt-dlp serializes its anonymous extraction-session cookies as scoped Set-Cookie
// fields. Never accept arbitrary Cookie headers, browser cookies, or user credentials.
function scopedMediaCookie(format, url, originalHost, now = Date.now()) {
    if (url.hostname !== originalHost || typeof format?.cookies !== 'string' || format.cookies.length > 8192 ||
        /[^\x20-\x7e]/.test(format.cookies)) return '';
    const attributes = new Set(['domain', 'path', 'secure', 'expires', 'version', 'httponly', 'samesite', 'max-age']);
    const cookies = [];
    let current;
    for (const raw of format.cookies.split(';')) {
        const part = raw.trim();
        if (!part) continue;
        const split = part.indexOf('=');
        const name = split < 0 ? part : part.slice(0, split).trim();
        const value = split < 0 ? '' : part.slice(split + 1).trim();
        const key = name.toLowerCase();
        if (attributes.has(key)) {
            if (current) current.attrs[key] = value;
            continue;
        }
        current = null;
        // Restrict to ordinary RFC 6265 cookie octets and safe cookie names.
        if (split < 1 || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
            !/^(?:[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*|"[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*")$/.test(value)) continue;
        current = { name, value, attrs: Object.create(null) };
        cookies.push(current);
    }
    return cookies.filter(({ attrs }) => {
        const domain = (attrs.domain || '').toLowerCase().replace(/^\./, '');
        const allowedDomain = ['tiktok.com', ...cdnDomains].some(d => domain === d || domain.endsWith('.' + d));
        if (!allowedDomain || !(url.hostname === domain || url.hostname.endsWith('.' + domain))) return false;
        const path = attrs.path;
        if (!path || !path.startsWith('/') || !(url.pathname === path || (url.pathname.startsWith(path) && (path.endsWith('/') || url.pathname[path.length] === '/')))) return false;
        if (attrs.expires !== undefined && (!/^\d+$/.test(attrs.expires) || Number(attrs.expires) * 1000 <= now)) return false;
        if (attrs['max-age'] !== undefined && Number(attrs['max-age']) <= 0) return false;
        return url.protocol === 'https:';
    }).sort((a,b) => b.attrs.path.length - a.attrs.path.length)
        .map(({name,value}) => name + '=' + value).join('; ');
}

function mediaHeaders(format, postUrl, metadataHeaders) {
    const headers = { Referer: postUrl ? parseTikTokLink(postUrl).url : 'https://www.tiktok.com/', Accept: 'video/mp4,video/*,*/*;q=0.8', 'Accept-Encoding': 'identity' };
    for (const source of [metadataHeaders, format?.http_headers]) {
        if (!source || typeof source !== 'object') continue;
        for (const [name, value] of Object.entries(source)) {
            const key = name.toLowerCase();
            if (key === 'user-agent' && typeof value === 'string' && value.length <= 1024 && /^[\x20-\x7e]+$/.test(value)) headers['User-Agent'] = value;
        }
    }
    return headers;
}

async function downloadVideo(format, targetPath, limit, { fetcher = globalThis.fetch, postUrl, metadataHeaders } = {}) {
    let url = cdnURL(format?.url);
    if (!url) throw new UserError('TikTok no devolvió una dirección multimedia admitida.');
    if (!Number.isSafeInteger(limit) || limit < 1) throw new UserError('El límite de tamaño del adjunto no está disponible.');
    let destination, complete = false;
    try {
        const signal = AbortSignal.timeout(20_000);
        const originalHost = url.hostname;
        const headers = mediaHeaders(format, postUrl, metadataHeaders);
        let response;
        for (let hops = 0; ; hops++) {
            const cookie = scopedMediaCookie(format, url, originalHost);
            const requestHeaders = cookie ? { ...headers, Cookie: cookie } : headers;
            response = await fetcher(url.href, { redirect: 'manual', signal, headers: requestHeaders });
            if (![301, 302, 303, 307, 308].includes(response.status)) break;
            await response.body?.cancel().catch(() => {});
            const location = response.headers.get('location');
            if (!location || hops >= 3) throw new UserError('El CDN devolvió demasiadas redirecciones o una inválida.');
            let next;
            try { next = cdnURL(new URL(location, url).href); } catch { /* Invalid redirect. */ }
            if (!next) throw new UserError('El CDN intentó redirigir fuera de los destinos permitidos.');
            url = next;
        }
        if (response.status !== 200 || !response.body) {
            await response.body?.cancel().catch(() => {});
            if (response.status === 403) console.warn('[TikTok] CDN 403:', { host: url.hostname, sessionCookieSent: Boolean(scopedMediaCookie(format, url, originalHost)) });
            throw new UserError('El CDN de TikTok respondió HTTP ' + response.status + '.');
        }
        if (/^(?:text\/|application\/(?:json|xml))/i.test(response.headers.get('content-type') || '')) {
            await response.body.cancel().catch(() => {});
            throw new UserError('TikTok devolvió texto en lugar de un MP4.');
        }
        if (Number(response.headers.get('content-length')) > limit) {
            await response.body.cancel().catch(() => {});
            throw new TikTokFileTooLarge();
        }
        destination = await open(targetPath, 'wx', 0o600);
        let bytes = 0;
        for await (const chunk of response.body) {
            bytes += chunk.byteLength;
            if (bytes > limit) throw new TikTokFileTooLarge();
            await destination.writeFile(chunk);
        }
        if (bytes === 0) throw new UserError('TikTok devolvió un archivo vacío.');
        complete = true;
        return bytes;
    } catch (error) {
        if (error instanceof UserError) throw error;
        throw new UserError('TikTok no confirmó la descarga del video.');
    } finally {
        if (destination) {
            await destination.close();
            if (!complete) await rm(targetPath, { force: true });
        }
    }
}

async function probeVideo(file) {
    try {
        const { stdout } = await run(process.env.FFPROBE_PATH || 'ffprobe', [
            '-v', 'error', '-max_alloc', '67108864', '-protocol_whitelist', 'file,pipe',
            '-format_whitelist', 'mov', '-f', 'mov', '-i', file,
            '-show_entries', 'stream=codec_type,width,height:stream_disposition=attached_pic:stream_side_data=rotation', '-of', 'json'
        ], { timeout: 6000, maxBuffer: 32 * 1024, shell: false, windowsHide: true });
        const { streams } = JSON.parse(stdout);
        const video = streams?.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
        if (video && Number.isInteger(video.width) && video.width > 0 && Number.isInteger(video.height) && video.height > 0 &&
            streams.some(stream => stream.codec_type === 'audio')) {
            const rotation = video.side_data_list?.find(item => Number.isFinite(item.rotation))?.rotation ?? 0;
            return Math.abs(rotation) % 180 === 90 ? { width: video.height, height: video.width } : { width: video.width, height: video.height };
        }
    } catch { /* Do not expose binary errors or temporary file names to Discord. */ }
    throw new UserError('No pude verificar las dimensiones, el video y el audio del MP4.');
}

module.exports = { parseTikTokLink, selectCleanFormats, summarizeFormats, probeVideo, downloadVideo, scopedMediaCookie, TikTokFileTooLarge };
