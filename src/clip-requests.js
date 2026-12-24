'use strict';

const { escapeMarkdown } = require('discord.js');
const { UserError, ExpiringCache } = require('./core');
const { isAdmin } = require('./access');
const { downloadAttachment } = require('./attachments');
const { MAX_INPUT } = require('./media-center');
const { localTrackMatches } = require('./music-selection');
const { ClipLibrary } = require('./clip-library');
const video = require('./clip-video');
const { working, quiet } = require('./work-cards');

const titleOf = track => [track.title, track.artist].filter(Boolean).join(' - ');
const label = track => escapeMarkdown(titleOf(track));
const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const fold = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const keyOf = ctx => [ctx.guild?.id, ctx.channel?.id || ctx.channelId, (ctx.user || ctx.author).id].join(':');
const cancel = /^cancelar[.!]?$/i;
const timeLike = /^(?:desde\s+)?(?:el\s+)?(?:minuto\s+)?\d{1,4}(?::\d{0,3}|\s*(?:s|segundos?))?$/i;
const how = 'Responde a una imagen o GIF con «Timmy, ponle Título - Artista».';
const retry = 'Indica el inicio en minutos y segundos, por ejemplo `1:25`, o escribe `cancelar`.';

function startTime(text) {
    const value = text.trim().replace(/^(?:desde\s+)?(?:el\s+)?(?:minuto\s+)?/i, '');
    const match = /^(\d{1,2})(?::([0-5]\d))?$/.exec(value);
    if (match) return Number(match[1]) * 60 + Number(match[2] || 0);
    const seconds = /^(\d{1,4})\s*(?:s|segundos?)$/i.exec(value);
    return seconds ? Number(seconds[1]) : null;
}

// "Ponle" is also used for image edits. Without a musical cue or a title/artist
// pair, only an exact catalog match in a visual context can start a clip.
function clipIntent(text) {
    const match = /^(?:ponle|agr[eé]gale|a[nñ][aá]dele|haz(?:lo|me) (?:un )?(?:mp4|video) con)\s+(.+)$/iu.exec(text.trim());
    if (!match) return null;
    const cue = /^(?:(?:la|el|una)\s+)?(?:m[uú]sica|canci[oó]n|audio|tema)(?:\s+(?:de|del))?(?:\s*[:,]?\s+|$)/iu.exec(match[1]);
    if (!cue && !/^ponle\s/i.test(text.trim())) return null;
    const query = match[1].slice(cue?.[0].length || 0).trim().replace(/^[«“"]|[»”"]$/gu, '');
    const edit = /^(?:(?:el|la|un|una|unos|unas)\s+)?(?:texto|frase|letras?|fondo|color|filtro|efecto|t[ií]tulo|estilo|slow-motion)\b/i.test(query);
    const pair = /\S\s*[-–—]\s*\S/u.test(query) && !/^(?:un|una|unos|unas)\s+[^–—]+\S-\S/iu.test(query);
    return { query, explicit: Boolean(cue || (!edit && pair)) };
}

function visual(files) {
    const file = Array.from(files?.values() || []).find(f =>
        /\.(?:gif|png|jpe?g|webp)$/i.test(f.name) || /^image\/(?:gif|png|jpeg|webp)$/i.test(f.contentType));
    return file && { url: file.url, size: file.size };
}

function listText(tracks, filter) {
    if (!tracks.length) return 'Todavía no hay canciones para clips. Un administrador puede subir audio autorizado con `/clips` y la opción **Subir**.';
    const query = fold(filter);
    const matches = tracks.filter(track => fold(titleOf(track)).includes(query));
    if (!matches.length) return 'No encontré esa canción en este servidor. Usa `/clips` sin filtro para ver la lista.';
    let text = '**Canciones para clips**\n' + how;
    for (const track of matches) {
        const line = '\n• ' + label(track) + ' (' + clock(track.duration) + ')';
        if (text.length + line.length > 1850) return text + '\nHay más resultados. Filtra por título o artista con `/clips`.';
        text += line;
    }
    return text;
}

