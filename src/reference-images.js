'use strict';

const { safeTerms, readWeb } = require('./reference-web');
const HOSTS = ['es.wikipedia.org', 'en.wikipedia.org', 'commons.wikimedia.org'];

function validImagePage(value) {
    return typeof value === 'string' && /^https:\/\/(?:(?:es|en)\.wikipedia\.org|commons\.wikimedia\.org)\/\?curid=[1-9]\d{0,12}$/.test(value);
}

// Accept only direct raster files and Wikimedia's hashed thumbnail paths.
// The downloader must still reject redirects and check size and image bytes.
function validImageURL(value) {
    if (typeof value !== 'string' || value.length > 2000) return false;
    const url = URL.parse(value);
    if (!url || url.origin + url.pathname !== value || url.protocol !== 'https:' || url.port || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname)) return false;
    if (/%(?:2f|5c|25)/i.test(url.pathname)) return false;
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return false; }
    if (/[\p{C}\\?#]/u.test(path)) return false;
    const match = /^\/wikipedia\/(?:commons|en|es)\/(thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.(?:jpe?g|png|webp)(\/\d{2,4}px-[^/]+\.(?:jpe?g|png|webp))?$/i.exec(path);
    return Boolean(match && !!match[1] === !!match[2] && (match[1] || url.hostname === 'upload.wikimedia.org'));
}

function words(text) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

async function results(host, query, fetchImpl, signal) {
    const commons = host === 'commons.wikimedia.org';
    const url = new URL(commons ? '/w/rest.php/v1/search/page' : '/w/api.php', 'https://' + host);
    url.search = new URLSearchParams(commons ? { q: query, limit: 12 } : {
        action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: 0, gsrlimit: 8,
        prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: 960, pilicense: 'any',
        format: 'json', formatversion: 2
    });
    const response = await readWeb(url.href, { fetchImpl, signal, limit: 256 * 1024, accept: 'application/json' });
    const data = JSON.parse(response.toString('utf8'));
    const pages = commons ? data.pages : data.query?.pages;
    if (!Array.isArray(pages)) return [];
    return pages.slice(0, 12).flatMap((item, index) => {
        const id = commons ? item?.id : item?.pageid;
        if (!Number.isSafeInteger(id) || id < 1 || typeof item.title !== 'string') return [];
        const source = commons ? item.thumbnail?.url : item.thumbnail?.source;
        if (typeof source !== 'string') return [];
        // REST provides a tiny search preview. Request Wikimedia's 960 px
        // rendition and omit analytics parameters from both APIs.
        let url = source.split('?')[0].replace(/^\/\//, 'https://');
        if (commons) url = url.replace(/\/\d+px-/, '/960px-');
        if (!validImageURL(url)) return [];
        const title = item.title.replace(/^(?:File|Category):/, '').replace(/\.(?:png|webp|jpe?g)$/i, '')
            .replace(/[\p{C}<>@\[\]`]/gu, '').trim().slice(0, 150);
        const description = words(String(item.description || ''));
        const filename = words(decodeURIComponent(url.split('/').at(-1)));
        if (!title || !safeTerms(words([item.title, filename, description, item.excerpt].join(' ')))) return [];
        const page = 'https://' + host + '/?curid=' + id;
        if (!validImagePage(page)) return [];
        const provider = commons ? 'Wikimedia Commons' : 'Wikipedia (' + host.slice(0, 2) + ')';
        const rank = commons ? index + 1 : Number(item.index) || index + 1;
        const character = /\b(?:fictional character|personaje (?:ficticio|de anime))\b/.test(description);
        return [{ result: { title, url, page, provider }, rank, filename, character }];
    });
}

async function searchImages(query, { fetchImpl = globalThis.fetch, signal } = {}) {
    if (typeof query !== 'string' || query.length > 160 || /https?:\/\/|[<>@]|18\+/i.test(query)) return [];
    query = query.replace(/[:|{}\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim();
    const topic = words(query);
    if (!topic || !safeTerms(topic)) return [];
    const timeout = AbortSignal.timeout(6000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    deadline.throwIfAborted();
    // Independent searches allow the other catalogues to work during outages.
    const batches = await Promise.allSettled(HOSTS.map(host => results(host, query, fetchImpl, deadline)));
    signal?.throwIfAborted();
    const candidates = batches.flatMap(batch => batch.status === 'fulfilled' ? batch.value : []);
    const character = candidates.some(c => c.character && words(c.result.title) === topic);
    const ranked = [];
    for (const { result, rank, filename } of candidates) {
        const title = words(result.title);
        const exact = title === topic;
        const inFile = filename.includes(topic);
        // Avoid unrelated films or people with similar names when we have
        // the exact character. Prefer the illustration over a cosplay photo.
        if (character && !exact && !inFile) continue;
        const score = (exact ? 100 : 0) + (inFile && !exact ? 5 : 0) - rank
            - (/\bcosplay\b/.test(filename) ? 10 : 0) - (character && !result.page.includes('.wikipedia.org/') ? 5 : 0);
        ranked.push({ result, score });
    }
    ranked.sort((a, b) => b.score - a.score);
    const unique = new Map();
    for (const { result } of ranked) {
        if (!unique.has(result.url)) unique.set(result.url, result);
        if (unique.size === 8) break;
    }
    return [...unique.values()];
}

module.exports = { searchImages, validImageURL, validImagePage };
