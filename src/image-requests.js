'use strict';

const { UserError } = require('./core');
const { profileImageURL } = require('./attachments');
const { imageIntent } = require('./image-intent');
const { formatImage } = require('./media-center');
const { working } = require('./work-cards');

const TEN_MINUTES = 600000;
const TWO_MINUTES = 120000;
const fileList = message => Array.from(message?.attachments?.values() || []);

// Discord can render a pasted URL as a photo without creating an attachment.
// Keep the signed URL out of the prompt, including when the link comes first.
function splitImageLink(text, channelId) {
    let source;
    const prompt = text.replace(/(^|\s)<?(https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/(?:avatars|embed\/avatars|banners|attachments)\/[^\s<>]+)>?(?=\s|$)/giu, (_, space, link) => {
        const profile = profileImageURL(link);
        const path = URL.parse(link)?.pathname;
        const attachment = /^\/attachments\/(\d+)\/\d+\/[^/]+$/u.exec(path);
        if (source || (!profile && attachment?.[1] !== channelId)) {
            source = { invalid: true };
        } else {
            const format = profile ? (profile.includes('/banners/') ? 'banner' : 'avatar') : 'image';
            source = { files: [{ url: profile || link }], format };
        }
        return space;
    }).trim();
    return { prompt, source };
}

function referencedImage(message, botId) {
    if (!message) return null;
    const files = fileList(message).filter(file => !file.contentType ||
        file.contentType === 'application/octet-stream' || file.contentType.startsWith('image/'));
    if (files.length) {
        const generated = message.author?.id === botId && /^timmy-(avatar|banner)\.png$/.exec(files[0].name);
        return { files, format: generated?.[1] || 'image' };
    }
    if (message.author?.id !== botId) return null;
    for (const embed of message.embeds || []) {
        const url = profileImageURL(embed.image?.url || embed.data?.image?.url);
        if (url) return { files: [{ url }], format: url.includes('/banners/') ? 'banner' : 'avatar' };
    }
    return null;
}

async function profileImage(client, ctx, { profile, userId }) {
    const id = userId || ctx.user.id;
    const user = profile === 'avatar' && id === ctx.user.id ? ctx.user :
        await client.users.fetch(id, { force: true }).catch(() => null);
    if (!user) throw new UserError('No encontré a esa persona en Discord.');
    const options = { size: 1024, forceStatic: true, extension: 'png' };
    const url = profile === 'banner' ? user.bannerURL(options) : user.displayAvatarURL(options);
    if (!url) throw new UserError('Ese usuario no tiene un banner. Puedes pedirme que cree uno nuevo.');
    return { files: [{ url }], format: profile };
}

// Keys include guild, channel and requester. Only retain short-lived Discord
// file references, never a Message, image bytes, OCR text or a conversation.
class ImageRequests {
    constructor(client, ai) {
        this.client = client;
        this.ai = ai;
        this.chats = new Map();
    }

    forget(key) {
        clearTimeout(this.chats.get(key)?.timer);
        this.chats.delete(key);
    }

    close() {
        for (const key of this.chats.keys()) this.forget(key);
    }

    // Keep at most three exact reply targets and one pending instruction.
    // Remove signed URLs even if the user never returns to this channel.
    update(key, photos, pending) {
        this.forget(key);
        const now = Date.now();
        photos = photos.filter(x => x.expires > now).slice(0, 3);
        if (pending?.expires <= now) pending = null;
        if (!photos.length && !pending) return;
        const next = Math.min(pending?.expires ?? Infinity, ...photos.map(x => x.expires));
        const timer = setTimeout(() => this.update(key, photos, pending), next - now);
        timer.unref();
        if (this.chats.size >= 1000) this.forget(this.chats.keys().next().value);
        this.chats.set(key, { photos, pending, timer });
    }

    // Capture the epoch before sending a response. A concurrent >forget wins.
    remember(key) {
        const epoch = this.ai.epochs?.get(key);
        return (message, files = fileList(message), format = 'image') => {
            if (!message?.id || !files.length || this.ai.epochs?.get(key) !== epoch) return;
            const item = { id: message.id, format, files: files.map(({ url, size }) => ({ url, size })), expires: Date.now() + TEN_MINUTES };
            this.update(key, [item, ...(this.chats.get(key)?.photos || [])]);
        };
    }

