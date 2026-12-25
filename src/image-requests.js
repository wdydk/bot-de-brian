'use strict';

const { UserError } = require('./core');
const { profileImageURL, isGifAttachment } = require('./attachments');
const { imageIntent, shouldClassifyEdit, bustEdit } = require('./image-intent');
const { confirmCrop } = require('./creator-images');
const { formatImage } = require('./media-center');
const { working } = require('./work-cards');

const TEN_MINUTES = 600000;
const TWO_MINUTES = 120000;
const fileList = message => Array.from(message?.attachments?.values() || []);
const possiblePhoto = file => !file.contentType || file.contentType === 'application/octet-stream' || file.contentType.startsWith('image/');
const fileRefs = files => files.map(({ url, size }) => ({ url, size }));

function canAttach(ctx) {
    const me = ctx.guild?.members?.me;
    return !me || ctx.channel.permissionsFor?.(me)?.has('AttachFiles') !== false;
}

function canRead(ctx, attachments) {
    return !ctx.guild || attachments.length > 0 || ctx.channel.permissionsFor?.(ctx.member)?.has(['ViewChannel', 'ReadMessageHistory']);
}

function confirmation(text) {
    const reply = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
        .replace(/[¡!.,]+/g, ' ').trim().replace(/\s+/g, ' ')
        .replace(/ (?:por favor|porfa)$/, '');
    if (/^(?:no|no gracias|cancelar?|dejalo)$/.test(reply)) return 'cancel';
    if (/^(?:si|(?:si )?(?:hazl[oa]|aplical[oa]|adelante|dale|confirmo)(?: ya| ahora)?)$/.test(reply)) return 'apply';
    return null;
}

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
    const files = fileList(message).filter(possiblePhoto);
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
    constructor(client, ai, visuals, creatorImages) {
        this.client = client;
        this.ai = ai;
        this.visuals = visuals;
        this.creatorImages = creatorImages;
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
            const item = { id: message.id, format, files: fileRefs(files), expires: Date.now() + TEN_MINUTES };
            this.update(key, [item, ...(this.chats.get(key)?.photos || [])]);
        };
    }

    async route(ctx, key, { text, attachments, reference, enabled, localBackground = false }) {
        const epoch = this.ai.epochs?.get(key);
        const replyId = ctx.source?.reference?.messageId;
        const { photos = [], pending } = this.chats.get(key) || {};
        const link = splitImageLink(text, ctx.channel.id);
        const waiting = pending?.expires > Date.now();
        const answersQuestion = waiting && replyId === pending.id && reference?.id === pending.id &&
            reference.author?.id === this.client.user?.id;
        const answer = answersQuestion && !attachments.length && !link.source && pending.source && confirmation(link.prompt);
        if (answer === 'cancel') {
            this.update(key, photos);
            await ctx.reply('Cancelé la edición.');
            return true;
        }
        const upload = waiting && !pending.source && (attachments.length || link.source) && !link.prompt &&
            (replyId ? answersQuestion : !ctx.guild);
        const resume = answer === 'apply' || upload;
        const session = this.creatorImages.current(ctx);
        if (resume && pending.session !== session) {
            this.update(key, photos);
            throw new UserError('Cambió el modo de imágenes. Vuelve a enviar la solicitud con la foto.');
        }
        // A new upload takes precedence. A missing, forwarded or unrelated
        // reply must never pick up the latest photo from memory.
        const linked = photos.find(item => item.id === reference?.id && item.expires > Date.now());
        let source = attachments.length ? { files: attachments, format: 'image' } :
            link.source || (answer === 'apply' && pending.source) || linked || referencedImage(reference, this.client.user?.id);
        let intent = resume ? pending.intent : imageIntent(link.prompt, { hasImage: Boolean(source) });
        if (source?.invalid) {
            if (!intent) return false;
            throw new UserError('Usa un solo enlace de perfil de Discord o una foto de este canal.');
        }
        // Preserve the local background remover for normal file attachments.
        if (localBackground && !intent?.profile && !link.source && (attachments.length || !linked && !source?.files.some(f => profileImageURL(f.url)))) return false;
        // Never infer a paid edit from the last photo in an unrelated chat.
        // Resolve the reference and permissions first, then classify only text.
        if (!intent && source && source.files.every(possiblePhoto) && enabled && this.ai.generateImage &&
            this.ai.classifyImageEdit && process.env.AI_IMAGES_ENABLED !== 'false' &&
            shouldClassifyEdit(link.prompt) && canRead(ctx, attachments) && canAttach(ctx)) {
            const choice = await this.ai.classifyImageEdit(key, ctx.user.id, link.prompt);
            if (this.ai.epochs?.get(key) !== epoch || source.expires <= Date.now()) {
                throw new UserError('La referencia a la foto ya no está disponible. No se inició la edición.');
            }
            if (choice.action === 'edit') intent = choice;
            if (choice.action === 'confirm') {
                const question = await ctx.reply('¿Quieres que aplique ese cambio a la foto? Responde a este mensaje con «hazlo» o «cancelar» en los próximos 2 minutos.');
                if (question?.id && this.ai.epochs?.get(key) === epoch) {
                    const expires = Math.min(source.expires ?? Infinity, Date.now() + TWO_MINUTES);
                    this.update(key, photos, { id: question.id, prompt: link.prompt, expires, session,
                        intent: { action: 'edit', format: choice.format },
                        source: { files: fileRefs(source.files), format: source.format } });
                }
                return true;
            }
        }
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
        if (!session && bustEdit(prompt)) {
            throw new UserError('Ese retoque requiere el modo de imágenes +18 del creador en un canal con restricción de edad.');
        }
        if (intent.action === 'generate') source = null;
        else if (intent.profile) {
            source = await profileImage(this.client, ctx, intent);
            if (this.ai.epochs?.get(key) !== epoch) throw new UserError('Se borró el contexto. No se inició la edición.');
            source.files.push(...attachments);
        } else if (!session && !source && !replyId && !photos[0]?.requireReply && photos[0]?.expires > Date.now()) {
            source = photos[0];
        }

        if (intent.action === 'edit' && !source) {
            const question = await ctx.reply(session
                ? 'Responde en los próximos 2 minutos con una imagen JPG, PNG o WebP de adultos con ropa que tengas permiso para editar.'
                : 'Responde a este mensaje con una foto JPG, PNG o WebP o un GIF animado en los próximos 2 minutos y le aplico el cambio. También puedes responder al resultado de `>avatar` o `>banner` con tu instrucción.');
            if (question?.id && this.ai.epochs?.get(key) === epoch) {
                this.update(key, photos, { id: question.id, prompt, intent, session, expires: Date.now() + TWO_MINUTES });
            }
            return true;
        }
        if (source && !intent.profile && !canRead(ctx, attachments)) {
            throw new UserError('Necesitas permiso para leer el historial del canal o adjuntar la foto directamente.');
        }
        if (!canAttach(ctx)) {
            throw new UserError('Necesito el permiso «Adjuntar archivos» para enviarte la imagen en este canal.');
        }
        if (pending) this.update(key, photos);
        const format = intent.format === 'image' && source ? source.format : intent.format;
        // A GIF can arrive after a request for a photo, or its edit can be
        // confirmed later. Keep those paths out of the still-image decoder.
        if (source?.files.some(isGifAttachment)) {
            if (source.files.length !== 1) throw new UserError('Para editar una animación, envía un solo GIF.');
            return this.visuals.edit(ctx, key, source.files[0], prompt, { ai: true, format });
        }
        const remember = this.remember(key);
        const checkSession = session ? () => {
            if (this.creatorImages.current(ctx) !== session || this.ai.epochs?.get(key) !== epoch) {
                throw new UserError('Se canceló la solicitud +18 porque cambió el acceso o se borró el contexto.');
            }
        } : null;
        await working(ctx, async output => {
            const adult = session ? { checkSession, confirmCrop: () => confirmCrop(output, checkSession) } : null;
            const image = await this.ai.makeImage(key, ctx.user.id, prompt, source?.files || [], format, adult);
            if (image === null) return;
            const file = await formatImage(image, format);
            checkSession?.();
            const sent = await output.reply({ files: [file] });
            if (session) return;
            remember(sent, fileList(sent), format);
            if (this.ai.epochs?.get(key) === epoch) this.visuals?.onResult?.(ctx, sent);
        }, session ? 'Estoy revisando la solicitud +18…' : source ? 'Estoy editando la imagen…' : 'Estoy creando la imagen…');
        return true;
    }
}

module.exports = { ImageRequests };
