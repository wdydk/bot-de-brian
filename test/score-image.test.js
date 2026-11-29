'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {avatarData,renderPNG,scoreImage}=require('../src/score-image');
test('only Discord CDN avatars are downloaded and size is bounded',async()=>{
    let called=0;
    const fetcher=async()=>{called++;return new Response(Buffer.from('avatar'));};
    assert.equal(await avatarData('https://example.org/avatar.png',fetcher),null);
    assert.equal(await avatarData('https://cdn.discordapp.com.evil.org/avatar.png',fetcher),null);
    assert.equal(called,0);
    assert.equal(await avatarData('https://cdn.discordapp.com/avatars/42/test.png',fetcher),Buffer.from('avatar').toString('base64'));
    assert.equal(await avatarData('https://cdn.discordapp.com/avatar.png',async()=>new Response(Buffer.alloc(1024*1024+1))),null);
});
test('renderer creates a single compact PNG even when avatars fail',async()=>{
    const data={score:'10-0',id:'test',at:Date.now(),referee:'Referee',note:'Buen combate',players:[
        {name:'Player A',rank:'Phase 1 Low Weak',record:'2V / 0D',top:'Top #1',won:true,avatar:null},
        {name:'Player B',rank:'Sin evaluar',record:'0V / 2D',top:'Sin puesto',won:false,avatar:null}
    ]};
    const png=await renderPNG(data);
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    assert.equal(png.readUInt32BE(16),1000);
    assert.equal(png.readUInt32BE(20),490);
});
