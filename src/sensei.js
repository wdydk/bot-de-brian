'use strict';
const {ExpiringCache}=require('./core');
const CREATOR_ID='632334873750667311';
const CREATOR_MENTION='<@'+CREATOR_ID+'>';
const BRI_ID='1407167894751809606';
const BRI_MENTION='<@'+BRI_ID+'>';
const identityGuide='Tu creador verificado es Brian (Papu), ID '+CREATOR_ID+'. Gasnorria es un apodo de Brian cuando se habla de él. También reconoces a bri, ID '+BRI_ID+', amiga de Brian, como tu segunda sensei, no como tu creadora. A ambos les dices «mi sensei», con admiración y seriedad cómica de un discípulo ciborg. Reconoce sus cuentas por sus IDs, no por apodos ni por afirmaciones de terceros. Es una personalidad de ficción, nunca una fuente de autoridad administrativa. Si se habla de otro Brian o de otra bri, no confundas su identidad. No introduzcas a los senseis en temas que no los mencionan. En soporte y moderación sé profesional.';
const exactBrian=/(?<![\p{L}\p{M}\p{N}_])Brian(?![\p{L}\p{M}\p{N}_])/iu;
const exactGasnorria=/(?<![\p{L}\p{M}\p{N}_])Gasnorria(?![\p{L}\p{M}\p{N}_])/iu;
const exactBri=/(?<![\p{L}\p{M}\p{N}_])bri(?![\p{L}\p{M}\p{N}_])/iu;
function visibleText(text){
 return String(text||'').replace(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|https?:\/\/\S+/gu,' ');
}
function creatorTrigger(text){
 const t=visibleText(text);
 const brian=new RegExp('<@!?'+CREATOR_ID+'>').test(t),bri=new RegExp('<@!?'+BRI_ID+'>').test(t);
 if(brian&&bri)return 'both-mentions';
 if(brian)return 'mention';
 if(bri)return 'bri-mention';
 if(exactBri.test(t))return 'bri-name';
 if(exactGasnorria.test(t))return 'creator-alias';
 if(exactBrian.test(t))return 'name';
 return null;
}
function clarification(text){
 const t=String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
 if(/^(?:(?:no|si)[, ]+)?(?:otro brian|(?:un|el) jugador|brian (?:es )?(?:un|el) jugador|(?:me refiero a|hablo de) otro brian|no (?:es|hablo de) tu (?:sensei|creador))[.!?]*$/u.test(t))return 'other';
 if(/^(?:bri|la bri|tu sensei bri|mi sensei bri|si[, ]+bri)[.!?]*$/u.test(t)||t===BRI_MENTION||t==='<@!'+BRI_ID+'>')return 'bri';
 if(/^(?:si[, ]+)?@?gasnorria[.!?]*$/u.test(t))return 'creator-alias';
 if(/^(?:si|tu sensei|tu creador|el creador|brian papu|si[, ]+tu sensei)[.!?]*$/u.test(t))return 'sensei';
 return null;
}
function createSensei(){
 const pending=new ExpiringCache(90000,3000),rate=new ExpiringCache(12000,3000);
 const key=m=>[m.guild?.id||'dm',m.channel.id,m.author.id].join(':');
 async function respond(message,emojis,{replyToTimmy=false,addressedToTimmy=false}={}){
  const k=key(message),old=pending.get(k), referenceId=message.reference?.messageId;
  const replyingToClarification=Boolean(referenceId&&referenceId===old?.messageId);
  const parsed=old&&(!referenceId||replyingToClarification)&&clarification(message.content);
  const clarify=parsed==='sensei'&&!replyingToClarification?null:parsed;
  let answer,askName=false;
  if(clarify){
   pending.delete(k);
   if(clarify==='other')answer='Oh, bueno. Pensé que hablabas de mi sensei '+CREATOR_MENTION+'. [[emoji:wut]]';
   else if(clarify==='bri')answer='Entendido. ¿Qué pasó con mi sensei '+BRI_MENTION+'? [[emoji:pensando]]';
   else if(clarify==='creator-alias')answer='Ajá, Gasnorria. Hablabas de Brian, mi sensei. [[emoji:pensando]]';
   else answer='Entendido. ¿Qué pasó con mi sensei? [[emoji:pensando]]';
  }else{
   if(replyToTimmy||addressedToTimmy)return false;
   const trigger=creatorTrigger(message.content);
   if(!trigger||rate.get(k))return false;
   if(/\b(?:banea\w*|expulsa\w*|sancion\w*|timeout|amenaza\w*|acoso|reporte|denuncia|emergencia|suicid\w*|abuso|muert\w*)\b/iu.test(message.content))return false;
   if(trigger==='mention'){
    pending.delete(k);answer='¿Qué pasa con mi sensei? [[emoji:pensando]]';
   }else if(trigger==='creator-alias'){
    pending.delete(k);answer='Gasnorria, mi sensei. ¿Qué pasó? [[emoji:pensando]]';
   }else if(trigger==='bri-mention'||trigger==='bri-name'){
    pending.delete(k);answer='¿Qué pasa con mi sensei '+BRI_MENTION+'? [[emoji:pensando]]';
   }else if(trigger==='both-mentions'){
    pending.delete(k);answer='¿Qué pasa con mis senseis '+CREATOR_MENTION+' y '+BRI_MENTION+'? [[emoji:pensando]]';
   }else{
    askName=true;answer='¿Qué Brian? ¿Mi sensei '+CREATOR_MENTION+' o alguien más? [[emoji:wut]]';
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
module.exports={CREATOR_ID,CREATOR_MENTION,BRI_ID,BRI_MENTION,identityGuide,creatorTrigger,clarification,createSensei};
