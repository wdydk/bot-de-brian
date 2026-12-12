'use strict';

const { randomBytes } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } = require('discord.js');
const { ExpiringCache, Serial, UserError } = require('./core');
const { formatAnswer, rank } = require('./command-help');

const pageSize = 8;
const quiet = { parse: [], repliedUser: false };
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const row = (...components) => new ActionRowBuilder().addComponents(components);
const commandSyntax = (entry, prefix) => entry.slash.length ? '/' + entry.slash[0].name : prefix + entry.name;
const starterTasks = [
    ['level', 'Ver mi nivel', 'Consulta tu nivel y la XP que te falta.'],
    ['ticket', 'Abrir un ticket', 'Encuentra el panel de soporte y abre una solicitud privada.'],
    ['play', 'Poner música', 'Entra a voz, abre el comando y escribe el nombre de una canción o pega su enlace.'],
    ['sorteos', 'Ver sorteos abiertos', 'Encuentra sorteos abiertos y pulsa Entrar en el que te interese.'],
    ['ask', 'Hacer una pregunta', 'Escribe una pregunta, como «¿Cómo pongo música?».'],
    ['avatar', 'Ver un avatar', 'Muestra tu avatar o selecciona a otro miembro.']
];

function openView(entries, query, prefix) {
    if (!query) return { kind: 'home' };
    const category = entries.find(entry => fold(entry.category) === fold(query))?.category;
    if (category) return { kind: 'category', category, page: 0 };
    const result = rank(entries, query, '', prefix);
    if (result.best) return { kind: 'command', name: result.best.name, category: result.best.category, page: 0 };
    if (result.items.length) return { kind: 'search', query, page: 0 };
    return { kind: 'home', notice: 'No encontré esa opción entre los comandos disponibles aquí. Elige una categoría o busca por lo que quieres hacer.' };
}

function render(id, view, { entries, prefix, origin, guild, levelsEnabled, aiEnabled, slashOnly }) {
    const actions = [];
    const card = new EmbedBuilder().setColor(0x7c83ff).setAuthor({ name: 'Timmy Max · Ayuda' });
    const categories = [...new Set(entries.map(e => e.category))].sort((a, b) => a.localeCompare(b, 'es'));
    const command = view.kind === 'command' && entries.find(entry => entry.name === view.name);
    const control = (action, label, style = ButtonStyle.Secondary) => new ButtonBuilder()
        .setCustomId(`tm:help:${id}:${action}`).setLabel(label).setStyle(style);
    const menu = (action, placeholder, options) => row(new StringSelectMenuBuilder()
        .setCustomId(`tm:help:${id}:${action}`).setPlaceholder(placeholder).addOptions(options));
    if (categories.length) actions.push(menu('category', 'Explorar por categoría', categories.map(category => ({ label: category, value: category,
        default: view.category === category && view.kind !== 'search' }))));

    if (command) {
        card.setTitle('Cómo usar ' + command.name).setDescription(formatAnswer(command, prefix, slashOnly)).setFooter({ text: command.category });
        actions.push(row(control('back', 'Volver'), control('home', 'Inicio')));
    } else if (view.kind === 'category' || view.kind === 'search') {
        const results = view.kind === 'search' ? rank(entries, view.query, '', prefix) : null;
        const matches = results?.items || entries.filter(e => e.category === view.category);
        if (!matches.length) return render(id, { kind: 'home', notice: 'Estas opciones ya no están disponibles aquí.' }, { entries, prefix, origin, guild, levelsEnabled, aiEnabled, slashOnly });
        const count = Math.ceil(matches.length / pageSize);
        const page = Math.max(0, Math.min(view.page, count - 1));
        const options = matches.slice(page * pageSize, (page + 1) * pageSize);
        const summaries = options.map(entry => {
            const slash = entry.slash[0]?.name;
            return [slash && `\`/${slash}\``, !slashOnly && `\`${prefix}${entry.name}\``].filter(Boolean).join(' · ') + '\n' + entry.description;
        });
        card.setTitle(view.kind === 'category' ? view.category : 'Resultados de ayuda')
            .setDescription([results?.advice, ...summaries].filter(Boolean).join('\n\n'))
            .setFooter({ text: `${matches.length} ${matches.length === 1 ? 'comando' : 'comandos'} · Página ${page + 1} de ${count}` });
        actions.push(menu('command', 'Ver cómo se usa un comando', options.map(entry => ({ label: commandSyntax(entry, prefix), value: entry.name }))));
        const nav = [control('home', 'Inicio')];
        if (count > 1) nav.push(control('previous', 'Anterior').setDisabled(page === 0), control('next', 'Siguiente').setDisabled(page === count - 1));
        actions.push(row(...nav));
    } else {
        const starters = starterTasks.flatMap(([name, label, description]) => {
            if ((name === 'level' && !levelsEnabled) || (name === 'ask' && !aiEnabled)) return [];
            const entry = entries.find(item => item.name === name);
            return entry ? [{ name, label, description, syntax: commandSyntax(entry, prefix) }] : [];
        }).slice(0, 4);
        const admin = entries.find(entry => entry.name === 'setup');
        card.setTitle('¿Qué quieres hacer con Timmy?').setDescription(view.notice || 'Elige una tarea para empezar o explora los comandos disponibles en este canal.');
        if (starters.length) card.addFields({ name: 'Prueba una tarea', value: starters.map(item => `\`${item.syntax}\` · ${item.description}`).join('\n') });
        if (admin) card.addFields({ name: 'Configura el servidor', value: '`/setup` abre los ajustes de comunidad, tickets, registros y diseños de embeds.' });
        card.addFields({ name: 'Busca ayuda en Discord', value: 'Escribe `/help` y usa el campo `categoria` para poner el nombre de un comando, una categoría o lo que quieres hacer. ' +
            (guild ? `Si prefieres mensajes de texto, usa \`${prefix}help\`.` : 'La ayuda en un canal del servidor incluye las funciones de ese servidor.') });
        const taskOptions = starters.map(item => ({ label: item.label, value: item.name, description: item.syntax }));
        if (admin) taskOptions.push({ label: 'Configurar mi servidor', value: admin.name, description: '/setup' });
        if (taskOptions.length) actions.unshift(menu('command', 'Elige una tarea', taskOptions));
        if (origin) actions.push(row(
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Guía rápida').setURL(origin + '/guia'),
            new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Buscar en la web').setURL(origin + '/commands')
        ));
    }
    return { content: null, embeds: [card], components: actions, allowedMentions: quiet };
}

