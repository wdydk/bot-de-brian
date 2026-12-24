'use strict';
const { EmbedBuilder, MessageFlags } = require('discord.js');
const { UserError } = require('./core');

const palettes = { aesthetic: 0xb799e5, minimal: 0x448c87, gaming: 0x6674ed, dark: 0x595e72 };
const quiet = { parse: [], repliedUser: false };
function card(guild, section, title, description, fields = [], style = 'gaming') {
    const author = { name: 'Timmy Max 4.0  ·  ' + section };
    const icon = guild?.iconURL?.();
    if (icon) author.iconURL = icon;
    const embed = new EmbedBuilder().setAuthor(author).setTitle(title.slice(0, 256))
        .setDescription(description.slice(0, 3900)).setColor(palettes[style] ?? palettes.gaming);
    if (fields.length) embed.addFields(fields.map(f => ({ ...f, value: String(f.value || '—').slice(0, 1024) })));
    return { embeds: [embed], allowedMentions: quiet };
}
function componentCard(title, description, sections, controls = [], style = 'gaming') {
    const text = content => ({ type: 10, content });
    const components = [text('## ' + title + '\n' + description)];
    for (const [heading, body] of sections) {
        components.push({ type: 14, spacing: 1, divider: true }, text('**' + heading + '**\n' + body));
    }
    components.push(...controls);
    return { flags: MessageFlags.IsComponentsV2, components: [{ type: 17, accent_color: palettes[style] ?? palettes.gaming, components }], allowedMentions: quiet };
}
// A deferred slash response and a regular message both return an editable Discord message.
async function working(ctx, task, status = 'Timmy is thinking...') {
    if (ctx.working) return task(ctx);
    const message = await ctx.reply({ content: status, allowedMentions: quiet });
    const edit = ctx.isSlash ? payload => ctx.source.editReply(payload) : message?.edit?.bind(message);
    if (!edit) return task(ctx);
    const update = payload => {
        const data = typeof payload === 'string' ? { content: payload } : payload;
        const v2 = (Number(data.flags) & MessageFlags.IsComponentsV2) !== 0;
        return edit({ content: null, ...(v2 ? {} : { embeds: [] }), components: [], allowedMentions: quiet, ...data });
    };
    try { return await task({ ...ctx, working: true, workMessage: message, reply: update }); }
    catch (error) {
        if (!(error instanceof UserError)) console.warn('[TIMMY STUDIO]', error.code || error.name);
        await update(card(ctx.guild, 'Asistente', 'Revisa la solicitud', error instanceof UserError ? error.message : 'Discord no confirmó la operación. Revisa los permisos de Timmy y el estado del canal.'));
        return true;
    }
}
module.exports = { card, componentCard, working, quiet, palettes };
