'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ChannelType,WebhookType}=require('discord.js');
const {BriMode,transform,eligible,replaceMessage,payloads,resolveWebhook}=require('../src/bri-mode');
const {attachment}=require('../src/social-gifs');
const msg=(content='hola')=>({content,guild:{id:'g'},channel:{id:'c',type:ChannelType.GuildText,isThread:()=>false},author:{id:'u',username:'test',displayAvatarURL:()=> 'https://cdn.discordapp.com/avatar.png'},member:{displayName:'Apodo'},delete:async()=>{}});
test('Bri transforms common Spanish phrases and preserves Discord tokens',()=>{
 assert.equal(transform('hola que estas haciendo gracias'),'ola ke tas asiendo grasias');
 assert.equal(transform('di algo'),'di argo');
 assert.equal(transform('Lo haré yo'),'lo are yo');
 assert.equal(transform('mmm'),'mmm');
 assert.equal(transform('<@123> lo que sea <:hola:456> https://example.com/Hola'),' <@123> lo ke sea <:hola:456> https://example.com/Hola'.trim());
 assert.equal(transform('hola que quiero').includes('uwu'),false);
});
test('failed send including 429 never deletes the original',async()=>{
 let deletes=0;const m=msg();m.delete=async()=>deletes++;
 assert.equal(await replaceMessage(m,{send:async()=>{throw Object.assign(new Error('rate limited'),{status:429});}}),false);
 assert.equal(await replaceMessage(m,{send:async()=>null}),false);
 assert.equal(deletes,0);
});
test('Bri reposts unchanged short messages with the sender avatar and nickname',async()=>{
 for(const value of ['mmm','.','hola']){
  const events=[],m=msg(value);m.delete=async()=>events.push('delete');
  const hook={send:async p=>{events.push('send');assert.equal(p.content,transform(value));assert.equal(p.username,'Apodo');assert.equal(p.avatarURL,'https://cdn.discordapp.com/avatar.png');assert.deepEqual(p.allowedMentions,{parse:[],repliedUser:false});return {id:'copy'};}};
  assert.equal(await replaceMessage(m,hook),true);assert.deepEqual(events,['send','delete']);
 }
});
test('long messages retain every character and original survives partial failure',async()=>{
 const m=msg('x'.repeat(4000));let deleted=0;const posted=[];m.delete=async()=>deleted++;
 assert.equal(payloads(m).map(x=>x.content).join(''),m.content);
 assert.equal(await replaceMessage(m,{send:async p=>{if(posted.length)throw Error('fail');posted.push(p.content);return {id:'copy'};},deleteMessage:async id=>{assert.equal(id,'copy');posted.push('rollback');}}),false);
 assert.equal(deleted,0);assert.equal(posted.at(-1),'rollback');
});
test('if deleting the source fails the webhook copy is rolled back',async()=>{
 const m=msg();m.delete=async()=>{throw Error('missing permissions');};
 let rolled=false;assert.equal(await replaceMessage(m,{send:async()=>({id:'copy'}),deleteMessage:async id=>{rolled=id==='copy';}}),false);assert.equal(rolled,true);
});
test('Bri handles ordinary text, mentions and punctuation but not commands or media',()=>{
 for(const content of ['hola','mmm','.','hola https://example.com','hola <@123>','hola @everyone'])assert.equal(eligible(msg(content)),true);
 for(const content of ['>help',',help','/help',''])assert.equal(eligible(msg(content)),false);
 assert.equal(eligible({...msg(),attachments:{size:1}}),false);
 assert.equal(eligible({...msg(),webhookId:'hook'}),false);
 assert.equal(eligible({...msg(),author:{bot:true}}),false);
});
test('webhook reuse requires matching bot owner, type and channel',async()=>{
 const own={id:'good',owner:{id:'bot'},type:WebhookType.Incoming,channelId:'c',name:'Timmy Bri',token:'mock'};
 const foreign={...own,id:'bad',owner:{id:'other'}};
 const channel={id:'c',fetchWebhooks:async()=>[foreign,own],createWebhook:async()=>{throw Error('unexpected');}};
 assert.equal(await resolveWebhook(channel,{id:'bot'}),own);
});
test('rapid consecutive messages are queued rather than silently skipped',async()=>{
 const sent=[],cfg={briUsers:{'c:u':true}},mode=new BriMode({guild:()=>cfg});
 const hook={send:async p=>{sent.push(p.content);return {id:String(sent.length)};}};
 mode.hooks.set('c',hook);
 const messages=['mmm','hola','di algo'].map(value=>{const m=msg(value);m.guild.members={fetchMe:async()=>({id:'bot'})};m.channel.permissionsFor=()=>({has:()=>true});return m;});
 assert.deepEqual(await Promise.all(messages.map(m=>mode.handle(m))),[true,true,true]);
 assert.deepEqual(sent,['mmm','ola','di argo']);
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
