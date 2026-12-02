'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {convert,quoteSource,request}=require('../src/media-center');
test('speechbubble preserves image below cutout and creates real alpha',async()=>{
 const p=spawnSync('/usr/bin/python3',['-c','from PIL import Image; import sys; Image.new("RGB",(160,160),"red").save(sys.stdout.buffer,"PNG")']);
 assert.equal(p.status,0);
 const r=await convert(p.stdout,{action:'speechbubble'});
 assert.equal(r.name,'timmy-speechbubble.png');
 const check=spawnSync('/usr/bin/python3',['-c','from PIL import Image; import io,sys; im=Image.open(io.BytesIO(sys.stdin.buffer.read())); assert im.mode=="RGBA"; assert im.getpixel((80,0))[3]==0; assert im.getpixel((80,100))==(255,0,0,255)'],{input:r.buffer});
 assert.equal(check.status,0,check.stderr.toString());
 assert.equal(request('Timmy, hazlo speechbubble','123').action,'speechbubble');
});
test('quote source derives exact text, nickname and server avatar; rejects spoofed or foreign message',async()=>{
 const ref={channelId:'c',content:'ola soy yo',author:{id:'original',username:'discord_name'}};
 const member={displayName:'Pendejoyo',displayAvatarURL:()=> 'https://cdn.discordapp.com/avatars/original/a.png'};
 const ctx={guild:{members:{fetch:async id=>{assert.equal(id,'original');return member;}}},channel:{id:'c',permissionsFor:()=>({has:()=>true})},user:{id:'caller'},source:{reference:{messageId:'m'},fetchReference:async()=>ref}};
 assert.deepEqual(await quoteSource(ctx,[]),{text:'ola soy yo',author:'Pendejoyo',url:'https://cdn.discordapp.com/avatars/original/a.png'});
 await assert.rejects(quoteSource(ctx,['fabricated']),/original/);
 ref.channelId='other';await assert.rejects(quoteSource(ctx,[]),/este canal/);
 ref.channelId='c';ref.content='';await assert.rejects(quoteSource(ctx,[]),/caracteres/);
});
