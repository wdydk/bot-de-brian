'use strict';

const { open, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { UserError } = require('./core');
const { parseTikTokLink, TikTokFileTooLarge } = require('./tiktok-media');

const api = 'https://api.apify.com/v2';
const endpoint = api + '/actors/clockworks~tiktok-video-scraper/runs?timeout=90&maxTotalChargeUsd=0.01&waitForFinish=60';
const dayMs = 24 * 60 * 60 * 1000;

// Commit before the paid POST. A timeout or crash may still mean a billed run.
function reserveRun(directory, now) {
    let db;
    try {
        if (!directory || !Number.isSafeInteger(now) || now < 0) throw new Error('Invalid budget configuration');
        db = new DatabaseSync(join(directory, 'tiktok-apify.sqlite'), { timeout: 250 });
        db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS reservations (started_at INTEGER NOT NULL) STRICT');
        db.prepare('DELETE FROM reservations WHERE started_at <= ?').run(now - dayMs);
        const { changes } = db.prepare(`
            INSERT INTO reservations (started_at)
            SELECT ? WHERE (SELECT COUNT(*) FROM reservations) < 10
        `).run(now);
        if (changes !== 1) throw new UserError('Se alcanzó el límite de 10 solicitudes de Apify en 24 horas.');
        db.exec('COMMIT');
    } catch (error) {
        if (error instanceof UserError) throw error;
        throw new UserError('No pude confirmar el límite de consumo de Apify. No se solicitó la descarga.');
    } finally {
        db?.close(); // Rolls back any transaction that could not be committed.
    }
}

function resourceId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
}

// Clockworks also stores extensionless records named video-<post ID>.
function isVideoKey(key, videoId, linkedFromPost = false) {
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_@.-]{1,256}$/.test(key)) return false;
    const stem = key.replace(/\.mp4$/i, '');
    if (stem === key && key !== videoId && !(/^video[-_]/i.test(key) && key.endsWith(videoId))) return false;
    if (stem.split(/\D+/).includes(videoId)) return true;
    // An opaque MP4 name is usable only when this exact post links to it.
    return linkedFromPost && stem !== key && !/\d{17,}/.test(stem);
}