    async route(ctx, key, { text, attachments, reference, enabled, localBackground = false }) {
        const replyId = ctx.source?.reference?.messageId;
        const { photos = [], pending } = this.chats.get(key) || {};
        const link = splitImageLink(text, ctx.channel.id);
        const resume = pending?.expires > Date.now() && (attachments.length || link.source) && !link.prompt &&
            (replyId ? reference?.id === pending.id : !ctx.guild);
        // A new upload takes precedence. A missing, forwarded or unrelated
        // reply must never pick up the latest photo from memory.
        const linked = photos.find(item => item.id === reference?.id && item.expires > Date.now());
        let source = attachments.length ? { files: attachments, format: 'image' } :
            link.source || linked || referencedImage(reference, this.client.user?.id);
        const intent = resume ? pending.intent : imageIntent(link.prompt, { hasImage: Boolean(source) });
        if (source?.invalid) {
            if (!intent) return false;
            throw new UserError('Usa un solo enlace de perfil de Discord o una foto de este canal.');
        }
        // Preserve the local background remover for normal file attachments.
        if (localBackground && !intent?.profile && !link.source && (attachments.length || !linked && !source?.files.some(f => profileImageURL(f.url)))) return false;
        if (!intent) {
            // Once the topic changes, require a reply to the relevant photo.
            if (text.trim() && photos.length) photos[0].requireReply = true;
            if (!ctx.guild && pending && text.trim()) this.update(key, photos);
            return false;
        }
        if (!enabled) throw new UserError(ctx.guild ? 'La IA está desactivada en este servidor.' : 'El administrador desactivó la IA por DM.');
        if (process.env.AI_IMAGES_ENABLED === 'false') throw new UserError('La creación y edición de imágenes está desactivada.');
        if (!this.ai.generateImage) throw new UserError('El administrador puede activar las imágenes configurando OpenAI o Gemini.');
        const prompt = resume ? pending.prompt : link.prompt;
        if (intent.action === 'generate') source = null;
        else if (intent.profile) {
            source = await profileImage(this.client, ctx, intent);
            source.files.push(...attachments);
        } else if (!source && !replyId && !photos[0]?.requireReply && photos[0]?.expires > Date.now()) {
            source = photos[0];
        }

        if (intent.action === 'edit' && !source) {
            const epoch = this.ai.epochs?.get(key);
            const question = await ctx.reply('Responde a este mensaje con una foto JPG, PNG o WebP en los próximos 2 minutos y le aplico el cambio. También puedes responder al resultado de `>avatar` o `>banner` con tu instrucción.');
            if (question?.id && this.ai.epochs?.get(key) === epoch) {
                this.update(key, photos, { id: question.id, prompt, intent, expires: Date.now() + TWO_MINUTES });
            }
            return true;
        }
        if (source && !attachments.length && !intent.profile && ctx.guild &&
            !ctx.channel.permissionsFor?.(ctx.member)?.has(['ViewChannel', 'ReadMessageHistory'])) {
            throw new UserError('Necesitas permiso para leer el historial del canal o adjuntar la foto directamente.');
        }
        const me = ctx.guild?.members.me;
        if (me && ctx.channel.permissionsFor?.(me)?.has('AttachFiles') === false) {
            throw new UserError('Necesito el permiso «Adjuntar archivos» para enviarte la imagen en este canal.');
        }
        if (pending) this.update(key, photos);
        const format = intent.format === 'image' && source ? source.format : intent.format;
        const remember = this.remember(key);
        await working(ctx, async output => {
            const image = await this.ai.makeImage(key, ctx.user.id, prompt, source?.files || [], format);
            const file = await formatImage(image, format);
            const sent = await output.reply({ files: [file] });
            remember(sent, fileList(sent), format);
        }, source ? 'Estoy editando la imagen…' : 'Estoy creando la imagen…');
        return true;
    }
}

module.exports = { ImageRequests };
