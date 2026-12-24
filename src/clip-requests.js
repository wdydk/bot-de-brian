'use strict';

const { escapeMarkdown, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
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
const timeLike = /^(?:desde\s+)?(?:el\s+)?(?:minuto\s+)?\d{1,4}(?::\d{0,3}|\s*(?:s|segundos?))?(?:\s+hasta\s+\d{1,2}:\d{1,2})?$/i;
const inlineTime = /\s+(desde\s+(?:el\s+)?(?:minuto\s+)?\d{1,4}(?::\d{1,2}|\s*(?:s|segundos?))?(?:\s+hasta\s+\d{1,2}:\d{1,2})?)$/i;
const zeroId = 'tm:clip:zero';
const expired = 'Esta solicitud de MP4 ya no está activa para ti. Responde a la imagen o GIF original con `Timmy ponle Título - Artista desde 0:00` usando el nombre que aparece en `/clips`.';
const how = 'Responde a una imagen o GIF con «Timmy, ponle Título - Artista».';
const retry = 'Responde con `0:00` para empezar al principio, indica otro minuto y segundo o escribe `cancelar`.';

function zeroButton() {
    return [new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId(zeroId).setStyle(ButtonStyle.Primary).setLabel('Crear MP4 desde 0:00'))];
}

// Old prompts may survive a restart, expiry, cancellation or a later request.
// Only recognize the bot's question here. Never reconstruct a job from its text.
function clipPrompt(ctx, message) {
    if (!message?.author?.id || message.author.id !== ctx.guild.members.me?.id) return false;
    return message.components?.some(row => row.components?.some(button => button.customId === zeroId)) ||
        /^🎵 \*\*.+\*\* \(\d+:\d{2}\)\n¿Desde qué minuto quieres que empiece\?/u.test(message.content);
}

// Avoid treating a lone number in the channel as a request for a video.
function standaloneAnswer(text) {
    return cancel.test(text) || (timeLike.test(text) && !/^\d+$/.test(text));
}

