'use strict';

const { execFile } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { ExpiringCache, UserError } = require('./core');
const { parseTikTokLink, selectCleanFormats, summarizeFormats, downloadVideo, probeVideo, TikTokFileTooLarge } = require('./tiktok-media');

const { ApifyTikTok } = require('./tiktok-apify');

const exec = promisify(execFile);
const MiB = 1024 * 1024;
const defaultLimit = 20 * MiB;
const maximumLimit = 32 * MiB;
const maxVariants = 3;
const quiet = { parse: [], repliedUser: false };

async function resolveTikTokPost(link, fetcher) {
    if (!link.videoId) {
        const signal = AbortSignal.timeout(8000);
        try {
            for (let hops = 0; hops < 4 && !link.videoId; hops++) {
                const response = await fetcher(link.url, { redirect: 'manual', signal });
                await response.body?.cancel().catch(() => {});
                const location = response.headers.get('location');
                if (!location || ![301, 302, 303, 307, 308].includes(response.status)) break;
                link = parseTikTokLink(new URL(location, link.url).href);
            }
        } catch {
            throw new UserError('No pude abrir el enlace corto. Copia el enlace completo del video desde TikTok.');
        }
    }
    if (!link.videoId) throw new UserError('No pude encontrar el video. Copia su enlace completo desde TikTok.');
    return link;
}

async function extractMetadata(url) {
    const executable = process.env.TIKTOK_YTDLP_PATH || '/opt/timmy/yt-dlp-tiktok';
    try {
        const { stdout } = await exec(executable, [
            '--ignore-config', '--no-plugin-dirs', '--no-cookies', '--no-cookies-from-browser',
            '--no-cache-dir', '--no-js-runtimes', '--no-remote-components', '--use-extractors', '^TikTok$',
            '--no-playlist', '--no-check-formats', '--skip-download', '--dump-single-json', '--no-warnings',
            '--socket-timeout', '8', '--retries', '0', '--extractor-retries', '0', '--', url
        ], {
            timeout: 18000,
            killSignal: 'SIGKILL',
            maxBuffer: 1024 * 1024,
            windowsHide: true,
            env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' }
        });
        return JSON.parse(stdout);
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'EACCES') {
            throw new UserError('La descarga de TikTok todavía no está habilitada en esta instancia de Timmy.');
        }
        if (error.stderr?.includes('Your IP address is blocked from accessing this post')) {
            throw new UserError('TikTok restringió el acceso al video desde el servidor de Timmy.');
        }
        throw new UserError('TikTok no devolvió un video público disponible. Prueba abrir el enlace original.');
    }
}

function fileLimit(ctx) {
    const value = ctx.isSlash && ctx.source?.attachmentSizeLimit;
    return Number.isSafeInteger(value) && value > 0 ? Math.min(value, maximumLimit) : defaultLimit;
}

function sourceReply(ctx, message, url) {
    return ctx.reply({ content: message + '\nVer en TikTok: <' + url + '>', allowedMentions: quiet });
}

class TikTokDownloads {
    constructor({ metadata = extractMetadata, fetcher = (...args) => fetch(...args),
        download = downloadVideo, probe = probeVideo, directory, apify = new ApifyTikTok({ directory }) } = {}) {
        this.metadata = metadata;
        this.fetcher = fetcher;
        this.download = download;
        this.probe = probe;
        this.apify = apify;
        this.active = new Set();
        this.cooldown = new ExpiringCache(15000, 1000);
    }

