'use strict';
const { UserError } = require('./core');
const { parseSpotifyLink, localTrackMatches, MusicSelectionError } = require('./music-selection');

function artworkUrl(value) {
    try { const u = new URL(value); if (u.protocol === 'https:' && !u.username && !u.password && !u.port) return u.href; } catch {}
}
function soundcloudLink(value) {
    try {
        const u = new URL(String(value).trim().replace(/^<([^<>]+)>$/, '$1'));
        if (u.protocol !== 'https:' || u.hostname !== 'soundcloud.com' || u.username || u.password || u.port ||
            !/^\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname) || /^\/(?:discover|search|you|stream|charts)\//.test(u.pathname)) return null;
        return 'https://soundcloud.com' + u.pathname.replace(/\/$/,'');
    } catch { return null; }
}
function catalogTrack(row, source = 'spotify') {
    const info = row?.info;
    const ref = parseSpotifyLink(info?.uri);
    const url = source === 'soundcloud' ? soundcloudLink(info?.uri) : ref?.url;
    if (info?.sourceName !== source || !url || (source === 'spotify' && (ref?.type !== 'track' || ref.id !== info.identifier || row.pluginInfo?.isPreview !== false)) ||
        row.pluginInfo?.isPreview === true || info.isStream !== false ||
        !Number.isFinite(info.length) || info.length <= 0 || info.length > 1800000 ||
        typeof row.encoded !== 'string' || !row.encoded.length || row.encoded.length > 65536 ||
        typeof info.title !== 'string' || !info.title.trim()) return null;
    const code = String(info.isrc || '').toUpperCase().replace(/-/g, '');
    return {
        lavaEncoded: row.encoded, lavaCatalog: true, title: info.title.trim().slice(0, 200),
        artist: String(info.author || '').trim().slice(0, 120), duration: info.length / 1000,
        url, catalogSource: source, thumbnail: artworkUrl(info.artworkUrl), isrc: /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : null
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
    const tracks = data.data.map(row => catalogTrack(row)).filter(Boolean);
    return tracks.length ? matchRecording(tracks, raw) : null;
}

const prefixes = {spotify:'spsearch:', soundcloud:'scsearch:'};
async function searchCatalog(api, raw, sources) {
    const info = await api.call('/v4/info');
    const enabled = sources.filter(s => Object.hasOwn(prefixes,s) && info?.sourceManagers?.includes(s));
    const results = await Promise.allSettled(enabled.map(async source => {
        const data = await api.call('/v4/loadtracks?identifier=' + encodeURIComponent(prefixes[source] + raw));
        if (data?.loadType === 'empty') return [];
        if (data?.loadType !== 'search' || !Array.isArray(data.data)) throw new UserError('Catálogo no disponible.');
        const tracks = data.data.map(row => catalogTrack(row, source)).filter(Boolean);
        const exact = localTrackMatches(tracks, raw);
        return exact.length ? exact : localTrackMatches(tracks.map(track=>({
            title:track.title.replace(/\s*[([](?:feat\.?|ft\.?|featuring)\s+[^()[\]]+[)\]]\s*$/i,'').trim(),
            artist:track.artist,track
        })),raw).map(x=>x.track);
    }));
    if (results.length && results.every(r=>r.status==='rejected')) throw new UserError('No respondieron los catálogos de Lavalink.');
    return results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}
async function loadSoundcloud(api, url) {
    const info = await api.call('/v4/info');
    if (!info?.sourceManagers?.includes('soundcloud')) return null;
    const data = await api.call('/v4/loadtracks?identifier=' + encodeURIComponent(url));
    const track = data?.loadType === 'track' ? catalogTrack(data.data,'soundcloud') : null;
    return track?.url === url ? track : null;
}
// Managed v4 endpoint uses native search rather than spsearch:/scsearch:.
// Accept only finite full-length candidates with a safe canonical Spotify URL.
async function loadLavahostTrack(api,{raw,ref}){
    const identifier=ref?.url || 'search:'+raw;
    const data=await api.call('/v4/loadtracks?identifier='+encodeURIComponent(identifier));
    if(data?.loadType==='empty')return null;
    if(data?.loadType==='error')throw new UserError('Lavahost rechazó la consulta de esta pista. No se ha iniciado audio. Consulta el enlace o vuelve a probar más tarde.');
    // Some gateways return a ranked search response even for a single-track lookup.
    // For a URL, accept only a candidate with the exact canonical Spotify identity.
    const rows=data?.loadType==='track'?[data.data]:data?.loadType==='search' && Array.isArray(data.data)?data.data:null;
    if(!rows)throw new UserError('Lavahost devolvió un tipo de respuesta no compatible. Usa un enlace de una canción individual.');
    const tracks=rows.slice(0,30).map(row=>{
        const i=row?.info, spotify=parseSpotifyLink(i?.uri);
        if(spotify?.type!=='track' || (ref && spotify.url!==ref.url) ||
            row.pluginInfo?.isPreview===true || i.isStream!==false ||
            !Number.isFinite(i.length)||i.length<=0||i.length>1800000||
            typeof row.encoded!=='string'||!row.encoded.length||row.encoded.length>65536||
            typeof i.title!=='string'||!i.title.trim())return null;
        const isrc=String(i.isrc||'').toUpperCase().replace(/-/g,'');
        return {lavaEncoded:row.encoded,lavaCatalog:true,catalogSource:'lavahost',
            title:i.title.trim().slice(0,200),artist:String(i.author||'').trim().slice(0,120),
            duration:i.length/1000,url:spotify.url,thumbnail:artworkUrl(i.artworkUrl),
            isrc:/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)?isrc:null};
    }).filter(Boolean);
    if(!tracks.length)return null;
    if(ref)return tracks[0];
    // Match a complete artist name, not a substring or all collaborators together.
    // Keep the original artist list and display title intact.
    const variants=tracks.flatMap(track=>{
        const artists=[track.artist,...track.artist.split(/\s*[,;]\s*/u)].filter(Boolean);
        const base=track.title.replace(/\s*[([](?:feat\.?|ft\.?|featuring)\s+[^()[\]]+[)\]]\s*$/i,'').trim();
        return [...new Set([track.title,base])].flatMap(title=>[...new Set(artists)].map(artist=>({title,artist,track})));
    });
    const matches=localTrackMatches(variants,raw).map(x=>x.track);
    const distinct=new Map(matches.map(t=>[t.isrc||t.url,t]));
    if(distinct.size===1)return distinct.values().next().value;
    if(!distinct.size)return null;
    const choices=[...distinct.values()].slice(0,5).map(t=>t.title.slice(0,75)+' · '+t.artist.slice(0,60)+'\n<'+t.url+'>');
    throw new MusicSelectionError('Hay varias versiones que coinciden. Elige su enlace con >play.\n'+choices.join('\n'));
}
module.exports = { loadCatalogTrack, searchCatalog, soundcloudLink, loadSoundcloud, loadLavahostTrack };
