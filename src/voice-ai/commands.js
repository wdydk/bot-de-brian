'use strict';

const { ApplicationCommandOptionType: Option, MessageFlags } = require('discord.js');
const { UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');
const { budgetBlock } = require('./budget');
const { checkBudget, budgetMessage } = require('./diagnostics');

const DEFAULTS = Object.freeze({ voice: 'echo', locale: 'auto', idleSeconds: 60 });
const LOCALES = Object.freeze({ auto: 'Automático', es: 'Español', en: 'Inglés' });
const MIN_IDLE = 30;
const MAX_IDLE = 180;
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });

const definition = {
    name: 'voice', description: 'Habla con Timmy Voice AI en un canal autorizado', options: [
        { type: Option.Subcommand, name: 'join', description: 'Conecta Timmy al canal de voz autorizado' },
        { type: Option.Subcommand, name: 'leave', description: 'Retira tu consentimiento o cierra la sesión si eres el creador' },
        { type: Option.Subcommand, name: 'settings', description: 'Consulta o cambia los ajustes de voz como creador', options: [
            { type: Option.String, name: 'idioma', description: 'Idioma preferido', choices: Object.entries(LOCALES).map(([value, name]) => ({ name, value })) },
            { type: Option.Integer, name: 'inactividad', description: 'Segundos antes de desconectar', min_value: MIN_IDLE, max_value: MAX_IDLE }
        ] },
        { type: Option.Subcommand, name: 'status', description: 'Consulta el estado de la sesión' },
        { type: Option.Subcommand, name: 'usage', description: 'Consulta el consumo de voz' }
    ]
};

function settingsFrom(raw) {
    return {
        voice: DEFAULTS.voice,
        locale: Object.hasOwn(LOCALES, raw?.locale) ? raw.locale : DEFAULTS.locale,
        idleSeconds: Number.isInteger(raw?.idleSeconds) && raw.idleSeconds >= MIN_IDLE && raw.idleSeconds <= MAX_IDLE ? raw.idleSeconds : DEFAULTS.idleSeconds
    };
}

function updateSettings(options, current) {
    const locale = options.getString('idioma');
    const idleSeconds = options.getInteger('inactividad');
    if (locale !== null && !Object.hasOwn(LOCALES, locale)) throw new UserError('Selecciona un idioma del menú.');
    if (idleSeconds !== null && (!Number.isInteger(idleSeconds) || idleSeconds < MIN_IDLE || idleSeconds > MAX_IDLE)) {
        throw new UserError('La inactividad debe estar entre 30 y 180 segundos.');
    }
    return { ...current, locale: locale ?? current.locale, idleSeconds: idleSeconds ?? current.idleSeconds };
}

function settingsText(settings, access, wakeAvailable) {
    return [
        `Voz **Echo** · Idioma **${LOCALES[settings.locale]}** · Inactividad **${settings.idleSeconds} s**`,
        'Pulsa **Activar Timmy** una vez por sesión.',
        `«Oye, Timmy» **${wakeAvailable ? access.wake ? 'experimental con consentimiento local' : 'desactivado' : 'no disponible en este servicio'}**.`,
        'Los roles y canales se gestionan en Timmy Voice Control.'
    ].join('\n');
}

function amounts(figures) {
    return `Consumo estimado ${currency.format(figures.estimatedUsd)} · Reservado ${currency.format(figures.heldUsd)}`;
}

function usageText(totals) {
    const line = (title, figures, limit) => `**${title} · ${currency.format(limit)}**\n${amounts(figures)} · Disponible ${currency.format(figures.availableUsd)}`;
    const lines = [line(`Mes UTC ${totals.month}`, totals.monthly, totals.monthlyLimitUsd)];
    if (totals.guild) lines.push(line('Servidor', totals.guild, totals.guild.monthlyLimitUsd));
    if (totals.testing) lines.push(line('Pruebas acumuladas', totals.testing, totals.testLimitUsd));
    const blocked = budgetBlock(totals);
    if (blocked) lines.push(budgetMessage(blocked, true, false));
    return lines.join('\n\n');
}

function statusText(session, ownership, unavailable) {
    if (unavailable) return 'Timmy Voice AI está inactivo en este servicio.';
    if (!session) return ownership ? 'La conexión de voz está ocupada o terminando de cerrarse.' : 'Timmy Voice AI está desconectado.';
    const phases = { connecting: 'Conectando', armed: 'En espera de activación', activating: 'Abriendo Realtime',
        listening: 'Conversación activa', active: 'Conversación activa', closing: 'Desconectando' };
    return `${phases[session.phase] || 'Sesión de voz activa'} en <#${session.channelId}> con **Echo**.`;
}

function joinError(code, message) {
    return Object.assign(new UserError(message), { code });
}

