'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LavaApi, LavaVoice } = require('../src/lavalink-voice');
const { Music } = require('../src/music');

const spotifyId = '2nZ33CKRbgpJQJJQKHuGXb';
const link = 'https://open.spotify.com/track/' + spotifyId;
const title = 'Plastic Beach (feat. Mick Jones and Paul Simonon)';
const info = { identifier: spotifyId, uri: link, sourceName: 'spotify', title, author: 'Gorillaz',
    length: 227000, isStream: false, isrc: 'GBAAA1000001' };
const recording = { encoded: 'encoded-recording', info, pluginInfo: { isPreview: false } };
const ctx = {guild: {id: 'guild'}, user: {id: 'user'}};

function withCatalog(load) {
    const music = new Music({}, {});
    music.lavaCatalog = true;
    music.legacyLocal = false;
    music.onlineLookups.gap = 0;
    music.online.lookup = () => assert.fail('Unexpected Audius lookup');
    music.access = async () => {};
    music.lavaApi = () => new LavaApi({
        env: {LAVALINK_HOST:'lavalink.internal', LAVALINK_PASSWORD:'test-only'},
        request: async (url, options) => {
            assert.equal(url.pathname, '/v4/loadtracks');
            assert.equal(url.hostname, 'lavalink.internal');
            assert.equal(options.redirect, 'error');
            return Response.json(load(url.searchParams.get('identifier')));
        }
    });
    return music;
}

test('play resolves the shared link and the name into the same Lavalink queue', async t => {
    const requests = [];
    const music = withCatalog(identifier => {
        requests.push(identifier);
        return identifier === link ? {loadType:'track', data:recording} : {loadType:'search', data:[recording]};
    });
    const session = {guildId:'guild', backend:'lavalink', volume:0.65, queue:[],
        player:{state:{status:'idle'}, stop(){}}, text:{send:async () => ({id:'panel'})},
        connection:{play:async track => assert.equal(track.lavaEncoded, recording.encoded)}};
    music._connectLava = async () => session;
    music._connect = () => assert.fail('Catalog playback needs the Lavalink player');
    t.after(() => clearTimeout(session.idleTimer));
    const shared = '<https://open.spotify.com/intl-es/track/' + spotifyId + '?si=share&utm_source=copy-link>';
    assert.equal((await music.play(ctx, shared)).requestStatus, 'started');
    assert.equal((await music.play(ctx, 'Plastic Beach Gorillaz')).requestStatus, 'queued');
    assert.equal(session.current.track.url, link);
    assert.equal(session.queue[0].url, link);
    assert.deepEqual(requests, [link, 'spsearch:Plastic Beach Gorillaz']);
});

test('duplicate releases match by recording, distinct versions get a choice', async () => {
    const secondId = '0123456789ABCDEFGHIJKL';
    const secondUrl = 'https://open.spotify.com/track/' + secondId;
    const other = { ...recording, info:{...info, identifier:secondId, uri:secondUrl} };
    const music = withCatalog(() => ({loadType:'search', data:[recording, other]}));
    assert.equal((await music.resolveVoice('Plastic Beach')).track.title, title);
    other.info.isrc = 'GBBBB1000001';
    await assert.rejects(music.resolveVoice('Gorillaz - Plastic Beach'), e =>
        e.message.includes(link) && e.message.includes(secondUrl));
    other.info.title = 'Plastic Beach (Live)';
    assert.equal((await music.resolveVoice('Plastic Beach (Live) Gorillaz')).track.url, secondUrl);
    await assert.rejects(music.resolveVoice('unrelated text'), /Elige la versión/);
});

