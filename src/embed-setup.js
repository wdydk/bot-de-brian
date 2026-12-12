'use strict';

const { ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { UserError } = require('./core');
const { auditLogStyles, auditLogExamples, previewAuditLog } = require('./audit-logs');
const { ticketThemes } = require('./tickets');
const { announcementStyles } = require('./announcement-design');
const { previewGiveawayDesign } = require('./giveaways');
const { previewEventDesign } = require('./scheduled-events');

const customPanel = { value: 'personalizado', label: 'Personalizado', description: 'Tu diseño guardado con /ticketdesign' };
const designs = {
    log: { label: 'Registros', setting: 'logStyle', styles: auditLogStyles,
        examples: auditLogExamples, preview: (style, sample) => ({ embeds: [previewAuditLog(style, sample)] }) },
    panel: { label: 'Panel de tickets', setting: 'ticketPanelTheme', styles: ticketThemes,
        preview: (style, _, ctx, cfg, tickets) => tickets.preview(ctx.member, cfg, { target: 'panel', panelTheme: style }),
        saved: 'Ejecuta `/ticketpanel` en el canal del panel para actualizar el mensaje publicado.' },
    ticket: { label: 'Mensaje de apertura del ticket', setting: 'ticketOpeningTheme', styles: ticketThemes,
        preview: (style, _, ctx, cfg, tickets) => tickets.preview(ctx.member, cfg, { target: 'opening', openingTheme: style }),
        saved: 'El diseño se usará en los próximos tickets.' },
    giveaway: { label: 'Sorteos', setting: 'giveawayEmbedStyle', styles: announcementStyles,
        preview: style => ({ embeds: previewGiveawayDesign(style) }), saved: 'El diseño se usará en los próximos sorteos.' },
    event: { label: 'Avisos de eventos', setting: 'eventEmbedStyle', styles: announcementStyles,
        preview: style => previewEventDesign(style), saved: 'El diseño se usará en los próximos avisos de eventos.' }
};

const embedSections = [
    { value: 'design:log', label: 'Registros' },
    { value: 'design:panel', label: 'Panel de tickets' },
    { value: 'design:ticket', label: 'Mensaje de apertura del ticket' },
    { value: 'edit-welcome', label: 'Bienvenidas' },
    { value: 'edit-goodbye', label: 'Despedidas' },
    { value: 'levels', label: 'Avisos de nivel' },
    { value: 'boosts', label: 'Agradecimientos por boost' },
    { value: 'verification', label: 'Panel de verificación' },
    { value: 'design:giveaway', label: 'Sorteos' },
    { value: 'design:event', label: 'Avisos de eventos' }
];

function installEmbedDesign({ store, tickets, idFor, button, row }) {
    return function embedDesign(ctx, interaction, route) {
        const [, target, styleAtRender, exampleAtRender, operation] = route.split(':');
        if (!Object.hasOwn(designs, target)) throw new UserError('Elige un tipo de mensaje del menú.');
        const design = designs[target];
        const cfg = store.guild(ctx.guild.id);
        const styles = target === 'panel' && cfg.ticketTemplate ? [...design.styles, customPanel] : design.styles;
        const current = styles.find(option => option.value === cfg[design.setting])
            || (target === 'panel' && cfg.ticketTemplate && !cfg[design.setting] ? customPanel : styles[0]);
        let selected = styleAtRender || current.value;
        let example = exampleAtRender || design.examples?.[0].value || '';
        if (operation === 'style' && interaction.isStringSelectMenu()) selected = interaction.values[0];
        else if (operation === 'example' && design.examples && interaction.isStringSelectMenu()) example = interaction.values[0];
        else if (operation && (operation !== 'save' || !interaction.isButton())) throw new UserError('Abre el editor de diseños otra vez.');
        const choice = styles.find(option => option.value === selected);
        if (!choice || (design.examples && !design.examples.some(option => option.value === example))) throw new UserError('Elige un estilo y un ejemplo del menú.');

        const saving = operation === 'save';
        let preview;
        try {
            preview = design.preview(selected, example, ctx, cfg, tickets);
        } catch (error) {
            if (!(error instanceof UserError) || target !== 'panel' || selected !== customPanel.value || saving) throw error;
            preview = { content: 'No se pudo mostrar el diseño personalizado. Puedes corregirlo con `/ticketdesign` o elegir otro estilo.' };
        }
        const routeFor = action => `design:${target}:${selected}:${example}:${action}`;
        const picker = (action, placeholder, options, value) => row(new StringSelectMenuBuilder()
            .setCustomId(idFor(ctx, routeFor(action))).setPlaceholder(placeholder)
            .addOptions(options.map(option => ({ ...option, default: option.value === value }))));
        const components = [
            ...(preview.components || []),
            picker('style', 'Estilo del mensaje', styles, selected),
            ...(design.examples ? [picker('example', 'Tipo de registro de ejemplo', design.examples, example)] : []),
            row(button(ctx, routeFor('save'), 'Guardar estilo', ButtonStyle.Success).setDisabled(saving || current.value === selected),
                button(ctx, 'designs', 'Volver a diseños'), button(ctx, 'close', 'Cerrar'))
        ];
        let header = `**${design.label} · Vista previa**\nGuardado: **${current.label}** · Muestra: **${choice.label}**`;
        if (saving) {
            store.patchGuild(ctx.guild.id, { [design.setting]: selected });
            header = `**${design.label} · Estilo ${choice.label} guardado**` + (design.saved ? '\n' + design.saved : '');
        }
        const content = [header, preview.content].filter(Boolean).join('\n\n');
        return { embeds: preview.embeds || [], content: content.length <= 2000 ? content : preview.content, components,
            allowedMentions: { parse: [], repliedUser: false } };
    };
}

module.exports = { embedSections, installEmbedDesign };
