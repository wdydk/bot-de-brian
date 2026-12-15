'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {MediaCenter,request,validate,magic,download,convert,options,mediaOptions,MAX_INPUT}=require('../src/media-center');
const bot='123456789012345678';
test('media natural language is explicit, handles slang and does not intercept unrelated commands',()=>{
 assert.equal(request('<@'+bot+'> hazlo gif we',bot).action,'gif');
 assert.equal(request('Timmy, ponle shake',bot).effect,'shake');
 assert.equal(request('Timmy, ponlo en reversa',bot).effect,'reverse');
 assert.equal(request('Timmy, anima esta foto',bot).effect,'zoom');
 assert.equal(request('Timmy, quítale el fondo blanco',bot).background,'white');
 assert.equal(request('Timmy, conviértelo a MP4',bot).action,'mp4');
 assert.equal(request('Timmy, hazlo sticker',bot).action,'sticker');
 assert.equal(request('Timmy, comprime esto',bot).action,'compress');
 assert.equal(request('Timmy, cómo convierto a GIF?',bot),null);
 assert.equal(request('Timmy, no lo hagas gif',bot),null);
 assert.equal(request('hazlo gif',bot),null);
 assert.equal(request('Timmy, haz un rol staff',bot),null);
 assert.throws(()=>validate({action:'gif',seconds:11}),/1 a 10/);
 assert.throws(()=>validate({action:'mp4',effect:'shake'}),/efectos/);
 assert.equal(options[0].type,11);assert.equal(mediaOptions[0].choices.length,6);
});
test('attachment download rejects arbitrary hosts, redirects and oversized bodies',async()=>{
 const url='https://cdn.discordapp.com/attachments/123456789012345678/123456789012345679/test.png';
 let calls=0;
 await assert.rejects(download({url:'https://example.org/image.png'},async()=>{calls++;}),/adjuntos/);
 await assert.rejects(download({url,size:MAX_INPUT+1},async()=>{calls++;}),/12 MB/);assert.equal(calls,0);
 await assert.rejects(download({url},async(_u,o)=>{assert.equal(o.redirect,'error');return new Response(Buffer.alloc(MAX_INPUT+1));}),/12 MB/);
 assert.deepEqual(await download({url},async()=>new Response('hello')),Buffer.from('hello'));
});
const makePng=()=>{
 const r=spawnSync(process.env.SCORE_PYTHON||'/usr/bin/python3',['-c','from PIL import Image, ImageDraw; import sys; im=Image.new("RGB",(96,72),"white"); ImageDraw.Draw(im).rectangle((24,15,70,57),fill="red"); im.save(sys.stdout.buffer,"PNG")']);
 assert.equal(r.status,0,r.stderr.toString());return r.stdout;
};
test('real FFmpeg conversion produces GIF effects, MP4, and sticker PNG',async()=>{
 const input=makePng();
 for(const effect of ['normal','shake','zoom','rotate','bounce','flash','reverse']){
  const r=await convert(input,{action:'gif',effect,seconds:1});assert.equal(magic(r.buffer).ext,'gif',effect);
 }
 const mp4=await convert(input,{action:'mp4',seconds:1});assert.equal(magic(mp4.buffer).ext,'mp4');
 const reverse=await convert(mp4.buffer,{action:'gif',effect:'reverse',seconds:1});assert.equal(magic(reverse.buffer).ext,'gif');
 const sticker=await convert(input,{action:'sticker'});assert.equal(sticker.buffer.readUInt32BE(16),320);assert.equal(sticker.buffer.readUInt32BE(20),320);assert.ok(sticker.buffer.length<=512*1024);
 await assert.rejects(convert(Buffer.from('invalid media'),{action:'gif'}),/Formato no compatible/);
});
test('MP4 and compression preserve a 12 s video by default, and clips respect the requested duration',async t=>{
 const source=spawnSync(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=384x216:rate=12:duration=12','-threads','1','-c:v','libx264','-preset','ultrafast','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
 assert.equal(source.status,0,source.stderr.toString());
 for(const action of ['mp4','compress']){
  const out=await convert(source.stdout,{action});
  assert.equal(magic(out.buffer).ext,'mp4');
  assert.ok(Math.abs(out.duration-12)<0.15,action+' returned '+out.duration+' s');
 }
 const clip=await convert(source.stdout,{action:'mp4',seconds:2});
 assert.ok(Math.abs(clip.duration-2)<0.15);
 const replies=[];
 t.mock.method(globalThis,'fetch',async()=>new Response(source.stdout));
 await new MediaCenter().run({
  user:{id:bot},isSlash:true,reply:payload=>replies.push(payload),
  source:{options:{getAttachment:()=>({url:'https://cdn.discordapp.com/attachments/123456789012345678/123456789012345679/test.mp4'})}}
 },{action:'gif'});
 assert.equal(replies.length,2);
 assert.match(replies[0],/primeros 10 segundos/);
 const gifSeconds=Number(replies[1].content.match(/· ([\d,]+) s$/)?.[1].replace(',','.'));
 assert.ok(Math.abs(gifSeconds-10)<0.15,replies[1].content);
 assert.equal(magic(replies[1].files[0].attachment).ext,'gif');
});
test('uniform background is transparent and foreground retained without upscaling',async()=>{
 const out=await convert(makePng(),{action:'background'});
 assert.equal(out.buffer.readUInt32BE(16),96);
 assert.equal(out.buffer.readUInt32BE(20),72);
 const r=spawnSync(process.env.SCORE_PYTHON||'/usr/bin/python3',['-c','from PIL import Image; import io,sys; im=Image.open(io.BytesIO(sys.stdin.buffer.read())); assert im.getpixel((0,0))[3]==0; assert im.getpixel((im.width//2,im.height//2))[3]==255'],{input:out.buffer});
 assert.equal(r.status,0,r.stderr.toString());
});

test('background removal distinguishes unmatched colors, missing Python and worker errors',async t=>{
 const input=makePng(),logs=[];
 t.mock.method(console,'warn',(...args)=>logs.push(args));
 await assert.rejects(convert(input,{action:'background',background:'green'}),/No detecté un fondo uniforme/);
 assert.deepEqual(logs,[]);
 const previous=process.env.SCORE_PYTHON;
 t.after(()=>{
  if(previous===undefined)delete process.env.SCORE_PYTHON;
  else process.env.SCORE_PYTHON=previous;
 });
 process.env.SCORE_PYTHON='/nonexistent/timmy-python';
 await assert.rejects(convert(input,{action:'background'}),/motor multimedia no está disponible/);
 process.env.SCORE_PYTHON='/bin/false';
 await assert.rejects(convert(input,{action:'background'}),/Falló la herramienta/);
 assert.deepEqual(logs,[['[MEDIA] Quitar fondo:','inicio'],['[MEDIA] Quitar fondo:','motor']]);
});

test('real compression shrinks a high-resolution PNG into WebP',async()=>{
 const r=spawnSync(process.env.SCORE_PYTHON||'/usr/bin/python3',['-c','from PIL import Image; import sys,random; r=random.Random(5); im=Image.frombytes("RGB",(640,480),bytes(r.randrange(256) for _ in range(640*480*3))); im.save(sys.stdout.buffer,"PNG")']);
 assert.equal(r.status,0,r.stderr.toString());
 const result=await convert(r.stdout,{action:'compress'});
 assert.equal(magic(result.buffer).ext,'webp');assert.ok(result.buffer.length<r.stdout.length);
});
