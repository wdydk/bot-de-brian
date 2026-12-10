'use strict';

const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

function createParticipationControls({ client, guildId, channelId, onClick, onError }) {
    const prefix = `tm:voice-participation:${randomUUID()}:`;
    const actions = new Map([['activate', ['Activar Timmy', ButtonStyle.Primary]],
        ['wake', ['Aceptar y esperar «Oye, Timmy»', ButtonStyle.Secondary]],
        ['withdraw', ['Retirar consentimiento', ButtonStyle.Secondary]]]);
    let messageId;
    let active = false;

    function components(wake) {
        const row = new ActionRowBuilder();
        for (const [action, [label, style]] of actions) {
            if (action === 'wake' && !wake) continue;
            row.addComponents(new ButtonBuilder().setCustomId(prefix + action).setLabel(label).setStyle(style));
        }
        return [row];
    }

    function onInteraction(interaction) {
        if (!active || !interaction.isButton() || !interaction.customId.startsWith(prefix)) return;
        const action = interaction.customId.slice(prefix.length);
        if (!actions.has(action) || interaction.guildId !== guildId || interaction.channelId !== channelId || interaction.message?.id !== messageId) return;
        void onClick(action, interaction).catch(onError);
    }

    return {
        components,
        bind(notice) {
            if (active || !notice?.id || notice.guildId !== guildId || notice.channelId !== channelId) throw new Error('VOICE_NOTICE_MISMATCH');
            messageId = notice.id;
            active = true;
            client.on('interactionCreate', onInteraction);
        },
        close() { active = false; client.off('interactionCreate', onInteraction); }
    };
}

function replyPrivate(interaction, content) {
    return interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
}

function followUpPrivate(interaction, content) {
    return interaction.followUp?.({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
}

module.exports = { createParticipationControls, replyPrivate, followUpPrivate };
