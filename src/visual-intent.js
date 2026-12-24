'use strict';

const { imageIntent } = require('./image-intent');

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// For a single dye change we only need the model to locate the hair. A style,
// a gradient or a second edit still needs the full creative instruction.
const hairColors = new Map(Object.entries({
    rojo: '#ce1831', pelirrojo: '#c44d27', rosa: '#ed76ad', rosado: '#ed76ad',
    azul: '#315dd7', celeste: '#78caf4', morado: '#813bb5', violeta: '#8f48d7',
    verde: '#279b60', amarillo: '#ecc02c', naranja: '#e87124', blanco: '#e2e3e8',
    negro: '#24212a', gris: '#96949b', plateado: '#b6bccc', rubio: '#e1bb75',
    dorado: '#d6a33e', castano: '#77442f', marron: '#77442f', cafe: '#77442f'
}));
function hairTint(text) {
    const command = fold(request(text)).replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
    const match = /^(?:solo )?(?:cambia(?:le|me|r)?|pon(?:le|me)?|pinta(?:le|me)?|tine(?:le|me)?|colorea(?:le)?|haz que tenga) (?:solo )?(?:el color de(?:l)? )?(?:(?:el|su|mi) )?(?:pelo|cabello|melena) (?:(?:a|de|en) )?(?:color )?([a-z]+)$/.exec(command);
    return match && hairColors.get(match[1]);
}

function request(text) {
    if (typeof text !== 'string' || text.length > 4000) return '';
    return text.trim().normalize('NFC').replace(/^¿(.+)\?$/u, '$1').replace(/^[¡¿]\s*/, '')
        .replace(/^(?:por favor|porfa|ahora)[,\s]+/iu, '')
        .replace(/^(?:me |le |lo |la )?(?:puedes|podr[ií]as)\s+/iu, '')
        .replace(/,?\s+(?:por favor|porfa)[.!?]*$/iu, '').trim();
}

const search = /^(?:b[uú]sca(?:me|rme|r)?|encu[eé]ntra(?:me)?|encontrar(?:me)?)\s+/iu;
const show = /^(?:mu[eé]stra(?:me)?|ens[eé]ña(?:me)?|p[aá]same|dame|quiero)\s+/iu;
const mediaPrefix = /^(?:(?:un[ao]?s?|el|la|los|las)\s+)?(gifs?|im[aá]gen(?:es)?|fotos?|fotograf[ií]as?|wallpapers?|fondos? de pantalla)\b(?:\s+(?:animad[oa]s?|de referencia))?(?:\s+(?:de|del|sobre|con))?[\s:]+/iu;
const mediaSuffix = /[,\s]+(?:en\s+|como\s+)?(gifs?|im[aá]gen(?:es)?|fotos?)(?:\s+de referencia)?$/iu;
const differentTopic = /\b(?:cancion(?:es)?|musica|letra|albums?|albumes|playlist|spotify|youtube|videos?|emojis?|stickers?|usuarios?|miembros?|role?s?|canal(?:es)?|permisos?|servidor|comandos?|informacion|noticias|datos|biografia|precio|significado)\b/;

