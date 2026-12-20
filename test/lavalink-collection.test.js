'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { UserError } = require('../src/core');
const { parseSpotifyLink } = require('../src/music-selection');
const { loadSpotifyCollection, loadLavahostTrack, loadCatalogTrack } = require('../src/lavalink-catalog');

const base = 'https://open.spotify.com/';
const playlist = base + 'playlist/' + 'p'.repeat(22);
const album = base + 'album/' + 'a'.repeat(22);
const api = result => ({call: async () => result});
const collection = (tracks, pluginInfo = {}) => ({
    loadType: 'playlist', data: {info: {name: '  Mi música  '}, pluginInfo, tracks}
});
function song(char) {
    const identifier = char.repeat(22);
    return {encoded: 'encoded-' + char, pluginInfo: {isPreview: false}, info: {
        sourceName: 'spotify', identifier, uri: base + 'track/' + identifier,
        title: 'Tema ' + char, author: 'Grupo', length: 192000, isStream: false, isrc: 'US-AAA-12-34567'
    }};
}
const first = song('1'), second = song('2');

test('a parsed playlist sends one canonical request and preserves order and repeated songs', async () => {
    const requests = [];
    const ref = parseSpotifyLink('<' + playlist.replace('/playlist/', '/intl-es/playlist/') + '?si=private>');
    const list = await loadSpotifyCollection({async call(path) {
        requests.push(path);
        return collection([first, second, first], {url: playlist + '?si=other'});
    }}, ref);
    assert.deepEqual(requests, ['/v4/loadtracks?identifier=' + encodeURIComponent(playlist)]);
    const single = row => loadCatalogTrack(api({loadType: 'track', data: row}), {ref: parseSpotifyLink(row.info.uri)});
    assert.deepEqual(list, {
        title: 'Mi música', tracks: [await single(first), await single(second), await single(first)],
        skipped: 0, truncated: 0
    });
});

test('an album on the managed gateway applies the same validation as a single recording', async () => {
    const managed = {encoded: first.encoded, info: {...first.info, sourceName: 'managed', identifier: 'internal'}};
    const input = collection([managed, second], {url: album});
    delete input.data.info.name;
    const result = await loadSpotifyCollection(api(input), album, {lavahost: true});
    const single = await loadLavahostTrack(api({loadType: 'track', data: managed}), {ref: parseSpotifyLink(first.info.uri)});
    assert.equal(result.title, 'Álbum de Spotify');
    assert.deepEqual(result.tracks[0], single);
    assert.equal(result.tracks[0].catalogSource, 'lavahost');
    const strict = await loadSpotifyCollection(api(input), album);
    assert.equal(strict.skipped, 1);
    assert.deepEqual(strict.tracks.map(t => t.url), [second.info.uri]);
});

test('invalid input is rejected before contacting the provider', async () => {
    const offline = {call: () => assert.fail('No request expected')};
    for (const value of [null, 'spsearch:test', first.info.uri, album + '?token=private', 'https://example.com',
        {...parseSpotifyLink(album), id: 'x'.repeat(22)}, {...parseSpotifyLink(playlist), url: album}]) {
        await assert.rejects(loadSpotifyCollection(offline, value), UserError);
    }
    for (const limit of [0, -1, NaN, 1.5]) {
        await assert.rejects(loadSpotifyCollection(offline, playlist, {limit}), UserError);
    }
});

test('rejects wrong collection identities, ranked results and malformed or failed lookups', async () => {
    const wrongInfo = collection([first], {url: playlist});
    wrongInfo.data.info.uri = album;
    for (const result of [wrongInfo, collection([first], {url: album}), collection([first], {url: 'https://example.com'}),
        {loadType: 'track', data: first}, {loadType: 'search', data: [first]}, {loadType: 'playlist', data: {tracks: {}}},
        {loadType: 'error', data: {message: 'sensitive details'}}]) {
        await assert.rejects(loadSpotifyCollection(api(result), playlist),
            error => error instanceof UserError && !error.message.includes('sensitive'));
    }
    for (const result of [{loadType: 'empty'}, collection([]), collection([null, {}, {...first, pluginInfo: {}}])]) {
        assert.equal(await loadSpotifyCollection(api(result), playlist), null);
    }
});

test('invalid rows do not consume capacity, including previews, streams and non-track URLs', async () => {
    const bad = [null, {...first, pluginInfo: {isPreview: true}}, {...first, encoded: ''},
        ...[{title: ' '}, {uri: album}, {uri: 'https://example.com'}, {isStream: true}, {length: 1800001}, {length: 0}]
            .map(info => ({...first, info: {...first.info, ...info}}))];
    for (const lavahost of [false, true]) {
        const result = await loadSpotifyCollection(api(collection([...bad, second, first, second], {totalTracks: bad.length + 5})),
            playlist, {lavahost, limit: 2});
        assert.deepEqual(result.tracks.map(t => t.url), [second.info.uri, first.info.uri]);
        assert.equal(result.skipped, bad.length);
        assert.equal(result.truncated, 3);
    }
});

test('an oversized playlist never exceeds the queue capacity', async () => {
    const result = await loadSpotifyCollection(api(collection(Array(254).fill(first))), playlist, {limit: 999});
    assert.equal(result.tracks.length, 250);
    assert.equal(result.truncated, 4);
    assert.equal(result.skipped, 0);
});
