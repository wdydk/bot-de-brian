'use strict';
const {UserError}=require('./core');
const {requireConfiguredAdmin}=require('./ai-role-actions');
const fold=t=>t.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const id=/^\d{17,20}$/u;
function request(text,botId,requireAddress=true){
 let t=String(text||'').trim();
 const wake=/^(?:(?:oye|hey|hola)\s+)?(?:timmy(?:\s+max)?\b|<@!?(\d+)>)[\s,:!¡¿-]*/iu.exec(t);
 if(requireAddress&&!wake||wake?.[1]&&wake[1]!==botId)return null;
 if(wake)t=t.slice(wake[0].length);
 t=t.replace(/^[¿¡]\s*/u,'').trim();
 if(/^(?:como|que|por que|cuando|donde|no|si|imagina|ejemplo|explica)\b/u.test(fold(t)))return null;
 const bulk=/^(?:(?:puedes|podrias)\s+)?(?:quita(?:r|le|rle|les)?|remueve(?:le|les)?|remover(?:le|les)?|retira(?:r|le|rle|les)?|elimina(?:r|le|rle|les)?)\s+(?:(?:el|un)\s+)?rol(?:e)?\s*(.*?)\s*(?:a|de)\s+todos(?:\s+los\s+miembros)?[.!?]*$/iu.exec(t);
 if(bulk)return {type:'bulk',operation:'remove',role:bulk[1].trim()};
 const assign=/^(?:da(?:r|le|les)?|asigna(?:r|le|les)?|pon(?:er|le|les)?)\s+(?:el\s+)?rol(?:e)?\s+(.+?)\s+a\s+todos(?:\s+los\s+miembros)?[.!?]*$/iu.exec(t);
 if(assign)return {type:'bulk',operation:'add',role:assign[1].trim()};
 const m=/^(?:mutea(?:lo|la|r)?|mut[eé]alo|silencia(?:lo|la|r)?|timeout|a[ií]sla(?:lo|la|r)?)\s*(?:(<@!?\d{17,20}>)\s*)?(\d{1,5})\s*(minutos?|mins?|m|horas?|h|d[ií]as?|d|segundos?|s)(?=\s|$)\s*(?:[,.:]\s*)?(?:motivo\s*:?\s*|por\s+)?(.*)$/iu.exec(t);
 if(m){const unit=fold(m[3])[0];return {type:'timeout',target:m[1]||null,duration:m[2]+unit,reason:m[4].trim()};}
 const un=/^(?:desmutea(?:lo|la)?|quita(?:le)?\s+(?:el\s+)?(?:mute|timeout)|retira(?:le)?\s+(?:el\s+)?timeout|untimeout)(?:\s+(?:a\s+)?(<@!?\d{17,20}>))?[.!?]*$/iu.exec(t);
 if(un)return {type:'untimeout',target:un[1]||null};
 const wl=/^(?:agrega|añade|mete|quita|retira|saca)\s+(?:a\s+)?(?:(<@!?\d{17,20}>|este usuario|esta persona|ese usuario|el usuario)\s+)?(?:a|de|en)\s+(?:la\s+)?whitelist[.!?]*$/iu.exec(t);
 if(wl)return {type:'whitelist',operation:/^(?:quita|retira|saca)/iu.test(t)?'remove':'add',target:wl[1]?.startsWith('<@')?wl[1]:null};
 const sanction=/^(banea(?:lo|la)?|expulsa(?:lo|la)?|kickea(?:lo|la)?)\s*(?:(?:a\s+)?(<@!?\d{17,20}>)\s*)?(?:motivo\s*:?\s*|por\s+)?(.*)$/iu.exec(t);
 if(sanction)return {type:/^banea/iu.test(t)?'ban':'kick',target:sanction[2]||null,reason:sanction[3].trim()};
 return null;
}
async function target(ctx,value,botId){
 if(value){const m=/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(value);if(!m)throw new UserError('Menciona al usuario exacto.');return m[1]||m[2];}
 const msg=ctx.source?.reference?.messageId&&await ctx.source.fetchReference?.().catch(()=>null);
 if(!msg||msg.guild?.id!==ctx.guild.id||msg.channelId!==ctx.channel.id||!id.test(msg.author?.id||'')||msg.author.id===botId||msg.author.bot)throw new UserError('Responde al mensaje del usuario o mencionalo directamente.');
 return msg.author.id;
}
async function role(ctx,value){
 if(!value)throw new UserError('¿Qué rol quieres retirar o asignar a todos? Menciona un rol específico.');
 const m=/^(?:<@&(\d{17,20})>|(\d{17,20}))$/u.exec(value);
 if(m)return m[1]||m[2];
 const matches=[...(await ctx.guild.roles.fetch()).values()].filter(r=>fold(r.name)===fold(value.trim()));
 if(matches.length!==1)throw new UserError('No encontré un rol único con ese nombre. Menciónalo.');
 return matches[0].id;
}
async function resolve(ctx,plan,botId){
 if(plan.type==='bulk')return {command:'role',args:['all',await role(ctx,plan.role),plan.operation],confirm:false};
 const uid=await target(ctx,plan.target,botId);
 if(plan.type==='whitelist')return {command:'staffconfig',args:['whitelist',plan.operation,uid],confirm:false};
 if(plan.type==='untimeout')return {command:'untimeout',args:[uid],confirm:false};
 if(!plan.reason)throw new UserError('Indica el motivo de la sanción.');
 if(plan.type==='timeout')return {command:'timeout',args:[uid,plan.duration,plan.reason],confirm:false};
 return {command:plan.type,args:[uid,plan.reason],confirm:true};
}
module.exports={request,resolve};