class ClipRequests {
    constructor(directory) {
        this.library = new ClipLibrary(directory);
        this.recent = new ExpiringCache(600000);
        this.pending = new ExpiringCache(120000);
        this.cooldown = new ExpiringCache(15000);
        // Drop expired Discord attachment URLs even if their owners never return.
        this.cleanup = setInterval(() => {
            for (const cache of [this.recent, this.pending]) for (const key of cache.items.keys()) cache.get(key);
        }, 30000);
        this.cleanup.unref();
    }

    close() {
        clearInterval(this.cleanup);
        this.recent.items.clear();
        this.pending.items.clear();
    }

    forget(ctx) {
        this.recent.delete(keyOf(ctx));
        this.pending.delete(keyOf(ctx));
    }

    remember(ctx, message) {
        const image = visual(message?.attachments);
        if (ctx.guild && image) this.recent.set(keyOf(ctx), image);
    }

    async manage(ctx, filter) {
        const options = ctx.isSlash && ctx.source.commandName === 'clips' ? ctx.source.options : null;
        const action = options?.get('accion')?.value || 'lista';
        const song = (options ? options.get('cancion')?.value || '' : filter).trim();
        const file = options?.getAttachment('audio');
        const guild = ctx.guild.id;
        if (action === 'lista') {
            if (file) throw new UserError('Para guardar audio autorizado elige **Subir** en `/clips`.');
            return ctx.reply({ content: listText(this.library.list(guild), song), allowedMentions: quiet });
        }
        const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
        if (!isAdmin(member, ctx.guild)) throw new UserError('Solo el dueño o un administrador del servidor puede subir o quitar canciones.');
        if (action === 'quitar' && !file) {
            const matches = this.library.list(guild).filter(track => fold(titleOf(track)) === fold(song));
            if (matches.length !== 1) throw new UserError('Indica el título y artista completos tal como aparecen en `/clips`.');
            await this.library.remove(guild, matches[0].id);
            return ctx.reply({ content: 'Quité **' + label(matches[0]) + '** de la biblioteca de clips.', allowedMentions: quiet });
        }
        const format = /\.(mp3|wav|flac|ogg)$/i.exec(file?.name)?.[1].toLowerCase();
        const parts = /^(.+?)\s+[-–—]\s+(.+)$/u.exec(song) || /^(.+?)[-–—](.+)$/u.exec(song);
        if (action !== 'subir' || !format || !parts) {
            throw new UserError('En `/clips` elige **Subir**, escribe `Título - Artista` y adjunta un MP3, WAV, FLAC u OGG autorizado de hasta 25 MiB y 30 minutos.');
        }
        if (this.uploading) throw new UserError('Hay una carga en curso. Vuelve a intentarlo en unos segundos.');
        this.uploading = true;
        try {
            const audio = await downloadAttachment(file, video.MAX_AUDIO, 'El archivo de audio supera los 25 MiB.');
            const track = await this.library.add(guild, parts[1], parts[2], format, audio);
            return ctx.reply({ content: 'Guardé **' + label(track) + '** para este servidor. Responde a una imagen o GIF con «Timmy, ponle ' + label(track) + '».', allowedMentions: quiet });
        } finally { this.uploading = false; }
    }

    isAnswer(message, text) {
        if (!message.guild || message.reference || message.attachments?.size || !(timeLike.test(text) || cancel.test(text))) return false;
        return Boolean(this.pending.get(keyOf(message)));
    }