function createHelpPanel({ getHelp, privateReply }) {
    const sessions = new ExpiringCache(15 * 60000, 500);
    const serial = new Serial();
    return {
        async open(ctx, query) {
            const data = getHelp(ctx);
            const privateDM = Boolean(ctx.guild && !ctx.isSlash && data.needsPrivateReply);
            const publicView = Boolean(ctx.guild && !ctx.isSlash && !privateDM);
            const id = randomBytes(8).toString('hex');
            const view = openView(data.entries, query, data.prefix);
            sessions.set(id, { guild: ctx.guild, channel: ctx.channel, channelId: ctx.channel?.id || ctx.source?.channelId, userId: ctx.user.id, privateDM, publicView, view });
            const payload = render(id, view, data);
            try {
                await (privateDM ? privateReply(ctx, payload) : ctx.reply(payload));
            } catch (error) {
                sessions.delete(id);
                throw error;
            }
        },
        async handle(i) {
            if (!i.customId?.startsWith('tm:help:')) return false;
            const [, , id, action] = i.customId.split(':');
            const session = sessions.get(id);
            if (!session) throw new UserError('Esta ayuda caducó. Escribe /help para abrirla de nuevo.');
            const samePlace = session.privateDM ? !i.guildId : i.channelId === session.channelId && (i.guildId || null) === (session.guild?.id || null);
            if (session.userId !== i.user.id || !samePlace) {
                throw new UserError('Este menú pertenece a otra persona. Escribe /help para abrir el tuyo.');
            }
            await i.deferUpdate();
            return serial.run(id, async () => {
                const { guild, channel, publicView } = session;
                const member = guild && await guild.members.fetch({ user: i.user.id, force: true }).catch(() => null);
                if (guild && !member) {
                    sessions.delete(id);
                    await i.editReply({ content: 'No pude comprobar tu acceso. Abre /help en el servidor para intentarlo de nuevo.', embeds: [], components: [] });
                    return true;
                }
                const data = getHelp({ guild, channel, user: i.user, member, source: i }, publicView);
                let view = session.view;
                if (action === 'category' && i.isStringSelectMenu()) {
                    const category = i.values[0];
                    view = data.entries.some(entry => entry.category === category) ? { kind: 'category', category, page: 0 }
                        : { kind: 'home', notice: 'Esa categoría ya no está disponible aquí.' };
                } else if (action === 'command' && i.isStringSelectMenu()) {
                    const entry = data.entries.find(item => item.name === i.values[0]);
                    const previous = view.kind === 'command' ? view.previous : view;
                    view = entry ? { kind: 'command', name: entry.name, category: entry.category, previous }
                        : { kind: 'home', notice: 'Ese comando ya no está disponible aquí.' };
                } else if (i.isButton() && action === 'home') view = { kind: 'home' };
                else if (i.isButton() && action === 'back' && view.kind === 'command') view = view.previous || { kind: 'category', category: view.category, page: 0 };
                else if (i.isButton() && ['previous', 'next'].includes(action) && ['category', 'search'].includes(view.kind)) {
                    const options = view.kind === 'category' ? data.entries.filter(entry => entry.category === view.category) : rank(data.entries, view.query, '', data.prefix).items;
                    const page = view.page + (action === 'next' ? 1 : -1);
                    view = { ...view, page: Math.max(0, Math.min(page, Math.ceil(options.length / pageSize) - 1)) };
                } else throw new UserError('Usa los controles de la vista de ayuda actual.');
                await i.editReply(render(id, view, data));
                session.view = view;
                return true;
            });
        }
    };
}

module.exports = { createHelpPanel };
