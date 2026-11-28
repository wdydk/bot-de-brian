'use strict';
const { UserError } = require('./core');
const { P } = require('./permissions');

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const address = /^(?:(?:oye|hey|hola)[\s,!¡]+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/iu;
const creation = /^(?:por favor[,\s]+)?(?:crea(?:me|nos)?|haz(?:me|nos)?|(?:me )?(?:puedes|podrias) (?:crear|hacer)(?:me|nos)?|(?:quiero|necesito) que (?:me )?(?:crees|hagas))\s+(?:(?:un|el) )?(?:nuevo )?role?s?\b\s*/u;
const permissionPhrases = new Map([
    ['mandar imagenes', P.AttachFiles], ['enviar imagenes', P.AttachFiles],
    ['subir imagenes', P.AttachFiles], ['adjuntar imagenes', P.AttachFiles],
    ['mandar fotos', P.AttachFiles], ['enviar fotos', P.AttachFiles],
    ['adjuntar archivos', P.AttachFiles], ['enviar archivos', P.AttachFiles],
    ['ver canales', P.ViewChannel], ['ver canal', P.ViewChannel],
    ['leer historial de mensajes', P.ReadMessageHistory], ['leer historial', P.ReadMessageHistory],
    ['leer mensajes', P.ReadMessageHistory], ['enviar mensajes', P.SendMessages],
    ['mandar mensajes', P.SendMessages], ['escribir mensajes', P.SendMessages],
    ['insertar enlaces', P.EmbedLinks], ['enviar enlaces', P.EmbedLinks],
    ['anadir reacciones', P.AddReactions], ['agregar reacciones', P.AddReactions],
    ['usar emojis externos', P.UseExternalEmojis], ['conectarse', P.Connect], ['hablar', P.Speak]
]);
const problem = 'Dime un solo rol nuevo y sus permisos básicos exactos. Ejemplo: «Timmy, hazme un rol llamado perm y que tenga solo permiso de mandar imágenes». No crearé roles administrativos ni permisos desconocidos.';

function parseRoleCreation(text, { botId, requireAddress = false } = {}) {
    let input = text.trim().replace(/^[¡¿]\s*/u, '');
    const wake = address.exec(input);
    if ((requireAddress && !wake) || (wake?.[1] && wake[1] !== botId)) return null;
    if (wake) input = input.slice(wake[0].length);
    // Preserve the original spelling and case of the name; match accents on a folded copy.
    const command = creation.exec(fold(input));
    if (!command) return null;
    const tail = input.slice(command[0].length).trim().replace(/^(?:llamad[oa]|de nombre|con nombre|que se llame)\s+/iu, '');
    const match = /^(?:"([^"\n]+)"|“([^”\n]+)”|«([^»\n]+)»|(.+?))\s*(?:,?\s+(?:y\s+)?(?:que\s+tenga|con|que\s+pueda|para))\s+(.+)$/iu.exec(tail);
    if (!match) return { problem };
    const name = (match[1] || match[2] || match[3] || match[4]).trim();
    if (!name || name.length > 100 || /[@<>#\r\n]/u.test(name) || /^(?:everyone|here|admin(?:istrador)?s?|mod(?:erador)?s?|staff)$/u.test(fold(name))) return { problem };
    const requested = fold(match[5]).replace(/[.!?]+$/u, '').replace(/^(?:solo|solamente|unicamente|exclusivamente)\s+/u, '').replace(/^permisos?\s+(?:de|para)\s+/u, '');
    const phrases = requested.split(/\s*(?:,|\by\b)\s*/u).map(s => s.replace(/^(?:solo|solamente|unicamente|exclusivamente)\s+/u, '').replace(/^permisos?\s+(?:de|para)\s+/u, '').trim());
    if (!phrases.length || phrases.some(p => !permissionPhrases.has(p))) return { problem };
    return { name, permissions: [...new Set(phrases.map(p => permissionPhrases.get(p)))], imageRequested: phrases.some(p => /\b(?:imagenes|fotos)\b/u.test(p)) };
}


const assignmentProblem = 'Menciona un solo rol y, si es para otra persona, menciona también al usuario. Ejemplos: «Timmy, dame el rol @Fotos» o «Timmy, dale el rol @Fotos a @Usuario».';
function parseRoleAssignment(text, { botId, requireAddress = false } = {}) {
    let input = fold(text).replace(/^[¡¿]\s*/u, '');
    const wake = address.exec(input);
    if ((requireAddress && !wake) || (wake?.[1] && wake[1] !== botId)) return null;
    if (wake) input = input.slice(wake[0].length);
    const start = /^(?:por favor[,\s]+)?(dame|ponme|asigname|otorgame|dale|ponle|asignale|otorgale|da|pon|asigna|otorga)\s+/u.exec(input);
    if (!start) return null;
    const tail = input.slice(start[0].length).trim().replace(/(?:[.!]+|,\s*por favor[.!]*)$/u, '').trim();
    if (!/\brole?s?\b|<@&\d+>/u.test(tail)) return null;
    const role = '(?:el |un )?(?:role? )?<@&(\\d{17,20})>';
    const user = '<@!?(\\d{17,20})>';
    const self = /^(?:dame|ponme|asigname|otorgame)$/u.test(start[1]);
    if (self) {
        const match = new RegExp('^' + role + '(?: a mi)?
    const roleId = cfg?.staffPolicy?.admin;
    if (!roleId || roleId === ctx.guild.id) throw new UserError('El dueño debe configurar el rol Admin en la jerarquía de Timmy antes de usar esta función.');
    const role = await ctx.guild.roles.fetch(roleId, { force: true });
    const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
    if (!role || role.managed || !role.permissions.has(P.Administrator) || !member.roles.cache.has(roleId)) {
        throw new UserError('Solo los miembros con el rol Admin configurado pueden pedirle a Timmy que cree roles, asigne roles o cree canales privados.');
    }
    return member;
}

async function createRequestedRole(ctx, plan, cfg) {
    await requireConfiguredAdmin(ctx, cfg);
    if (plan.problem) throw new UserError(plan.problem);
    const allowed = new Set(permissionPhrases.values());
    if (!Array.isArray(plan.permissions) || !plan.permissions.length || plan.permissions.some(p => !allowed.has(p))) throw new UserError(problem);
    const { guild } = ctx;
    const me = await guild.members.fetchMe({ force: true });
    if (!me.permissions.has(P.ManageRoles) || !me.permissions.has(plan.permissions)) throw new UserError('A Timmy le falta Gestionar roles o alguno de los permisos solicitados.');
    const roles = await guild.roles.fetch();
    if (roles.some(role => fold(role.name) === fold(plan.name))) throw new UserError('Ya existe un rol con ese nombre; no modifiqué nada.');
    const role = await guild.roles.create({ name: plan.name, permissions: plan.permissions, mentionable: false, hoist: false, reason: 'Rol solicitado por ' + ctx.user.id });
    const note = plan.permissions.includes(P.AttachFiles) ? ' Discord permite adjuntar archivos, no solo imágenes. Los demás permisos efectivos dependen de @everyone, otros roles y los canales.' : ' Los permisos efectivos también dependen de @everyone, otros roles y los canales.';
    return ctx.reply({ content: 'Creé el rol <@&' + role.id + '> con únicamente los permisos solicitados.' + note, allowedMentions: { parse: [], repliedUser: false } });
}
module.exports = { parseRoleCreation, parseRoleAssignment, requireConfiguredAdmin, createRequestedRole };
, 'u').exec(tail);
        return match ? {roleId:match[1], self:true} : {problem:assignmentProblem};
    }
    const roleFirst = new RegExp('^' + role + '\\s+a\\s+' + user + '
    const roleId = cfg?.staffPolicy?.admin;
    if (!roleId || roleId === ctx.guild.id) throw new UserError('El dueño debe configurar el rol Admin en la jerarquía de Timmy antes de usar esta función.');
    const role = await ctx.guild.roles.fetch(roleId, { force: true });
    const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
    if (!role || role.managed || !role.permissions.has(P.Administrator) || !member.roles.cache.has(roleId)) {
        throw new UserError('Solo los miembros con el rol Admin configurado pueden pedirle a Timmy que cree roles o canales privados.');
    }
    return member;
}

async function createRequestedRole(ctx, plan, cfg) {
    await requireConfiguredAdmin(ctx, cfg);
    if (plan.problem) throw new UserError(plan.problem);
    const allowed = new Set(permissionPhrases.values());
    if (!Array.isArray(plan.permissions) || !plan.permissions.length || plan.permissions.some(p => !allowed.has(p))) throw new UserError(problem);
    const { guild } = ctx;
    const me = await guild.members.fetchMe({ force: true });
    if (!me.permissions.has(P.ManageRoles) || !me.permissions.has(plan.permissions)) throw new UserError('A Timmy le falta Gestionar roles o alguno de los permisos solicitados.');
    const roles = await guild.roles.fetch();
    if (roles.some(role => fold(role.name) === fold(plan.name))) throw new UserError('Ya existe un rol con ese nombre; no modifiqué nada.');
    const role = await guild.roles.create({ name: plan.name, permissions: plan.permissions, mentionable: false, hoist: false, reason: 'Rol solicitado por ' + ctx.user.id });
    const note = plan.permissions.includes(P.AttachFiles) ? ' Discord permite adjuntar archivos, no solo imágenes. Los demás permisos efectivos dependen de @everyone, otros roles y los canales.' : ' Los permisos efectivos también dependen de @everyone, otros roles y los canales.';
    return ctx.reply({ content: 'Creé el rol <@&' + role.id + '> con únicamente los permisos solicitados.' + note, allowedMentions: { parse: [], repliedUser: false } });
}
module.exports = { parseRoleCreation, requireConfiguredAdmin, createRequestedRole };
, 'u').exec(tail);
    if (roleFirst) return {roleId:roleFirst[1], targetId:roleFirst[2]};
    const userFirst = new RegExp('^(?:a )?' + user + '\\s+' + role + '
    const roleId = cfg?.staffPolicy?.admin;
    if (!roleId || roleId === ctx.guild.id) throw new UserError('El dueño debe configurar el rol Admin en la jerarquía de Timmy antes de usar esta función.');
    const role = await ctx.guild.roles.fetch(roleId, { force: true });
    const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
    if (!role || role.managed || !role.permissions.has(P.Administrator) || !member.roles.cache.has(roleId)) {
        throw new UserError('Solo los miembros con el rol Admin configurado pueden pedirle a Timmy que cree roles o canales privados.');
    }
    return member;
}

async function createRequestedRole(ctx, plan, cfg) {
    await requireConfiguredAdmin(ctx, cfg);
    if (plan.problem) throw new UserError(plan.problem);
    const allowed = new Set(permissionPhrases.values());
    if (!Array.isArray(plan.permissions) || !plan.permissions.length || plan.permissions.some(p => !allowed.has(p))) throw new UserError(problem);
    const { guild } = ctx;
    const me = await guild.members.fetchMe({ force: true });
    if (!me.permissions.has(P.ManageRoles) || !me.permissions.has(plan.permissions)) throw new UserError('A Timmy le falta Gestionar roles o alguno de los permisos solicitados.');
    const roles = await guild.roles.fetch();
    if (roles.some(role => fold(role.name) === fold(plan.name))) throw new UserError('Ya existe un rol con ese nombre; no modifiqué nada.');
    const role = await guild.roles.create({ name: plan.name, permissions: plan.permissions, mentionable: false, hoist: false, reason: 'Rol solicitado por ' + ctx.user.id });
    const note = plan.permissions.includes(P.AttachFiles) ? ' Discord permite adjuntar archivos, no solo imágenes. Los demás permisos efectivos dependen de @everyone, otros roles y los canales.' : ' Los permisos efectivos también dependen de @everyone, otros roles y los canales.';
    return ctx.reply({ content: 'Creé el rol <@&' + role.id + '> con únicamente los permisos solicitados.' + note, allowedMentions: { parse: [], repliedUser: false } });
}
module.exports = { parseRoleCreation, requireConfiguredAdmin, createRequestedRole };
, 'u').exec(tail);
    if (userFirst) return {roleId:userFirst[2], targetId:userFirst[1]};
    return {problem:assignmentProblem};
}