test('bad links, previews, wrong IDs and lookup failures leave the player untouched', async () => {
    let result;
    const lookups = [];
    const music = withCatalog(identifier => { lookups.push(identifier); return result; });
    music._connectLava = music._connect = () => assert.fail('No track should enter voice');
    for (const input of ['https://unlisted.example/song', 'spsearch:injected', link.replace('/track/','/artist/'), link.replace('/track/','/episode/')]) {
        await assert.rejects(music.play(ctx,input));
    }
    assert.deepEqual(lookups, []);
    for (const data of [
        {...recording, pluginInfo:{isPreview:true}}, {...recording, info:{...info, length:0}},
        {...recording, info:{...info, sourceName:'http'}}, {...recording, info:{...info, identifier:'wrong'}},
        {...recording, info:{...info, identifier:'0123456789ABCDEFGHIJKL', uri:'https://open.spotify.com/track/0123456789ABCDEFGHIJKL'}}
    ]) {
        result = {loadType:'track', data};
        await assert.rejects(music.play(ctx,link), /canción completa/);
    }
    result = {loadType:'empty', data:{}};
    await assert.rejects(music.play(ctx,link), /canción completa/);
    result = {loadType:'error', data:{message:'private upstream details'}};
    await assert.rejects(music.play(ctx,link), /no pudo consultar el catálogo/);
});

test('direct Audius links and active or pinned sessions retain their own player', async () => {
    const music = withCatalog(() => assert.fail('Unexpected catalog query'));
    const audius = 'https://audius.co/Artist/track';
    music.online.lookup = async input => ({url:input.audius.url});
    assert.equal((await music.resolveVoice(audius)).track.url, audius);
    const cfg = {};
    music.store.guild = () => cfg;
    music.access = async () => ({id:'voice'});
    const existing = {voiceId:'voice', queue:[{title:'queued song'}], current:null};
    music.sessions.set(ctx.guild.id, existing);
    await assert.rejects(music._connectLava(ctx), />stop/);
    assert.equal(music.sessions.get(ctx.guild.id), existing);
    existing.backend = 'lavalink';
    await assert.rejects(music._connect(ctx), />stop/);
    assert.equal(await music.join(ctx), existing);
    cfg.officialRuntime = {voice:{channel:'voice'}};
    delete existing.backend;
    existing.queue = [];
    assert.equal(await music.join(ctx), existing);
    await assert.rejects(music._connectLava(ctx), /radio oficial/);
});

test('a catalog start event requires playback progress on this recording or a natural end', async () => {
    async function play(mode) {
        let checks = 0;
        const token = 'this-request';
        const voice = new LavaVoice({guild:ctx.guild, api:{async call(path, method) {
            assert.equal(path,'/v4/sessions/test/players/guild');
            const event = type => voice.message({op:'event', guildId:'guild', type, track:{userData:{timmyToken:token}}});
            if (method === 'PATCH') { event('TrackStartEvent'); return {}; }
            checks++;
            if (checks === 1) {
                if (mode === 'error') event('TrackExceptionEvent');
                if (mode === 'end') voice.message({op:'event', guildId:'guild', type:'TrackEndEvent',
                    reason:'finished', track:{userData:{timmyToken:token}}});
                return {track:{userData:{timmyToken:'previous-request'}}, state:{connected:true, position:300}};
            }
            return {track:{userData:{timmyToken:token}}, state:{connected:true, position:checks === 2 ? 0 : 600}};
        }}});
        voice.sessionId = 'test';
        if (mode === 'error') await assert.rejects(voice.play({lavaCatalog:true,lavaEncoded:'test'},token,.65), /rechazó el audio/);
        else await voice.play({lavaCatalog:true,lavaEncoded:'test'},token,.65);
        return checks;
    }
    const [normal, error, ended] = await Promise.all([play('normal'),play('error'),play('end')]);
    assert.deepEqual([normal,error,ended], [3,1,1]);
});


