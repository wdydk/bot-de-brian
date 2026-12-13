'use strict';

const MAX_PAGES = 4;
const MAX_TEXT = 8_000;
const STOP_WORDS = new Set((
    'a al algo como con cual cuales cuando de del desde dime donde el ella en ese eso esta este esto hay la las ' +
    'le les lo los me mi mis para por porque puedo pueden que quien quiero se ser si son su sus te tengo tu un una ' +
    'unos unas y ya timmy max servidor server informacion sobre acerca favor explica decir saber ' +
    'about an and are at be can could did do does for from how i in is it my of on please tell that the their ' +
    'them these this to was were what when where which who will with would you your'
).split(' '));

const aliases = new Map([
    ['regla', 'reglas normas norma reglamento rule rules regulations'],
    ['horario', 'horarios hora horas schedule schedules time times'],
    ['fecha', 'fechas date dates'],
    ['torneo', 'torneos tournament tournaments'],
    ['evento', 'eventos event events'],
    ['inscripcion', 'inscripciones registro registros signup signups registration registrations'],
    ['requisito', 'requisitos requirement requirements'],
    ['enlace', 'enlaces link links'],
    ['lugar', 'lugares ubicacion location locations'],
    ['precio', 'precios costo costos price prices cost costs'],
    ['canal', 'canales channel channels']
].flatMap(([canonical, forms]) => forms.split(' ').map(form => [form, canonical])));

const FOLLOW_UP_DETAILS = new Set(['horario', 'fecha', 'requisito', 'enlace', 'lugar', 'precio', 'canal']);

function fold(text) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function terms(text) {
    return new Set((fold(text).match(/[\p{L}\p{N}]+/gu) || [])
        .filter(word => word.length >= 2 && !STOP_WORDS.has(word))
        .map(word => aliases.get(word) || word));
}

function isShortFollowUp(question) {
    const normalized = fold(question).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (normalized.split(/\s+/u).length > 10) return false;
    return /^(?:y|and|entonces|tambien|also|then)\b/u.test(normalized) ||
        /\b(?:de eso|de esto|de lo anterior|about that|about it|about those)\b/u.test(normalized) ||
        /^(?:(?:a )?que hora|(?:en )?que fecha|cuando|donde|what time|when|where)(?: es| sera| is it)?$/u.test(normalized);
}

function getPages(cfg) {
    const entries = [['general', cfg?.knowledge], ...Object.entries(cfg?.knowledgePages || {})];
    return entries.flatMap(([name, raw]) => {
        if (typeof raw !== 'string' || !raw.trim()) return [];
        const text = raw.replace(/\r\n?/gu, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '').trim().slice(0, 4000);
        if (!text) return [];
        return [{ name: name.slice(0, 32), text, title: terms(name), body: terms(text) }];
    });
}

function relevantKnowledge(cfg, question, previousQuestion = '') {
    if (!cfg || typeof question !== 'string' || !question.trim()) return [];
    const pages = getPages(cfg);
    if (!pages.length) return [];

    const currentTerms = terms(question);
    const previousTerms = typeof previousQuestion === 'string' && isShortFollowUp(question) ? terms(previousQuestion) : new Set();
    const detailOnly = previousTerms.size > 0 && [...currentTerms].every(word => FOLLOW_UP_DETAILS.has(word));
    const vocabulary = new Set([...currentTerms, ...previousTerms]);
    const weights = new Map([...vocabulary].map(word => [word,
        1 + Math.log((pages.length + 1) / (1 + pages.filter(page => page.title.has(word) || page.body.has(word)).length))]));

    function score(page, words) {
        let strength = 0;
        for (const word of words) {
            if (page.title.has(word)) strength += weights.get(word) * 4;
            else if (page.body.has(word) && (word.length >= 4 || words.size === 1)) strength += weights.get(word);
        }
        return strength;
    }

    const matches = pages.map(page => ({ page, direct: score(page, currentTerms), previous: score(page, previousTerms) }));
    const anchored = detailOnly && matches.some(match => match.previous > 0);
    // An unresolved request for a detail should inherit the earlier subject when it has a match.
    const candidates = matches.filter(match => anchored ? match.previous > 0 : match.direct > 0)
        .sort((a,b) => b.direct - a.direct || b.previous - a.previous);
    const selected = [];
    let available = MAX_TEXT;
    for (const { page } of candidates) {
        if (selected.length === MAX_PAGES || available < 256) break;
        const text = page.text.slice(0, available - page.name.length);
        selected.push({ name: page.name, text });
        available -= page.name.length + text.length;
    }
    return selected;
}

module.exports = { relevantKnowledge };
