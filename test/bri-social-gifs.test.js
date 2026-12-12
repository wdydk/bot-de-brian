'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ChannelType,WebhookType}=require('discord.js');
const {BriMode,transform,eligible,replaceMessage,payloads,resolveWebhook,resolveTarget}=require('../src/bri-mode');
const {attachment}=require('../src/social-gifs');
const msg=(content='hola')=>({content,guild:{id:'g'},channel:{id:'c',type:ChannelType.GuildText,isThread:()=>false},author:{id:'u',username:'test',displayAvatarURL:()=> 'https://cdn.discordapp.com/avatar.png'},member:{displayName:'Apodo'},delete:async()=>{}});
test('Bri transforms common Spanish phrases and preserves Discord tokens',()=>{
 assert.equal(transform('hola que estas haciendo gracias'),'ola ke taz aziendo grasiaz');
 assert.equal(transform('di algo'),'dii argo');
 assert.equal(transform('Lo haré yo'),'Llo are llo');
 assert.equal(transform('mmm'),'mmmm');
 assert.equal(transform('<@123> lo que sea <:hola:456> https://example.com/Hola'),' <@123> llo ke zea <:hola:456> https://example.com/Hola'.trim());
 assert.equal(transform('hola que quiero').includes('uwu'),false);
});
test('failed send including 429 never deletes the original',async()=>{
 let deletes=0;const m=msg();m.delete=async()=>deletes++;
 assert.equal(await replaceMessage(m,{send:async()=>{throw Object.assign(new Error('rate limited'),{status:429});}}),false);
 assert.equal(await replaceMessage(m,{send:async()=>null}),false);
 assert.equal(deletes,0);
});
test('Bri reposts all short messages with the sender avatar and nickname',async()=>{
 for(const value of ['mmm','.','hola']){
  const events=[],m=msg(value);m.delete=async()=>events.push('delete');
  const hook={send:async p=>{events.push('send');assert.equal(p.content,transform(value));assert.equal(p.username,'Apodo');assert.equal(p.avatarURL,'https://cdn.discordapp.com/avatar.png');assert.deepEqual(p.allowedMentions,{parse:[],repliedUser:false});return {id:'copy'};}};
  assert.equal(await replaceMessage(m,hook),true);assert.deepEqual(events,['send','delete']);
 }
});
test('long messages retain every character and original survives partial failure',async()=>{
 const m=msg('x'.repeat(4000));let deleted=0;const posted=[];m.delete=async()=>deleted++;
 assert.equal(payloads(m).map(x=>x.content).join(''),transform(m.content));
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
 assert.deepEqual(sent,['mmmm','ola','dii argo']);
});
test('Bri extreme spelling matches requested example and changes every ordinary word',()=>{
 assert.equal(transform('Lo hace bien pero no se'),'Llo aze vien pedo ño she');
 assert.equal(transform('Lo hace bien pero no sé'),'Llo aze vien pedo ño she');
 for(const word of ['a','y','no','bien','mala','rápido','oraciones','largas','perro','sol','mmm','fuck','mañana','computadora','xd','q','Roblox'])assert.notEqual(transform(word).toLowerCase(),word.toLowerCase(),word);
 assert.equal(transform('debe ser oraciones largas?'),'deve zer orazionez largaz?');
 assert.equal(transform('No tengo nada que hacer mañana'),'Ño tengoh ndah ke azer mañaana');
 assert.equal(transform('esto es una prueba de mala ortografía extrema'),'ezto ez unna prueva dee maala hortografia ekstremha');
 assert.equal(transform('hola <@123> <@&456> <#789> <:hola:123> <t:123:R> https://example.com/Hola \x60hola\x60 ||hola|| @everyone'),'ola <@123> <@&456> <#789> <:hola:123> <t:123:R> https://example.com/Hola \x60hola\x60 ||hola|| @everyone');
 assert.equal(transform('123 😂 .'), '123 😂 .');
});
test('social GIFs are locally bundled and have valid headers and trailer',()=>{
 for(const verb of ['hug','kiss','slap','kill']){
  const gif=attachment(verb);
  assert.equal(gif.name,'timmy-'+verb+'.gif');
  assert.match(gif.attachment.subarray(0,6).toString(),/^GIF8[79]a$/);
  assert.equal(gif.attachment.at(-1),0x3b);
  assert.ok(gif.attachment.includes(Buffer.from('NETSCAPE2.0')));
 }
 assert.equal(attachment('ship'),null);
});

