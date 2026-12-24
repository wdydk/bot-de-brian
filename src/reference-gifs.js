'use strict';

const { readWeb, safeTerms } = require('./reference-web');

function https(value) {
    if (typeof value !== 'string' || value.length > 1000) return null;
    const u = URL.parse(value);
    return u?.protocol === 'https:' && !u.username && !u.password && !u.port && !u.hash ? u : null;
}

function validGifURL(value) {
    const u = https(value);
    if (!u || /%(?:2f|5c|25)/i.test(u.pathname) || value.includes('\\')) return false;
    if (/^media\d?\.tenor\.com$/.test(u.hostname)) {
        return /^\/(?:m\/)?[\w-]{8,40}\/[\w.%-]+\.gif$/i.test(u.pathname);
    }
    return /^media\d?\.giphy\.com$/.test(u.hostname) &&
        /^\/media\/(?:v1\.[\w=-]+\/)?[a-z0-9]+\/[\w-]+\.gif$/i.test(u.pathname);
}

function validGifPage(value) {
    const u = https(value);
    return Boolean(u && !u.search && (u.hostname === 'tenor.com' && /^\/view\/[\w%-]+-\d+$/.test(u.pathname) ||
        u.hostname === 'giphy.com' && /^\/gifs\/[\w%-]+$/.test(u.pathname)));
}

function parsePage(html, provider) {
    const tenor = provider === 'Tenor';
    const full = html.match(/<meta [^>]*property="og:image"[^>]*content="([^"]{1,1000})"/i)?.[1];
    const results = [];
    // A result is an individual link containing a GIF, not a related
    // search, tracking URL, sticker, playlist, thumbnail still or video.
    for (const block of html.split('<a href="').slice(1)) {
        const href = block.split('"', 1)[0];
        const page = tenor ? 'https://tenor.com' + href : href;
        if (!validGifPage(page)) continue;
        const img = block.slice(0, 2800).split('</a>', 1)[0].match(/<img\b[^>]{1,1800}>/i)?.[0];
        const preview = img?.match(/\bsrc="([^"]+)"/i)?.[1];
        if (!validGifURL(preview)) continue;
        const title = (img.match(/\balt="([^"]+)"/i)?.[1] || '').replace(/&#0*39;/g, "'").replace(/&amp;/g, '&');
        if (!safeTerms([title, href, preview.split('/').at(-1)].join(' '))) continue;
        // The first Tenor card also publishes its full resolution GIF.
        const id = preview.split('/').at(-2);
        const original = tenor && validGifURL(full) && safeTerms(full.split('/').at(-1)) && full.split('/').at(-2).slice(0, -5) === id.slice(0, -5);
        results.push({ title: title.slice(0, 130), page, provider, url: original ? full : preview, preview: original ? preview : undefined });
        if (results.length >= 16) break;
    }
    return results;
}

const translations = { gato: 'cat', gatos: 'cats', perro: 'dog', perros: 'dogs', bailando: 'dancing', llorando: 'crying',
    riendo: 'laughing', sonriendo: 'smiling', saludando: 'waving', triste: 'sad', feliz: 'happy', enojado: 'angry',
    enojada: 'angry', aplausos: 'clapping', gracias: 'thanks', abrazo: 'hug', beso: 'kiss', durmiendo: 'sleeping' };

function keywords(value) {
    return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
}

async function searchGifs(query, { fetchImpl = globalThis.fetch, signal = AbortSignal.timeout(6500) } = {}) {
    const words = keywords(query);
    if (!words.length || !safeTerms(query)) return [];
    const translated = words.map(w => Object.hasOwn(translations, w) ? translations[w] : w);
    const pages = [
        ['Tenor', 'https://tenor.com/search/' + encodeURIComponent(words.join('-')) + '-gifs'],
        ['GIPHY', 'https://giphy.com/search/' + encodeURIComponent(translated.join('-'))]
    ];
    const batches = await Promise.all(pages.map(async ([provider, url]) => {
        try {
            const html = await readWeb(url, { fetchImpl, signal, limit: 2 * 1024 * 1024, accept: 'text/html' });
            return parsePage(html.toString('utf8'), provider);
        } catch { return []; }
    }));
    // Keep provider ordering, boosting matches for the subject and action.
    const ranked = batches.flatMap((batch, i) => batch.map((item, index) => {
        const tags = new Set(keywords(item.page + ' ' + item.title + ' ' + item.url.split('/').at(-1)));
        const matches = words.filter((w, k) => tags.has(w) || tags.has(translated[k])).length;
        return { item, score: matches * 3 - index - i * 0.5 };
    })).sort((a, b) => b.score - a.score);
    const seen = new Set();
    return ranked.map(x => x.item).filter(item => {
        if (seen.has(item.url) || seen.has(item.page)) return false;
        seen.add(item.page); seen.add(item.url);
        return true;
    }).slice(0, 10);
}

module.exports = { searchGifs, validGifURL, validGifPage };