    async route(ctx, { text, attachments, reference, enabled }) {
        if (!ctx.guild) return false;
        text = text.trim();
        const key = keyOf(ctx);
        const pending = this.pending.get(key);
        const toPrompt = pending && reference?.id === pending.promptId && ctx.source?.reference?.messageId === pending.promptId;
        const answer = pending && !attachments.length && (toPrompt || (!ctx.source?.reference && (timeLike.test(text) || cancel.test(text))));
        const intent = clipIntent(text);
        if (!answer && !intent) return false;
        if (answer && !intent && cancel.test(text)) {
            this.pending.delete(key);
            await ctx.reply('Cancelé el clip.');
            return true;
        }
        const image = attachments.length ? visual(attachments) : ctx.source?.reference ? visual(reference?.attachments) : this.recent.get(key);
        let matches;
        if (intent && !intent.explicit) {
            if (!image || !enabled) return false;
            matches = localTrackMatches(this.library.list(ctx.guild.id), intent.query);
            if (!matches.length) return false;
        }
        if (!enabled) throw new UserError('La IA está desactivada en este servidor.');
        if (!ctx.channel.permissionsFor(ctx.member)?.has(['ViewChannel', 'ReadMessageHistory'])) throw new UserError('Necesitas acceso al canal y a su historial para crear clips.');
        if (!ctx.channel.permissionsFor(ctx.guild.members.me)?.has('AttachFiles')) throw new UserError('Necesito el permiso Adjuntar archivos para enviar el MP4.');
        if (answer && !intent) {
            await this.finish(ctx, key, pending, text);
            return true;
        }
        if (!image) throw new UserError(how + ' También puedes adjuntarla al pedir el clip.');
        if (image.size > MAX_INPUT) throw new UserError('Elige una imagen o GIF de hasta 12 MiB.');
        if (!intent.query) throw new UserError('Elige una canción con `/clips`. ' + how);
        matches ||= localTrackMatches(this.library.list(ctx.guild.id), intent.query);
        if (!matches.length) throw new UserError('No encontré esa canción en la biblioteca de este servidor. Usa `/clips` para ver la lista. Un administrador puede subir el audio autorizado una vez.');
        if (matches.length > 1) throw new UserError('Hay varias versiones. ' + how + ' Usa `/clips` para ver los artistas.');
        const track = matches[0];
        const prompt = await ctx.reply({ content: '🎵 **' + label(track) + '** (' + clock(track.duration) + ')\n¿Desde qué minuto quieres que empiece? ' + retry +
            '\nTienes 2 minutos. El MP4 durará hasta 30 segundos o hasta el final de la canción.', allowedMentions: quiet });
        this.pending.set(key, { promptId: prompt.id, image, track });
        return true;
    }

    async finish(ctx, key, pending, text) {
        const askAgain = async message => {
            const prompt = await ctx.reply(message);
            if (this.pending.get(key) === pending) pending.promptId = prompt.id;
        };
        const start = startTime(text);
        if (start === null || start >= pending.track.duration) {
            return askAgain('Elige un inicio anterior a ' + clock(pending.track.duration) + '. ' + retry);
        }
        if (this.busy || this.cooldown.get(ctx.user.id)) return askAgain('Espera unos segundos y vuelve a indicar el inicio.');
        this.busy = true;
        this.pending.delete(key);
        try {
            await working(ctx, async output => {
                const image = await downloadAttachment(pending.image, MAX_INPUT, 'La imagen o GIF supera los 12 MiB.');
                const { buffer, format } = await this.library.audio(ctx.guild.id, pending.track.id);
                let file;
                try { file = await video.renderClip(image, buffer, format, start); }
                catch (error) {
                    if (error.code !== 'CLIP_START') throw error;
                    const prompt = await output.reply(error.message + ' ' + retry);
                    if (!this.pending.get(key)) this.pending.set(key, { ...pending, promptId: prompt.id });
                    return;
                }
                this.cooldown.set(ctx.user.id, true);
                await output.reply({ files: [file], allowedMentions: quiet });
            }, 'Estoy preparando tu MP4 desde ' + clock(start) + '…');
        } finally { this.busy = false; }
    }
}

module.exports = { ClipRequests, clipIntent };