test('multi checks node capabilities, distinguishes a cover and preserves cover artwork', async () => {
    const music = new Music({}, {});
    music.multiCatalog=true; music.catalogSources=['spotify','soundcloud']; music.legacyLocal=false; music.onlineLookups.gap=0;
    const original={...recording,info:{...info,title:'Feel Good Inc.',artworkUrl:'https://example.com/gorillaz.jpg'}};
    const cover={audiusId:'cover',title:'Feel Good Inc.',artist:'angelbaby',url:'https://audius.co/angelbaby/cover'};
    music.online.search=async raw=>raw.includes('Gorillaz')?[]:[cover];
    const requested=[];
    music.lavaApi=()=>({async call(path){
        requested.push(path);
        if(path==='/v4/info')return {sourceManagers:['spotify']};
        assert.match(decodeURIComponent(path),/spsearch:/);
        return {loadType:'search',data:[original]};
    }});
    await assert.rejects(music.resolveVoice('Feel Good Inc.'),e=>e.message.includes('Gorillaz')&&e.message.includes('angelbaby'));
    const result=await music.resolveVoice('Feel Good Inc. Gorillaz');
    assert.equal(result.track.artist,'Gorillaz');
    assert.equal(result.track.thumbnail,'https://example.com/gorillaz.jpg');
    assert.ok(!requested.some(p=>p.includes('scsearch')));
});
test('multi keeps Audius working during a Lavalink outage and rejects unapproved links', async () => {
    const music=new Music({},{});music.multiCatalog=true;music.catalogSources=['spotify'];music.legacyLocal=false;music.onlineLookups.gap=0;
    const track={title:'Song',artist:'Artist',audiusId:'x',url:'https://audius.co/artist/song'};
    music.online.search=async()=>[track];music.lavaApi=()=>{throw Error('offline');};
    assert.equal((await music.resolveVoice('Song Artist')).track,track);
    await assert.rejects(music.resolveVoice('https://soundcloud.com/artist/song'),/enlace/);
});
test('SoundCloud only searches when enabled and returns a complete exact track',async()=>{
    const {searchCatalog,loadSoundcloud}=require('../src/lavalink-catalog');
    const url='https://soundcloud.com/artist/song';
    const data={encoded:'encoded',info:{sourceName:'soundcloud',identifier:'123',uri:url,title:'Song',author:'Artist',isStream:false,length:100000,artworkUrl:'https://example.com/cover.png'},pluginInfo:{}};
    const api={async call(path){if(path==='/v4/info')return {sourceManagers:['soundcloud']};return path.includes('scsearch')?{loadType:'search',data:[data]}:{loadType:'track',data};}};
    assert.equal((await searchCatalog(api,'Song Artist',['soundcloud']))[0].catalogSource,'soundcloud');
    assert.equal((await loadSoundcloud(api,url)).thumbnail,'https://example.com/cover.png');
    data.pluginInfo.isPreview=true;
    assert.equal(await loadSoundcloud(api,url),null);
});


test('Lavahost uses native search, exact Spotify URLs and fixed TLS host',async()=>{
 const {loadLavahostTrack}=require('../src/lavalink-catalog');
 const key='lh_'+'a'.repeat(48);
 const requests=[];
 const api=new LavaApi({env:{MUSIC_CATALOG:'lavahost',LAVAHOST_KEY:key,LAVALINK_HOST:'wrong.example',LAVALINK_PASSWORD:'old'},request:async(url,opts)=>{
    assert.equal(url.origin,'https://gateway.lavahost.net');
    assert.equal(opts.headers.Authorization,key);
    const id=url.searchParams.get('identifier');requests.push(id);
    const row={...recording,info:{...info,sourceName:'managed',artworkUrl:'https://example.com/cover.jpg'}};
    return Response.json(id===link?{loadType:'track',data:row}:{loadType:'search',data:[row]});
 }});
 const t=await loadLavahostTrack(api,{raw:'Plastic Beach Gorillaz'});
 assert.equal(t.catalogSource,'lavahost');assert.equal(t.thumbnail,'https://example.com/cover.jpg');
 assert.equal((await loadLavahostTrack(api,{ref:{url:link}})).url,link);
 assert.deepEqual(requests,['search:Plastic Beach Gorillaz',link]);
 assert.throws(()=>new LavaApi({env:{MUSIC_CATALOG:'lavahost'}}),/LAVAHOST_KEY/);
});
test('Lavahost rejects previews, mismatched links and streams',async()=>{
 const {loadLavahostTrack}=require('../src/lavalink-catalog');
 const load=row=>loadLavahostTrack({call:async()=>({loadType:'track',data:row})},{ref:{url:link}});
 assert.equal(await load({...recording,pluginInfo:{isPreview:true}}),null);
 assert.equal(await load({...recording,info:{...info,uri:'https://open.spotify.com/track/0123456789ABCDEFGHIJKL'}}),null);
 assert.equal(await load({...recording,info:{...info,isStream:true}}),null);
});
test('managed mode uses native catalog, falls back to Audius only when empty',async()=>{
 const music=withCatalog(id=>id===link?{loadType:'track',data:recording}:{loadType:'empty'});
 music.lavahostCatalog=true;
 music.online.lookup=async()=>({title:'Authorized alternative',audiusId:'test'});
 assert.equal((await music.resolveVoice(link)).track.catalogSource,'lavahost');
 assert.equal((await music.resolveVoice('Another Song')).track.audiusId,'test');
});


