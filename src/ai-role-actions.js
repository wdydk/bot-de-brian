'use strict';
const { UserError } = require('./core');
const { P } = require('./permissions');
const {roleIds}=require('./staff-policy');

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


const assignmentProblem = 'Indica un solo rol por mención, ID o nombre exacto, y menciona al destinatario si no es para ti. Ejemplos: «Timmy, dame el rol Fotos» o «Timmy, dale el rol Fotos a @Usuario».';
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
        const match = new RegExp('^' + role + '(?: a mi)?$', 'u').exec(tail);
        if (match) return {roleId:match[1],self:true};
        const named = /^(?:el |un )?role?\s+(.+)$/u.exec(tail);
        return named ? roleReference(named[1],{self:true}) : {problem:assignmentProblem};
    }
    const roleFirst = new RegExp('^' + role + '\\s+a\\s+' + user + '$', 'u').exec(tail);
    if (roleFirst) return {roleId:roleFirst[1], targetId:roleFirst[2]};
    const userFirst = new RegExp('^(?:a )?' + user + '\\s+' + role + '$', 'u').exec(tail);
    if (userFirst) return {roleId:userFirst[2], targetId:userFirst[1]};
    const namedFirst = /^(?:el |un )?role?\s+(.+?)\s+a\s+<@!?(\d{17,20})>$/u.exec(tail);
    if (namedFirst) return roleReference(namedFirst[1],{targetId:namedFirst[2]});
    const targetFirst = /^(?:a )?<@!?(\d{17,20})>\s+(?:el |un )?role?\s+(.+)$/u.exec(tail);
    if (targetFirst) return roleReference(targetFirst[2],{targetId:targetFirst[1]});
    return {problem:assignmentProblem};
}

function roleReference(value, target) {
    const quoted = /^(?:"([^"]+)"|“([^”]+)”|«([^»]+)»)$/u.exec(value);
    const name = (quoted ? quoted[1] || quoted[2] || quoted[3] : value.replace(/^@/u,'')).trim();
    if (/^\d{17,20}$/u.test(name)) return {...target,roleId:name};
    if (!name || name.length > 100 || /[<>@\r\n]/u.test(name) ||
        (!quoted && /\b(?:y|o|si|excepto|luego|despues)\b/u.test(name))) return {problem:assignmentProblem};
    return {...target,roleName:name};
}

async function resolveAssignmentRole(guild, plan) {
    if (plan.roleId) return plan.roleId;
    if (!plan.roleName) throw new UserError(assignmentProblem);
    const roles = await guild.roles.fetch();
    const matches = [...roles.values()].filter(role => fold(role.name) === fold(plan.roleName));
    if (matches.length !== 1) throw new UserError(matches.length ? 'Hay varios roles con ese nombre. Usa la mención o el ID exacto.' : 'No encontré un rol con ese nombre exacto.');
    return matches[0].id;
}

async function requireConfiguredAdmin(ctx, cfg) {
    const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
    // The actual Discord guild owner is authorized without a configured role; bot creator is not a global administrator.
    if(ctx.user.id===ctx.guild.ownerId)return member;
    const ids=roleIds(cfg?.staffPolicy?.admin).filter(id=>id!==ctx.guild.id);
    if(!ids.length)throw new UserError('El dueño puede usar esta función directamente. Los demás necesitan un rol Admin configurado en /setup.');
    let authorized=false;
    for(const id of ids.filter(id=>member.roles.cache.has(id))){
        const role=await ctx.guild.roles.fetch(id,{force:true});
        if(role&&!role.managed&&role.permissions.has(P.Administrator)){authorized=true;break;}
    }
    if(!authorized)throw new UserError('Solo el dueño real o los miembros con el rol Admin configurado pueden pedirle a Timmy acciones administrativas.');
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
module.exports = { parseRoleCreation, parseRoleAssignment, requireConfiguredAdmin, createRequestedRole, resolveAssignmentRole };
