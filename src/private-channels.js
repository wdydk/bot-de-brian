'use strict';
const { ChannelType, OverwriteType } = require('discord.js');
const { UserError } = require('./core');
const { canUse } = require('./access');
const { P } = require('./permissions');

// Channel-scoped permissions applicable to GuildText (Discord's permission table, column T).
// Explicit denies keep other guild roles from supplying any of these to a member.
const memberAllow = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages];
const memberDeny = [
    P.CreateInstantInvite, P.ManageChannels, P.ManageRoles, P.ManageWebhooks, P.AddReactions,
    P.SendTTSMessages, P.ManageMessages, P.EmbedLinks, P.AttachFiles, P.MentionEveryone,
    P.UseExternalEmojis, P.UseApplicationCommands, P.ManageThreads, P.CreatePublicThreads,
    P.CreatePrivateThreads, P.UseExternalStickers, P.SendMessagesInThreads, P.UseEmbeddedActivities,
    P.SendVoiceMessages, P.SendPolls, P.UseExternalApps, P.PinMessages, P.BypassSlowmode
];
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const address = /^(?:(?:oye|hey|hola)[\s,!¡]+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/u;
const create = /^(?:por favor[,\s]+)?(?:crea(?:me|nos)?|haz(?:me|nos)?|abre(?:me|nos)?|(?:me )?(?:puedes|podrias) (?:crear|hacer|abrir)(?:me|nos)?|(?:quiero|necesito) que (?:me )?(?:crees|hagas|abras))\s+(?:(?:un|el) )?(?:nuevo )?canal\b\s*/u;
const adminName = /^(?:admins?|administrador(?:es|as|a)?)$/u;
const memberName = /^(?:miembros?|members?)$/u;
const adminPermission = /\bpermisos? (?:de |del rol de )?(?:admins?|administrador(?:es|as|a)?)\b/u;
const needRole = 'Menciona el rol con @ en tu orden. Por ejemplo, «Timmy, crea un canal privado para @Miembros».';
const oneAudience = 'Elige quién tendrá acceso. Puedes mencionar un rol de miembros o pedir un canal solo para administradores.';
const recipient = /\b(?:para|ver(?:lo)?|vean?|entren?|accedan?|solo|solamente|unicamente|exclusivamente|miembros?(?: con)?|rol(?:e)?(?: (?:es|sera|llamado|de))?|acceso a|privado)(?: (?:el|los|las))?\s*[:=]?$/u;

function firstName(text) {
    const value = text.trim();
    const quoted = /^(?:"([^"]+)"|«([^»]+)»|“([^”]+)”)/u.exec(value);
    if (quoted) return quoted[1] || quoted[2] || quoted[3];
    const boundary = /[,;.!?<>@#]|(?:^|\s)(?:y|o|pero|para|que|con|donde|si|cuando|excepto|salvo|menos|no|nunca|publico|de voz|privad[oa]|ocult[oa]|exclusiv[oa]|solo|solamente|unicamente|exclusivamente|el rol|rol|sin|en la categoria|por favor)\b/u;
    return value.split(boundary, 1)[0].trim();
}

function channelFields(tail) {
    const named = /(?<!\brol )(?<!\brole )\b(?:llamad[oa]|de nombre|con (?:el )?nombre(?: de)?|(?:que )?se llame)\s+#?/u.exec(tail);
    const hashtag = /(?:^|\s)#([\p{L}\p{N}_-]+)/u.exec(tail);
    if (!named && hashtag) return { name: hashtag[1], audience: tail.replace(hashtag[0], ' ') };
    const initial = tail.replace(/^(?:(?:de texto|privad[oa]|ocult[oa]|nuevo)\b\s*)+/u, '');
    const offset = named ? named.index + named[0].length : tail.length - initial.length;
    const name = !named && /^(?:de|del)\b/u.test(initial) ? '' : firstName(tail.slice(offset));
    if (!name) return { name: '', audience: tail };
    const start = tail.indexOf(name, offset);
    const audience = (tail.slice(0, start) + ' ' + tail.slice(start + name.length)).replace(/\s+/gu, ' ');
    return { name, audience };
}

function parseAudience(audience, name) {
    if (/@(?:everyone|here)\b|<@!?\d+>|<#\d+>/u.test(audience)) return { problem: needRole };
    const references = new Set();
    for (const match of audience.matchAll(/<@&(\d{17,20})>|@(?=[\p{L}\p{N}_])/gu)) {
        const before = audience.slice(0, match.index).trimEnd();
        if (before && !recipient.test(before)) return { problem: oneAudience };
        references.add(match[1] || firstName(audience.slice(match.index + 1)));
    }
    if (references.size > 1 || /\b(?:y|o) (?:tambien |(?:el|los|las) )?(?:miembros?|members?|admins?|administrador\w*)\b/u.test(audience)) {
        return { problem: oneAudience };
    }
    const reference = [...references][0];
    const named = /\brol(?:e)?\s+(?:(?:es|llamado|de)\s+)?/u.exec(audience);
    const namedRole = named && firstName(audience.slice(named.index + named[0].length));
    const group = /\b(?:para|ver(?:lo)?|vean?|entren?|accedan?|de|solo|solamente|unicamente|exclusivamente)\s+(?:(?:el|la|los|las) )?(miembros?|members?|admins?|administrador(?:es|as|a)?)\b/u;
    const audienceName = group.exec(audience)?.[1];
    const nativeAdmin = adminPermission.test(audience) || adminName.test(audienceName || '') || adminName.test(namedRole || '');
    const role = reference || (adminName.test(namedRole || '') ? null : namedRole);
    if (nativeAdmin || (!role && !audienceName && !/\b(?:para|rol)\b/u.test(audience) && adminName.test(name))) {
        return { access: 'admins', role };
    }
    if (memberName.test(audienceName || '') || (role && /\b(?:miembros?|members?|leer|enviar|escribir|historial)\b/u.test(audience))) {
        return { access: 'members', role };
    }
    return role ? { access: 'role', role } : { problem: needRole };
}

function parsePrivateChannel(text, { botId, requireAddress = false } = {}) {
    let input = fold(text).replace(/\s+/gu, ' ').replace(/^[¡¿]\s*/u, '');
    const wake = address.exec(input);
    if ((requireAddress && !wake) || (wake?.[1] && wake[1] !== botId)) return null;
    if (wake) input = input.slice(wake[0].length);
    const action = create.exec(input);
    if (!action) return null;
    const tail = input.slice(action[0].length);
    const { name, audience } = channelFields(tail);
    if (!/\b(?:privad[oa]|ocult[oa]|exclusiv[oa]|solo|solamente|unicamente|exclusivamente)\b/u.test(audience)) return null;
    const qualifiers = audience.replace(/\bsin (?:otros?|mas) permisos?|\bno (?:pued[ae]n? )?hacer nada mas\b|\bno (?:lo )?pued[ae]n? (?:ver(?:lo)?|entrar) nadie mas\b/gu, '');
    const onlyRead = /\bsolo (?:de )?lectura\b/u.test(qualifiers) ||
        (/\bsolo (?:(?:se )?pued[ae]n? )?leer\b/u.test(qualifiers) && !/\b(?:enviar|mandar|escribir)\b/u.test(qualifiers));
    if (onlyRead || /\b(?:si|cuando|excepto|salvo|menos|sin|no|nunca|publico|de voz|en la categoria|oculto para|prohibid[oa]|exclu(?:ir|id[oa]s?|y\w+)|avisa|notifica)\b/u.test(qualifiers)) {
        return { problem: 'Indica una sola orden para un canal de texto privado y quién debe tener acceso.' };
    }
    return { name, ...parseAudience(audience, name) };
}

async function resolveRole(guild, selector) {
    const roles = await guild.roles.fetch();
    const matches = roles.filter(role => {
        if (selector && /^\d{17,20}$/u.test(selector)) return role.id === selector;
        const name = fold(role.name);
        return selector ? name === selector : memberName.test(name);
    });
    if (matches.size !== 1 || matches.first().id === guild.id) {
        throw new UserError(matches.size > 1 ? 'Hay varios roles con ese nombre. Menciona el rol exacto con @.' : needRole);
    }
    return matches.first();
}

async function createPrivateChannel(ctx, plan, cfg) {
    const { guild, user } = ctx;
    const member = await guild.members.fetch({ user: user.id, force: true });
    if (!canUse({ adminOnly: true, category: 'Configuración' }, { guild, member, staffPolicy: cfg.staffPolicy })) {
        throw new UserError('Solo el dueño o un administrador del servidor puede pedirle a Timmy que cree canales.');
    }
    if (plan.problem) throw new UserError(plan.problem);
    if (guild.roles.everyone.permissions.has(P.Administrator)) {
        throw new UserError('Todos pueden ver los canales privados porque @everyone tiene Administrador. Revisa ese permiso en el servidor.');
    }
    const role = plan.access !== 'admins' || plan.role ? await resolveRole(guild, plan.role) : null;
    const roleHasAdmin = role?.permissions.has(P.Administrator);
    if (plan.access === 'admins' && role && !roleHasAdmin) {
        throw new UserError('El rol indicado carece del permiso Administrador. Para dar acceso a los administradores, di «Timmy, crea un canal privado solo para administradores».');
    }
    if (plan.access === 'members' && roleHasAdmin) {
        throw new UserError('Discord da acceso completo a ese rol porque tiene Administrador. Menciona un rol de miembros para aplicar los tres permisos.');
    }
    const admins = plan.access === 'admins' || roleHasAdmin;
    const name = fold(plan.name || (admins ? 'admin' : role.name)).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '');
    if (!name || name.length > 100) throw new UserError('Dime un nombre de canal de 1 a 100 caracteres, por ejemplo #charla.');

    const me = await guild.members.fetchMe({ force: true });
    if (!me.permissions.has([P.ManageChannels, P.ViewChannel])) throw new UserError('A Timmy le falta Gestionar canales o Ver canales en el servidor.');
    // Discord reserves overwrites of ManageRoles (the channel's "Manage Permissions") for administrators.
    if (!admins && !me.permissions.has(P.Administrator)) {
        throw new UserError('Para desactivar también Gestionar permisos en este canal, Discord exige que Timmy tenga Administrador en el servidor.');
    }
    await guild.channels.fetch();
    if (guild.channels.cache.some(channel => channel.type === ChannelType.GuildText && channel.name === name)) {
        throw new UserError('Ya existe un canal de texto llamado #' + name + '. Puedes pedirme otro nombre.');
    }
    const permissionOverwrites = [{ id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] }];
    if (!admins) permissionOverwrites.push({ id: role.id, type: OverwriteType.Role, allow: memberAllow, deny: memberDeny });
    const channel = await guild.channels.create({
        name, type: ChannelType.GuildText, permissionOverwrites, reason: 'Canal privado solicitado por ' + user.id
    });
    const access = admins ? 'Solo pueden entrar el dueño y quienes tienen Administrador.' :
        'El rol <@&' + role.id + '> puede ver el canal, leer el historial y enviar mensajes. El dueño y los administradores conservan acceso.';
    return ctx.reply({ content: 'Creé <#' + channel.id + '>. ' + access, allowedMentions: { parse: [], repliedUser: false } });
}

module.exports = { parsePrivateChannel, createPrivateChannel };
