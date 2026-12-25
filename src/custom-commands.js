'use strict';
const { MAX_CONFIGURED_TIMEOUT_MINUTES } = require('./moderation-records');
const { UserError, integer } = require('./core');
// These routes are handled outside the regular prefix command map.
const specialNames = ['profile','phase','tsb','filtros','imagenes18','bri','kill','ticketextra','design'];
function reservedCustomNames(definitions = []) {
    return new Set(['__proto__','constructor','prototype', ...specialNames,
        ...definitions.flatMap(d => [d.name, ...(d.aliases || [])])]);
}
function validCustomName(name, reserved) {
    return /^[a-z0-9_-]{1,24}$/.test(name) && !reserved.has(name);
}
function validateCustom(name,type,text,minutes,definitions=[]) {
    name=String(name||'').trim().toLowerCase();
    if (!validCustomName(name, reservedCustomNames(definitions))) throw new UserError('Nombre inválido o reservado por Timmy.');
    if(type==='text') {
        text=String(text||'').trim();
        if(!text||text.length>1800) throw new UserError('Escribe una respuesta de 1–1800 caracteres.');
        return {name,type,text};
    }
    if(type==='timeout') return {name,type,minutes:integer(String(minutes),1,MAX_CONFIGURED_TIMEOUT_MINUTES)};
    throw new UserError('Tipo de comando no permitido.');
}
// Existing entries may predate a built-in command. Allow moving or deleting
// those names without permitting new collisions or overwriting another command.
function existingCustom(cfg, input) {
    const name = String(input || '').trim().toLowerCase();
    if (!Object.hasOwn(cfg.custom, name) && !Object.hasOwn(cfg.customActions || {}, name)) {
        throw new UserError('Ese comando personalizado ya no existe.');
    }
    return name;
}
function removeCustom(store, guildId, input) {
    const cfg = store.guild(guildId), name = existingCustom(cfg, input);
    const custom = {...cfg.custom}, customActions = {...cfg.customActions};
    delete custom[name];
    delete customActions[name];
    store.patchGuild(guildId, {custom, customActions});
}
function saveCustom(store, guildId, definition, original) {
    const cfg = store.guild(guildId), custom = {...cfg.custom}, customActions = {...cfg.customActions};
    const {name, type} = definition;
    if (original) {
        const old = existingCustom(cfg, original);
        if (name !== old && (Object.hasOwn(custom, name) || Object.hasOwn(customActions, name))) {
            throw new UserError('El nombre nuevo ya está ocupado. Elige otro nombre.');
        }
        delete custom[old];
        delete customActions[old];
    }
    if (new Set([...Object.keys(custom), ...Object.keys(customActions), name]).size > 50) {
        throw new UserError('Máximo 50 comandos personalizados por servidor.');
    }
    delete custom[name];
    delete customActions[name];
    if (type === 'text') custom[name] = definition.text;
    else customActions[name] = {type:'timeout', minutes:definition.minutes};
    store.patchGuild(guildId, {custom, customActions});
}
function renameCustom(store, guildId, input, target, definitions) {
    const cfg = store.guild(guildId), name = existingCustom(cfg, input);
    const action = cfg.customActions?.[name];
    const item = validateCustom(target, action?.type || 'text', cfg.custom[name], action?.minutes, definitions);
    saveCustom(store, guildId, item, name);
}
module.exports = {reservedCustomNames, validCustomName, validateCustom, saveCustom, removeCustom, renameCustom};
