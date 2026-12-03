'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matchesLove, createLoveVideo } = require('../src/love-video');
test('love phrases are case-insensitive and respect word boundaries', () => {
    for (const text of ['I love','i love','ilove','ilv','ILV','I LOVE you','wow, ilove!','i   love']) assert.equal(matchesLove(text), true, text);
    for (const text of ['olive','ilover','xilv','ilv2','i lovely','https://example.com/ilv','\x60ilv\x60','']) assert.equal(matchesLove(text), false, text);
});
test('replies with MP4, throttles a channel and ignores bots or missing files', async () => {
    const sent = [];
    const msg = { guild: { id:'g' }, channel: { id:'c' }, author: { bot:false }, content:'ilv', reply: async payload => sent.push(payload) };
    const respond = createLoveVideo({file:'/tmp/i-love.mp4',stat:async()=>({isFile:()=>true,size:100})});
    assert.equal(await respond(msg), true);
    assert.equal(sent[0].files[0].name, 'i-love.mp4');
    assert.equal(sent[0].allowedMentions.repliedUser, false);
    assert.equal(await respond(msg), false);
    assert.equal(await respond({...msg,channel:{id:'other'},author:{bot:true}}), false);
    assert.equal(await respond({...msg,channel:{id:'other'}}), true);
    const missing=createLoveVideo({stat:async()=>{throw Error('missing');}});
    assert.equal(await missing(msg), false);
    assert.equal(sent.length,2);
});