async function requireConfiguredAdmin(ctx, cfg) {
    const roleId = cfg?.staffPolicy?.admin;
    if (!roleId || roleId === ctx.guild.id) throw new UserError('El dueño debe configurar el rol Admin en la jerarquía de Timmy antes de usar esta función.');
    const role = await ctx.guild.roles.fetch(roleId, { force: true });
    const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
    if (!role || role.managed || !role.permissions.has(P.Administrator) || !member.roles.cache.has(roleId)) {
        throw new UserError('Solo los miembros con el rol Admin configurado pueden pedirle a Timmy que cree roles o canales privados.');
    }
    return member;
}

async function createRequestedRole(ctx, plan, cfg) {
    await requireConfiguredAdmin(ctx, cfg);
    if (plan.problem) throw new UserError(plan.problem);
    const allowed = new Set(permissionPhrases.values());
    if (!Array.isArray(plan.permissions) || !plan.permissions.length || plan.permissions.some(p => !allowed.has(p))) throw new UserError(problem);
    const { guild } = ctx;
    const me = await guild.members.fetchMe({ force: true });
    if (!me.permissions.has(P.ManageRoles) || !me.permissions.has(plan.permissions)) throw new UserError('A Timmy le falta Gestionar roles o alguno de los permisos solicitados.');
    const roles = await guild.roles.fetch();
    if (roles.some(role => fold(role.name) === fold(plan.name))) throw new UserError('Ya existe un rol con ese nombre; no modifiqué nada.');
    const role = await guild.roles.create({ name: plan.name, permissions: plan.permissions, mentionable: false, hoist: false, reason: 'Rol solicitado por ' + ctx.user.id });
    const note = plan.permissions.includes(P.AttachFiles) ? ' Discord permite adjuntar archivos, no solo imágenes. Los demás permisos efectivos dependen de @everyone, otros roles y los canales.' : ' Los permisos efectivos también dependen de @everyone, otros roles y los canales.';
    return ctx.reply({ content: 'Creé el rol <@&' + role.id + '> con únicamente los permisos solicitados.' + note, allowedMentions: { parse: [], repliedUser: false } });
}
module.exports = { parseRoleCreation, requireConfiguredAdmin, createRequestedRole };
