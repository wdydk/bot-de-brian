'use strict';

const { ChannelType } = require('discord.js');
const { UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');

const VOICE_CONTROL_PATH = '/creator/voice';
const MODES = Object.freeze({ disabled: 'Desactivado', creator: 'Solo creador', roles: 'Roles autorizados', public: 'Público en este servidor' });
const PHASES = Object.freeze({ connecting: 'Conectando', armed: 'Esperando participación', listening: 'Escuchando', active: 'Activa', closing: 'Cerrando' });
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });

function assertCreator(actorId) {
    if (actorId !== CREATOR_ID) throw new UserError('Voice Control está reservado al creador.');
}

const money = amount => Number.isFinite(amount) && amount >= 0 ? currency.format(amount) : '—';
const csrfField = csrf => `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
const guildField = guildId => `<input type="hidden" name="guild" value="${escape(guildId)}">`;
const ordered = values => [...values].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es') || a.id.localeCompare(b.id));

function getGuild(client, guildId) {
    if (!snowflake(guildId)) throw new UserError('Selecciona un servidor de Timmy.');
    const guild = client.guilds.cache.get(guildId);
    if (!guild || guild.available === false) throw new UserError('Ese servidor no está disponible en esta instancia.');
    return guild;
}

async function guildOptions(guild) {
    const [roles, channels] = await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);
    return {
        roles: ordered([...roles.values()].filter(role => snowflake(role?.id) && role.id !== guild.id)),
        channels: ordered([...channels.values()].filter(channel => snowflake(channel?.id) && channel.type === ChannelType.GuildVoice))
    };
}

function checkboxGroup(label, name, choices, selected) {
    const current = new Set(selected);
    const orderedChoices = [...choices].sort((a, b) => Number(current.has(b.id)) - Number(current.has(a.id)));
    const inputs = orderedChoices.map(choice => `<label class="tm-voice-choice"><input type="checkbox" name="${name}" value="${escape(choice.id)}"${current.has(choice.id) ? ' checked' : ''}><span>${escape(choice.name)}<code>${escape(choice.id)}</code></span></label>`).join('');
    return `<fieldset class="tm-voice-fieldset"><legend>${label}</legend><div class="tm-voice-choices">${inputs || '<p>No hay opciones disponibles.</p>'}</div></fieldset>`;
}

function modeOptions(current) {
    return Object.entries(MODES).map(([value, name]) => `<option value="${value}"${value === current ? ' selected' : ''}>${name}</option>`).join('');
}

function actionButton(csrf, guildId, action, label) {
    return `<form method="post" action="${VOICE_CONTROL_PATH}">${csrfField(csrf)}${guildId ? guildField(guildId) : ''}<button class="button" name="action" value="${action}">${label}</button></form>`;
}

function usageSection(usage) {
    if (!usage) return '<h3>Consumo</h3><p>Registro de consumo no disponible.</p>';
    const balances = `<p>Límite ${money(usage.monthlyLimitUsd)} · Consumo estimado ${money(usage.estimatedUsd)} · Reservado ${money(usage.heldUsd)} · Disponible ${money(usage.availableUsd)}</p>`;
    const users = (usage.users ?? []).map(entry => `<tr><th scope="row">${snowflake(entry.userId) ? `<code>${escape(entry.userId)}</code>` : 'Uso sin atribuir'}</th><td>${money(entry.estimatedUsd)}</td><td>${money(entry.heldUsd)}</td></tr>`).join('');
    const table = users ? `<table><caption>Consumo por ID de usuario de Discord</caption><thead><tr><th scope="col">Usuario</th><th scope="col">Consumo estimado</th><th scope="col">Reservado</th></tr></thead><tbody>${users}</tbody></table>` : '<p>Aún no hay consumo atribuido a usuarios en este servidor.</p>';
    return `<h3>Consumo${usage.month ? ` del mes UTC ${escape(usage.month)}` : ''}</h3>${balances}${table}`;
}

function selectedGuildPanel(guild, options, policy, usage, csrf, wakeAvailable) {
    const selectors = options ? `<form method="post" action="${VOICE_CONTROL_PATH}" class="tm-voice-policy">${csrfField(csrf)}${guildField(guild.id)}
        <label class="tm-voice-input">Modalidad<select name="mode">${modeOptions(policy.mode)}</select></label>
        ${checkboxGroup('Roles autorizados', 'role', options.roles, policy.roles)}
        ${checkboxGroup('Canales de voz autorizados', 'channel', options.channels, policy.channels)}
        <p>Marca los roles y canales que quieres autorizar. Antes de participar, cada usuario debe aceptar en Discord.</p>
        <label class="tm-voice-input">Límite mensual de este servidor en USD<input type="number" name="limit" min="0" max="20" step="0.01" value="${escape(policy.limitUsd ?? '')}"></label>
        <p>Deja el campo de gasto vacío para aplicar el presupuesto global.</p>
        <label><input type="checkbox" name="wake" value="yes"${policy.wake ? ' checked' : ''}> Permitir «Oye, Timmy» de forma experimental</label>
        ${wakeAvailable === false ? '<p>La activación experimental está deshabilitada en esta instancia. Esta configuración se aplica cuando la instancia admite la frase.</p>' : ''}
        <button class="button primary" name="action" value="save">Guardar configuración</button></form>` : '<p>Discord no devolvió los roles y canales. Vuelve a cargar esta página para editar la configuración.</p>';
    return `<section><h2>${escape(guild.name)}</h2><p><code>${escape(guild.id)}</code></p>${selectors}<div class="tm-actions">${policy.mode === 'disabled' ? '' : actionButton(csrf, guild.id, 'disable', 'Desactivar Voice AI en este servidor')}</div>${usageSection(usage)}</section>`;
}

async function renderVoiceControl({ client, control, actorId, csrf, selected }) {
    assertCreator(actorId);
    const guilds = ordered([...client.guilds.cache.values()].filter(guild => snowflake(guild?.id)));
    const active = control.activeSessions();
    const listing = guilds.map(guild => {
        const policy = control.getPolicy(guild.id);
        const sessions = active.filter(session => session.guildId === guild.id).length;
        return `<article class="tm-server-card"><h3>${escape(guild.name)}</h3><p><code>${escape(guild.id)}</code></p><p><strong>${escape(MODES[policy.mode] || MODES.disabled)}</strong> · ${sessions ? 'Sesión activa' : 'Sin sesión'}</p>${guild.available === false ? '<p>Servidor temporalmente no disponible.</p>' : `<a class="button" href="${VOICE_CONTROL_PATH}?guild=${escape(guild.id)}">Configurar</a>`}</article>`;
    }).join('');
    const live = active.filter(session => snowflake(session.guildId)).map(session => {
        const name = client.guilds.cache.get(session.guildId)?.name ?? session.guildId;
        return `<li><strong>${escape(name)}</strong> · Canal <code>${escape(session.channelId)}</code> · ${escape(PHASES[session.phase] || 'Activa')} · ${escape(session.participantCount)} participantes${actionButton(csrf, session.guildId, 'disconnect', 'Desconectar sesión')}</li>`;
    }).join('');
    let editor = '';
    if (selected !== null) {
        const guild = getGuild(client, selected);
        const options = await guildOptions(guild).catch(() => null);
        editor = selectedGuildPanel(guild, options, control.getPolicy(guild.id), control.usage(guild.id), csrf, control.wakeAvailable);
    }
    const emergency = control.isEmergency();
    const summary = control.summary?.();
    const unattributed = summary?.unattributed;
    const history = unattributed?.estimatedUsd || unattributed?.heldUsd
        ? `<p>Uso histórico sin atribuir · Consumo estimado ${money(unattributed.estimatedUsd)} · Reservado ${money(unattributed.heldUsd)}</p>` : '';
    const totals = summary ? `<p>Presupuesto mensual global ${money(summary.monthlyLimitUsd)} · Consumo estimado ${money(summary.monthly?.estimatedUsd)} · Reservado ${money(summary.monthly?.heldUsd)} · Disponible ${money(summary.monthly?.availableUsd)}${summary.testing ? ` · Disponible en pruebas ${money(summary.testing.availableUsd)}` : ''}</p>${history}` : '';
    const globalState = emergency ? 'Voice AI está en pausa global.' : control.enabled === false
        ? 'Voice AI está deshabilitado en esta instancia.' : 'Voice AI está disponible en los servidores autorizados.';
    return `<section class="plain tm-owner-page tm-voice-control"><h1>Timmy Voice Control</h1>
        ${totals}<section><h2>Interruptor global de emergencia</h2><p role="status">${globalState}</p>${actionButton(csrf, null, emergency ? 'resume' : 'emergency', emergency ? 'Retirar la pausa global' : 'Detener todas las sesiones y pausar Voice AI')}</section>
        <section><h2>Sesiones activas</h2>${live ? `<ul>${live}</ul>` : '<p>No hay sesiones activas.</p>'}<p>Las respuestas de Timmy se escuchan en el canal de voz.</p></section>
        <section><h2>Servidores</h2><div class="tm-owner-grid">${listing || '<p>Timmy no tiene servidores disponibles.</p>'}</div></section>${editor}</section>`;
}

function one(form, name) {
    const values = form.getAll(name);
    if (values.length > 1) throw new UserError('Formulario de voz inválido.');
    return values[0] ?? null;
}

function selectedIds(form, name, choices) {
    const raw = form.getAll(name);
    const valid = new Set(choices.map(choice => choice.id));
    if (raw.length > valid.size || new Set(raw).size !== raw.length || raw.some(value => !valid.has(value))) {
        throw new UserError('Selecciona únicamente roles y canales de voz de este servidor.');
    }
    return raw;
}

async function mutateVoiceControl({ client, control, actorId, form, verifyCurrent }) {
    assertCreator(actorId);
    const action = one(form, 'action');
    const selected = one(form, 'guild');
    if (action === 'emergency' || action === 'resume') {
        if (selected !== null) throw new UserError('El interruptor de emergencia es global.');
        verifyCurrent();
        await control.setEmergency(actorId, action === 'emergency');
        return VOICE_CONTROL_PATH;
    }
    const guild = getGuild(client, selected);
    const returnTo = `${VOICE_CONTROL_PATH}?guild=${guild.id}`;
    if (action === 'disconnect') {
        verifyCurrent();
        await control.disconnect(actorId, guild.id);
        return returnTo;
    }
    if (action === 'disable') {
        verifyCurrent();
        await control.setPolicy(actorId, guild.id, { ...control.getPolicy(guild.id), mode: 'disabled' }, verifyCurrent);
        return returnTo;
    }
    if (action !== 'save') throw new UserError('Acción de voz desconocida.');
    const mode = one(form, 'mode');
    if (!Object.hasOwn(MODES, mode)) throw new UserError('Selecciona una modalidad de acceso válida.');
    const rawLimit = one(form, 'limit');
    const limitUsd = rawLimit === '' || rawLimit === null ? null : Number(rawLimit);
    if (limitUsd !== null && (!/^\d{1,2}(?:\.\d{1,2})?$/.test(rawLimit) || limitUsd > 20)) {
        throw new UserError('Introduce un límite mensual de 0 a 20 USD.');
    }
    const wake = one(form, 'wake');
    if (wake !== null && wake !== 'yes') throw new UserError('La configuración de la frase experimental es inválida.');
    const options = await guildOptions(guild).catch(() => { throw new UserError('Discord no pudo verificar los roles y canales.'); });
    const roles = selectedIds(form, 'role', options.roles);
    const channels = selectedIds(form, 'channel', options.channels);
    if (mode === 'roles' && !roles.length) throw new UserError('Selecciona al menos un rol autorizado.');
    if (mode !== 'disabled' && !channels.length) throw new UserError('Selecciona al menos un canal de voz autorizado.');
    verifyCurrent();
    if (getGuild(client, selected) !== guild) throw new UserError('La conexión al servidor cambió. Vuelve a intentarlo.');
    await control.setPolicy(actorId, guild.id, { mode, roles, channels, limitUsd, wake: wake === 'yes' }, verifyCurrent);
    return returnTo;
}

module.exports = { VOICE_CONTROL_PATH, renderVoiceControl, mutateVoiceControl };