test('managed search matches an individual collaborator and excludes unrelated tracks and live variants', async()=>{
 const {loadLavahostTrack}=require('../src/lavalink-catalog');
 const original='https://open.spotify.com/track/0d28khcov6AiegSCpG5TuT';
 const live='https://open.spotify.com/track/1INbsOHMo2bZfqlvpK7S6i';
 const make=(uri,title,author,isrc)=>({encoded:'test',info:{uri,title,author,isrc,length:222000,isStream:false},pluginInfo:{isPreview:false}});
 const rows=[make(original,'Feel Good Inc.','Gorillaz, De La Soul','GBAYE0500172'),
  make(live,'Feel Good Inc. - Live in Harlem','Gorillaz','GBAYE0500173'),
  make(link,'DARE','Gorillaz, Shaun Ryder','GBAYE0500174')];
 const api={call:async()=>({loadType:'search',data:rows})};
 for(const raw of ['Feel Good Inc. Gorillaz','feel good inc gorillaz','Feel Good Inc. De La Soul','Gorillaz - Feel Good Inc.']){
   const selected=await loadLavahostTrack(api,{raw});
   assert.equal(selected.url,original);assert.equal(selected.artist,'Gorillaz, De La Soul');
 }
 assert.equal((await loadLavahostTrack(api,{raw:'Feel Good Inc. - Live in Harlem Gorillaz'})).url,live);
 assert.equal(await loadLavahostTrack(api,{raw:'Feel Good Inc. Unknown'}),null);
});
test('managed Spotify URL accepts ranked results only with exact canonical identity',async()=>{
 const {loadLavahostTrack}=require('../src/lavalink-catalog');
 const other={...recording,info:{...info,uri:'https://open.spotify.com/track/0123456789ABCDEFGHIJKL'}};
 const api={call:async()=>({loadType:'search',data:[other,recording]})};
 assert.equal((await loadLavahostTrack(api,{ref:{url:link}})).url,link);
 api.call=async()=>({loadType:'search',data:[other]});
 assert.equal(await loadLavahostTrack(api,{ref:{url:link}}),null);
 api.call=async()=>({loadType:'error',data:{message:'secret upstream details'}});
 await assert.rejects(loadLavahostTrack(api,{ref:{url:link}}),e=>e.message.includes('rechazó')&&!e.message.includes('secret'));
});


test('managed REST diagnostics preserve HTTP status without exposing upstream bodies or credentials',async()=>{
 const key='lh_'+'a'.repeat(48);
 for(const status of [400,401,403,404,429,503]){
  const api=new LavaApi({env:{MUSIC_CATALOG:'lavahost',LAVAHOST_KEY:key},request:async()=>new Response('secret upstream body',{status})});
  await assert.rejects(api.call('/v4/loadtracks?identifier=example'),e=>e.message.includes('HTTP '+status)&&!e.message.includes('secret')&&!e.message.includes(key));
 }
 const api=new LavaApi({env:{MUSIC_CATALOG:'lavahost',LAVAHOST_KEY:key},request:async()=>{throw new DOMException('secret','TimeoutError')}});
 await assert.rejects(api.call('/v4/info'),e=>e.message.includes('Tiempo de espera agotado')&&!e.message.includes('secret'));
});
