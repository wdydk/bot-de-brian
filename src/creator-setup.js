'use strict';

const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
    InteractionContextType, MessageFlags, StringSelectMenuBuilder, escapeMarkdown
} = require('discord.js');
const { UserError } = require('./core');
const { CREATOR_ID } = require('./sensei');

const prefix = 'tm:creator:';
const pageSize = 25;
const row = (...items) => new ActionRowBuilder().addComponents(items);
const button = (action, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(prefix + action).setLabel(label).setStyle(style);
const close = () => button('close', 'Cerrar');
const name = guild => guild.name.replace(/[\r\n]/g, ' ').trim().slice(0, 100) || guild.id;

function requireCreator(actorId) {
    if (actorId !== CREATOR_ID) throw new UserError('Solo el creador de Timmy puede abrir este panel.');
}

function view(description, components, footer) {
    const card = new EmbedBuilder().setColor(0x7188ef).setTitle('Setup del creador · IA de texto')
        .setDescription(description).setFooter({ text: footer });
    return { content: null, embeds: [card], components, allowedMentions: { parse: [] } };
}

function createCreatorSetup({ client, store, guildAllowed = () => true, enabled }) {
    const available = guild => typeof guild?.id === 'string' && /^\d{17,20}$/.test(guild.id) &&
        guild.available !== false && guildAllowed(guild.id);
    const shared = id => store.data.guilds[id]?.astraEnabled === true;
    const paused = id => store.data.guilds[id]?.ai === false;
    const model = id => shared(id) ? 'GPT-6.3 Astra' : 'GPT-6.2 Sol';

    function panel(actorId, requested = 0) {
        requireCreator(actorId);
        if (!enabled) return view('Para usar Sol y Astra, configura OpenAI como proveedor de texto.', [row(close())], 'OpenAI inactivo');
        const guilds = [...client.guilds.cache.values()].filter(available)
            .sort((a, b) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id));
        if (!guilds.length) return view('Timmy no tiene servidores disponibles.', [row(close())], 'Sin servidores');

        const pages = Math.ceil(guilds.length / pageSize);
        const page = Math.min(requested, pages - 1);
        const options = guilds.slice(page * pageSize, (page + 1) * pageSize).map(guild => ({
            label: name(guild), value: guild.id,
            description: model(guild.id) + (paused(guild.id) ? ' · IA apagada' : '') + ' · ' + guild.id
        }));
        const menu = new StringSelectMenuBuilder().setCustomId(prefix + 'select:' + page)
            .setPlaceholder('Elegir servidor').addOptions(options);
        const nav = [];
        if (page > 0) nav.push(button('page:' + (page - 1), 'Anterior'));
        if (page + 1 < pages) nav.push(button('page:' + (page + 1), 'Siguiente'));
        return view('Tú ya usas **GPT-6.3 Astra** donde la IA está activa. Los demás usan **GPT-6.2 Sol** por defecto.\n\nElige un servidor para compartir Astra con sus miembros o volver a Sol.',
            [row(menu), row(...nav, close())], `Página ${page + 1} de ${pages}`);
    }

    function currentGuild(id) {
        const guild = client.guilds.cache.get(id);
        if (!available(guild) || guild.id !== id) throw new UserError('Ese servidor ya no está disponible en Timmy.');
        return guild;
    }

    function detail(guild, page, saved = false) {
        const { id } = guild;
        const toggle = shared(id) ? button('off:' + page + ':' + id, 'Volver a Sol')
            : button('on:' + page + ':' + id, 'Activar Astra', ButtonStyle.Primary).setDisabled(paused(id));
        return view([
            '**' + escapeMarkdown(name(guild)) + '** · `' + id + '`',
            'Modelo para los miembros · **' + model(id) + '**',
            paused(id) ? 'La IA sigue apagada en este servidor.' : 'El cambio solo afecta a las conversaciones en este servidor.',
            'Astra cuesta más por token que Sol. Tu cuenta conserva Astra.'
        ].join('\n\n'), [row(toggle, button('page:' + page, 'Volver'), close())], saved ? 'Ajuste guardado' : 'Solo el creador puede cambiar el modelo');
    }

    async function handle(i) {
        if (!i.customId?.startsWith(prefix)) return false;
        requireCreator(i.user.id);
        const dm = !i.guildId && !i.guild && (i.context === InteractionContextType.BotDM || i.channel?.type === ChannelType.DM);
        if (!dm && !i.message?.flags?.has(MessageFlags.Ephemeral)) throw new UserError('Abre el panel en privado.');
        const action = i.customId.slice(prefix.length);
        if (i.isButton() && action === 'open') {
            await i.reply({ ...panel(i.user.id), flags: MessageFlags.Ephemeral });
        } else if (i.isButton() && action === 'close') {
            await i.update({ content: 'Panel cerrado.', embeds: [], components: [] });
        } else {
            const page = /^page:(\d{1,8})$/.exec(action);
            const select = /^select:(\d{1,8})$/.exec(action);
            const change = /^(on|off):(\d{1,8}):(\d{17,20})$/.exec(action);
            if (!enabled || (page && i.isButton())) {
                await i.update(panel(i.user.id, Number(page?.[1] || 0)));
            } else if (select && i.isStringSelectMenu() && i.values.length === 1) {
                await i.update(detail(currentGuild(i.values[0]), select[1]));
            } else if (change && i.isButton()) {
                await i.deferUpdate();
                const [, action, page, id] = change;
                const guild = currentGuild(id);
                const astraEnabled = action === 'on';
                if (astraEnabled && paused(id)) throw new UserError('La IA está apagada en este servidor.');
                if (shared(id) !== astraEnabled) store.patchGuild(id, { astraEnabled });
                await i.editReply(detail(guild, page, true));
            } else throw new UserError('Vuelve a abrir el setup del creador.');
        }
        return true;
    }

    return { panel, handle };
}

module.exports = { createCreatorSetup };
