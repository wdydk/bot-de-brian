'use strict';

// Consume only public search results and their HTTPS media links. Provider
// pages are untrusted input. Never follow a redirect or run page scripts.
async function readWeb(url, { fetchImpl = globalThis.fetch, signal, limit, accept }) {
    const response = await fetchImpl(url, {
        signal, redirect: 'error',
        headers: { accept, 'user-agent': 'TimmyMax/1.0 (+https://timmymax.com)' }
    });
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || !response.body || !accept.split(',').includes(type) ||
        Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel().catch(() => {});
        throw Error('Unexpected media response');
    }
    let total = 0;
    const parts = [];
    for await (const part of response.body) {
        if ((total += part.length) > limit) throw Error('Media response too large');
        parts.push(part);
    }
    return Buffer.concat(parts, total);
}

function safeTerms(text) {
    const terms = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_]/g, ' ');
    return !/\b(?:nsfw|porn\w*|hentai|desnud\w*|nud[eo]s?|xxx|gore|guro|sex(?:o|ual\w*|y)?|rule ?34|r34|explicit|erotic\w*|onlyfans|ecchi|loli\w*|shota\w*)\b/.test(terms)
        && !/\b(?:r ?18|18 plus|adult[oa]?s?|fetish\w*|fetiche\w*|nud(?:ity|ism|ista?s?)|naked|topless|genital\w*|penis|pene|vagina|breasts?|decapita\w*|mutila\w*)\b|18\+/.test(terms);
}

module.exports = { readWeb, safeTerms };
