'use strict';

const { ApplicationCommandOptionType: Option, MessageFlags } = require('discord.js');
const { UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');

const DEFAULTS = Object.freeze({ voice: 'echo', locale: 'auto', idleSeconds: 60, wake: false });
const LOCALES = Object.freeze({ auto: 'Automático', es: 'Español', en: 'Inglés' });
const VOICES = Object.freeze({ echo: 'Echo', cedar: 'Cedar' });
const MIN_IDLE = 30;
const MAX_IDLE = 180;
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });

function choices(values) {
    return Object.entries(values).map(([value, name]) => ({ name, value }));
}

const definition = {
    name: 'voice', description: 'Prueba privada de Timmy Voice AI', options: [
        { type: Option.Subcommand, name: 'join', description: 'Conecta Timmy al canal de voz autorizado' },
        { type: Option.Subcommand, name: 'leave', description: 'Cierra la sesión y desconecta a Timmy' },
        { type: Option.Subcommand, name: 'settings', description: 'Consulta o cambia los ajustes de la próxima sesión', options: [
            { type: Option.String, name: 'voz', description: 'Voz de Timmy', choices: choices(VOICES) },
            { type: Option.String, name: 'idioma', description: 'Idioma preferido', choices: choices(LOCALES) },
            { type: Option.Integer, name: 'inactividad', description: 'Segundos antes de desconectar', min_value: MIN_IDLE, max_value: MAX_IDLE },
            { type: Option.Boolean, name: 'activacion_experimental', description: 'Habilita la frase local «Oye, Timmy»' }
        ] },
        { type: Option.Subcommand, name: 'status', description: 'Consulta el estado de la sesión' },
        { type: Option.Subcommand, name: 'usage', description: 'Consulta el consumo y presupuesto de la voz' }
    ]
};

function settingsFrom(raw) {
    return {
        voice: Object.hasOwn(VOICES, raw?.voice) ? raw.voice : DEFAULTS.voice,
        locale: Object.hasOwn(LOCALES, raw?.locale) ? raw.locale : DEFAULTS.locale,
        idleSeconds: Number.isInteger(raw?.idleSeconds) && raw.idleSeconds >= MIN_IDLE && raw.idleSeconds <= MAX_IDLE ? raw.idleSeconds : DEFAULTS.idleSeconds,
        wake: raw?.wake === true
    };
}

function updateSettings(options, current, wakeAvailable) {
    const voice = options.getString('voz');
    const locale = options.getString('idioma');
    const idleSeconds = options.getInteger('inactividad');
    const wake = options.getBoolean('activacion_experimental');
    if (voice !== null && !Object.hasOwn(VOICES, voice)) throw new UserError('Selecciona Echo o Cedar.');
    if (locale !== null && !Object.hasOwn(LOCALES, locale)) throw new UserError('Selecciona un idioma del menú.');
    if (idleSeconds !== null && (!Number.isInteger(idleSeconds) || idleSeconds < MIN_IDLE || idleSeconds > MAX_IDLE)) {
        throw new UserError('La inactividad debe estar entre 30 y 180 segundos.');
    }
    if (wake === true && !wakeAvailable) throw new UserError('El detector local aún no está configurado en este servicio.');
    return { voice: voice ?? current.voice, locale: locale ?? current.locale, idleSeconds: idleSeconds ?? current.idleSeconds, wake: wake ?? current.wake };
}

function settingsText(settings, wakeAvailable) {
    return [
        `Voz **${VOICES[settings.voice]}** · Idioma **${LOCALES[settings.locale]}** · Inactividad **${settings.idleSeconds} s**`,
        'Método principal **Activar Timmy**.',
        `«Oye, Timmy» **${wakeAvailable ? settings.wake ? 'experimental y activo' : 'desactivado' : 'no disponible en este servicio'}**.`,
        'Los ajustes se aplican al conectar la próxima sesión.'
    ].join('\n');
}

function usageText(totals) {
    const line = (title, figures, limit) => `**${title} · ${currency.format(limit)}**\nConsumo estimado ${currency.format(figures.estimatedUsd)} · Reservado ${currency.format(figures.heldUsd)} · Disponible ${currency.format(figures.availableUsd)}`;
    const lines = [line(`Mes UTC ${totals.month}`, totals.monthly, totals.monthlyLimitUsd)];
    if (totals.testing) lines.push(line('Pruebas acumuladas', totals.testing, totals.testLimitUsd));
    return lines.join('\n\n');
}

function statusText(session, ownership, unavailable) {
    if (unavailable) return 'Timmy Voice AI está inactivo. Revisa la configuración de voz y el registro de consumo del servicio.';
    if (!session) return ownership ? 'La conexión de voz está ocupada o terminando de cerrarse.' : 'Timmy Voice AI está desconectado.';
    const phases = { connecting: 'Conectando', armed: 'En espera de activación', activating: 'Abriendo Realtime',
        listening: 'Conversación activa', active: 'Conversación activa', closing: 'Desconectando' };
    return `${phases[session.phase] || 'Sesión de voz activa'} en <#${session.channelId}> con **${VOICES[session.voice] || VOICES.echo}**.`;
}

function createVoiceCommands({ pilot, store, sessions, budget, ownership }) {
    async function handle(interaction) {
        if (!pilot || interaction.user?.id !== CREATOR_ID || interaction.guildId !== pilot.guildId || interaction.guild?.id !== pilot.guildId) {
            await interaction.reply({ content: 'Timmy Voice AI está disponible para el creador en el servidor piloto.', flags: MessageFlags.Ephemeral });
            return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const reply = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
        const guild = interaction.guild;
        const action = interaction.options.getSubcommand();
        if (action === 'settings') {
            const current = settingsFrom(store.guild(guild.id).voiceAi);
            const next = updateSettings(interaction.options, current, Boolean(pilot.wakeConfig));
            if (Object.keys(next).some(key => next[key] !== current[key])) store.patchGuild(guild.id, { voiceAi: next });
            return reply(settingsText(next, Boolean(pilot.wakeConfig)));
        }
        if (action === 'status') return reply(statusText(sessions?.status(guild.id), ownership?.status(guild.id), !sessions));
        if (action === 'usage') {
            if (!budget) throw new UserError('El registro de consumo de voz no está disponible.');
            return reply(usageText(budget.totals()));
        }
        if (action === 'leave') {
            if (!sessions) return reply('Timmy Voice AI está desconectado.');
            const left = await sessions.leave(guild.id, interaction.user.id);
            return reply(left ? 'Sesión de Timmy Voice AI cerrada.' : 'Timmy Voice AI está desconectado.');
        }
        if (action !== 'join') throw new UserError('Este subcomando de voz no está disponible.');
        if (!sessions) throw new UserError('No se pudo habilitar Voice AI. Revisa la configuración del piloto y el registro de consumo.');
        const settings = settingsFrom(store.guild(guild.id).voiceAi);
        const session = await sessions.join({ guild, channelId: pilot.channelId, userId: interaction.user.id, settings });
        return reply(`${statusText(session)} Usa **Activar Timmy** en el chat del canal de voz.`);
    }

    return { handle };
}

async function registerPilotCommand(client, pilotGuildId, standardGuildId) {
    if (!pilotGuildId || pilotGuildId === standardGuildId) return;
    const guild = await client.guilds.fetch(pilotGuildId);
    await guild.commands.create(definition);
}

module.exports = { definition, registerPilotCommand, createVoiceCommands, settingsFrom };
