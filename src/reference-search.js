'use strict';

const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, escapeMarkdown } = require('discord.js');
const { ExpiringCache, UserError } = require('./core');
const { magic, MAX_OUTPUT } = require('./media-center');
const { working } = require('./work-cards');
const { searchGifs, validGifURL, validGifPage } = require('./reference-gifs');
const { safeTerms, readWeb } = require('./reference-web');
const { searchImages, validImageURL, validImagePage } = require('./reference-images');
const { searchMse, validMse, MseRotation } = require('./reference-mse');
const inspector = require('./mse-inspect');

function permitted(item, kind) {
    if (kind === 'mse') return validMse(item);
    if (kind === 'gif') return validGifURL(item.url) && validGifPage(item.page);
    return validImageURL(item.url) && validImagePage(item.page);
}
const link = (label, url) => new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
const notice = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

function fallback(query, kind) {
    if (kind === 'mse') return {
        content: 'No encontré una ilustración MSE en alta resolución que pasara el filtro de texto. Prueba de nuevo con «búscame mse».',
        allowedMentions: { parse: [] }
    };
    const slug = encodeURIComponent(query.replace(/\s+/g, '-'));
    const links = kind === 'gif' ? [link('Tenor', 'https://tenor.com/search/' + slug + '-gifs'), link('GIPHY', 'https://giphy.com/search/' + slug)] :
        [link('Wikimedia Commons', 'https://commons.wikimedia.org/wiki/Special:MediaSearch?type=image&search=' + encodeURIComponent(query))];
    return { content: 'No encontré un archivo que pueda mostrar aquí. Prueba otra búsqueda o abre los resultados.',
        components: [new ActionRowBuilder().addComponents(links)], allowedMentions: { parse: [] } };
}

async function fetchFile(item, kind, signal) {
    if (!permitted(item, kind)) return null;
    const gif = kind === 'gif';
    const accept = gif ? 'image/gif' : 'image/jpeg,image/png,image/webp';
    const urls = gif && validGifURL(item.preview) ? [item.url, item.preview] : [item.url];
    for (const url of urls) {
        if (signal.aborted) break;
        try {
            const attachment = await readWeb(url, { accept, limit: MAX_OUTPUT, signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]) });
            const type = magic(attachment);
            if (!type || (gif ? type.ext !== 'gif' : !type.still)) continue;
            if (kind === 'mse' && !await inspector.cleanPortrait(attachment, signal)) continue;
            if (gif && (attachment.at(-1) !== 0x3b || attachment.readUInt16LE(6) > 4096 || attachment.readUInt16LE(8) > 4096)) continue;
            return { attachment, name: 'timmy-referencia.' + type.ext };
        } catch { /* Skip broken or oversized results without exposing signed URLs. */ }
    }
    return null;
}

// Keep the page URLs for navigation, never the downloaded bytes. Send a real
// Discord attachment so replies use the exact result visible in the message.
class ReferenceSearch {
    constructor() {
        this.pages = new ExpiringCache(300000, 500);
        this.cooldown = new ExpiringCache(3000, 3000);
        this.rotations = new ExpiringCache(30 * 60000, 1000);
        this.active = 0;
    }

    forget(userId) {
        this.rotations.delete(userId);
    }

    rotation(userId) {
        const rotation = this.rotations.get(userId) || new MseRotation();
        this.rotations.set(userId, rotation);
        return rotation;
    }

    async render(state, step) {
        const { kind, items, id } = state;
        const gif = kind === 'gif';
        const signal = AbortSignal.timeout(10000);
        let index = state.index + step;
        for (let attempts = 0; attempts < 5 && items.length && !signal.aborted; attempts++) {
            index = (index + items.length) % items.length;
            const item = items[index];
            const file = await fetchFile(item, kind, signal);
            if (file) {
                const buttons = new ActionRowBuilder();
                if (items.length > 1) {
                    for (const [action, label] of [['prev', 'Anterior'], ['next', 'Siguiente']]) {
                        buttons.addComponents(new ButtonBuilder().setCustomId('tm:ref:' + id + ':' + action)
                            .setStyle(ButtonStyle.Secondary).setLabel(label));
                    }
                }
                buttons.addComponents(link('Ver en ' + item.provider, item.page));
                const tip = gif ? 'Responde «hazlo en reversa» o «ponle el texto Hola».' : 'Responde con el cambio que quieras hacer.';
                const heading = (gif ? 'GIF' : 'Imagen') + ' · **' + escapeMarkdown(state.query) + '** · ' + (index + 1) + '/' + items.length;
                state.index = index;
                return { content: heading + '\n' + tip, files: [file], attachments: [], components: [buttons], allowedMentions: { parse: [] } };
            }
            items.splice(index, 1);
            if (index < state.index) state.index--;
            if (step < 0) index--;
        }
        return null;
    }

