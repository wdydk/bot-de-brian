'use strict';

// Match only the user's current instruction. A description, OCR result or
// quoted message must never trigger a paid request on its own.
function normalize(text) {
    return text.replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, '""')
        .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
        .trim().replace(/\s+/g, ' ').replace(/^[¡¿] */, '')
        .replace(/^(?:(?:oye|hey|hola)[ ,]+)?timmy(?: max)?\b[ ,:!¡-]*/, '')
        .replace(/^[¡¿] */, '').replace(/[.!?]+$/, '')
        .replace(/^(?:(?:por favor|porfa|ahora|y ahora)[ ,]+)+/, '')
        .replace(/^(?:(?:me |le |lo |la )?(?:puedes|podrias)|(?:quiero|necesito) que(?: me| le| lo| la)?) /, '')
        .replace(/,? (?:por favor|porfa)$/, '');
}

function formatOf(word) {
    if (word === 'banner') return 'banner';
    if (['avatar', 'foto de perfil', 'pfp'].includes(word)) return 'avatar';
    return 'image';
}

function profileSource(text) {
    const target = /\b(avatar|banner|foto de perfil|pfp) (?:de )?<@!?(\d{17,20})>/.exec(text);
    if (target) return { profile: formatOf(target[1]), userId: target[2] };
    const own = /\bmi (avatar|banner|foto de perfil|pfp)\b/.exec(text);
    if (own) return { profile: formatOf(own[1]) };
    return {};
}

const createVerb = /^(?:(?:crea|genera|disena|dibuja|ilustra)r?|crees|generes|disenes|haz|hacer|hagas|quiero)(?:me|nos)? /;
const createObject = /^(?:(?:un|una|el|la|otro|otra) )?(?:nuev[oa] )?(foto de perfil|avatar|banner|pfp|imagen|foto|fotografia|dibujo|ilustracion|retrato|logo|fondo de pantalla)\b/;
const change = /^(?:(?:convierte|convertir|transforma|vuelve|edita|modifica|mejora|retoca|redibuja|pasa|pinta|adapta|haz|hacer)(?:lo|la)|(?:agrega|agregar|anade|anadir|pon|poner|quita|quitar|cambia|cambiar|borra|elimina|suma|haz)le) /;
const changeWithSource = /^(?:convierte|convertir|conviertas|transforma|transformar|transformes|vuelve|edita|editame|editar|edites|modifica|mejora|retoca|redibuja|pasa|pinta|adapta|cambia|cambiar|agrega|agregar|agregues|anade|anadir|quita|quitar|borra|elimina|reemplaza) /;
const visualSource = /\b(?:esta|este|esa|ese|la|el|mi) (?:imagen|foto|fotografia|avatar|banner|dibujo|ilustracion|pfp)\b/;
const otherCommand = /\b(?:role?s?|canal(?:es)?|permisos?|admin(?:istrador)?|mod(?:erador)?|privad[oa]|public[oa]|embed|mute|ban|volumen|musica|cancion|playlist|a la cola|spotify|gif|mp4|sticker|speechbubble|shake)\b|<@&|<#/;
const conversation = /\b(?:prompt|resumen|respuesta|ejemplo|explicacion|mensaje|codigo|descripcion|analisis|transcripcion|traduccion|ocr|mas (?:breve|cort[oa]|larg[oa])|paso a paso|en (?:ingles|espanol))\b|^ponle (?:atencion|(?:un )?nombre|ganas)\b/;
const unclear = /^(?:hazl[ao]|conviertel[ao]|cambial[eo]|mejoral[ao]) (?:ahora|ya|manana|luego|despues|mejor|bien|otra vez|de nuevo|tu|por mi|como quieras|como te dije)$/;

function imageIntent(text, { hasImage = false } = {}) {
    if (typeof text !== 'string' || text.length > 4000) return null;
    const instruction = normalize(text);
    // «Para mi avatar» specifies the output shape. It does not request the user's photo.
    const destination = /\bpara mi (avatar|banner|foto de perfil|pfp)\b/.exec(instruction);
    const value = destination ? instruction.replace(destination[0], 'para ' + destination[1]) : instruction;
    if (!value) return null;
    const verb = createVerb.exec(value);
    const create = verb && createObject.exec(value.slice(verb[0].length));
    const draw = /^(?:dibuja|ilustra|retrata)r?(?:me)? /.test(value);
    const source = profileSource(value);
    if (create || draw) {
        const details = create ? value.slice(verb[0].length + create[0].length) : value;
        if (!details && text.includes('?')) return null;
        const product = formatOf(create?.[1]);
        const format = product === 'image' ? formatOf(destination?.[1]) : product;
        const edit = source.profile || visualSource.test(details) || (hasImage && !/\bdesde cero\b/.test(value));
        return { action: edit ? 'edit' : 'generate', format, ...source };
    }

    if (otherCommand.test(value) || conversation.test(value)) return null;
    if (/^(?:editar|modificar) (?:(?:un|una|esta|este|mi) )?(?:imagen(?:es)?|fotos?|avatar(?:es)?|banners?)$/.test(value)) return null;
    const reference = source.profile || visualSource.test(value);
    if (!reference && !hasImage && unclear.test(value)) return null;
    const style = hasImage && /^(?:(?:en |al )?(?:estilo|modo|version|tipo) .+|(?:en )?(?:anime|caricatura|pixel art)|mas realista)$/.test(value);
    const explicit = reference && /^(?:haz|hazme|hagas|usa|pon|poner|pongas) /.test(value);
    const visualEdit = hasImage && /^(?:haz que |pon(?:lo|la)? (?:en |un |una |el |la |de )|quiero (?:que tenga |verlo |verla ))/.test(value);
    if (!style && !visualEdit && !explicit && !change.test(value) && !((reference || hasImage) && changeWithSource.test(value))) return null;
    // A source avatar and a destination banner (or vice versa) are independent.
    const output = /\b(?:hazl[ao]|en|a|como|para|un|una) (avatar|banner|foto de perfil|pfp)\b/.exec(value);
    const format = output ? formatOf(output[1]) : source.profile || 'image';
    return { action: 'edit', format, ...source };
}

module.exports = { imageIntent };
