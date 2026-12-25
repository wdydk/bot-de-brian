'use strict';

const { UserError, ExpiringCache } = require('./core');
const { working } = require('./work-cards');
const { downloadAttachment, isGifAttachment } = require('./attachments');
const { MAX_INPUT } = require('./media-center');
const { ReferenceSearch } = require('./reference-search');
const { validGifPage, validGifURL } = require('./reference-gifs');
const { readWeb } = require('./reference-web');
const { searchIntent, gifIntent, hairTint } = require('./visual-intent');
const { bustEdit } = require('./image-intent');
const { editGif } = require('./gif-frames');

function sharedGif(text, channelId) {
    let source;
    const prompt = text.replace(/(^|\s)<?(https:\/\/[^\s<>]+)>?(?=\s|$)/giu, (match, space, url) => {
        const u = URL.parse(url);
        const attachment = u && ['cdn.discordapp.com', 'media.discordapp.net'].includes(u.hostname)
            && /^\/attachments\/(\d+)\/\d+\/[^/]+\.gif$/iu.exec(u.pathname);
        if (!attachment && !validGifPage(url) && !validGifURL(url)) return match;
        if (source || attachment && attachment[1] !== channelId) source = { invalid: true };
        else source = { url, external: !attachment };
        return space;
    }).trim();
    return { prompt, source };
}

async function downloadGif(source) {
    if (!source.external) {
        const cdn = URL.parse(source.url);
        if (cdn?.hostname === 'media.discordapp.net') {
            // Discord's "Copy media link" can request a still WebP preview.
            cdn.hostname = 'cdn.discordapp.com';
            for (const name of ['format', 'width', 'height', 'quality']) cdn.searchParams.delete(name);
            source = { ...source, url: cdn.href };
        }
        return downloadAttachment(source, MAX_INPUT, 'El GIF supera el límite de 12 MiB.');
    }
    const signal = AbortSignal.timeout(11000);
    let url = source.url;
    try {
        if (validGifPage(url)) {
            const id = /^https:\/\/giphy\.com\/gifs\/(?:[\w%-]+-)?([A-Za-z0-9]+)$/.exec(url)?.[1];
            if (id) url = 'https://media.giphy.com/media/' + id + '/giphy.gif';
        }
        if (validGifPage(url)) {
            const html = await readWeb(url, { signal, limit: 2 * 1024 * 1024, accept: 'text/html' });
            url = html.toString('utf8').match(/<meta [^>]*property="og:image"[^>]*content="([^"]{1,1000})"/i)?.[1];
        }
        if (!validGifURL(url)) throw Error('Missing GIF');
        return await readWeb(url, { signal, limit: MAX_INPUT, accept: 'image/gif' });
    } catch {
        throw new UserError('No pude abrir ese GIF. Adjunta el archivo .gif de hasta 12 MiB o usa otro resultado.');
    }
}

class VisualRequests {
    constructor(ai) {
        this.ai = ai;
        this.search = new ReferenceSearch();
        this.cooldown = new ExpiringCache(4000, 3000);
        this.pending = new ExpiringCache(120000, 500);
        this.busy = false;
    }

    async route(ctx, key, { text, attachments, reference, enabled }) {
        let query = !attachments.length && searchIntent(text);
        if (!attachments.length && enabled && !query) {
            const empty = /^b[uú]sca(?:me)?(?:\s+(?:un[oa]?\s+)?(gifs?|im[aá]gen(?:es)?|fotos?))?[.!?]*$/iu.exec(text.trim());
            if (empty) {
                const question = await ctx.reply('¿Qué quieres buscar? Responde con el nombre y el formato, por ejemplo «gato bailando GIF» o «imagen de un bosque».');
                if (question?.id) this.pending.set(key, { id: question.id, kind: empty[1] });
                return true;
            }
            const pending = this.pending.get(key);
            if (pending && reference?.id === pending.id) {
                this.pending.delete(key);
                if (/^(?:cancelar?|no)$/i.test(text.trim())) {
                    await ctx.reply('Cancelé la búsqueda.');
                    return true;
                }
                query = /\b(?:gifs?|im[aá]gen(?:es)?|fotos?)\b/iu.test(text) ? searchIntent('busca ' + text) :
                    searchIntent('busca ' + (pending.kind || 'imagen') + ' de ' + text);
            }
        }
        let source, options, prompt;
        if (!query) {
            const link = sharedGif(text, ctx.channel.id);
            const files = attachments.length ? attachments : [...(reference?.attachments?.values() || [])];
            source = attachments.length ? files.find(isGifAttachment) :
                link.source || files.find(isGifAttachment) || sharedGif(reference?.content || '', ctx.channel.id).source;
            if (!source) return false;
            prompt = link.prompt;
            options = gifIntent(prompt);
            if (!options) return false;
            if (source.invalid || files.length > 1) throw new UserError('Usa un solo GIF adjunto o un enlace válido de este canal.');
            if (!attachments.length && !link.source?.external && ctx.guild &&
                !ctx.channel.permissionsFor?.(ctx.member)?.has(['ViewChannel', 'ReadMessageHistory'])) {
                throw new UserError('Necesitas permiso para leer el mensaje del GIF.');
            }
        }
        if (!enabled) throw new UserError('La IA está desactivada en este chat.');
        const me = ctx.guild?.members?.me;
        if (me && ctx.channel.permissionsFor?.(me)?.has('AttachFiles') === false) {
            throw new UserError('Necesito el permiso «Adjuntar archivos» para enviarte el resultado.');
        }
        if (query) {
            await this.search.run(ctx, query);
            return true;
        }
        return this.edit(ctx, key, source, prompt, options);
    }

    async edit(ctx, key, source, prompt, options) {
        if (options.ai && bustEdit(prompt)) throw new UserError('El modo +18 solo admite imágenes fijas, sin GIF.');
        if (options.ai && (process.env.AI_IMAGES_ENABLED === 'false' || !this.ai.generateImage || !this.ai.editGifSheet)) {
            throw new UserError('La edición de imágenes con IA no está disponible. Puedes pedirme reversa, velocidad o texto.');
        }
        if (this.busy || this.cooldown.get(ctx.user.id)) throw new UserError('Espera unos segundos antes de editar otro GIF.');
        this.cooldown.set(ctx.user.id, true);
        this.busy = true;
        const epoch = this.ai.epochs?.get(key);
        try {
            await working(ctx, async output => {
                const buffer = await downloadGif(source);
                const transform = options.ai ? sheet => {
                    if (this.ai.epochs?.get(key) !== epoch) throw new UserError('Se borró el contexto. No inicié la edición con IA.');
                    return this.ai.editGifSheet(key, ctx.user.id, prompt, sheet);
                } : undefined;
                const tint = options.ai && hairTint(prompt);
                const file = await editGif(buffer, { ...options, tint }, transform);
                const sent = await output.reply({ files: [file], allowedMentions: { parse: [] } });
                if (this.ai.epochs?.get(key) === epoch) this.onResult?.(ctx, sent);
            }, options.ai ? 'Estoy editando la animación con IA y reconstruyendo el GIF…' : 'Estoy editando el GIF…');
        } finally { this.busy = false; }
        return true;
    }
}

module.exports = { VisualRequests };
