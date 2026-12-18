'use strict';

const {
    ButtonStyle, EmbedBuilder, MessageFlags, ModalBuilder, RoleSelectMenuBuilder,
    StringSelectMenuBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const { UserError } = require('./core');

const actions = { none: 'Sin sanción', kick: 'Expulsar', ban: 'Banear' };
const opensTagModal = (action, i) => /^tag:\d+:server$/.test(action) && i.isButton();

function installServerTagSetup({ store, serverTags, idFor, button, row }) {
    function panel(ctx, notice = '', preview = null) {
        const cfg = store.guild(ctx.guild.id);
        const { enabled, guildId, roleId, action, revision } = cfg.serverTag;
        const target = guildId || ctx.guild.id;
        const sanctions = action !== 'none';
        const bansPaused = action === 'ban' && !cfg.bansEnabled;
        const route = name => 'tag:' + revision + ':' + name;
        const control = (name, label, style) => button(ctx, route(name), label, style);
        const card = new EmbedBuilder().setColor(preview && sanctions ? 0xdc504f : 0x7188ef)
            .setAuthor({ name: 'Timmy Max · Configuración' })
            .setTitle('Etiqueta de servidor' + (preview ? ' · Vista previa' : ''))
            .setDescription([
                enabled ? '**Activa** · Pausa la regla para editarla. Los roles entregados se conservan al pausar.'
                    : '**Desactivada** · Los ajustes se guardan sin aplicar cambios a los miembros.',
                '**Etiqueta de** ' + (target === ctx.guild.id ? 'este servidor ' : 'otro servidor ') + '`' + target + '`',
                '**Rol** ' + (roleId ? '<@&' + roleId + '>' : 'ninguno'),
                '**Si falta la etiqueta** · ' + actions[action],
                '', 'Elige un rol exclusivo sin permisos de moderación. Timmy necesita **Gestionar roles** y un rol superior.',
                'Timmy da el rol a quienes muestran la etiqueta y lo retira a quienes no la muestran, incluso si lo recibieron a mano.'
            ].join('\n'));
        if (sanctions) {
            card.addFields({ name: actions[action] + ' automáticamente', value: [
                'Afecta a miembros actuales y nuevos, aunque nunca hayan usado la etiqueta. Timmy espera al menos una hora y vuelve a comprobarla antes de actuar.',
                'Se excluyen bots, dueño, administradores, staff y miembros protegidos por la jerarquía. Si nadie muestra la etiqueta, Timmy suspende las sanciones.',
                'Máximo de 5 sanciones por revisión.',
                bansPaused && '**Baneos en pausa.** Revisa /setup → Moderación.'
            ].filter(Boolean).join('\n') });
        }
        const rows = [];
        const home = button(ctx, 'home', 'Inicio'), close = button(ctx, 'close', 'Cerrar');
        if (preview) {
            card.addFields({ name: 'Miembros actuales', value: [
                'Con la etiqueta · **' + preview.matching + '**',
                'Sin la etiqueta · **' + preview.missing + '**',
                'Sin datos suficientes · **' + preview.unknown + '**',
                sanctions && 'La cifra sin etiqueta incluye a las personas exentas. Es el máximo que podría verse afectado.',
                sanctions && !preview.matching && '**Nadie muestra esa etiqueta.** Verifica el ID antes de activar sanciones.'
            ].filter(Boolean).join('\n') });
            const back = button(ctx, 'tag', 'Volver');
            if (sanctions && preview.matching && !bansPaused) {
                card.setFooter({ text: 'La confirmación caduca en 2 minutos.' });
                rows.push(row(control('confirm:' + preview.token, action === 'ban' ? 'Confirmar baneos' : 'Confirmar expulsiones',
                    ButtonStyle.Danger), back, close));
            } else rows.push(row(back, close));
        } else if (enabled) {
            rows.push(row(control('off', 'Pausar', ButtonStyle.Primary), home, close));
        } else {
            const source = [control('here', 'Este servidor').setDisabled(target === ctx.guild.id), control('server', 'Otro servidor')];
            if (roleId) source.push(control('clear', 'Quitar rol'));
            const role = new RoleSelectMenuBuilder().setCustomId(idFor(ctx, route('role'))).setPlaceholder('Elegir rol de etiqueta');
            if (roleId && ctx.guild.roles?.cache?.has(roleId)) role.setDefaultRoles(roleId);
            const picker = new StringSelectMenuBuilder().setCustomId(idFor(ctx, route('action'))).setPlaceholder('Si falta la etiqueta')
                .addOptions(Object.entries(actions).map(([value, label]) => ({ value, label, default: value === action })));
            rows.push(row(...source), row(role), row(picker));
            const controls = [control('preview', sanctions ? 'Revisar antes de activar' : 'Vista previa', ButtonStyle.Primary)];
            if (!sanctions) controls.push(control('on', 'Activar', ButtonStyle.Success).setDisabled(!roleId));
            rows.push(row(...controls, home, close));
        }
        if (!preview) card.setFooter({ text: 'Timmy comprueba la etiqueta por ID cada 10 minutos.' });
        return { content: notice || null, embeds: [card], components: rows, allowedMentions: { parse: [] } };
    }

    return async function handleTag(ctx, i, route) {
        if (route === 'tag') return i.editReply(panel(ctx));
        const { revision, enabled, action, guildId } = store.guild(ctx.guild.id).serverTag;
        const [, version, op, token, ...extra] = route.split(':');
        const modal = opensTagModal(route, i);
        try {
            if (version !== String(revision) || (enabled && op !== 'off')) {
                throw new UserError('La configuración cambió. Revisa los ajustes actuales.');
            }
            if (extra.length || (op !== 'confirm' && token !== undefined)) throw new UserError('Control de etiqueta inválido.');
            if (modal) {
                const input = new TextInputBuilder().setCustomId('guild').setLabel('ID del servidor de la etiqueta')
                    .setStyle(TextInputStyle.Short).setRequired(true).setMinLength(17).setMaxLength(20);
                if (guildId) input.setValue(guildId);
                return i.showModal(new ModalBuilder().setTitle('Otro servidor').setCustomId(idFor(ctx, 'tag:' + revision + ':save'))
                    .addComponents(row(input)));
            }
            if (op === 'preview' && i.isButton()) {
                const preview = await serverTags.preview(ctx, revision);
                if (revision !== store.guild(ctx.guild.id).serverTag.revision) throw new UserError('La configuración cambió. Repite la vista previa.');
                return i.editReply(panel(ctx, '', preview));
            }
            let patch;
            if (op === 'save' && i.isModalSubmit()) {
                const id = i.fields.getTextInputValue('guild').trim();
                if (!/^\d{17,20}$/.test(id)) throw new UserError('Usa el ID numérico del servidor, de 17 a 20 dígitos.');
                patch = { guildId: id === ctx.guild.id ? null : id };
            } else if (op === 'role' && i.isRoleSelectMenu() && i.values.length === 1) patch = { roleId: i.values[0] };
            else if (op === 'action' && i.isStringSelectMenu() && i.values.length === 1 && Object.hasOwn(actions, i.values[0])) patch = { action: i.values[0] };
            else if (i.isButton()) {
                if (op === 'here') patch = { guildId: null };
                if (op === 'clear') patch = { roleId: null };
                if (op === 'off' && enabled) patch = { enabled: false };
                if (op === 'on' && action === 'none') patch = { enabled: true };
                if (op === 'confirm' && action !== 'none' && /^[0-9a-f]{12}$/.test(token)) patch = { enabled: true };
            }
            if (!patch) throw new UserError('Control de etiqueta inválido. Vuelve a elegir una opción.');
            await serverTags.configure(ctx, patch, revision, token);
            return i.editReply(panel(ctx, 'Ajuste guardado.'));
        } catch (error) {
            if (!(error instanceof UserError)) throw error;
            if (modal) return i.reply({ content: error.message, flags: MessageFlags.Ephemeral });
            return i.editReply(panel(ctx, error.message));
        }
    };
}

module.exports = { installServerTagSetup, opensTagModal };
