'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {PermissionsBitField, MessageFlags, ChannelType} = require('discord.js');
const {Store} = require('../src/core');
const {buildBot} = require('../index');
const {routeLocal} = require('../src/ai-music-actions');
const {parseSpotifyLink} = require('../src/music-selection');

const user = '123456789012345678';
const id = '5DdWTn9Snp801vg4bm0EXP';
const url = 'https://open.spotify.com/playlist/'+id;
function fixture(t) {
    t.mock.property(process,'env',{...process.env, WEB_ENABLED:'true',WEB_BASE_URL:'https://timmy.example'});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'timmy-spotify-'));
    const app = buildBot({store:new Store(dir)});
    t.after(async()=>{ await app.shutdown(); fs.rmSync(dir,{recursive:true,force:true}); });
    const replies = [], dm = [], calls = [];
    const ctx = {guild:{id:'222222222222222222',ownerId:user},member:{id:user,permissions:new PermissionsBitField()},
        user:{id:user,send:async payload=>dm.push(payload)},channel:{id:'c'},reply:async payload=>replies.push(payload)};
    app.music.catalog.ready = app.music.catalog.linked = ()=>true;
    app.music.catalog.playlists = async (uid,offset)=>{
        calls.push([uid,offset]);
        return {items:[{id,name:'Privada'}],page:offset/4+1,next:offset+4,previous:null};
    };
    const click = async (customId,opts={})=>{
        const result = [];
        const interaction = {isButton:()=>true,customId,user:{id:user},channel:{type:ChannelType.DM},
            deferUpdate:async()=>{},reply:async p=>result.push(p),editReply:async p=>result.push(p),...opts};
        for (const listener of app.client.listeners('interactionCreate')) await listener.call(app.client,interaction);
        return result[0];
    };
    return {app,ctx,replies,dm,calls,click};
}
test('Spotify lists stay in private responses and pagination verifies the owner and channel', async t=>{
    const {app,ctx,replies,dm,calls,click} = fixture(t);
    await app.execute(ctx,'spotify',[]);
    assert.deepEqual(replies,['Te envié la información por DM.']);
    assert.match(JSON.stringify(dm),/Privada/);
    const button = dm[0].components.at(-1).toJSON().components[0].custom_id;
    const stolen = await click(button,{user:{id:'333333333333333333'}});
    assert.equal(stolen.flags,MessageFlags.Ephemeral);
    assert.doesNotMatch(JSON.stringify(stolen),/Privada/);
    const wrong = await click(button,{channel:{type:ChannelType.GuildText}});
    assert.equal(wrong.flags,MessageFlags.Ephemeral);
    assert.deepEqual(calls,[[user,0]]);
    assert.match((await click(button)).content,/Página 2/);
    const ephemeral = {channel:{type:ChannelType.GuildText},message:{flags:{has:f=>f===MessageFlags.Ephemeral}}};
    assert.match((await click(button,ephemeral)).content,/Página 2/);
    assert.deepEqual(calls,[[user,0],[user,4],[user,4]]);
    await assert.rejects(app.commands.get('spotify').handler({...ctx,isSlash:true,source:{ephemeral:false}}),/privado/);
});
test('a voice playlist reports partial results and offers optional playback without using a listener account',async t=>{
    const {app,ctx,replies,calls} = fixture(t);
    app.music.play = async()=>({playlist:true,reference:parseSpotifyLink(url),title:'Mis listas @everyone',count:3,
        skipped:2,truncated:4,requestStatus:'queued'});
    await app.execute(ctx,'play',[url]);
    assert.match(replies[0].content,/En cola.*\n3 canciones.*2.*4/);
    assert.deepEqual(replies[0].allowedMentions,{parse:[]});
    const buttons = replies[0].components[0].toJSON().components;
    assert.equal(buttons[0].url,url);
    assert.equal(buttons[1].custom_id,'tm:spotify:playlist:'+id);
    assert.deepEqual(calls,[]);
});
test('queue pages keep original positions, with all 250 slots reachable',async t=>{
    const {app,ctx,replies} = fixture(t);
    app.music.sessions.set(ctx.guild.id,{queue:Array.from({length:250},(_,i)=>({title:'Tema '+(i+1)}))});
    try {
        await app.execute(ctx,'queue',['17']);
        const embed = replies[0].embeds[0].toJSON();
        assert.match(embed.description,/241\. Tema 241/);
        assert.match(embed.description,/250\. Tema 250/);
        assert.match(embed.footer.text,/17 de 17/);
    } finally { app.music.sessions.clear(); }
});
test('a direct playlist request in Spanish preserves the Spotify URL',()=>{
    for (const q of ['pon esta playlist ', 'reproduce la lista de Spotify ', 'ponme el álbum ']) {
        const link = q.includes('álbum') ? url.replace('/playlist/','/album/') : url;
        assert.deepEqual(routeLocal(q+link),{command:'play',args:[link]});
    }
    assert.equal(routeLocal('no pongas esta lista '+url),null);
});
