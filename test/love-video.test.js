'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matchesLove, matchesMujer, matchesPendejo, createLoveVideo } = require('../src/love-video');
test('love phrases are case-insensitive and respect word boundaries', () => {
    for (const text of ['I love','i love','ilove','ilv','ILV','I LOVE you','Timmy ilove','<@123> i love','wow, ilove!','i   love']) assert.equal(matchesLove(text), true, text);
    for (const text of ['olive','ilover','xilv','ilv2','i lovely','https://example.com/ilv','\x60ilv\x60','']) assert.equal(matchesLove(text), false, text);
});
test('replies with MP4, throttles a channel and ignores bots or missing files', async () => {
    const sent = [];
    const msg = { guild: { id:'g' }, channel: { id:'c' }, author: { bot:false }, content:'ilv', reply: async payload => sent.push(payload) };
    const respond = createLoveVideo({file:'/tmp/i-love.mp4',stat:async()=>({isFile:()=>true,size:100})});
    assert.equal(await respond(msg), true);
    assert.equal(sent[0].files[0].name, 'i-love.mp4');
    assert.equal(sent[0].allowedMentions.repliedUser, false);
    assert.equal(await respond(msg), true);
    assert.equal(sent.length,1);
    assert.equal(await respond({...msg,channel:{id:'other'},author:{bot:true}}), false);
    assert.equal(await respond({...msg,channel:{id:'other'}}), true);
    const missing=createLoveVideo({stat:async()=>{throw Error('missing');}});
    assert.equal(await missing(msg), true);
    assert.equal(sent.length,2);
});
test('uses the uploaded MOV if the MP4 does not exist', async () => {
    const sent = [];
    const respond = createLoveVideo({stat:async file=>{if(file.endsWith('.mp4'))throw Error('missing');return {isFile:()=>true,size:6257016};}});
    const msg = {guild:{id:'g'},channel:{id:'c'},author:{bot:false},content:'Timmy ilove',reply:async payload=>sent.push(payload)};
    assert.equal(await respond(msg),true);
    assert.equal(sent[0].files[0].name,'i-love.mov');
});
test('message route does not exclude direct addresses', () => {
    const source = require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.js'),'utf8');
    const line = source.split('\n').find(line=>line.includes('await loveVideo(message)'));
    assert.ok(line);
    assert.ok(!line.includes('adminConversation.clean'));
    assert.ok(source.indexOf('await loveVideo(message)') < source.indexOf('await bri.handle(message)'));
});

test('mujer matches a whole word in any position, regardless of case', () => {
    for (const text of ['mujer','soy mujer','mujer soy yo','MUJER','hola, mujer!','¿mujer?']) assert.equal(matchesMujer(text), true, text);
    for (const text of ['mujeres','mujeriego','supermujer','mujer2','']) assert.equal(matchesMujer(text), false, text);
});
test('mujer replies with the GIF, without pinging or replying to bots', async () => {
    const sent = [];
    const respond = createLoveVideo({stat:async()=>{throw Error('should not read love video');}});
    const msg = {guild:{id:'g'},channel:{id:'c'},author:{bot:false},content:'soy mujer',reply:async payload=>sent.push(payload)};
    assert.equal(await respond(msg),true);
    assert.equal(sent[0].embeds[0].image.url,'https://cdn.discordapp.com/attachments/1397339926114336769/1549061231829328072/caption.57cd4dea.gif');
    assert.equal(sent[0].allowedMentions.repliedUser,false);
    assert.equal(await respond({...msg,content:'mujer soy yo'}),true);
    assert.equal(sent.length,2);
    assert.equal(await respond({...msg,author:{bot:true}}),false);
    assert.equal(await respond({...msg,webhookId:'w'}),false);
    assert.equal(sent.length,2);
});

test('pendejo matches anywhere, regardless of case, including plural and stretched o', () => {
    for (const text of ['pendejo', 'eres pendejo', 'PENDEJO!', '¿pendejo?', 'pendejooo', 'pendejos', 'hola, pendejo, ven']) assert.equal(matchesPendejo(text), true, text);
    for (const text of ['', 'pendejada', 'superpendejo', 'pendejote', 'pendejo2']) assert.equal(matchesPendejo(text), false, text);
});
test('pendejo replies with the local MP4 each time without pinging or bot loops', async () => {
    const sent = [];
    const msg = {guild:{id:'g'},channel:{id:'c'},author:{bot:false},content:'eres pendejo',reply:async payload=>sent.push(payload)};
    const respond = createLoveVideo({pendejoFile:'/tmp/pendejo.mp4',stat:async()=>({isFile:()=>true,size:1067639})});
    assert.equal(await respond(msg),true);
    assert.equal(await respond({...msg,content:'PENDEJO!'}),true);
    assert.equal(sent.length,2);
    assert.equal(sent[0].files[0].attachment,'/tmp/pendejo.mp4');
    assert.equal(sent[0].files[0].name,'pendejo.mp4');
    assert.equal(sent[0].allowedMentions.repliedUser,false);
    assert.equal(await respond({...msg,author:{bot:true}}),false);
    assert.equal(await respond({...msg,webhookId:'w'}),false);
    assert.equal(await respond({...msg,guild:null}),false);
    assert.equal(sent.length,2);
});
test('missing pendejo asset does not interrupt existing triggers', async () => {
    const sent = [];
    const respond = createLoveVideo({stat:async()=>{throw Error('missing');}});
    const msg = {guild:{id:'g'},channel:{id:'c'},author:{bot:false},content:'pendejo',reply:async payload=>sent.push(payload)};
    assert.equal(await respond(msg),false);
    assert.equal(await respond({...msg,content:'pendejo mujer'}),true);
    assert.equal(sent.length,1);
    assert.ok(sent[0].embeds[0].image.url);
});

test('pendejo prefers the converted MP4 and falls back to the original MOV', async () => {
    const sent = [];
    const msg = {guild:{id:'g'},channel:{id:'c'},author:{bot:false},content:'pendejo',reply:async payload=>sent.push(payload)};
    const respond = createLoveVideo({stat:async()=>({isFile:()=>true,size:1068085})});
    assert.equal(await respond(msg),true);
    assert.equal(sent[0].files[0].name,'pendejo.mp4');
    const fallback = createLoveVideo({stat:async file=>{
        if(file.endsWith('.mp4')) throw Error('missing');
        return {isFile:()=>true,size:1068085};
    }});
    assert.equal(await fallback(msg),true);
    assert.equal(sent[1].files[0].name,'pendejo.mov');
});
