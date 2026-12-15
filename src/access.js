'use strict';
const { InteractionContextType } = require('discord.js');
const { P } = require('./permissions');
const { delegated } = require('./delegation');
const { restriction, canConfigure } = require('./staff-policy');

function isAdmin(member, guild = member?.guild) {
    return Boolean(member && guild && ((member.id && guild.ownerId && member.id === guild.ownerId) || member.permissions?.has(P.Administrator)));
}
function canUse(definition, ctx) {
    if (definition.guild && !ctx.guild) return false;
    if (!ctx.guild && !ctx.source?.guildId) {
        const privateChat = ctx.source?.context === InteractionContextType.PrivateChannel;
        if (privateChat ? !definition.privateChats : definition.botDm === false) return false;
    }
    // Discord administrators may also have a Staff or Mod role in Timmy.
    if (definition.name === 'setup') return isAdmin(ctx.member, ctx.guild);
    if (definition.name === 'staffconfig') return canConfigure(ctx.member, ctx.guild, { staffPolicy: ctx.staffPolicy });
    const restricted = restriction(definition,ctx);
    if (restricted !== null) return restricted;
    if (definition.adminOnly && !isAdmin(ctx.member, ctx.guild)) return false;
    if (!definition.permission || isAdmin(ctx.member, ctx.guild)) return true;
    const permissions = ctx.channel?.permissionsFor?.(ctx.member) || ctx.member?.permissions;
    if (['snipe', 'editsnipe'].includes(definition.name) && ctx.snipeRole && ctx.member?.roles?.cache?.has(ctx.snipeRole) && permissions?.has([P.ViewChannel,P.ReadMessageHistory])) return true;
    return Boolean(permissions?.has(definition.permission)) || delegated(definition, ctx);
}
function canShow(definition, ctx, ticket) {
    if (!canUse(definition, ctx)) return false;
    if (definition.name === 'close' || definition.name === 'transcript') {
        if(ticket?.extraPanelId)return Boolean(ticket.guildId===ctx.guild?.id&&(ticket.ownerId===ctx.user.id||isAdmin(ctx.member,ctx.guild)||(ticket.supportRole&&ctx.member?.roles?.cache?.has(ticket.supportRole))));
        return Boolean(ticket && ticket.guildId === ctx.guild?.id &&
            (ticket.ownerId === ctx.user.id || isAdmin(ctx.member, ctx.guild) ||
                ctx.member?.permissions?.has(P.ManageChannels) ||
                (ctx.supportRole && ctx.member?.roles?.cache?.has(ctx.supportRole))));
    }
    return true;
}
module.exports = { isAdmin, canUse, canShow };
