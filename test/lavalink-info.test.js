'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {lavalinkInfo,formatLavalinkInfo}=require('../src/lavalink-info');
const env={LAVALINK_HOST:'lavalink.railway.internal',LAVALINK_PORT:'2333',LAVALINK_PASSWORD:'secret-test',LAVALINK_SECURE:'false'};
test('reports private v4 API info without exposing credentials',async()=>{
 const result=await lavalinkInfo({env,request:async(url,options)=>{
  assert.equal(url.href,'http://lavalink.railway.internal:2333/v4/info');
  assert.equal(options.headers.Authorization,env.LAVALINK_PASSWORD);
  assert.equal(options.redirect,'error');
  return Response.json({version:{semver:'4.2.2'},sourceManagers:['spotify','http'],plugins:[{name:'lavasrc-plugin',version:'4.8.3'}]});
 }});
 assert.equal(result.status,'ok');assert.match(formatLavalinkInfo(result),/lavasrc-plugin/);assert.doesNotMatch(formatLavalinkInfo(result),/secret-test/);
});
test('missing, invalid, unauthorized and unreachable configuration are safe',async()=>{
 assert.equal((await lavalinkInfo({env:{},request:()=>assert.fail()})).status,'missing');
 assert.equal((await lavalinkInfo({env:{...env,LAVALINK_HOST:'https://other/path'},request:()=>assert.fail()})).status,'config');
 assert.equal((await lavalinkInfo({env,request:async()=>new Response(null,{status:401})})).status,'auth');
 assert.equal((await lavalinkInfo({env,request:async()=>{throw Error('secret-test');}})).status,'network');
});

test('reports missing and advertised Spotify catalog without claiming playback',()=>{
 const {publicMusicStatus}=require('../src/lavalink-info');const env={MUSIC_CATALOG:'lavasrc'};
 assert.equal(publicMusicStatus({status:'ok',sources:['http'],plugins:[]},env).status,'catalog-missing');
 assert.equal(publicMusicStatus({status:'ok',sources:['spotify'],plugins:['lavasrc-plugin 4']},env).status,'catalog-present');
 assert.equal(publicMusicStatus({status:'network'},env).status,'unavailable');
});


test('managed diagnostic uses separate key, fixed TLS and does not claim playback',async()=>{
 const key='lh_'+'a'.repeat(48);
 const env={MUSIC_CATALOG:'lavahost',LAVAHOST_KEY:key,LAVALINK_HOST:'wrong.example'};
 const result=await lavalinkInfo({env,request:async(url,options)=>{
    assert.equal(url.href,'https://gateway.lavahost.net/v4/info');
    assert.equal(options.headers.Authorization,key);
    return Response.json({version:{semver:'4.2.2'},sourceManagers:['managed'],plugins:[]});
 }});
 assert.equal(result.status,'ok');
 assert.match(formatLavalinkInfo(result,env),/Lavahost conectado; audio sin verificar/);
 assert.ok(!formatLavalinkInfo(result,env).includes(key));
});
