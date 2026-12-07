'use strict';

const { open, rm } = require('node:fs/promises');
const { UserError } = require('./core');
const { parseTikTokLink, TikTokFileTooLarge } = require('./tiktok-media');

const endpoint = 'https://api.apify.com/v2/actors/clockworks~tiktok-video-scraper/run-sync-get-dataset-items?timeout=90&maxTotalChargeUsd=0.01&limit=1';
const dayMs = 24 * 60 * 60 * 1000;

// Never send credentials to arbitrary URLs, even if a provider returns one.
function storedVideoURL(input, videoId) {
    if (typeof input !== 'string' || input.length > 2048) return null;
    try {
        const url = new URL(input);
        if (url.origin !== 'https://api.apify.com' || url.username || url.password || url.search || url.hash) return null;
        const match = /^\/v2\/key-value-stores\/([a-zA-Z0-9_-]{1,100})\/(?:records\/)?(video-[a-zA-Z0-9_-]+\.mp4)$/.exec(url.pathname);
        if (!match || !match[2].endsWith('-' + videoId + '.mp4')) return null;
        return 'https://api.apify.com/v2/key-value-stores/' + match[1] + '/records/' + match[2];
    } catch { return null; }
}

async function boundedJSON(response) {
    if (!response.body) throw new UserError('Apify devolvió una respuesta vacía.');
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 1024 * 1024) throw new UserError('La respuesta de Apify fue demasiado grande.');
            chunks.push(Buffer.from(value));
        }
        try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { throw new UserError('Apify devolvió una respuesta no válida.'); }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

class ApifyTikTok {
    constructor({ token = process.env.APIFY_TOKEN, fetcher = (...args) => fetch(...args), now = Date.now } = {}) {
        this.token = typeof token === 'string' ? token.trim() : '';
        this.fetcher = fetcher;
        this.now = now;
        this.runs = [];
        this.active = false;
    }

    get enabled() { return Boolean(this.token) && process.env.TIKTOK_APIFY_DISABLED !== '1'; }

    async download(post, target, limit) {
        if (!this.enabled) throw new UserError('Apify no está habilitado.');
        const canonical = parseTikTokLink(post.url);
        if (!canonical.videoId || canonical.videoId !== post.videoId) throw new UserError('Enlace de video no válido.');
        if (!Number.isSafeInteger(limit) || limit < 1) throw new UserError('Límite de archivo inválido.');
        const now = this.now();
        this.runs = this.runs.filter(time => now - time < dayMs);
        if (this.active) throw new UserError('Apify está procesando otra descarga.');
        if (this.runs.length >= 10) throw new UserError('Se alcanzó el límite de 10 solicitudes de Apify en 24 horas.');
        this.runs.push(now);
        this.active = true;
        let destination, complete = false;
        try {
            const auth = { Authorization: 'Bearer ' + this.token };
            const response = await this.fetcher(endpoint, {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(100000),
                headers: { ...auth, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    postURLs: [canonical.url], scrapeRelatedVideos: false, resultsPerPage: 1,
                    shouldDownloadVideos: true, shouldDownloadCovers: false,
                    shouldDownloadSlideshowImages: false, downloadSubtitlesOptions: 'NEVER_DOWNLOAD_SUBTITLES'
                })
            });
            if (!response.ok) {
                await response.body?.cancel().catch(() => {});
                if (response.status === 401 || response.status === 403) throw new UserError('Apify rechazó la credencial o los permisos del Actor.');
                if (response.status === 402) throw new UserError('Apify no tiene saldo o alcanzó su límite de consumo.');
                throw new UserError('Apify respondió HTTP ' + response.status + '.');
            }
            const items = await boundedJSON(response);
            const item = Array.isArray(items) && items.length === 1 ? items[0] : null;
            if (!item || item.errorCode || item.error || item.isPrivate || item.privateItem || item.isSensitive) {
                throw new UserError('Apify no encontró un video público descargable.');
            }
            let returned;
            try { returned = parseTikTokLink(item.webVideoUrl); } catch { /* Provider output may be incomplete. */ }
            if (!returned || returned.videoId !== canonical.videoId) throw new UserError('Apify no confirmó que el video corresponda al enlace.');
            const media = storedVideoURL(item.videoMeta?.downloadAddr, canonical.videoId);
            if (!media) throw new UserError('Apify no devolvió un MP4 almacenado válido.');
            const file = await this.fetcher(media, {
                method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
                headers: { ...auth, Accept: 'video/mp4,application/octet-stream', 'Accept-Encoding': 'identity' }
            });
            if (file.status !== 200 || !file.body || /^(?:text\/|application\/(?:json|xml))/i.test(file.headers.get('content-type') || '')) {
                await file.body?.cancel().catch(() => {});
                throw new UserError('Apify no entregó un archivo MP4 válido (HTTP ' + file.status + ').');
            }
            if (Number(file.headers.get('content-length')) > limit) {
                await file.body.cancel().catch(() => {});
                throw new TikTokFileTooLarge();
            }
            destination = await open(target, 'wx', 0o600);
            let bytes = 0;
            for await (const chunk of file.body) {
                bytes += chunk.byteLength;
                if (bytes > limit) throw new TikTokFileTooLarge();
                await destination.writeFile(chunk);
            }
            if (!bytes) throw new UserError('Apify entregó un archivo vacío.');
            complete = true;
            return bytes;
        } catch (error) {
            if (error instanceof UserError) throw error;
            throw new UserError('No pude completar la solicitud a Apify.');
        } finally {
            this.active = false;
            if (destination) {
                await destination.close();
                if (!complete) await rm(target, { force: true });
            }
        }
    }
}

module.exports = { ApifyTikTok, storedVideoURL };
