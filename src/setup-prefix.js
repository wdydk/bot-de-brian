'use strict';

const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { UserError } = require('./core');
const { canConfigure } = require('./staff-policy');

const PREFIX_INPUT = 'prefix';
const MAX_PREFIX_LENGTH = 3;

function validatePrefix(value) {
    if (typeof value !== 'string' || !value || value.length > MAX_PREFIX_LENGTH || (value !== '>' && /[\s<>@/]/.test(value))) {
        throw new UserError('Usa un prefijo de 1 a 3 caracteres sin espacios, /, <, > o @. Para usar el prefijo habitual, escribe >.');
    }
    return value;
}

function prefixModal(customId, current) {
    const input = new TextInputBuilder().setCustomId(PREFIX_INPUT).setLabel('Nuevo prefijo')
        .setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(MAX_PREFIX_LENGTH)
        .setPlaceholder('Por ejemplo, ! o >');
    if (typeof current === 'string' && current.length > 0 && current.length <= MAX_PREFIX_LENGTH) input.setValue(current);
    return new ModalBuilder().setCustomId(customId).setTitle('Cambiar prefijo')
        .addComponents(new ActionRowBuilder().addComponents(input));
}

async function savePrefix({ store, guild, user, value }) {
    const member = await guild.members.fetch({ user: user.id, force: true });
    if (!canConfigure(member, guild, store.guild(guild.id))) {
        throw new UserError('Solo el dueño o el administrador designado puede cambiar el prefijo desde /setup.');
    }
    const prefix = validatePrefix(value);
    store.patchGuild(guild.id, { prefix });
    return prefix;
}

module.exports = { PREFIX_INPUT, validatePrefix, prefixModal, savePrefix };
