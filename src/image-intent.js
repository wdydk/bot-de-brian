'use strict';

// Match only the user's current instruction. A description, OCR result or
// quoted message must never trigger a paid request on its own.
function normalize(text) {
    if (typeof text !== 'string' || text.length > 4000) return '';
    return text.replace(/"[^"]*"|“[^”]*”|«[^»]*»|‘[^’]*’|'[^']*'/g, '""')
        .normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
        .trim().replace(/\s+/g, ' ').replace(/^[¡¿] */, '')
        .replace(/^(?:(?:oye|hey|hola)[ ,]+)?timmy(?: max)?\b[ ,:!¡-]*/, '')
        .replace(/^[¡¿] */, '').replace(/[.!?]+$/, '')
        .replace(/^(?:(?:por favor|porfa|ahora|y ahora)[ ,]+)+/, '')
        .replace(/,? (?:por favor|porfa)$/, '');
}

function instructionOf(request) {
    return request.replace(/^(?:(?:me |le |lo |la )?(?:puedes|podrias)|seria posible|(?:quiero|quisiera|necesito|me gustaria) que(?: me| le| lo| la)?)[ ,]+/, '')
        .replace(/^(?:por favor|porfa|solo|solamente)[ ,]+/, '');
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

const framing = /^(?:(?:recort|reencuadr|encuadr|desenfoc|retoc|ilumin|enfoc)(?:a|ar|es|aras)|oscurece|oscurecer|haz zoom)(?:lo|la|le|me)?\b/;
const adjust = /^(?:ampli|agrand|alej|acerc|estir|ensanch|ajust|aument|baj|gir|suaviz|centr|aclar)(?:a|ar|es|aras)$/;
const otherAdjustments = new Set([
    'extiende', 'extender', 'extiendas', 'expande', 'expandir', 'abre', 'abrir', 'corrige', 'corregir',
    'sube', 'subir', 'reduce', 'reducir', 'mejores', 'desenfoques', 'retoques'
]);
const composition = /\b(?:encuadre|plano|lienzo|bordes?|margenes|margen|fondo|enfoque|zoom|camara|foto|imagen|retrato|rostro|cara|ojos|pelo|piel|perspectiva)\b/;
const lighting = /\b(?:iluminacion|luz|luces|sombras?|brillo|contraste|exposicion|saturacion|nitidez|color(?:es)?|resolucion)\b/;
const preserve = /^(?:conserva|manten|respeta|preserva|deja [^,;.]+? igual|(?:sin |no )(?:toc|cambi|modifi|alter)\w*)\b/;
const nonEdit = /^(?:no|nunca|como|que(?! (?:parezca|se vea|tenga|salga))|por que|quien|donde|cuando|cuanto|cual|mira|opina|si te digo|me dijeron|el texto dice)\b/;
const consultation = /\b(?:dime|explica\w*|ensena\w*|recomienda\w*|ayuda\w*|describ\w*|lee\w*|transcrib\w*|traduc\w*|analiz\w*|lo que ves|saber como|crees que|deberia)\b/;
const advice = /^(?:sin editar|sin modificar)\b|\b(?:tutorial|consejos?|instrucciones|sugerencias|ideas|informacion|en texto|a texto|en palabras|una lista)\b/;
const visualEdit = /^(?:haz que |pon(?:lo|la)? (?:en |un |una |el |la |de )|quiero (?:verlo |verla ))/;

// «Volumen» usually means audio. Recognize only a change to the named
// body part, including the common spelling «alos» for «a los».
const bustVolume = /\b(?:bulto|volumen) (?:al|del|alos|alas|(?:a|de|en) (?:el|los|las|mis?|sus?)) (?:busto|pechos?|senos|tetas)\b/;

// Give common proportion edits a local, actionable answer even when the
// mode is off. This is intent routing, never authorization for adult mode.
function bustEdit(text) {
    const value = normalize(text);
    if (bustVolume.test(value) && !nonEdit.test(value) && !consultation.test(value) && !advice.test(value)) return true;
    const target = /\b(?:busto|pechos?|senos|tetas)\b/.exec(value);
    if (!target) return false;
    const before = value.slice(0, target.index).trim();
    const after = value.slice(target.index + target[0].length).trim();
    return /\b(?:mas|menos)(?: de)?$/.test(before) ||
        /^(?:sea |sean |se vea |se vean )?(?:un poco )?mas (?:grandes?|pequen[oa]s?|voluminos[oa]s?)\b/.test(after) ||
        /\b(?:aumenta|agranda|amplia|reduce|disminuye|ajusta)r?(?:le|me)?(?: un poco)?(?: (?:el tamano|las proporciones) del?)?(?: el| los| las| su| sus| mi| mis)?$/.test(before);
}

function retouch(command) {
    if (framing.test(command)) return true;
    // Generic verbs like «amplía» need a visual object or a direct pronoun.
    const verb = command.split(' ', 1)[0];
    const base = verb.replace(/(?:lo|la|le|me)$/, '');
    return (adjust.test(base) || otherAdjustments.has(base))
        && (composition.test(command) || lighting.test(command) || bustEdit(command) || /l[oa]$/.test(verb));
}

function editCommand(value) {
    // A preservation clause alone is not an action. Keep the original
    // prompt intact for the provider and match the subsequent change.
    if (!preserve.test(value)) return value;
    return value.split(/[,;:.] | y | pero /).slice(1)
        .map(s => s.replace(/^(?:(?:solo|solamente|pero|y) )+/, ''))
        .find(s => retouch(s) || change.test(s) || changeWithSource.test(s) || visualEdit.test(s)) || '';
}

function excluded(value) {
    return !value || otherCommand.test(value.replace(bustVolume, '')) || conversation.test(value) || nonEdit.test(value) || consultation.test(value) || advice.test(value)
        || /^(?:crear|generar|editar|modificar|retocar|ampliar|recortar) (?:(?:un|una|esta|este|mi) )?(?:imagen(?:es)?|fotos?|avatar(?:es)?|banners?)$/.test(value);
}

// Called only for a directly supplied image after local rules decline.
// An indirect request may need interpretation or confirmation, not a render.
function shouldClassifyEdit(text) {
    const request = normalize(text);
    const value = editCommand(instructionOf(request));
    if (excluded(value) || unclear.test(value) || !/^[a-z]/.test(value)) return false;
    // Keep the original request frame for indirect wishes: the first word
    // after «me gustaría que» may be an object, not the requested operation.
    const indirect = /^(?:y si|hacer que|(?:que )?(?:parezca|se vea|tenga|salga)|me gustaria|quisiera|(?:l[ao] )?quiero|necesito|dale|darle|imagina|mejor si|se veria) /;
    const shorthand = /^(?:(?:un poco |deja )?(?:mas|menos)|con|sin|otra version|una version) /;
    const design = /^(?:un |el |la )?(?:estilo|efecto|tonos?|colores?|filtro|cielo|encuadre|fondo|iluminacion|formato|aspecto|margen|aire|espacio) /;
    const personal = /(?:^|[,.:!] | pero )(?:[a-z]{3,}(?:lo|la|le|me|te)|(?:me|le|lo|la) [a-z]+(?:as|es)) /;
    const operation = /^[a-z]{3,}(?:a|e|ar|er|ir) (?:el|la|los|las|un|una|mi|esta|este) /;
    return indirect.test(request) || indirect.test(value) || shorthand.test(value) || design.test(value) || personal.test(value)
        || (operation.test(value) && (composition.test(value) || lighting.test(value) || /\b(?:escena|toma|paisaje|pose|estilo|angulo)\b/.test(value)));
}

function imageIntent(text, { hasImage = false } = {}) {
    const instruction = instructionOf(normalize(text));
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

    const command = editCommand(value);
    if (excluded(command)) return null;
    const reference = source.profile || visualSource.test(value);
    if (!reference && !hasImage && unclear.test(value)) return null;
    const style = hasImage && /^(?:(?:en |al )?(?:estilo|modo|version|tipo) .+|(?:en )?(?:anime|caricatura|pixel art)|mas realista)$/.test(value);
    const explicit = reference && /^(?:haz|hazme|hagas|usa|pon|poner|pongas) /.test(value);
    const withSource = (reference || hasImage) && (retouch(command) || changeWithSource.test(command) || visualEdit.test(command));
    if (!style && !explicit && !change.test(command) && !withSource) return null;
    // A source avatar and a destination banner (or vice versa) are independent.
    const output = /\b(?:hazl[ao]|en|a|como|para|un|una) (avatar|banner|foto de perfil|pfp)\b/.exec(value);
    const format = output ? formatOf(output[1]) : source.profile || 'image';
    return { action: 'edit', format, ...source };
}

module.exports = { imageIntent, shouldClassifyEdit, bustEdit };
