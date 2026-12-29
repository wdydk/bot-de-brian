'use strict';
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {UserError,ExpiringCache}=require('./core');
const {avatarData}=require('./score-image');
const MAX_INPUT=12*1024*1024,MAX_OUTPUT=7*1024*1024,MAX_STICKER=512*1024;
const effects={normal:'Normal',shake:'Vibración',zoom:'Zoom',rotate:'Rotación',bounce:'Rebote',flash:'Parpadeo suave',reverse:'Reversa'};
const operations={gif:'Convertir a GIF (máx. 10 s)',mp4:'Convertir a MP4',sticker:'Sticker PNG',compress:'Comprimir',background:'Quitar fondo uniforme',speechbubble:'Globo de diálogo transparente'};
const fail=s=>{throw new UserError(s);};
const choice=(name,description,values,required=false)=>({type:3,name,description,required,choices:Object.entries(values).map(([value,name])=>({name,value}))});
const options=[{type:11,name:'archivo',description:'Adjunta una imagen o un video',required:true},choice('efecto','Efecto del GIF',effects),{type:4,name:'segundos',description:'Recorta a 1–10 s. Omite para conservar el video al comprimir o convertir a MP4',required:false,min_value:1,max_value:10}];
const mediaOptions=[choice('accion','Operación multimedia',operations,true),...options.map(o=>({...o})),choice('fondo','Color de fondo uniforme (opcional)',{auto:'Automático',white:'Blanco',black:'Oscuro (#000000)',green:'Verde',blue:'Azul'})];
function request(text,botId,{addressRequired=true}={}){
 let s=String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
 const mention=botId&&new RegExp('^<@!?'+botId+'>[\\s,:!?]*','u');
 const named=/^(?:(?:oye|hey|hola)\s+)?timmy(?:\s+max)?(?:[\s,:!?]+|$)/u;
 const addressed=Boolean(mention?.test(s)||named.test(s));
 if(addressRequired&&!addressed)return null;
 s=s.replace(mention||/^$^/u,'').replace(named,'').replace(/^(?:por favor\s+|porfa\s+|puedes\s+|podrias\s+)/u,'').trim();
 if(/\b(?:como|no|nunca|si|despues|explica|ensename|tutorial|precio|cuanto|enlace)\b/u.test(s))return null;
 let action,effect='normal';
 if(/^(?:haz(?:lo|la)?|pon(?:le)?|crea|agrega)\b.*\b(?:speechbubble|globo de dialogo)\b/u.test(s))return {action:'speechbubble'};
 if(/^(?:haz(?:lo|la|me)?|convierte(?:lo|la)?|pasa(?:lo|la)?|crea|transforma(?:lo|la)?|quiero)\b.*\bgif\b/u.test(s))action='gif';
 else if(/^(?:haz(?:lo|la)?|convierte(?:lo|la)?|pasa(?:lo|la)?|transforma(?:lo|la)?)\b.*\bmp4\b/u.test(s))action='mp4';
 else if(/^(?:haz(?:lo|la|me)?|convierte(?:lo|la)?|crea)\b.*\bsticker\b/u.test(s))action='sticker';
 else if(/^(?:comprime(?:lo|la)?|reduce|achica)\b/u.test(s))action='compress';
 else if(/^(?:quita(?:le|lo)?|elimina|borra|remueve)\b.*\bfondo\b/u.test(s))action='background';
 else if(/^(?:anima(?:lo|la)?|haz(?:lo|la)?\s+girar|pon(?:le|lo|la)?\s+(?:en\s+)?(?:shake|zoom|rebote|vibracion|rotacion|parpadeo|reversa)|haz(?:lo|la)?\s+zoom)/u.test(s))action='gif';
 else return null;
 if(action==='gif'){
  if(/\b(?:shake|vibracion|vibra)\b/u.test(s))effect='shake';
  else if(/\b(?:zoom|acercamiento)\b/u.test(s))effect='zoom';
  else if(/\b(?:girar|giro|rotacion|rotate)\b/u.test(s))effect='rotate';
  else if(/\b(?:rebote|rebotar|bounce)\b/u.test(s))effect='bounce';
  else if(/\b(?:reversa|invertido|reverse)\b/u.test(s))effect='reverse';
  else if(/\b(?:parpadeo|flash)\b/u.test(s))effect='flash';
  else if(/^anima/u.test(s))effect='zoom';
 }
 const seconds=s.match(/\b(\d{1,3})\s*(?:segundos?|secs?|s)\b/u)?.[1];
 const bg=s.match(/\bfondo\s+(blanco|negro|verde|azul)\b/u)?.[1];
 return {action,effect,seconds:seconds===undefined?undefined:Number(seconds),background:{blanco:'white',negro:'black',verde:'green',azul:'blue'}[bg]||'auto'};
}
function validate(input){
 const action=input.action||'gif',effect=input.effect||'normal',seconds=input.seconds===undefined?undefined:Number(input.seconds),background=input.background||'auto';
 if(!Object.hasOwn(operations,action)||!Object.hasOwn(effects,effect))fail('Acción o efecto multimedia inválido.');
 if(seconds!==undefined&&(!Number.isInteger(seconds)||seconds<1||seconds>10))fail('La duración debe ser de 1 a 10 segundos.');
 if(action!=='gif'&&effect!=='normal')fail('Los efectos están disponibles al crear GIF.');
 if(!['auto','white','black','green','blue'].includes(background)||action!=='background'&&background!=='auto')fail('Elige un color de fondo válido solo para quitar fondo.');
 if(seconds!==undefined&&['sticker','background','speechbubble'].includes(action))fail('Esta operación genera una imagen estática y no utiliza duración.');
 return {action,effect,seconds,background};
}
function magic(b){
 if(b.length<12)return null;
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {ext:'png',demux:'png_pipe',still:true};
 if(b[0]===255&&b[1]===216&&b[2]===255)return {ext:'jpg',demux:'jpeg_pipe',still:true};
 if(/^GIF8[79]a$/u.test(b.subarray(0,6).toString('ascii')))return {ext:'gif',demux:'gif',still:false};
 if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return {ext:'webp',demux:'webp_pipe',still:true};
 if(b.subarray(4,8).toString()==='ftyp')return {ext:'mp4',demux:'mov',still:false};
 if(b.subarray(0,4).equals(Buffer.from([26,69,223,163])))return {ext:'webm',demux:'matroska',still:false};
 return null;
}
async function download(attachment,fetcher=globalThis.fetch){
 if(!attachment?.url)fail('Adjunta una imagen o un video, o responde al mensaje que lo contiene.');
 let u;try{u=new URL(attachment.url);}catch{fail('Archivo de Discord inválido.');}
 if(u.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname)||u.port||u.username||u.password||!/^\/attachments\/\d{17,20}\/\d{17,20}\//u.test(u.pathname))fail('Solo puedo procesar archivos adjuntos de Discord.');
 if(Number(attachment.size)>MAX_INPUT)fail('El archivo supera el límite de 12 MB.');
 try{
  const response=await fetcher(u.href,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok||!response.body)fail('No pude descargar el archivo; vuelve a adjuntarlo.');
  if(Number(response.headers.get('content-length'))>MAX_INPUT)fail('El archivo supera el límite de 12 MB.');
  const parts=[];let n=0;
  for await(const chunk of response.body){n+=chunk.length;if(n>MAX_INPUT)fail('El archivo supera el límite de 12 MB.');parts.push(Buffer.from(chunk));}
  return Buffer.concat(parts);
 }catch(e){if(e instanceof UserError)throw e;fail('No pude descargar el archivo de Discord.');}
}
function run(binary,args,{timeout=18000,limit=128*1024,background=false}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(binary,args,{stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});
  let out=[],bytes=0,done=false,failure;
  const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);err?reject(err):resolve(value);};
  const abort=reason=>{failure=reason;child.kill('SIGKILL');};
  const timer=setTimeout(()=>abort('tiempo'),timeout);
  const technical=(reason,message)=>{
   if(background)console.warn('[MEDIA] Quitar fondo:',reason);
   finish(new UserError(message));
  };
  child.stderr.resume();
  child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>limit)abort('recursos');else out.push(chunk);});
  child.on('error',()=>technical('inicio','El motor multimedia no está disponible.'));
  child.on('close',code=>{
   if(done)return;
   if(failure)return technical(failure,failure==='tiempo'?'El procesamiento superó el tiempo permitido.':'El procesamiento superó los recursos permitidos.');
   if(code===0)return finish(null,Buffer.concat(out));
   if(background&&code===42)return finish(new UserError('No detecté un fondo uniforme que pueda separar del objeto. Prueba con otro color o imagen.'));
   if(background)return technical('motor','Falló la herramienta para quitar el fondo. Inténtalo más tarde.');
   finish(new UserError('No pude procesar ese archivo. Comprueba que no esté dañado.'));
  });
 });
}
const ffmpeg=()=>process.env.FFMPEG_PATH||'ffmpeg';
const ffprobe=()=>process.env.FFPROBE_PATH||'ffprobe';
const inputArgs=(type,file)=>['-protocol_whitelist','file,pipe','-format_whitelist',type.demux,'-f',type.demux,'-i',file];
async function inspect(type,file){
 const raw=await run(ffprobe(),['-v','error','-max_alloc','67108864',...inputArgs(type,file),'-select_streams','v:0','-show_entries','stream=width,height,codec_name:format=duration','-of','json'],{timeout:6000});
 let data;try{data=JSON.parse(raw);}catch{fail('No pude leer el formato del archivo.');}
 const v=data.streams?.[0],duration=Number(data.format?.duration);
 if(!v||!Number.isInteger(v.width)||!Number.isInteger(v.height)||v.width<1||v.height<1||v.width>4096||v.height>4096||v.width*v.height>12000000)fail('La imagen o video supera el límite de resolución.');
 if(Number.isFinite(duration)&&duration>60)fail('El video original debe durar como máximo 60 segundos.');
 return {duration,width:v.width,height:v.height};
}
async function formatImage({bytes,mimeType,avatarEffect},format){
 const type=Buffer.isBuffer(bytes)&&magic(bytes);
 if(!type?.still||bytes.length>10*1024*1024||mimeType!=='image/'+(type.ext==='jpg'?'jpeg':type.ext))
  fail('La IA debe devolver una imagen JPG, PNG o WebP de hasta 10 MiB.');
 if(format==='image')return {attachment:bytes,name:'timmy-imagen.'+type.ext};
 if(format!=='avatar'&&format!=='banner')fail('Elige imagen, avatar o banner.');
 const [width,height]=format==='avatar'?[1024,1024]:[1500,600];
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'timmy-image-'));
 try{
  const source=path.join(temp,'input.'+type.ext);
  await fs.writeFile(source,bytes);
  await inspect(type,source);
  // Crop the center before upscaling so even very narrow inputs stay bounded.
  const ratio=width/height;
  const filter=`crop='min(iw,ih*${ratio})':'min(ih,iw/${ratio})':exact=1,scale=${width}:${height}:flags=lanczos,setsar=1,format=rgba`;
  // Only this bundled artwork can be the overlay. User files stay on the
  // restricted still-image demuxers above.
  const render=format==='avatar'&&avatarEffect==='golden'
   ? ['-protocol_whitelist','file','-f','image2','-pattern_type','none','-c:v','librsvg',
      '-i',path.join(__dirname,'golden-avatar.svg'),'-filter_complex_threads','1',
      '-filter_complex',`[0:v]${filter}[base];[base][1:v]overlay=format=rgb,format=rgba[out]`,'-map','[out]']
   : ['-map','0:v:0','-vf',filter];
  const attachment=await run(ffmpeg(),['-v','error','-nostdin','-max_alloc','67108864','-threads','1','-filter_threads','1',
   ...inputArgs(type,source),...render,'-frames:v','1','-an','-threads','1','-c:v','png','-f','image2pipe','pipe:1'],{limit:MAX_OUTPUT});
  if(magic(attachment)?.ext!=='png')fail('No pude preparar la imagen para Discord.');
  return {attachment,name:'timmy-'+format+'.png'};
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
function filters(type,req,format,seconds){
 const size=format==='sticker'?320:req.action==='compress'?360:format==='mp4'?640:480;
 const base='scale='+size+':'+size+':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1';
 if(format==='sticker')return base+',format=rgba,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=black@0';
 if(format==='webp')return base+',format=rgba';
 const fps=req.action==='compress'?10:12;
 // For videos discard excess frames before resizing. Still images need padding first.
 let chain=type.still?base+',tpad=stop_mode=clone:stop_duration='+seconds+',fps='+fps:'fps='+fps+','+base;
 chain+=',trim=duration='+seconds+',setpts=PTS-STARTPTS';
 if(req.effect==='zoom')chain+=',pad='+size+':'+size+':(ow-iw)/2:(oh-ih)/2,zoompan=z=\'1.05+0.12*(1-cos(2*PI*on/'+(seconds*fps)+'))\':x=\'iw/2-iw/zoom/2\':y=\'ih/2-ih/zoom/2\':d=1:s='+size+'x'+size+':fps='+fps;
 if(req.effect==='rotate')chain+=',pad='+size+':'+size+':(ow-iw)/2:(oh-ih)/2,rotate=2*PI*t/'+seconds+':ow=iw:oh=ih:c=black';
 if(req.effect==='shake'||req.effect==='bounce'){
  const pad=size+32;
  chain+=',pad='+pad+':'+pad+':(ow-iw)/2:(oh-ih)/2,crop='+size+':'+size+':x=\''+(req.effect==='shake'?'16+12*sin(2*PI*t*2)':'16')+'\':y=\'16+12*sin(2*PI*t*'+(req.effect==='shake'?2:1)+')\'';
 }
 // Smooth low-amplitude pulse, not a strobe.
 if(req.effect==='flash')chain+=',eq=brightness=\'0.04*sin(2*PI*t/2)\':eval=frame';
 if(req.effect==='reverse'&&!type.still)chain+=',reverse,setpts=PTS-STARTPTS';
 return chain;
}
async function convert(buffer,input,onGifClip){
 const req=validate(input),type=magic(buffer);
 if(!type||buffer.length>MAX_INPUT)fail('Formato no compatible. Usa PNG, JPG, WebP, GIF, MP4 o WebM de hasta 12 MB.');
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'timmy-media-'));
 try{
  const source=path.join(temp,'input.'+type.ext);await fs.writeFile(source,buffer);
  const meta=await inspect(type,source);
  if(req.action==='background'&&!type.still)fail('Quitar fondo requiere una imagen estática.');
  if(req.action==='speechbubble'&&!type.still&&type.ext!=='gif')fail('Speechbubble requiere una imagen PNG, JPG, WebP o GIF.');
  const format=req.action==='compress'?(type.still?'webp':type.ext==='gif'?'gif':'mp4'):['background','speechbubble'].includes(req.action)?'png':req.action;
  const timed=format==='mp4'||format==='gif';
  const preserve=timed&&!type.still&&req.seconds===undefined&&req.action!=='gif';
  const known=Number.isFinite(meta.duration)&&meta.duration>0;
  if(preserve&&!known)fail('No pude comprobar la duración del original. Para crear un clip indica entre 1 y 10 segundos.');
  const gifSeconds=known?Math.min(10,Math.ceil(meta.duration)):10;
  const seconds=req.seconds??(type.still?3:preserve?60:gifSeconds);
  if(req.action==='gif'&&!type.still&&req.seconds===undefined&&(!known||meta.duration>10)){
   await onGifClip?.('El GIF incluirá solo los primeros 10 segundos del archivo.');
  }
  const ext=format==='sticker'?'png':format,output=path.join(temp,'output.'+ext),cap=format==='sticker'?MAX_STICKER:MAX_OUTPUT;
  const common=['-hide_banner','-loglevel','error','-nostdin','-y','-max_alloc','67108864','-threads','1','-filter_threads','1','-filter_complex_threads','1',...inputArgs(type,source)];
  if(format==='png'){
   // Decode only the first frame to a bounded image before the Pillow operation.
   const flat=path.join(temp,'flat.png');
   const scale=req.action==='background'?"scale='min(1024,iw)':'min(1024,ih)'":'scale=1024:1024';
   await run(ffmpeg(),[...common,'-map','0:v:0','-vf',scale+':force_original_aspect_ratio=decrease','-frames:v','1','-an','-threads','1',flat]);
   const python=process.env.SCORE_PYTHON||'/usr/bin/python3';
   if(req.action==='background'){
    await run(python,[path.join(__dirname,'media-background.py'),flat,output,req.background],{timeout:8000,background:true});
   }else{
    try{await run(python,[path.join(__dirname,'media-memes.py'),'speechbubble',flat,output],{timeout:8000});}
    catch{fail('No pude crear el globo transparente.');}
   }
  }else{
   const vf=filters(type,req,format,seconds),args=[...common];
   if(format==='gif')args.push('-filter_complex','[0:v:0]'+vf+',split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer[v]','-map','[v]','-an','-loop','0','-t',String(seconds));
   else if(format==='mp4')args.push('-map','0:v:0','-map','0:a:0?','-vf',vf,'-t',String(seconds),'-c:v','libx264','-preset','veryfast','-crf',req.action==='compress'?'30':'25','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart');
   else if(format==='webp')args.push('-map','0:v:0','-vf',vf,'-frames:v','1','-an','-c:v','libwebp','-quality','65');
   else args.push('-map','0:v:0','-vf',vf,'-frames:v','1','-an','-c:v','png','-compression_level','9');
   args.push('-threads','1','-fs',String(cap+1),output);
   // Only full conversions beyond the original 10 s clip limit need extra time (43 s at 60 s).
   const extraSeconds=preserve?Math.max(0,Math.ceil(meta.duration)-10):0;
   await run(ffmpeg(),args,{timeout:18000+500*extraSeconds});
  }
  const stat=await fs.stat(output).catch(()=>null);
  if(!stat||stat.size<12||stat.size>cap)fail(format==='sticker'?'El sticker supera 512 KB. Prueba con una imagen más sencilla.':'El resultado supera 7 MB. Prueba con menos segundos.');
  const result=await fs.readFile(output),outType=magic(result);
  if(!outType||outType.ext!==ext)fail('No se pudo generar un archivo válido.');
  const {duration}=await inspect(outType,output);
  // Allow for frame rounding at 10–12 fps, but never report a truncated conversion as complete.
  if(preserve&&(!Number.isFinite(duration)||duration+0.15<meta.duration))fail('No pude conservar la duración completa del video. Prueba con un clip de 1 a 10 segundos.');
  if(req.action==='compress'&&result.length>=buffer.length)fail('El archivo original ya es más pequeño que el resultado comprimido.');
  return {buffer:result,name:'timmy-'+req.action+'.'+ext,...(timed&&Number.isFinite(duration)?{duration}:{})};
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
async function sourceAttachment(ctx){
 if(ctx.isSlash)return ctx.source.options.getAttachment('archivo');
 const own=[...(ctx.source?.attachments?.values()||[])];
 if(own.length>1)fail('Adjunta un solo archivo por conversión.');
 if(own.length)return own[0];
 if(!ctx.source?.reference?.messageId)return null;
 if(ctx.guild&&!ctx.channel.permissionsFor?.(ctx.member)?.has(['ViewChannel','ReadMessageHistory']))fail('Necesitas permiso para leer el mensaje de referencia.');
 const ref=await ctx.source.fetchReference().catch(()=>null);
 if(!ref||ref.channelId!==ctx.channel.id)fail('Solo puedo usar un mensaje del mismo canal.');
 const files=[...(ref.attachments?.values()||[])];if(files.length!==1)fail('Responde a un mensaje con un solo archivo adjunto.');
 return files[0];
}
function parseArgs(name,args){
 if(name==='speechbubble'){if(args.length)fail('Usa >speechbubble respondiendo a una imagen o adjúntala.');return {action:'speechbubble'};}
 if(name==='gif'){if(args.length>2)fail('Uso: >gif [efecto] [segundos], adjunta o responde a un archivo.');return {action:'gif',effect:args[0]||'normal',seconds:args[1]};}
 if(args.length>4)fail('Uso: >media gif|mp4|sticker|compress|background|speechbubble [efecto] [segundos].');
 const [action,effect,seconds,background]=args;
 if(action==='background')return {action,background:effect||'auto'};
 return {action,effect,seconds,background};
}
async function quoteSource(ctx,args){
 if(!ctx.guild||!ctx.channel.permissionsFor?.(ctx.member)?.has(['ViewChannel','ReadMessageHistory']))fail('Necesitas acceso al historial de este canal.');
 let ref;
 if(ctx.isSlash){
  const id=ctx.source.options.get('mensaje')?.value;
  if(!/^\d{17,20}$/u.test(id||''))fail('Indica el ID de un mensaje de este canal.');
  ref=await ctx.channel.messages.fetch(id).catch(()=>null);
 }else{
  if(args.length||!ctx.source.reference?.messageId)fail('Responde al mensaje original con >mt, sin escribir texto adicional.');
  ref=await ctx.source.fetchReference().catch(()=>null);
 }
 if(!ref||ref.channelId!==ctx.channel.id||!ref.author||ref.webhookId)fail('Solo puedes convertir un mensaje original de este canal.');
 const text=String(ref.cleanContent??ref.content??'').trim();
 if(!text||text.length>500)fail('El mensaje original debe tener entre 1 y 500 caracteres de texto.');
 const member=await ctx.guild.members.fetch(ref.author.id).catch(()=>null);
 if(!member)fail('El autor ya no pertenece al servidor.');
 const author=String(member.displayName||ref.author.globalName||ref.author.username||'').trim();
 const url=member.displayAvatarURL?.({size:1024,extension:'png',forceStatic:true})||ref.author.displayAvatarURL?.({size:1024,extension:'png',forceStatic:true});
 if(!author||author.length>100||!url)fail('No pude obtener el apodo o avatar del autor.');
 return {text,author,url};
}
async function quoteImage({text,author,url}){
 const encoded=await avatarData(url);
 if(!encoded)fail('No pude descargar el avatar del autor.');
 const buffer=Buffer.from(encoded,'base64'),type=magic(buffer);
 if(!type?.still)fail('No pude leer el avatar del autor.');
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'timmy-quote-'));
 try{
  const src=path.join(temp,'avatar.'+type.ext),dst=path.join(temp,'quote.png'),meta=path.join(temp,'quote.json');
  await fs.writeFile(src,buffer);await inspect(type,src);
  await fs.writeFile(meta,JSON.stringify({text,author}));
  await run(process.env.SCORE_PYTHON||'/usr/bin/python3',[path.join(__dirname,'media-memes.py'),'mt',src,dst,meta],{timeout:8000});
  const stat=await fs.stat(dst);if(stat.size>MAX_OUTPUT)fail('El meme supera el tamaño permitido.');
  const result=await fs.readFile(dst);if(magic(result)?.ext!=='png')fail('No pude crear el meme.');
  return result;
 }finally{await fs.rm(temp,{recursive:true,force:true});}
}
class MediaCenter{
 constructor(){this.active=0;this.rate=new ExpiringCache(15000,5000);}
 async run(ctx,input){
  const req=validate(input);
  const attachment=await sourceAttachment(ctx);
  if(!attachment)fail('Adjunta una imagen o video, o responde al mensaje con el archivo.');
  if(this.rate.get(ctx.user.id)||this.active>=1)fail('El centro multimedia está ocupado. Inténtalo en unos segundos.');
  this.active++;this.rate.set(ctx.user.id,true);
  try{
   const data=await download(attachment),result=await convert(data,req,message=>ctx.reply(message));
   const duration=result.duration===undefined?'':' · '+result.duration.toLocaleString('es',{maximumFractionDigits:2})+' s';
   return await ctx.reply({content:req.action==='sticker'?'Listo · PNG de 320 × 320 para subir como sticker.':'Listo · '+operations[req.action]+duration,files:[{attachment:result.buffer,name:result.name}],allowedMentions:{parse:[]}});
  }finally{this.active--;}
 }
 async meme(ctx,args){
  if(this.rate.get(ctx.user.id)||this.active>=1)fail('El centro multimedia está ocupado. Inténtalo en unos segundos.');
  this.active++;this.rate.set(ctx.user.id,true);
  try{const source=await quoteSource(ctx,args);const buffer=await quoteImage(source);return await ctx.reply({files:[{attachment:buffer,name:'timmy-mt.png',description:('Cita de '+source.author+': '+source.text).slice(0,900)}],allowedMentions:{parse:[]}});}
  finally{this.active--;}
 }
 async command(ctx,name,args){
  const req=ctx.isSlash?{action:['gif','speechbubble'].includes(name)?name:ctx.source.options.get('accion')?.value,effect:ctx.source.options.get('efecto')?.value,seconds:ctx.source.options.get('segundos')?.value,background:ctx.source.options.get('fondo')?.value}:parseArgs(name,args);
  if(!req.action)fail('Selecciona una acción multimedia.');
  return this.run(ctx,req);
 }
}
module.exports={MediaCenter,request,validate,magic,download,convert,formatImage,filters,options,mediaOptions,quoteSource,quoteImage,MAX_INPUT,MAX_OUTPUT};