// Treat dataset links as hints. Read bytes only from this run's own store.
function storedVideoKey(input, storeId, videoId) {
    if (typeof input !== 'string' || input.length > 4096) return null;
    try {
        const url = new URL(input);
        if (url.origin !== 'https://api.apify.com' || url.username || url.password || url.hash) return null;
        const match = /^\/v2\/key-value-stores\/([^/]+)\/(?:records\/)?([^/]+)$/.exec(url.pathname);
        if (!match || match[1] !== storeId) return null;
        const key = decodeURIComponent(match[2]);
        return isVideoKey(key, videoId, true) ? key : null;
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
    constructor({ token = process.env.APIFY_TOKEN, fetcher = (...args) => fetch(...args), now = Date.now, directory } = {}) {
        this.token = typeof token === 'string' ? token.trim() : '';
        this.fetcher = fetcher;
        this.now = now;
        this.directory = directory;
        this.active = false;
    }

    get enabled() { return Boolean(this.token) && process.env.TIKTOK_APIFY_DISABLED !== '1'; }

    async requestJSON(url, options = {}) {
        const response = await this.fetcher(url, {
            method: 'GET', signal: AbortSignal.timeout(20000), ...options, redirect: 'error',
            headers: { Authorization: 'Bearer ' + this.token, ...options.headers }
        });
        if (response.ok) return boundedJSON(response);
        await response.body?.cancel().catch(() => {});
        if (response.status === 401 || response.status === 403) throw new UserError('Apify rechazó la credencial o el acceso al resultado.');
        if (response.status === 402) throw new UserError('Apify no tiene saldo o alcanzó su límite de consumo.');
        throw new UserError('Apify respondió HTTP ' + response.status + '.');
    }

    async runActor(post) {
        reserveRun(this.directory, this.now());
        const signal = AbortSignal.timeout(105000);
        let { data: run } = await this.requestJSON(endpoint, {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                postURLs: [post.url], scrapeRelatedVideos: false, resultsPerPage: 1,
                shouldDownloadVideos: true, shouldDownloadCovers: false,
                shouldDownloadSlideshowImages: false, downloadSubtitlesOptions: 'NEVER_DOWNLOAD_SUBTITLES'
            })
        });
        if (!resourceId(run?.id)) throw new UserError('Apify no identificó la ejecución del video.');
        if (run.status === 'READY' || run.status === 'RUNNING') {
            // Wait for the same run. A second POST would charge for the video twice.
            const result = await this.requestJSON(api + '/actor-runs/' + run.id + '?waitForFinish=60', { signal });
            if (result.data?.id !== run.id) throw new UserError('Apify no confirmó la ejecución del video.');
            run = result.data;
        }
        if (run.status !== 'SUCCEEDED') throw new UserError('Apify no terminó la descarga del video.');
        if (!resourceId(run.defaultDatasetId) || !resourceId(run.defaultKeyValueStoreId)) {
            throw new UserError('Apify no identificó el almacenamiento de esta descarga.');
        }
        return run;
    }

    async fetchRecord(store, key) {
        return this.fetcher(store + '/records/' + encodeURIComponent(key) + '?attachment=1', {
            method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
            headers: { Authorization: 'Bearer ' + this.token, Accept: 'video/mp4,application/octet-stream', 'Accept-Encoding': 'identity' }
        });
    }

    async findVideo(run, post) {
        const items = await this.requestJSON(api + '/datasets/' + run.defaultDatasetId + '/items?limit=1');
        const item = Array.isArray(items) && items.length === 1 ? items[0] : null;
        if (!item || item.errorCode || item.error || item.isPrivate || item.privateItem || item.isSensitive) {
            throw new UserError('Apify no encontró un video público descargable.');
        }
        let returned;
        try { returned = parseTikTokLink(item.webVideoUrl); } catch { /* Provider output may be incomplete. */ }
        if (returned?.videoId !== post.videoId || (item.id != null && String(item.id) !== post.videoId)) {
            throw new UserError('Apify no confirmó que el video corresponda al enlace.');
        }
        const storeId = run.defaultKeyValueStoreId;
        const store = api + '/key-value-stores/' + storeId;
        const links = [item.videoMeta?.downloadAddr].concat(item.mediaUrls || []);
        const keys = links.map(link => storedVideoKey(link, storeId, post.videoId)).filter(Boolean);
        const hints = [...new Set(keys)].slice(0, 2);
        for (const key of hints) {
            const file = await this.fetchRecord(store, key);
            if (file.status !== 404 && file.status !== 410) return file;
            await file.body?.cancel().catch(() => {});
        }
        const { data } = await this.requestJSON(store + '/keys?limit=1000');
        if (!Array.isArray(data?.items)) throw new UserError('No pude leer la lista de archivos que guardó Apify.');
        const record = data.items.find(entry => isVideoKey(entry?.key, post.videoId) && !hints.includes(entry.key));
        if (!record) throw new UserError('Apify encontró la publicación, pero no tiene un archivo de video disponible para ese enlace.');
        return this.fetchRecord(store, record.key);
    }

    async download(post, target, limit) {
        if (!this.enabled) throw new UserError('Apify no está habilitado.');
        const canonical = parseTikTokLink(post.url);
        if (!canonical.videoId || canonical.videoId !== post.videoId) throw new UserError('Enlace de video no válido.');
        if (!Number.isSafeInteger(limit) || limit < 1) throw new UserError('Límite de archivo inválido.');
        if (this.active) throw new UserError('Apify está procesando otra descarga.');
        this.active = true;
        let destination, complete = false;
        try {
            const run = await this.runActor(canonical);
            const file = await this.findVideo(run, canonical);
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

module.exports = { ApifyTikTok };