    async command(ctx, args) {
        if (args.length !== 1) throw new UserError('Envía un enlace de video con /tiktok o >tiktok.');
        const link = parseTikTokLink(args[0]);
        const userId = ctx.user.id;
        if (this.active.has(userId) || this.cooldown.get(userId)) {
            throw new UserError('Espera unos segundos antes de volver a pedir una descarga.');
        }
        if (this.active.size >= 2) throw new UserError('Timmy ya está procesando dos descargas. Intenta en unos segundos.');
        this.active.add(userId);
        this.cooldown.set(userId, true);
        let directory;
        try {
            const post = await resolveTikTokPost(link, this.fetcher);
            let info;
            try {
                info = await this.metadata(post.url);
            } catch (error) {
                if (!(error instanceof UserError)) throw error;
                return await sourceReply(ctx, error.message, post.url);
            }

            if (info?.extractor_key !== 'TikTok' || info.id !== post.videoId || info.is_live || info.live_status === 'is_live') {
                return await sourceReply(ctx, 'Timmy no encontró un video público descargable en ese enlace.', post.url);
            }
            const limit = fileLimit(ctx);
            let variants;
            try {
                variants = selectCleanFormats(info, limit);
            } catch (error) {
                if (!(error instanceof UserError)) throw error;
                return await sourceReply(ctx, error.message, post.url);
            }
            if (!variants.length) {
                console.warn('[TikTok] Sin variante compatible:', summarizeFormats(info, limit));
                const message = selectCleanFormats(info, Infinity).length
                    ? 'Las versiones disponibles son demasiado grandes para adjuntar en Discord.'
                    : 'TikTok no devolvió una variante de reproducción que Timmy pueda adjuntar sin marca de agua.';
                return await sourceReply(ctx, message, post.url);
            }

            directory = await mkdtemp(path.join(tmpdir(), 'timmy-tiktok-'));
            let tooLarge = false;
            const failures = [];
            for (const [index, variant] of variants.slice(0, maxVariants).entries()) {
                const file = path.join(directory, 'variant-' + index + '.mp4');
                let dimensions, stage = 'descarga';
                try {
                    await this.download(variant, file, limit, { fetcher: this.fetcher, postUrl: post.url, metadataHeaders: info.http_headers });
                    stage = 'validación MP4';
                    dimensions = await this.probe(file);
                } catch (error) {
                    if (!(error instanceof UserError)) throw error;
                    if (error instanceof TikTokFileTooLarge) tooLarge = true;
                    failures.push(stage + ': ' + error.message);
                    console.warn('[TikTok] Falló variante:', { attempt: index + 1, stage, host: new URL(variant.url).hostname, reason: error.message });
                    await rm(file, { force: true });
                    continue;
                }

                const { width, height } = dimensions;
                const uhd = Math.min(width, height) >= 2160 && Math.max(width, height) >= 3840 ? ' (4K)' : '';
                try {
                    return await ctx.reply({
                        content: 'Resolución del archivo: **' + width + ' × ' + height + uhd + '**\nVer en TikTok: <' + post.url + '>',
                        files: [{ attachment: file, name: 'tiktok-' + post.videoId + '.mp4' }],
                        allowedMentions: quiet
                    });
                } catch (error) {
                    if (error.code !== 40005 && error.code !== 50045 && error.status !== 413) throw error;
                    tooLarge = true;
                    await rm(file, { force: true });
                }
            }
            // Only after the public-video checks have passed and a direct download
            // failed with 403. Never invoke the paid fallback for private posts,
            // missing metadata, or merely oversized files.
            if (!tooLarge && this.apify.enabled && failures.some(reason => reason.startsWith('descarga:') && reason.includes('HTTP 403'))) {
                const file = path.join(directory, 'apify.mp4');
                try {
                    await this.apify.download(post, file, limit);
                    const { width, height } = await this.probe(file);
                    const uhd = Math.min(width, height) >= 2160 && Math.max(width, height) >= 3840 ? ' (4K)' : '';
                    console.info('[TikTok] MP4 validado mediante Apify');
                    return await ctx.reply({
                        content: 'Resolución del archivo: **' + width + ' × ' + height + uhd + '**\nFuente: Apify (marca de agua no verificada).\nVer en TikTok: <' + post.url + '>',
                        files: [{ attachment: file, name: 'tiktok-' + post.videoId + '.mp4' }],
                        allowedMentions: quiet
                    });
                } catch (error) {
                    if (error instanceof TikTokFileTooLarge || error.code === 40005 || error.code === 50045 || error.status === 413) {
                        return await sourceReply(ctx, 'El MP4 de Apify supera el límite de Discord.', post.url);
                    }
                    if (!(error instanceof UserError)) throw error;
                    console.warn('[TikTok] Apify:', error.message);
                    return await sourceReply(ctx, 'No pude adjuntar el MP4 mediante Apify.\n' + error.message, post.url);
                }
            }
            const message = tooLarge
                ? 'No encontré una variante que cupiera en el límite de este chat.'
                : 'No pude adjuntar el MP4.' + (failures.length ? '\n' + [...new Set(failures)].slice(0, 3).join('\n') : '');
            return await sourceReply(ctx, message, post.url);
        } finally {
            this.active.delete(userId);
            if (directory) await rm(directory, { recursive: true, force: true });
        }
    }
}

module.exports = { TikTokDownloads, resolveTikTokPost, extractMetadata };
