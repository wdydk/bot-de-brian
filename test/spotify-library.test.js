'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MusicCatalog } = require('../src/music-catalog');
const { spotifyLibrary } = require('../src/spotify-library');

const user = '123456789012345678', origin = 'https://timmy.example';
const playlist = n => ({id:String(n).padStart(22, '0'), type:'playlist', name:'Lista ' + n});
const buttons = payload => payload.components.map(row => row.toJSON().components);
function fixture(request) {
    const catalog = new MusicCatalog({}, {}, request);
    catalog.save(user, {access_token:'test-token', expires_in:3600});
    catalog.linked = id => id === user;
    return catalog;
}

test('the Spotify library only reads the linked account and uses safe, bounded pages', async () => {
    const requests = [];
    const catalog = fixture(async (url, options) => {
        requests.push({url, options});
        const offset = Number(new URL(url).searchParams.get('offset'));
        return Response.json({
            next: offset < 8 ? 'https://other.example/next' : null,
            items:[1,2,3,4,5].map(n => ({...playlist(offset+n), owner:{display_name:'private owner'},
                external_urls:{spotify:'https://other.example/playlist'}}))
        });
    });
    const unlinked = await spotifyLibrary(catalog, 'other', origin);
    assert.equal(requests.length, 0);
    assert.equal(buttons(unlinked)[0][0].url, origin + '/musica/spotify');
    assert.match(unlinked.content, /Vincula/);
    const first = await spotifyLibrary(catalog, user, origin);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://api.spotify.com/v1/me/playlists?limit=4&offset=0');
    assert.equal(requests[0].options.redirect, 'error');
    assert.equal(requests[0].options.headers.Authorization, 'Bearer test-token');
    assert.equal(requests[0].options.method || 'GET', 'GET');
    assert.deepEqual(first.allowedMentions, {parse:[]});
    assert.match(first.content, />play/);
    assert.doesNotMatch(JSON.stringify(first), /other\.example|private owner|test-token/);
    const rows = buttons(first);
    assert.equal(rows.length, 5);
    for (const [i, row] of rows.slice(0, 4).entries()) {
        const entry = playlist(i+1);
        assert.ok(row[0].label.includes(entry.name));
        assert.equal(row[0].url, 'https://open.spotify.com/playlist/' + entry.id);
        assert.equal(row[1].custom_id, 'tm:spotify:playlist:' + entry.id);
    }
    assert.equal(rows[4][0].custom_id, 'tm:splists:' + user + ':4');
    assert.equal(rows[4][1].url, origin + '/musica/spotify');
    const second = buttons(await spotifyLibrary(catalog, user, origin, 4));
    assert.equal(second[4][0].custom_id, 'tm:splists:' + user + ':0');
    assert.equal(second[4][1].custom_id, 'tm:splists:' + user + ':8');
    const last = buttons(await spotifyLibrary(catalog, user, origin, 8));
    assert.equal(last[4].length, 2);
    assert.equal(last[4][0].custom_id, 'tm:splists:' + user + ':4');
    assert.deepEqual(requests.map(r=>r.url), [0,4,8].map(n=>'https://api.spotify.com/v1/me/playlists?limit=4&offset=' + n));
    for (const offset of [-4, 1, 0.5, NaN, 100004, '4&redirect=1']) await assert.rejects(catalog.playlists(user, offset), /inválida/);
    assert.equal(requests.length, 3);
});

test('invalid, oversized or duplicate playlist entries cannot create arbitrary links or mentions', async () => {
    const catalog = fixture(async () => Response.json({items:[
        {id:'bad/id'}, {...playlist(2), name:'@everyone\n\u202e' + '🎵'.repeat(90)}, playlist(2), null
    ]}));
    const page = await spotifyLibrary(catalog, user, origin);
    assert.doesNotMatch(page.content, /@everyone/);
    const rows = buttons(page);
    assert.equal(rows.length, 2);
    assert.ok(rows[0][0].label.length <= 80 && rows[0][0].label.isWellFormed());
    assert.doesNotMatch(rows[0][0].label, /[\n\u202e]/);
    catalog.request = async () => Response.json({items:[],next:'https://other.example/'});
    const empty = await spotifyLibrary(catalog, user, origin);
    assert.match(empty.content, /No hay listas/);
    assert.equal(buttons(empty)[0].length, 1);
});

test('Spotify library errors keep a link to renew permissions and do not expose upstream details', async () => {
    for (const [status, expected] of [[401,/autorización/], [403,/permisos/], [500,/No pude/]]) {
        const catalog = fixture(async () => new Response('private details', {status}));
        const page = await spotifyLibrary(catalog, user, origin);
        assert.match(page.content, expected);
        assert.equal(buttons(page)[0][0].url, origin + '/musica/spotify');
        assert.doesNotMatch(JSON.stringify(page), /private details/);
        assert.equal(Boolean(catalog.tokens.get(user)), status !== 401);
    }
    let calls = 0;
    const catalog = fixture(async () => {
        calls++;
        return new Response('', {status:429, headers:{'Retry-After':'120'}});
    });
    const now = Date.now();
    for (let i=0; i<2; i++) assert.match((await spotifyLibrary(catalog, user, origin)).content, /límite temporal/);
    assert.equal(calls, 1);
    assert.ok(catalog.playlistsRetryAt >= now + 120000);
});

test('a stale Spotify response is discarded after unlinking or changing accounts', async () => {
    const catalog = fixture(async () => {
        catalog.tokens.delete(user);
        return Response.json({items:[playlist(1)]});
    });
    const page = await spotifyLibrary(catalog, user, origin);
    assert.match(page.content, /sesión cambió/);
    assert.doesNotMatch(JSON.stringify(page), /Lista 1/);
});
