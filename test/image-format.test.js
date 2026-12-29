'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {formatImage}=require('../src/media-center');

function pillow(code,input){
 const result=spawnSync(process.env.SCORE_PYTHON||'/usr/bin/python3',['-c','from PIL import Image; import sys,io; '+code],{input});
 assert.equal(result.status,0,result.stderr.toString());
 return result.stdout;
}

test('plain images retain their bytes and Discord file extension',async()=>{
 for(const [codec,ext] of [['JPEG','jpg'],['PNG','png'],['WEBP','webp']]){
  const bytes=pillow(`Image.new("RGB",(8,8),"red").save(sys.stdout.buffer,"${codec}")`);
  const file=await formatImage({bytes,mimeType:'image/'+codec.toLowerCase()},'image');
  assert.equal(file.name,'timmy-imagen.'+ext);
  assert.equal(file.attachment,bytes);
 }
});

test('avatars and banners crop the center without stretching or keeping the borders',async()=>{
 for(const [format,width,height,box] of [['avatar',1024,1024,[30,0,150,120]],['banner',1500,600,[0,24,180,96]]]){
  const bytes=pillow(`im=Image.new("RGB",(180,120),"red"); im.paste("lime",(${box})); im.save(sys.stdout.buffer,"PNG")`);
  const file=await formatImage({bytes,mimeType:'image/png'},format);
  assert.equal(file.name,'timmy-'+format+'.png');
  pillow(`im=Image.open(io.BytesIO(sys.stdin.buffer.read())); assert im.format=="PNG" and im.size==(${width},${height}); assert im.getchannel("G").getextrema()==(255,255)`,file.attachment);
 }
});

test('el efecto dorado añade pelo y aura sin cubrir el centro del avatar',async()=>{
 const bytes=pillow('Image.new("RGB",(64,64),"black").save(sys.stdout.buffer,"PNG")');
 const file=await formatImage({bytes,mimeType:'image/png',avatarEffect:'golden'},'avatar');
 pillow('im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB"); assert im.size==(1024,1024); assert im.getpixel((512,512))==(0,0,0); assert im.getpixel((512,120))[0]>200; r,g,b=im.getpixel((30,512)); assert r>g>b and r>60',file.attachment);
});

test('rejects mislabeled, oversized and invalid images',async()=>{
 const bytes=pillow('Image.new("RGB",(8,8)).save(sys.stdout.buffer,"PNG")');
 await assert.rejects(formatImage({bytes,mimeType:'image/jpeg'},'image'),/JPG/);
 await assert.rejects(formatImage({bytes:Buffer.concat([bytes,Buffer.alloc(10*1024*1024)]),mimeType:'image/png'},'avatar'),/10 MiB/);
 await assert.rejects(formatImage({bytes:Buffer.from('not an image'),mimeType:'image/png'},'banner'),/PNG/);
 await assert.rejects(formatImage({bytes,mimeType:'image/png'},'other'),/avatar/);
});
