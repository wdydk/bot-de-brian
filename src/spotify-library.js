'use strict';
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { UserError } = require('./core');

function link(label, url) {
    return new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
}

function playlistRow({ id, name }) {
    // Button labels are plain text. Keep untrusted names out of Discord Markdown.
    const clean = name.replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, ' ').trim() || 'Lista sin nombre';
    const title = clean.length > 48 ? clean.slice(0, 47).toWellFormed() + '…' : clean;
    return new ActionRowBuilder().addComponents(
        link('Abrir · ' + title, 'https://open.spotify.com/playlist/' + id),
        new ButtonBuilder().setStyle(ButtonStyle.Success).setLabel('Reproducir en mi Spotify')
            .setCustomId('tm:spotify:playlist:' + id)
    );
}

// Return only to the requesting user by DM or an ephemeral interaction.
async function spotifyLibrary(catalog, userId, origin, offset = 0) {
    const linked = catalog.linked(userId);
    const components = [];
    const controls = new ActionRowBuilder();
    const lines = ['**Tus listas de Spotify**'];
    if (!linked) {
        lines.push('Vincula tu cuenta y vuelve a usar `/spotify` para ver tus listas en privado.');
    } else {
        try {
            const page = await catalog.playlists(userId, offset);
            lines[0] += ' · Página ' + page.page;
            if (page.items.length) {
                lines.push('Abre una lista o reprodúcela en tu dispositivo activo con Spotify Premium.');
                components.push(...page.items.map(playlistRow));
            } else {
                lines.push('No hay listas disponibles en esta página.');
            }
            for (const [label, target] of [['Anterior', page.previous], ['Siguiente', page.next]]) {
                if (target != null) controls.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Secondary)
                    .setLabel(label).setCustomId('tm:splists:' + userId + ':' + target));
            }
        } catch (error) {
            lines.push(error instanceof UserError ? error.message : 'No pude consultar Spotify. Vuelve a intentarlo en unos minutos.');
        }
    }
    lines.push('Para escuchar en voz, entra en un canal y usa `>play <enlace público>`. Timmy reproduce las pistas que encuentre en su catálogo.');
    controls.addComponents(link(linked ? 'Actualizar permisos' : 'Vincular Spotify', origin + '/musica/spotify'));
    components.push(controls);
    return {content:lines.join('\n'), components, allowedMentions:{parse:[]}};
}

module.exports = { spotifyLibrary };
