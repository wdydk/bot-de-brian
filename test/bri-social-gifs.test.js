'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {transform,eligible,replaceMessage}=require('../src/bri-mode');
const {attachment}=require('../src/social-gifs');
test('Bri uses intentional spelling without uwu',()=>{
 assert.equal(transform('hola que estas haciendo gracias'),'ola ke tas haciendo grasias');
 assert.equal(transform('Roblox Discord'),'Roblox Discord');
 assert.equal(transform('hola que quiero').includes('uwu'),false);
});
test('failed send including 429 never deletes the original',async()=>{
 let deletes=0;
 const m={content:'hola',author:{username:'test'},channel:{send:async()=>{throw Object.assign(new Error('rate limited'),{status:429});}},delete:async()=>deletes++};
 assert.equal(await replaceMessage(m),false);
 assert.equal(deletes,0);
 m.channel.send=async()=>null;
 assert.equal(await replaceMessage(m),false);
 assert.equal(deletes,0);
});
test('Bri only deletes after Discord confirms the copy',async()=>{
 const events=[];
 const m={content:'hola',author:{username:'test'},channel:{send:async payload=>{events.push('send');assert.deepEqual(payload.allowedMentions,{parse:[]});return {id:'copy'};}},delete:async()=>events.push('delete')};
 assert.equal(await replaceMessage(m),true);
 assert.deepEqual(events,['send','delete']);
});
test('Bri skips links, mentions, command messages and attachments',()=>{
 const base={guild:{},author:{},channel:{isThread:()=>false},content:'hola'};
 assert.equal(eligible(base),true);
 for(const content of ['hola https://example.com','hola <@123>','>help','hola @everyone'])assert.equal(eligible({...base,content}),false);
 assert.equal(eligible({...base,attachments:{size:1}}),false);
});
test('social GIFs are locally bundled and have valid headers and trailer',()=>{
 for(const verb of ['kiss','slap','kill']){
  const gif=attachment(verb);
  assert.equal(gif.name,'timmy-'+verb+'.gif');
  assert.match(gif.attachment.subarray(0,6).toString(),/^GIF8[79]a$/);
  assert.equal(gif.attachment.at(-1),0x3b);
  assert.ok(gif.attachment.includes(Buffer.from('NETSCAPE2.0')));
 }
 assert.equal(attachment('hug'),null);
});
