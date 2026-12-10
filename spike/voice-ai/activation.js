'use strict';

const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { CREATOR_ID } = require('../../src/sensei');

function createActivation({ client, guildId, channelId, canActivate, onActivate, onError = () => {}, maxAgeMs = 90_000 }) {
    const customId = `timmy-voice:activate:${randomUUID()}`;
    const components = [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(customId).setLabel('Activar Timmy').setStyle(ButtonStyle.Primary)
    )];
    const abort = new AbortController();
    let state = 'unbound';
    let messageId;
    let expiresAt;

    function close() {
        if (state === 'closed') return;
        state = 'closed';
        abort.abort();
        client.off('interactionCreate', onInteraction);
    }

    function allowed() {
        return Date.now() < expiresAt && canActivate() === true;
    }

    async function start(source, acknowledge = async () => true) {
        try {
            if (state !== 'armed' || !allowed()) return false;
            state = 'starting';
            const acknowledged = await acknowledge();
            if (state !== 'starting') return false;
            if (!acknowledged || !allowed()) {
                state = 'armed';
                return false;
            }
            state = 'active';
            await onActivate({ source, signal: abort.signal });
            return state === 'active';
        } catch {
            fail();
            return false;
        }
    }

    async function handleInteraction(interaction) {
        if (!interaction.isButton() || interaction.customId !== customId) return false;
        const isCreatorInRoom = interaction.user.id === CREATOR_ID &&
            interaction.guild?.voiceStates?.cache.get(CREATOR_ID)?.channelId === channelId;
        const matchesNotice = interaction.guildId === guildId && interaction.channelId === channelId &&
            interaction.message?.id === messageId;
        if (!matchesNotice || !isCreatorInRoom || state !== 'armed' || !allowed()) {
            await interaction.reply({
                content: 'Este botón está disponible para el creador en la sala de pruebas activa.',
                flags: MessageFlags.Ephemeral
            }).catch(() => {});
            return true;
        }
        await start('button', () => interaction.deferUpdate().then(() => true, () => false));
        return true;
    }

    function fail() {
        if (state === 'closed') return;
        close();
        onError('ACTIVATION_FAILED');
    }

    function onInteraction(interaction) {
        void handleInteraction(interaction).catch(fail);
    }

    function bind(notice) {
        if (state !== 'unbound' || !notice?.id || notice.guildId !== guildId || notice.channelId !== channelId) {
            throw new Error('ACTIVATION_NOTICE_MISMATCH');
        }
        messageId = notice.id;
        expiresAt = Date.now() + maxAgeMs;
        state = 'armed';
        client.on('interactionCreate', onInteraction);
    }

    return { components, bind, close, handleInteraction, triggerWake: () => start('wake') };
}

module.exports = { createActivation };
