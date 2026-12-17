'use strict';
const { clean } = require('./admin-conversation');

const fold = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/\s+/gu, ' ').trim();
const finish = value => fold(value).replace(/[.!]+$/u, '').replace(/,? por favor$/u, '').trim();
const admin = '(?:(?:el|la|los|las) )?(?:admins?|administrador(?:es|a|as)?)';
const owner = '(?:(?:el|la|los|las) )?(?:duen[oa]s?|propietari[oa]s?|owners?)(?: del servidor)?';
const groups = new RegExp('^(?:' + admin + '(?: y ' + owner + ')?|' + owner + ' y ' + admin + ')$', 'u');

function accessGroup(value) {
    const group = value.replace(/^(?:para )?que /u, '')
        .replace(/^(?:solo|solamente|unicamente) (?:que )?/u, '')
        .replace(/^(?:(?:lo|los) )?(?:vean?|pued[ae]n? ver(?:los?)?|tengan acceso|entren) /u, '')
        .replace(/^(?:solo|solamente|unicamente) /u, '').replace(/^para /u, '');
    return groups.test(group) ? 'admins' : null;
}

function audience(text) {
    const value = finish(text).replace(/^(?:hacer|haz|poner|pon)(?:lo|los)? privados?[, ]+/u, '');
    return accessGroup(value);
}

const action = /^(?:haz(?:me|nos)?|pon(?:me|nos)?|vuelve|cambia|deja|configura|privatiza(?:me)?|hacer|poner) /u;
const privacy = /^(?:(?:como|en|a) )?privados?(?= |,|$)/u;
const label = /^(?:(?:en )?(?:(?:el|los|este|estos) )?canal(?:es)?|el|los)$/u;
const problem = 'Indica solo los canales que quieres hacer privados, por ejemplo «haz privados #bienvenidas y #logs solo para admins».';

function request(text, { botId, requireAddress = false } = {}) {
    const input = clean(text, botId, requireAddress);
    if (!input || input.includes('\0') || /[¿?]/u.test(input)) return null;
    // Preserve channel names verbatim. Never interpret words inside a name as instructions.
    const channels = [];
    const command = finish(input.replace(/<#(\d{17,20})>|#([\p{L}\p{N}\p{M}_-]+)/gu, (_, id, name) => {
        channels.push(id ? { id } : { name });
        return '\0';
    }));
    const directive = command.replace(/^(?:quiero|necesito) que (?:me )?hagas /u, 'haz ')
        .replace(/^(?:quiero|necesito) que (?:me )?pongas /u, 'pon ')
        .replace(/^(?:quiero|necesito|puedes|podrias) (?:hacer|poner)(?:me)? /u, 'haz ');
    const verb = action.exec(directive)?.[0];
    if (!verb || !channels.length || !/\b(?:privados?|privatiza(?:me)?)\b/u.test(command)) return null;
    if (/\b(?:todos los canales|todas las salas|all channels)\b/u.test(command)) return null;

    const parts = directive.slice(verb.length).split('\0');
    const before = parts.shift().trim(), after = parts.pop().trim();
    // Leave requests to create a private channel to the creation handler.
    if (/^(?:un |otro |nuevo |(?:el )?canal (?:privado|nuevo|llamado|de nombre)\b)/u.test(before)) return null;
    const prefix = before.replace(privacy, '').trim();
    const suffix = after.replace(privacy, '').trim().replace(/^, */u, '');
    if (!verb.startsWith('privatiza') && before === prefix && !privacy.test(after)) return { problem };
    if (prefix && !label.test(prefix)) return { problem };
    for (const part of parts) {
        const link = part.trim().replace(/^, */u, '').replace(/^(?:y|e)(?: tambien)?(?: |$)/u, '');
        if (!part || (link && !label.test(link))) return { problem };
    }
    const group = suffix ? accessGroup(suffix) : null;
    if ((suffix && !group) || channels.some(c => c.name?.length > 100)) return { problem };
    return { channels, audience: group };
}

module.exports = { request, audience };
