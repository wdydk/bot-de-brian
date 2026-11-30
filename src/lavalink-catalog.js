'use strict';
const { UserError } = require('./core');
const { parseSpotifyLink, localTrackMatches, MusicSelectionError } = require('./music-selection');

function catalogTrack(row) {
    const info = row?.info;
    const ref = parseSpotifyLink(info?.uri);
    if (info?.sourceName !== 'spotify' || ref?.type !== 'track' || ref.id !== info.identifier ||
        row.pluginInfo?.isPreview !== false || info.isStream !== false ||
        !Number.isFinite(info.length) || info.length <= 0 || info.length > 1800000 ||
        typeof row.encoded !== 'string' || !row.encoded.length || row.encoded.length > 65536 ||
        typeof info.title !== 'string' || !info.title.trim()) return null;
    const code = String(info.isrc || '').toUpperCase().replace(/-/g, '');
    return {
        lavaEncoded: row.encoded, lavaCatalog: true, title: info.title.trim().slice(0, 200),
        artist: String(info.author || '').trim().slice(0, 120), duration: info.length / 1000,
        url: ref.url, isrc: /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : null
    };
}

function matchRecording(tracks, query) {
    const variants = tracks.map(track => ({
        title: track.title.replace(/\s*[([](?:feat\.?|ft\.?|featuring)\s+[^()[\]]+[)\]]\s*$/i, '').trim(),
        artist: track.artist, track
    }));
    const exact = localTrackMatches(tracks, query);
    const matches = exact.length ? exact : localTrackMatches(variants, query).map(entry => entry.track);
    // Albums and compilations can contain the same recording under different track IDs.
    const distinct = new Map(matches.map(track => [track.isrc || track.url, track]));
    if (distinct.size === 1) return distinct.values().next().value;
    const choices = distinct.size ? [...distinct.values()] : tracks;
    const list = choices.slice(0, 4).map(t => t.title.slice(0, 75) + ' · ' + t.artist.slice(0, 60) + '\n<' + t.url + '>');
    throw new MusicSelectionError('Elige la versión que quieres y pega su enlace con >play.\n' + list.join('\n'));
}

// Only called for parsed single-track requests on an explicitly enabled catalog.
async function loadCatalogTrack(api, {raw, ref}) {
    const identifier = ref ? ref.url : 'spsearch:' + raw;
    const data = await api.call('/v4/loadtracks?identifier=' + encodeURIComponent(identifier));
    if (data?.loadType === 'empty') return null;
    const expected = ref ? 'track' : 'search';
    if (data?.loadType !== expected || (!ref && !Array.isArray(data.data))) {
        throw new UserError('Lavalink no pudo consultar el catálogo. Revisa LavaSrc y la fuente de audio con >musicdiag.');
    }
    if (ref) {
        const track = catalogTrack(data.data);
        return track?.url === ref.url ? track : null;
    }
    const tracks = data.data.map(catalogTrack).filter(Boolean);
    return tracks.length ? matchRecording(tracks, raw) : null;
}

module.exports = { loadCatalogTrack };