function searchIntent(text) {
    const value = request(text).replace(/[.!?]+$/, '').trim();
    const verb = search.exec(value) || show.exec(value);
    if (!verb || /@|<[#:/]|https?:\/\//iu.test(value)) return null;
    let query = value.slice(verb[0].length);
    const prefix = mediaPrefix.exec(query);
    const suffix = mediaSuffix.exec(query);
    const type = prefix?.[1] || suffix?.[1];
    if (prefix) query = query.slice(prefix[0].length);
    else if (suffix) query = query.slice(0, suffix.index);
    const personal = /^a\s+/iu.test(query);
    query = query.replace(/^a\s+/iu, '').replace(/^["“«](.+)["”»]$/u, '$1').trim();
    const plain = fold(query);
    if (!/[\p{L}\p{N}]/u.test(query) || /^(?:gifs?|imagen(?:es)?|fotos?|referencia|de|del|a|un[oa]?s?|el|la|los|las)$/.test(plain)) return null;
    if (!prefix && differentTopic.test(plain)) return null;
    // Keep «quiero una imagen de …» on the existing generation route.
    if (/^quiero /iu.test(value) && !/^gif/i.test(type)) return null;
    if (show.test(value) && /^(?:est[aeo]|es[aeo]|mi|la foto|el video)\b/.test(plain)) return null;
    const filter = plain.replace(/^["“«]mse["”»]/u, 'mse').replace(/[,\s]+/g, ' ');
    if (!/^gif/i.test(type) && /^mse(?: (?:y )?(?:sin (?:el )?(?:texto|frases?|letras)|(?:en )?hd|(?:en |de |con )?(?:alta|buena) calidad)){0,2}$/.test(filter)) {
        return { kind: 'mse', query: 'MSE' };
    }
    if (!type) {
        // Bare searches must look like a named subject, not a general web query.
        const properName = /^\p{Lu}[\p{L}\p{N}'-]*(?: \p{Lu}[\p{L}\p{N}'-]*){0,4}$/u.test(query);
        const shortName = /me\s+$/iu.test(verb[0]) && /^\p{L}[\p{L}\p{N}'-]*(?: \p{L}[\p{L}\p{N}'-]*)?$/u.test(query);
        if (!search.test(value) || !(personal || properName || shortName)) return null;
        if (/^(?:quien|como|que|donde|cuanto|cuando|alguien|un[ao]?s?|mi|los?|las?|el|si|algo|por|para|en|ayuda|ejemplos?)\b/.test(plain)) return null;
    }
    return { kind: /^gif/i.test(type) ? 'gif' : 'image', query };
}

const effects = [
    ['pingpong', /\b(?:boomerang|bumeran|ping[ -]?pong|ida y vuelta)\b/],
    ['invert', /\b(?:negativo|invertir los colores|invierte(?:le)? (?:los )?colores|colores invertidos)\b/],
    ['mirror', /\b(?:espejo|mirror|reflejo|voltea\w*|horizontalmente)\b/],
    ['reverse', /\b(?:reversa|reverse|al reves|hacia atras|inviertelo|invertido|rebobina\w*)\b/],
    ['bounce', /\b(?:rebot[ae]r?|bounce)\b/],
    ['zoom', /\b(?:zoom|acercamiento)\b/],
    ['shake', /\b(?:shake|vibracion|vibr[ae]r?|temblor|tiemble)\b/],
    ['rotate', /\b(?:gir[aeo]r?|giralo|rotacion|rotate|rotalo)\b/],
    ['gray', /\b(?:escala de grises|en gris|a gris|hazlo gris|blanco y negro|monocromo|grayscale|gray)\b/],
    ['sepia', /\bsepia\b/],
    ['pixel', /\bpixel\w*\b/],
    ['flash', /\b(?:parpadeo|flash|destellos?)\b/]
];
const slow = /\b(?:lent[oa]|despacio|ralentiza\w*|media velocidad|mitad de velocidad|(?:reduce|baja) la velocidad|x?0[.,]5x?)\b/;
const fast = /\b(?:rapid[oa]|acelera\w*|doble(?: de)? velocidad|al doble|(?:aumenta|sube) la velocidad|x2|2x)\b/;

