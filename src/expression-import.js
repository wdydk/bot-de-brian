'use strict';
const {UserError}=require('./core');
const {P}=require('./permissions');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const {downloadAttachment}=require('./attachments');
const png=Buffer.from('89504e470d0a1a0a','hex');
const safeName=(type,n)=>type==='emoji'?/^[A-Za-z0-9_]{2,32}$/u.test(n):typeof n==='string'&&n.trim().length>=2&&n.length<=30&&!/[\r\n<>]/u.test(n);
async function cdn(path,max){
 const response=await fetch('https://cdn.discordapp.com/'+path,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.body){await response.body?.cancel();throw new UserError('No pude descargar ese emoji o sticker.');}
 const chunks=[];let bytes=0;
 for await(const chunk of response.body){bytes+=chunk.length;if(bytes>max)throw new UserError('La imagen excede el límite de Discord.');chunks.push(chunk);}
 return Buffer.concat(chunks,bytes);
}
async function source(ctx,type,emoji){
 const max=type==='emoji'?256*1024:512*1024;
 const msg=ctx.source?.reference?.messageId?await ctx.source.fetchReference?.().catch(()=>null):null;
 const original=msg?.guild?.id===ctx.guild.id&&msg.channelId===ctx.channel.id?msg:null;
 const file=ctx.isSlash?ctx.source.options.getAttachment('imagen'):ctx.source.attachments?.first?.();
 const attachment=file||original?.attachments?.first?.();
 const matches=[...(String(emoji||original?.content||'').matchAll(/<(a?):[A-Za-z0-9_]{2,32}:(\d{17,20})>/gu))];
 const sticker=original?.stickers?.first?.();
 if(attachment)return downloadAttachment(attachment,max,'La imagen supera el límite de '+(max/1024)+' KiB.');
 if(matches.length===1)return cdn('emojis/'+matches[0][2]+(matches[0][1]?'.gif':'.png'),max);
 if(sticker&&/^\d{17,20}$/u.test(sticker.id)&&[1,2].includes(sticker.format))return cdn('stickers/'+sticker.id+'.png',max);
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
 if(!isPNG||bytes.readUInt32BE(16)!==320||bytes.readUInt32BE(20)!==320||bytes.length>512*1024)throw new UserError('Sticker: necesitas PNG/APNG de 320 × 320 y hasta 512 KiB. No puedo convertir automáticamente otros formatos en esta versión.');
}
async function create(ctx,cfg,type,name,emoji,log){
 if(!safeName(type,name))throw new UserError(type==='emoji'?'Nombre de emoji: 2–32 letras, números o guiones bajos.':'Nombre de sticker: 2–30 caracteres.');
 await requireConfiguredAdmin(ctx,typeof cfg==='function'?cfg():cfg);
 const me=await ctx.guild.members.fetchMe({force:true});
 const permission=P.CreateGuildExpressions??P.ManageGuildExpressions;
 if(!permission||!me.permissions.has(permission))throw new UserError('Timmy necesita Crear expresiones del servidor.');
 const bytes=await source(ctx,type,emoji);validate(type,bytes);
 await requireConfiguredAdmin(ctx,typeof cfg==='function'?cfg():cfg);
 const reason='Timmy: expresión solicitada por '+ctx.user.id;
 const result=type==='emoji'?await ctx.guild.emojis.create({attachment:bytes,name,reason}):await ctx.guild.stickers.create({file:bytes,name,tags:'smile',description:'Importado con Timmy Max',reason});
 await log(ctx.guild,type==='emoji'?'Emoji creado':'Sticker creado',{actor:ctx.user,channel:ctx.channel,detail:result.name+' · '+result.id});
 return ctx.reply({content:type==='emoji'?'✅ Emoji creado: '+result.toString():'✅ Sticker creado: '+result.name+'. Encuéntralo en los stickers del servidor.',allowedMentions:{parse:[]}});
}
module.exports={create,validate,safeName};
