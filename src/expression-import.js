'use strict';
const {UserError}=require('./core');
const {spawn}=require('node:child_process');
const path=require('node:path');
const {AttachmentBuilder,RESTJSONErrorCodes}=require('discord.js');
let active=0;
const {P}=require('./permissions');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const {downloadAttachment}=require('./attachments');
const png=Buffer.from('89504e470d0a1a0a','hex');
const safeName=(type,n)=>type==='emoji'?typeof n==='string'&&/^[A-Za-z0-9_]{2,32}$/u.test(n):typeof n==='string'&&n.trim().length>=2&&n.length<=30&&!/[\r\n<>]/u.test(n);
// A Unicode emoji labels a sticker. Only a Discord custom emoji can supply
// an image. Accept the optional presentation selector used by mobile clients.
function stickerTag(value){
 if(!value)return;
 const plain=value.replace(/\uFE0F$/u,'');
 return [value,plain,plain+'\uFE0F'].find(candidate=>/^\p{RGI_Emoji}$/v.test(candidate));
}
async function cdn(path,max){
 const response=await fetch('https://cdn.discordapp.com/'+path,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.body){await response.body?.cancel();throw new UserError('No pude descargar ese emoji o sticker.');}
 const chunks=[];let bytes=0;
 for await(const chunk of response.body){bytes+=chunk.length;if(bytes>max)throw new UserError('La imagen excede el límite de Discord.');chunks.push(chunk);}
 return Buffer.concat(chunks,bytes);
}
async function source(ctx,type,emoji){
 const max=10*1024*1024;
 if(emoji){
  const custom=/^<(a?):[A-Za-z0-9_]{2,32}:(\d{17,20})>$/u.exec(emoji);
  if(!custom)throw new UserError(type==='sticker'?'Usa un solo emoji como 😳 para asociarlo al sticker o un emoji personalizado de Discord para copiarlo.':'Pega un solo emoji personalizado de Discord.');
  return cdn('emojis/'+custom[2]+(custom[1]?'.gif':'.png'),max);
 }
 const msg=ctx.source?.reference?.messageId?await ctx.source.fetchReference?.().catch(()=>null):null;
 const original=msg?.guild?.id===ctx.guild.id&&msg.channelId===ctx.channel.id?msg:null;
 const file=ctx.isSlash?ctx.source.options.getAttachment('imagen'):ctx.source.attachments?.first?.();
 const attachment=file||original?.attachments?.first?.();
 const matches=[...(String(original?.content||'').matchAll(/<(a?):[A-Za-z0-9_]{2,32}:(\d{17,20})>/gu))];
 const sticker=ctx.source?.stickers?.first?.()||original?.stickers?.first?.();
 if(attachment)return downloadAttachment(attachment,max,'La imagen supera el límite de 10 MiB.');
 if(matches.length===1)return cdn('emojis/'+matches[0][2]+(matches[0][1]?'.gif':'.png'),max);
 if(sticker&&/^\d{17,20}$/u.test(sticker.id)&&[1,2,4].includes(sticker.format))return cdn('stickers/'+sticker.id+(sticker.format===4?'.gif':'.png'),max);
 if(type==='sticker')throw new UserError('Adjunta un GIF o una imagen, o responde al mensaje que contiene el archivo, sticker o emoji personalizado que quieres copiar.');
 throw new UserError('Adjunta una imagen, pega un solo emoji personalizado o responde al mensaje que contiene el emoji o sticker PNG/APNG.');
}
function validate(type,bytes){
 const isPNG=bytes.length>=24&&bytes.subarray(0,8).equals(png);
 const gif=bytes.subarray(0,6).toString('ascii');
 const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(type==='emoji'){
  if(!isPNG&&!jpg&&!['GIF87a','GIF89a'].includes(gif))throw new UserError('Emoji: utiliza PNG, JPG o GIF de hasta 256 KiB.');
  if(bytes.length>256*1024)throw new UserError('Emoji: máximo 256 KiB.');
  return;
 }
 if(!isPNG||bytes.readUInt32BE(16)!==320||bytes.readUInt32BE(20)!==320||bytes.length>512*1024)throw new UserError('Sticker: necesitas PNG/APNG de 320 × 320 y hasta 512 KiB. La conversión no produjo un sticker válido.');
}
function convert(bytes,type){
 return new Promise((resolve,reject)=>{
  const proc=spawn(process.env.PYTHON_PATH||'python3',[path.join(__dirname,'../scripts/expression-convert.py'),type],{stdio:['pipe','pipe','ignore'],timeout:12000,killSignal:'SIGKILL'});
  let length=0;const chunks=[];const cap=type==='emoji'?256*1024:512*1024;
  proc.stdin.on('error',()=>{});
  proc.stdout.on('data',chunk=>{length+=chunk.length;if(length>cap)proc.kill('SIGKILL');else chunks.push(chunk);});
  proc.once('error',()=>reject(new UserError('El convertidor de imágenes no está disponible. Revisa Python/Pillow en Railway.')));
  proc.once('close',code=>{
   if(type==='sticker'&&code===42)return reject(new UserError('Discord admite stickers de hasta 5 segundos. Responde al GIF con `>gif normal 4` y luego usa `>stealsticker` en el recorte.'));
   if(type==='sticker'&&code===43)return reject(new UserError('La animación tiene demasiados fotogramas o demasiada resolución. Prueba con un GIF más corto o pequeño.'));
   if(code!==0||!length||length>cap)return reject(new UserError('No pude convertir la imagen. Usa un PNG, JPG, GIF o WebP de hasta 10 MiB. Para animaciones, prueba con un archivo más corto.'));
   resolve(Buffer.concat(chunks,length));
  });
  proc.stdin.end(bytes);
 });
}
async function stickerLimitReply(ctx,me,name,bytes,error){
 // Discord's limit varies by server. The API can omit the number entirely.
 const limit=/maximum number of stickers reached\s*\((\d{1,4})\)/i.exec(error.rawError?.message||error.message)?.[1];
 const status=limit?'El servidor alcanzó el límite de '+limit+' stickers.':'El servidor no tiene espacios libres para stickers.';
 const retry='Cuando haya un espacio libre en Ajustes del servidor → Stickers, repite el comando con el archivo original.';
 const noAttachment=status+' '+retry+' Necesito el permiso «Adjuntar archivos» para enviarte la conversión aquí.';
 if(ctx.channel?.permissionsFor?.(me)?.has(P.AttachFiles)===false)throw new UserError(noAttachment);
 const filename=name.trim().replace(/[^\p{L}\p{N}_-]+/gu,'_').replace(/^_+|_+$/g,'')||'sticker';
 try{
  return await ctx.reply({
   content:'⚠️ '+status+' No se agregó el sticker. Te dejo el archivo convertido. Si es animado, conserva el movimiento aunque termine en .png.\n'+retry,
   files:[{attachment:bytes,name:filename+'.png'}],allowedMentions:{parse:[]}
  });
 }catch(sendError){
  if(Number(sendError?.code)===RESTJSONErrorCodes.MissingPermissions)throw new UserError(noAttachment);
  throw sendError;
 }
}
async function create(ctx,cfg,type,name,emoji,log){
 if(!safeName(type,name))throw new UserError(type==='emoji'?'Nombre de emoji: 2–32 letras, números o guiones bajos.':'Nombre de sticker: 2–30 caracteres.');
 await requireConfiguredAdmin(ctx,typeof cfg==='function'?cfg():cfg);
 const me=await ctx.guild.members.fetchMe({force:true});
 const permission=P.CreateGuildExpressions??P.ManageGuildExpressions;
 if(!permission||!me.permissions.has(permission))throw new UserError('Timmy necesita Crear expresiones del servidor.');
 const input=emoji?.trim()||'';
 const tag=type==='sticker'&&stickerTag(input);
 if(active>=2)throw new UserError('Hay dos conversiones en curso. Intenta nuevamente.');
 active++;
 let bytes;
 try{bytes=await convert(await source(ctx,type,tag?'':input),type);validate(type,bytes);}finally{active--;}
 await requireConfiguredAdmin(ctx,typeof cfg==='function'?cfg():cfg);
 const reason='Timmy: expresión solicitada por '+ctx.user.id;
 let result;
 if(type==='emoji')result=await ctx.guild.emojis.create({attachment:bytes,name,reason});
 else{
  try{
   result=await ctx.guild.stickers.create({file:new AttachmentBuilder(bytes,{name:'sticker.png'}),name,tags:tag||'smile',description:'Importado con Timmy Max',reason});
  }catch(error){
   const code=Number(error?.code??error?.rawError?.code);
   if(code===RESTJSONErrorCodes.MaximumNumberOfStickersReached)return stickerLimitReply(ctx,me,name,bytes,error);
   if(code===RESTJSONErrorCodes.MissingPermissions||code===RESTJSONErrorCodes.MissingAccess)throw new UserError('Discord rechazó la creación del sticker. Revisa el permiso «Crear expresiones del servidor» de Timmy.');
   if(code===RESTJSONErrorCodes.InvalidFormBodyOrContentType)throw new UserError('Discord rechazó los datos del sticker. Revisa el nombre, el emoji y el archivo.');
   throw error;
  }
 }
 await log(ctx.guild,type==='emoji'?'Emoji creado':'Sticker creado',{actor:ctx.user,channel:ctx.channel,detail:result.name+' · '+result.id});
 return ctx.reply({content:type==='emoji'?'✅ Emoji creado: '+result.toString():'✅ Sticker creado: '+result.name+'. Encuéntralo en los stickers del servidor.',allowedMentions:{parse:[]}});
}
module.exports={create,validate,safeName};
