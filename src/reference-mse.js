'use strict';

const { readWeb, safeTerms } = require('./reference-web');

// Pick one search per style, then interleave their results. Only these fixed
// tags go to the catalogue, never the Discord message or its attachments.
const styles = [
    ['yagami_light', 'vampire_knight', 'sebastian_michaelis'],
    ['alucard_(hellsing)', 'alucard_(castlevania)', 'vampire_hunter_d', '1boy black_armor sword upper_body', 'vincent_valentine'],
    ['mello_(death_note)', '1boy cross_necklace black_shirt', '1boy goth_fashion', '1girl nun black_dress rose']
];
const origin = 'https://safebooru.org';
const pagePrefix = origin + '/index.php?page=post&s=view&id=';

function validMse(item) {
    return typeof item.url === 'string' && /^https:\/\/safebooru\.org\/images\/\d{1,6}\/(?:[0-9a-f]{32}|[0-9a-f]{40})\.(?:jpg|jpeg|png)$/.test(item.url)
        && typeof item.page === 'string' && /^https:\/\/safebooru\.org\/index\.php\?page=post&s=view&id=[1-9]\d{0,11}$/.test(item.page);
}

const lettering = /(?:^|_)(?:text|subtitles?|meme|caption|comic|speech_bubble|thought_bubble|dialogue|translation_request|translated|character_name|artist_name|signature|username|watermark|logo|sample|cover|lettering|dated|typography|calligraphy|notebook|poster|title|print_shirt)(?:_|$)/;
const excluded = /(?:^|_)(?:blood|gore|underwear|cleavage|shirtless|swimsuit|bikini|lingerie|nude|see-through|suggestive|chibi|cosplay|crossover|sketch|screenshot|lowres|blurry|collage|multiple_views|ai_generated|3d|animal_ears|blush|heart|tongue_out|multicolored_hair)(?:_|$)/;
// Decorative titles, signatures and dialogue missed by the catalogue and OCR.
const untaggedText = new Set([4051747, 5907057, 6087230, 6167323, 6238579, 6983899, 7041098, 7288625, 7369181]);
const features = ['portrait', 'upper_body', 'cowboy_shot', 'black_shirt', 'black_coat', 'black_jacket',
    'black_gloves', 'red_rose', 'cross', 'piercing', 'pale_skin', 'red_eyes', 'sword', 'necktie', 'hair_between_eyes'];

function candidate(post, required) {
    if (post?.rating !== 'general' || post.status !== 'active' || post.has_notes || untaggedText.has(post.id)) return null;
    const { id, width, height, tags, file_url: url } = post;
    if (!Number.isSafeInteger(id) || !Number.isInteger(width) || !Number.isInteger(height) ||
        width < 900 || height < 1200 || width < height * 0.5 || width > height * 1.05 || width * height > 16000000) return null;
    if (typeof tags !== 'string' || tags.length > 5000 || !safeTerms(tags)) return null;
    const list = tags.toLowerCase().split(/\s+/);
    if (!required.every(tag => list.includes(tag)) || list.some(tag => lettering.test(tag) || excluded.test(tag))) return null;
    const item = { url, page: pagePrefix + id, provider: 'Safebooru' };
    if (!validMse(item)) return null;
    // Favor close framing, dark outfits, gothic details and high resolution.
    const score = features.filter(tag => list.includes(tag)).length + Number(width >= 1080) + Math.random() * 3;
    return { item, score };
}

async function findStyle(style, fetchImpl, signal) {
    const query = style + ' solo';
    const params = new URLSearchParams({ page: 'dapi', s: 'post', q: 'index', json: 1, limit: 100, tags: query + ' rating:general' });
    const data = await readWeb(origin + '/index.php?' + params, { fetchImpl, signal, limit: 512 * 1024, accept: 'application/json' });
    const posts = JSON.parse(data.toString('utf8'));
    if (!Array.isArray(posts)) return [];
    const required = query.split(' ');
    if (!required.includes('1girl') && !required.includes('1boy')) required.push('1boy');
    return posts.slice(0, 100).map(post => candidate(post, required)).filter(Boolean)
        .sort((a, b) => b.score - a.score).map(x => x.item);
}

const sameArt = (a, b) => a.page === b.page || a.url === b.url;

// The catalogue can return the same image under different searches. Remember
// the options separately from what Discord actually showed, including clicks.
class MseRotation {
    styles = [];
    offered = [];
    viewed = [];

    nextStyle(group) {
        const unused = group.filter(style => !this.styles.includes(style));
        const chosen = unused.length ? unused[Math.floor(Math.random() * unused.length)] :
            this.styles.find(style => group.includes(style));
        this.styles = this.styles.filter(style => style !== chosen).concat(chosen);
        return chosen;
    }

    remember(item, batch) {
        if (batch) {
            this.offered = this.offered.filter(old => !batch.some(entry => sameArt(old, entry)))
                .concat(batch).slice(-30);
        }
        this.viewed = this.viewed.filter(old => !sameArt(old, item)).concat(item).slice(-60);
    }

    select(items) {
        // Stable sort preserves interleaved styles within a priority. Start with
        // new artwork, then unseen options. Recycle oldest views last.
        return items.map(item => ({
            item, viewed: this.viewed.findIndex(old => sameArt(old, item)),
            offered: this.offered.findIndex(old => sameArt(old, item))
        })).sort((a, b) => a.viewed - b.viewed || a.offered - b.offered)
            .slice(0, 10).map(entry => entry.item);
    }
}

async function searchMse({ fetchImpl = globalThis.fetch, signal, rotation = new MseRotation() } = {}) {
    const timeout = AbortSignal.timeout(5500);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    deadline.throwIfAborted();
    const batches = await Promise.all(styles.map(group => {
        const style = rotation.nextStyle(group);
        return findStyle(style, fetchImpl, deadline).catch(() => []);
    }));
    signal?.throwIfAborted();
    const items = [];
    const offset = Math.floor(Math.random() * batches.length);
    const longest = Math.max(...batches.map(batch => batch.length));
    for (let i = 0; i < longest; i++) {
        for (let j = 0; j < batches.length; j++) {
            const item = batches[(j + offset) % batches.length][i];
            if (item && !items.some(x => sameArt(x, item))) items.push(item);
        }
    }
    return rotation.select(items);
}

module.exports = { searchMse, validMse, MseRotation };