function createVoiceCommands({ policy, store, sessions, budget, ownership, wakeAvailable, log = () => {} }) {
    async function handle(interaction) {
        const guild = interaction.guild;
        const userId = interaction.user?.id;
        if (!guild?.id || guild.id !== interaction.guildId || !userId) {
            await interaction.reply({ content: 'Usa Timmy Voice AI dentro de un servidor autorizado.', flags: MessageFlags.Ephemeral });
            return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const reply = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
        const creator = userId === CREATOR_ID;
        const action = interaction.options.getSubcommand();
        const channelId = guild.voiceStates?.cache.get(userId)?.channelId;
        if (action === 'settings' && creator) {
            const current = settingsFrom(store.guild(guild.id).voiceAi);
            const next = updateSettings(interaction.options, current);
            if (next.locale !== current.locale || next.idleSeconds !== current.idleSeconds) store.patchGuild(guild.id, { voiceAi: next });
            return reply(settingsText(next, policy.getPolicy(guild.id), wakeAvailable));
        }
        if (action === 'leave') {
            const left = await sessions?.leave(guild.id, userId);
            return reply(left ? creator ? 'Sesión de Timmy Voice AI cerrada.' : 'Tu participación en Voice AI terminó.' : 'No tienes una sesión que cerrar.');
        }
        if (action === 'join') {
            if (!sessions || guild.available === false) throw joinError('VOICE_JOIN_UNAVAILABLE', 'Timmy Voice AI no está disponible para conectarse ahora.');
            const access = policy.getPolicy(guild.id);
            if (policy.isEmergency()) throw joinError('VOICE_JOIN_PAUSED', creator
                ? 'Voice AI está en pausa global. Puedes retirar la pausa en Timmy Voice Control.'
                : 'Voice AI está en pausa.');
            if (access.mode === 'disabled') throw joinError('VOICE_JOIN_DISABLED', creator
                ? 'Voice AI está desactivado en este servidor. Habilítalo en Timmy Voice Control.'
                : 'Voice AI está desactivado en este servidor.');
            if (!channelId) throw joinError('VOICE_JOIN_NOT_IN_CHANNEL', 'Discord no te muestra conectado a un canal de voz de este servidor. Entra al canal y vuelve a usar `/voice join` con la misma cuenta.');
            if (!policy.channelAllowed(guild, channelId)) throw joinError('VOICE_JOIN_CHANNEL_DENIED', creator
                ? `Discord te muestra en <#${channelId}>. Para usar Voice AI, entra a un canal de voz autorizado o guarda ese canal en Timmy Voice Control.`
                : 'Tu canal actual no está habilitado para Timmy Voice AI.');
            if (!policy.canParticipate(guild, userId, channelId)) throw joinError('VOICE_ACCESS_DENIED', 'Tu cuenta no tiene acceso a Voice AI en este canal.');
            if (budget && !sessions.status(guild.id)) {
                const blocked = checkBudget(budget, { guildId: guild.id });
                if (blocked) {
                    log({ phase: 'JOIN', code: blocked });
                    throw joinError(blocked, budgetMessage(blocked, creator));
                }
            }
            const settings = { ...settingsFrom(store.guild(guild.id).voiceAi), wake: access.wake && wakeAvailable };
            const session = await sessions.join({ guild, channelId, userId, settings });
            return reply(`${statusText(session)} Si aún no participas, pulsa **Activar Timmy** una vez en el chat del canal. Habla cuando recibas la confirmación privada.`);
        }
        if (!creator && !policy.canParticipate(guild, userId, channelId)) throw new UserError('Tu cuenta no tiene acceso a Voice AI en este canal.');
        if (action === 'status') return reply(statusText(sessions?.status(guild.id), ownership?.status(guild.id), !sessions || policy.isEmergency()));
        if (action === 'settings') return reply(settingsText(settingsFrom(store.guild(guild.id).voiceAi), policy.getPolicy(guild.id), wakeAvailable));
        if (action === 'usage') {
            if (!budget) throw new UserError('El registro de consumo de voz no está disponible.');
            let totals;
            try { totals = budget.totals({ guildId: guild.id, userId: creator ? undefined : userId }); }
            catch {
                log({ phase: 'USAGE', code: 'VOICE_LEDGER_UNAVAILABLE' });
                throw new UserError('El registro de consumo de voz no está disponible.');
            }
            return reply(creator ? usageText(totals) : `**Tu consumo · ${totals.month} UTC**\n${amounts(totals.user)}`);
        }
        throw new UserError('Este subcomando de voz no está disponible.');
    }

    return { handle };
}

async function registerPilotCommand(client, pilotGuildId, standardGuildId) {
    if (!pilotGuildId || pilotGuildId === standardGuildId) return;
    const guild = await client.guilds.fetch(pilotGuildId);
    await guild.commands.create(definition);
}

module.exports = { definition, registerPilotCommand, createVoiceCommands, settingsFrom };
