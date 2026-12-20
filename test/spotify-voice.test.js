'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Music } = require('../src/music');
const { MusicSelectionError, parseSpotifyLink } = require('../src/music-selection');

const ctx = {guild:{id:'guild'}, user:{id:'user'}};
const id = 'A'.repeat(22);
const playlist = 'https://open.spotify.com/playlist/' + id;
const album = 'https://open.spotify.com/album/' + id;
function recording(n) {
    const identifier = String(n).padStart(22,'0');
    return {encoded:'enc'+n,pluginInfo:{isPreview:false},info:{
        identifier,uri:'https://open.spotify.com/track/'+identifier,sourceName:'spotify',
        length:120000,isStream:false,title:'Canción '+n,author:'Grupo'
    }};
}
function setup(t) {
    const music = new Music({},{}), calls = [], played = [];
    const session = {guildId:'guild', backend:'lavalink', volume:0.65, queue:[], text:{send:async()=>({})},
        player:{state:{status:'idle'},stop(){}},connection:{play:async track=>played.push(track.title),stop:async()=>{}}};
    t.after(()=>clearTimeout(session.idleTimer));
    music.access = async()=>{};
    music._connectLava = async()=>session;
    music._connect = async()=>assert.fail('no local transport');
    music.catalog.access = music.catalog.playOnDevice = music.online.lookup = async()=>assert.fail('no account or alternate lookup');
    music.onlineLookups.gap = 0;
    music.legacyLocal = music.lavaCatalog = music.multiCatalog = false;
    music.lavahostCatalog = true;
    music.lavaApi = ()=>({call:async path=>{
        calls.push(path);
        if (path==='/v4/info') return {sourceManagers:['spotify']};
        return {loadType:'playlist',data:{info:{name:'Mi lista'},tracks:[
            recording(1),{...recording(3),pluginInfo:{isPreview:true}},recording(2),recording(1)
        ]}};
    }});
    return {music,session,calls,played};
}
test('one Spotify request plays in order through voice, including duplicates, end events and skips', async t=>{
    const {music,session,calls,played} = setup(t);
    music.online.expandSpotify = async()=>parseSpotifyLink('https://open.spotify.com/intl-es/playlist/'+id+'?si=abc');
    const result = await music.play(ctx,'https://spotify.link/example');
    assert.equal(result.requestStatus,'started');
    assert.equal(result.title,'Mi lista');
    assert.equal(result.count,3);
    assert.equal(result.skipped,1);
    assert.equal(result.truncated,0);
    assert.deepEqual(calls,['/v4/loadtracks?identifier='+encodeURIComponent(playlist)]);
    assert.ok(session.queue.every(q=>q.requester==='user' && q.requestId===session.current.track.requestId));
    await music._finish(session,session.current.token,'end');
    await music._finish(session,session.current.token,'skip');
    assert.deepEqual(played,['Canción 1','Canción 2','Canción 1']);
    assert.equal(session.queue.length,0);
});
test('albums fit remaining capacity without displacing another request or changing a full queue',async t=>{
    const {music,session,calls,played} = setup(t);
    music.lavahostCatalog = false;
    music.multiCatalog = true;
    music.catalogSources = ['spotify'];
    const current = {track:{title:'Original'}};
    session.current = current;
    session.queue = Array(248).fill({requestId:'existing',title:'Otra canción'});
    const result = await music.play(ctx,'spotify:album:'+id);
    assert.deepEqual(calls,['/v4/info','/v4/loadtracks?identifier='+encodeURIComponent(album)]);
    assert.equal(result.requestStatus,'queued');
    assert.equal(result.count,2);
    assert.equal(result.skipped,1);
    assert.equal(result.truncated,1);
    assert.equal(session.current,current);
    assert.deepEqual(session.queue.slice(-3).map(t=>t.title),['Otra canción','Canción 1','Canción 2']);
    await assert.rejects(music.play(ctx,playlist),/cola está llena/);
    assert.equal(session.queue.length,250);
    assert.deepEqual(played,[]);
});
test('a missing catalog, private list or provider failure offers Spotify without touching the session',async t=>{
    const {music,calls} = setup(t);
    music.lavahostCatalog = false;
    music.multiCatalog = true;
    music.catalogSources = ['soundcloud'];
    music._connectLava = async()=>assert.fail('no voice connection');
    const fallback = error=>error instanceof MusicSelectionError && error.spotifyUrl===playlist && !error.message.includes('private detail');
    await assert.rejects(music.play(ctx,playlist),fallback);
    assert.equal(calls.length,0);
    music.catalogSources = ['spotify'];
    music.lavaApi = ()=>({call:async()=>({sourceManagers:[]})});
    await assert.rejects(music.play(ctx,playlist),fallback);
    music.multiCatalog = false;
    music.lavaCatalog = true;
    music.lavaApi = ()=>({call:async()=>({loadType:'empty'})});
    await assert.rejects(music.play(ctx,playlist),fallback);
    music.lavaApi = ()=>({call:async()=>{throw Error('private detail');}});
    await assert.rejects(music.play(ctx,playlist),fallback);
});
test('the diagnostic checks an album without using voice or Spotify Connect',async t=>{
    const {music,calls,played} = setup(t);
    assert.match(await music.catalogProbe(album),/cola: 3.*Omitidas: 1/);
    assert.deepEqual(calls,['/v4/loadtracks?identifier='+encodeURIComponent(album)]);
    assert.deepEqual(played,[]);
});