function checkAccess(ctx, enabled) {
    if (!enabled) throw new UserError('La IA está desactivada en este servidor.');
    if (!ctx.channel.permissionsFor(ctx.member)?.has(['ViewChannel', 'ReadMessageHistory'])) throw new UserError('Necesitas acceso al canal y a su historial para crear clips.');
    if (!ctx.channel.permissionsFor(ctx.guild.members.me)?.has('AttachFiles')) throw new UserError('Necesito el permiso Adjuntar archivos para enviar el MP4.');
}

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
    const song = match[1].slice(cue?.[0].length || 0).trim();
    const when = inlineTime.exec(song);
    const query = song.slice(0, when?.index).trim().replace(/^[«“"]|[»”"]$/gu, '');
    const edit = /^(?:(?:el|la|un|una|unos|unas)\s+)?(?:texto|frase|letras?|fondo|color|filtro|efecto|t[ií]tulo|estilo|slow-motion)\b/i.test(query);
    const pair = /\S\s*[-–—]\s*\S/u.test(query) && !/^(?:un|una|unos|unas)\s+[^–—]+\S-\S/iu.test(query);
    return { query, when: when?.[1], explicit: Boolean(cue || (!edit && (pair || when))) };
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
        this.pending = new ExpiringCache(600000);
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
        if (!message.guild || message.attachments?.size) return false;
        const ref = message.reference;
        if (ref && (ref.type === 1 || (ref.channelId && ref.channelId !== message.channel.id))) return false;
        if (!ref && !standaloneAnswer(text)) return false;
        const pending = this.pending.get(keyOf(message));
        return Boolean(pending && (!ref || ref.messageId === pending.promptId));
    }

    canStart(interaction) {
        const id = interaction.message?.id;
        return Boolean(id && interaction.guild && this.pending.get(keyOf(interaction))?.promptId === id);
    }

    async startFromButton(ctx, enabled) {
        if (!this.canStart(ctx.source)) throw new UserError(expired);
        checkAccess(ctx, enabled);
        const key = keyOf(ctx);
        await this.finish(ctx, key, this.pending.get(key), '0:00');
    }

    async route(ctx, { text, attachments, reference, enabled }) {
        if (!ctx.guild) return false;
        text = text.trim();
        const key = keyOf(ctx);
        const pending = this.pending.get(key);
        const ref = ctx.source?.reference;
        const toPrompt = pending?.promptId && ref?.messageId === pending.promptId &&
            ref.type !== 1 && (!ref.channelId || ref.channelId === ctx.channel.id) &&
            (!reference || reference.id === pending.promptId);
        const answer = pending && !attachments.length && (toPrompt || (!ref && standaloneAnswer(text)));
        const intent = clipIntent(text);
        if (!intent) {
            if (!answer) {
                if (!attachments.length && clipPrompt(ctx, reference)) throw new UserError(expired);
                return false;
            }
            if (cancel.test(text)) {
                this.pending.delete(key);
                await ctx.reply('Cancelé el clip.');
            } else {
                checkAccess(ctx, enabled);
                await this.finish(ctx, key, pending, text);
            }
            return true;
        }
        const image = attachments.length ? visual(attachments) : ctx.source?.reference ? visual(reference?.attachments) : this.recent.get(key);
        let matches;
        if (intent && !intent.explicit) {
            if (!image || !enabled) return false;
            matches = localTrackMatches(this.library.list(ctx.guild.id), intent.query);
            if (!matches.length) return false;
        }
        checkAccess(ctx, enabled);
        if (!image) throw new UserError(how + ' También puedes adjuntarla al pedir el clip.');
        if (image.size > MAX_INPUT) throw new UserError('Elige una imagen o GIF de hasta 12 MiB.');
        if (!intent.query) throw new UserError('Elige una canción con `/clips`. ' + how);
        matches ||= localTrackMatches(this.library.list(ctx.guild.id), intent.query);
        if (!matches.length) throw new UserError('No encontré esa canción en la biblioteca de este servidor. Usa `/clips` para ver la lista. Un administrador puede subir el audio autorizado una vez.');
        if (matches.length > 1) throw new UserError('Hay varias versiones. ' + how + ' Usa `/clips` para ver los artistas.');
        const track = matches[0];
        const request = { image, track };
        if (intent.when) {
            this.pending.set(key, request);
            await this.finish(ctx, key, request, intent.when);
            return true;
        }
        const description = track.duration <= 30 ? 'Desde `0:00` se usará todo el audio.' : 'El MP4 durará hasta 30 segundos.';
        const prompt = await ctx.reply({ content: '🎵 **' + label(track) + '** (' + clock(track.duration) + ')\n¿Desde qué minuto quieres que empiece? ' + retry +
            '\n' + description + ' Tienes 10 minutos.', components: zeroButton(), allowedMentions: quiet });
        this.pending.set(key, { ...request, promptId: prompt.id });
        return true;
    }

    async finish(ctx, key, pending, text) {
        const askAgain = async message => {
            const prompt = await ctx.reply({ content: message, components: zeroButton(), allowedMentions: quiet });
            if (this.pending.get(key) === pending) pending.promptId = prompt.id;
        };
        const parts = text.split(/\s+hasta\s+/i);
        const start = startTime(parts[0]);
        if (start === null || start >= pending.track.duration) {
            return askAgain('Elige un inicio anterior a ' + clock(pending.track.duration) + '. ' + retry);
        }
        const end = parts.length === 1 ? start + 30 : startTime(parts[1]);
        if (parts.length > 2 || end === null || end <= start || end - start > 30) {
            return askAgain('El final debe ir después del inicio y el tramo puede durar hasta 30 segundos. ' + retry);
        }
        if (this.busy || this.cooldown.get(ctx.user.id)) return askAgain('Espera unos segundos y vuelve a indicar el inicio.');
        this.busy = true;
        this.pending.delete(key);
        try {
            await working(ctx, async output => {
                const image = await downloadAttachment(pending.image, MAX_INPUT, 'La imagen o GIF supera los 12 MiB.');
                const { buffer, format } = await this.library.audio(ctx.guild.id, pending.track.id);
                let file;
                try { file = await video.renderClip(image, buffer, format, start, end - start); }
                catch (error) {
                    if (error.code !== 'CLIP_START') throw error;
                    const prompt = await output.reply({ content: error.message + ' ' + retry, components: zeroButton() });
                    if (!this.pending.get(key)) this.pending.set(key, { ...pending, promptId: prompt.id });
                    return;
                }
                this.cooldown.set(ctx.user.id, true);
                await output.reply({ files: [file], allowedMentions: quiet });
            }, 'Estoy preparando tu MP4 desde ' + clock(start) + '…');
        } finally { this.busy = false; }
    }
}

module.exports = { ClipRequests, clipIntent, zeroId, expired };