    async run(ctx, { kind, query }) {
        if (query.length > 100 || /[\p{Cc}\p{Cf}]/u.test(query)) throw new UserError('Usa una búsqueda de hasta 100 caracteres en una sola línea.');
        if (!safeTerms(query)) throw new UserError('Elige una búsqueda apta para todos los públicos.');
        if (this.cooldown.get(ctx.user.id) || this.active >= 4) throw new UserError('Espera unos segundos antes de buscar otra referencia.');
        this.cooldown.set(ctx.user.id, true);
        this.active++;
        const gif = kind === 'gif';
        try {
            await working(ctx, async output => {
                const options = { signal: AbortSignal.timeout(7000) };
                if (kind === 'mse') options.rotation = this.rotation(ctx.user.id);
                const search = kind === 'mse' ? searchMse(options) : gif ? searchGifs(query, options) : searchImages(query, options);
                const results = await search.catch(() => []);
                const items = results.filter(x => permitted(x, kind) && safeTerms(x.title || '')).slice(0, 10);
                const state = { id: randomUUID(), kind, items, query, index: -1, user: ctx.user.id, channel: ctx.channel.id, guild: ctx.guild?.id };
                const payload = await this.render(state, 1);
                const message = await output.reply(payload || fallback(query, kind));
                if (!payload) return;
                options.rotation?.remember(items[state.index], items);
                if (message?.id && items.length > 1) {
                    state.message = message.id;
                    this.pages.set(state.id, state);
                }
                this.onResult?.(ctx, message);
            }, gif ? 'Estoy buscando GIFs…' : 'Estoy buscando imágenes de referencia…');
        } finally { this.active--; }
    }

    async navigate(interaction, enabled) {
        const [, id, direction] = /^tm:ref:([a-f0-9-]{36}):(next|prev)$/.exec(interaction.customId) || [];
        const current = this.pages.get(id);
        if (!enabled || !current || current.channel !== interaction.channelId || current.guild !== interaction.guild?.id ||
            current.message !== interaction.message?.id) return interaction.reply(notice('Esta búsqueda ya no está disponible. Pídele otra a Timmy.'));
        if (current.user !== interaction.user.id) return interaction.reply(notice('Solo quien hizo la búsqueda puede cambiar el resultado.'));
        if (current.busy || this.active >= 4 || current.next > Date.now()) return interaction.reply(notice('Espera un momento antes de cambiar de resultado.'));
        current.busy = true;
        current.next = Date.now() + 1200;
        this.active++;
        try {
            const rotation = current.kind === 'mse' && this.rotation(current.user);
            await interaction.deferUpdate();
            // Commit the new cursor only after Discord accepts the replacement.
            const updated = { ...current, items: [...current.items] };
            const payload = await this.render(updated, direction === 'next' ? 1 : -1);
            if (!payload) return await interaction.followUp(notice('No pude cargar otra opción. Prueba de nuevo en un momento.'));
            const message = await interaction.editReply(payload);
            current.index = updated.index;
            current.items = updated.items;
            if (rotation) rotation.remember(current.items[current.index]);
            this.onResult?.(interaction, message);
        } catch {
            const error = notice('No pude cambiar el resultado. Comprueba los permisos de Timmy.');
            if (interaction.deferred) await interaction.followUp(error).catch(() => {});
            else await interaction.reply(error).catch(() => {});
        } finally { current.busy = false; this.active--; }
    }
}

module.exports = { ReferenceSearch };