function caption(value) {
    const intro = /\b(?:(?:pon(?:le|erle)?|a[nñ][aá]de(?:le)?|agr[eé]ga(?:le)?|escribe|con) (?:el |un |de )?(?:texto|t[ií]tulo|subt[ií]tulo)(?: que (?:diga|dice))?|que diga|texto)(?:\s*:\s*|\s+)/iu.exec(value)
        || /\b(?:ponle|escribe)\s+(?=["“«])/iu.exec(value);
    if (!intro) return { command: value };
    const rest = value.slice(intro.index + intro[0].length);
    const quoted = /^["“«](.+?)["”»]/u.exec(rest);
    const body = quoted?.[0] || rest.split(/(?:, | y )(?=haz|pon|acelera|ralentiza|en reversa)/iu, 1)[0];
    return { command: value.slice(0, intro.index) + ' ' + rest.slice(body.length), text: (quoted?.[1] || body).trim() };
}

function controls(command) {
    const effect = effects.find(([, pattern]) => pattern.test(command))?.[0] || 'normal';
    const speed = slow.test(command) ? 0.5 : fast.test(command) ? 2 : 1;
    const format = /\bbanner\b/.test(command) ? 'banner' : /\b(?:avatar|pfp|foto de perfil)\b/.test(command) ? 'avatar' : 'image';
    return { effect, speed, format };
}

const hasControl = options => options.effect !== 'normal' || options.speed !== 1 || options.format !== 'image';
const action = /^(?:haz\w*|hacer\w*|pon\w*|agreg\w*|anad\w*|convier\w*|vuelve\w*|pasa\w*|transforma\w*|dale|quiero|aplica\w*|usa|gira\w*|rota\w*|acelera\w*|ralentiza\w*|aumenta|reduce|sube|baja|invierte\w*|voltea\w*|que (?:sea|vaya|se mueva|gire|rebote))\b/;

function creative(clause) {
    const { effect, speed, format } = controls(clause);
    if (effect !== 'normal' || speed !== 1) return false;
    if (format !== 'image') {
        const target = clause.replace(action, '').trim();
        if (/^(?:(?:este |el )?gif )?(?:(?:en|a|como|para) )?(?:un |una )?(?:avatar|pfp|banner|foto de perfil)(?: animad[oa])?$/.test(target)) return false;
    }
    return imageIntent(clause.replace(/\bgif\b/g, 'imagen'), { hasImage: true })?.action === 'edit';
}

function gifIntent(text) {
    const value = request(text);
    if (!value || search.test(value) || searchIntent(value)) return null;
    if (hairTint(value)) return { effect: 'normal', speed: 1, format: 'image', ai: true };
    const overlay = caption(value);
    const command = fold(overlay.command).replace(/\s+/g, ' ').trim()
        .replace(/^(?:y |[,;] )/, '').replace(/(?: y|[.!?,;]+)$/, '').trim();
    if (/^(?:no|como|que (?:dice|ves|es|hace)|por que|dime|lee\w*|explica\w*|describ\w*|analiz\w*|transcrib\w*|traduc\w*)\b/.test(command)) return null;
    if (/\b(?:mp4|sticker|speechbubble|musica|volumen|prompt|tutorial|ocr|en texto|a texto|desde cero|de cero)\b/.test(command)) return null;
    if (/^(?:haz(?:lo|la)?|quiero|convierte(?:lo|la)?|pasa(?:lo|la)?) (?:(?:a|en) )?(?:un )?gif(?: we| animado)?$/.test(command)) return null;

    const options = controls(command);
    // Distinguish «en reversa» from «¿está en reversa?» without routing
    // questions about an effect to the animated editor.
    const short = command.replace(/^(?:efecto|filtro|en|mas|a|como|para) /, '');
    const shorthand = effects.some(([, pattern]) => pattern.exec(short)?.index === 0)
        || [slow, fast].some(pattern => pattern.exec(short)?.index === 0)
        || /^(?:avatar|banner|foto de perfil)$/.test(short);
    const local = (hasControl(options) && (action.test(command) || shorthand)) || (overlay.text && (!command || action.test(command)));

    // An effect on one clause must not suppress a creative edit on another.
    const clauses = command.split(/[,;] | y (?!negro\b|vuelta\b)| con (?=efecto )/);
    const ai = clauses.some(creative);
    if (!local && !ai) return null;
    return { ...options, ...(overlay.text && { text: overlay.text }), ai };
}

module.exports = { searchIntent, gifIntent, hairTint };