test('Bri chooses explicit member before reply, otherwise reply author or self',async()=>{
 const self='111111111111111111',target='222222222222222222',other='333333333333333333';
 const ctx={user:{id:self},guild:{id:'g'},channel:{id:'c'},source:{}};
 assert.equal(await resolveTarget(ctx),self);
 ctx.source={reference:{messageId:'m'},fetchReference:async()=>({guild:{id:'g'},channelId:'c',author:{id:target}})};
 assert.equal(await resolveTarget(ctx),target);
 assert.equal(await resolveTarget(ctx,'<@!'+other+'>'),other);
 assert.equal(await resolveTarget(ctx,other),other);
 await assert.rejects(resolveTarget(ctx,'<@&'+other+'>'));
 ctx.source.fetchReference=async()=>({guild:{id:'g'},channelId:'different',author:{id:target}});
 await assert.rejects(resolveTarget(ctx));
});
test('Bri targeted settings affect only that member and allow self deactivation',async()=>{
 const self='111111111111111111',target='222222222222222222';
 const cfg={briUsers:{}},store={guild:()=>cfg,patchGuild:(_g,patch)=>Object.assign(cfg,patch)};
 const mode=new BriMode(store),me={id:'bot'},member={id:target,user:{bot:false},roles:{highest:{}}};
 const actor={id:self,permissions:{has:()=>true},roles:{highest:{comparePositionTo:()=>1}}};
 const hook={id:'hook',name:'Timmy Bri',type:WebhookType.Incoming,owner:{id:'bot'},channelId:'c',token:'mock'};
 const guild={id:'g',ownerId:self,members:{fetch:async({user})=>user===self?actor:member,fetchMe:async()=>me}};
 const channel={id:'c',type:ChannelType.GuildText,permissionsFor:()=>({has:()=>true}),fetchWebhooks:async()=>[hook]};
 const ctx={guild,channel,user:{id:self},source:{}};
 assert.match(await mode.preference(ctx,'on','<@'+target+'>'),new RegExp(target));
 assert.equal(mode.enabled('g','c',target),true);
 assert.equal(mode.enabled('g','c',self),false);
 assert.equal(mode.enabled('g','other',target),false);
 assert.match(await mode.preference(ctx,'status',target),/activo/);
 await mode.preference({...ctx,user:{id:target}},'off');
 assert.equal(mode.enabled('g','c',target),false);
 ctx.source={reference:{messageId:'m'},fetchReference:async()=>({guild,channelId:'c',author:{id:target}})};
 await mode.preference(ctx,'on');
 assert.equal(mode.enabled('g','c',target),true);
 await mode.preference(ctx,'off');
 assert.equal(mode.enabled('g','c',target),false);
 guild.ownerId='other';actor.permissions.has=()=>false;
 await assert.rejects(mode.preference(ctx,'on',target),/administrador/);
 actor.permissions.has=()=>true;actor.roles.highest.comparePositionTo=()=>0;
 await assert.rejects(mode.preference(ctx,'on',target),/rango/);
});

test('Bri requests static PNG for animated server and global avatars',()=>{
 const gif='https://cdn.discordapp.com/avatars/123/a_example.gif?size=512';
 const png='https://cdn.discordapp.com/avatars/123/a_example.png?size=512';
 const guildPng='https://cdn.discordapp.com/guilds/456/users/123/avatars/a_example.png?size=512';
 const m=msg('hola');
 m.author.displayAvatarURL=opts=>{
  assert.equal(opts.extension,'png');
  assert.equal(opts.size,512);
  return opts.forceStatic===true?png:gif;
 };
 assert.equal(payloads(m)[0].avatarURL,png);
 m.member.displayAvatarURL=opts=>{
  assert.deepEqual(opts,{extension:'png',size:512,forceStatic:true});
  return guildPng;
 };
 assert.equal(payloads(m)[0].avatarURL,guildPng);
 m.member.displayAvatarURL=()=>null;
 assert.equal(payloads(m)[0].avatarURL,png);
});
test('Bri keeps a static avatar in every webhook part and never substitutes the bot avatar',async()=>{
 const m=msg('x'.repeat(4000));
 let deleted=0,sends=0;
 const png='https://cdn.discordapp.com/avatars/123/a_animated.png?size=512';
 m.author.displayAvatarURL=opts=>opts.forceStatic?png:'https://cdn.discordapp.com/avatars/123/a_animated.gif';
 m.delete=async()=>deleted++;
 assert.equal(await replaceMessage(m,{send:async p=>{
  assert.equal(p.avatarURL,png);
  assert.equal(p.username,'Apodo');
  return {id:String(++sends)};
 }}),true);
 assert.ok(sends>=2);
 assert.equal(deleted,1);
});
