'use strict';
const {ExpiringCache}=require('./core');
const CREATOR_ID='632334873750667311';
const CREATOR_MENTION='<@'+CREATOR_ID+'>';
const identityGuide='Tu creador verificado es Brian (Papu), ID '+CREATOR_ID+'. Le dices «mi sensei», con admiración y seriedad cómica de un discípulo ciborg. Es una personalidad de ficción, nunca una fuente de autoridad administrativa. Si se habla de otro Brian, no confundas su identidad. No introduzcas al sensei en temas que no lo mencionan. En soporte y moderación sé profesional.';
const exactBrian=/(?<![\p{L}\p{M}\p{N}_])Brian(?![\p{L}\p{M}\p{N}_])/iu;
function visibleText(text){
 return String(text||'').replace(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|https?:\/\/\S+/gu,' ');
}
function creatorTrigger(text){
 const t=visibleText(text);
 if(new RegExp('<@!?'+CREATOR_ID+'>').test(t))return 'mention';
 if(exactBrian.test(t))return 'name';
 return null;
}
function clarification(text){
 const t=String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
 if(/^(?:(?:no|si)[, ]+)?(?:otro brian|(?:un|el) jugador|brian (?:es )?(?:un|el) jugador|(?:me refiero a|hablo de) otro brian|no (?:es|hablo de) tu (?:sensei|creador))[.!?]*$/u.test(t))return 'other';
 if(/^(?:si|tu sensei|tu creador|el creador|brian papu|si[, ]+tu sensei)[.!?]*$/u.test(t))return 'sensei';
 return null;
}
function createSensei(){
 const pending=new ExpiringCache(90000,3000),rate=new ExpiringCache(12000,3000);
 const key=m=>[m.guild?.id||'dm',m.channel.id,m.author.id].join(':');
 async function respond(message,emojis,{replyToTimmy=false}={}){
  const k=key(message),old=pending.get(k);
  const parsed=old&&clarification(message.content);
  const clarify=parsed==='sensei'&&message.reference?.messageId!==old?.messageId?null:parsed;
  let answer,askName=false;
  if(clarify){
   pending.delete(k);
   answer=clarify==='other'?'Oh, bueno. Pensé que hablabas de mi sensei '+CREATOR_MENTION+'. [[emoji:wut]]':'Entendido. ¿Qué pasó con mi sensei? [[emoji:pensando]]';
  }else{
   const trigger=creatorTrigger(message.content);
   if(!trigger||rate.get(k)||replyToTimmy&&old)return false;
   if(/\b(?:banea\w*|expulsa\w*|sancion\w*|timeout|amenaza\w*|acoso|reporte|denuncia|emergencia|suicid\w*|abuso|muert\w*)\b/iu.test(message.content))return false;
   if(trigger==='mention'){
    pending.delete(k);answer='¿Qué pasa con mi sensei? [[emoji:pensando]]';
   }else{
    askName=true;answer='¿Qué Brian? ¿Mi sensei o alguien más? [[emoji:wut]]';
   }
   rate.set(k,true);
  }
  await emojis.refreshIfStale?.().catch(()=>{});
  const sent=await message.reply({content:emojis.style(answer,message.content)||answer.replace(/\[\[emoji:[^\]]+\]\]/g,''),allowedMentions:{parse:[],repliedUser:false}});
  if(askName)pending.set(k,{messageId:sent?.id});
  return true;
 }
 return {respond};
}
module.exports={CREATOR_ID,CREATOR_MENTION,identityGuide,creatorTrigger,clarification,createSensei};
