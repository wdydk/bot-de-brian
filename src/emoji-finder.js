'use strict';
const {UserError}=require('./core');
const {clean}=require('./admin-conversation');
const API='https://emoji.gg/api';
const LIMIT=12*1024*1024, TTL=3600000;
const normalize=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/gu,' ').trim();
const aliases={morado:['purple','violet','lavender'],morados:['purple','violet','lavender'],rosa:['pink','rose'],rosados:['pink','rose'],rojo:['red'],azul:['blue'],negro:['black'],blanco:['white'],estrellas:['star','sparkle'],estrella:['star','sparkle'],corazones:['heart','love'],corazon:['heart','love'],corona:['crown'],coronas:['crown'],escudo:['shield'],gato:['cat'],gatos:['cat'],luna:['moon'],flores:['flower','rose'],roles:['role','badge','rank'],verificacion:['check','verified'],aesthetic:['aesthetic','flower','sparkle','heart'],anime:['anime','kawaii']};
function request(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));
 if(t===null)return null;
 const m=/^(?:busca(?:me)?|encuentra(?:me)?|recomienda(?:me)?)\s+(?:unos?\s+)?emojis\s+(?:(?:de|para|con estilo)\s+)?(.+?)(?:\s+en\s+emoji\.gg)?[.!]?$/iu.exec(t);
 if(!m||m[1].length>100||!normalize(m[1]))return null;
 return m[1];
}
function select(items,query,limit=8){
 const tokens=normalize(query).split(' ').filter(x=>x.length>=2&&!['de','del','la','las','los','el','en','con','para','que','sean','estilo','bonitos','emoji','emojis'].includes(x)).slice(0,8);
 if(!tokens.length)return [];
 const choices=[];
 for(const item of items){
  if(!item||typeof item.slug!=='string'||!/^[0-9]+[_-][A-Za-z0-9_-]{1,100}$/u.test(item.slug)||typeof item.title!=='string')continue;
  const name=item.title.replace(/[^a-zA-Z0-9_ -]/gu,'').trim().slice(0,64);
  if(!name)continue;
  const t=normalize(item.title+' '+item.slug);
  const score=tokens.reduce((s,k)=>s+([k,...(aliases[k]||[])].some(word=>t.includes(word))?1:0),0);
  if(score)choices.push({name,slug:item.slug,score,url:'https://emoji.gg/emoji/'+encodeURIComponent(item.slug)});
 }
 const seen=new Set();
 return choices.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).filter(x=>{const k=normalize(x.name);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,limit);
}
function localMatches(rows,emojis){
 const key=s=>normalize(s).replaceAll(' ','');
 const map=new Map();
 for(const e of emojis||[]){
  if(e.available===false||!e.id||!/^\d{17,20}$/u.test(e.id)||!/^[a-zA-Z0-9_]{2,32}$/u.test(e.name||''))continue;
  const k=key(e.name);if(!map.has(k))map.set(k,e);else map.set(k,null);
 }
 return rows.map(x=>{const e=map.get(key(x.name));return {...x,local:e?'<'+(e.animated?'a':'')+':'+e.name+':'+e.id+'>':null};});
}
class EmojiFinder{
 constructor(fetcher=fetch){this.fetcher=fetcher;this.cache=null;this.pending=null;}
 async load(){
  if(this.cache&&this.cache.until>Date.now())return this.cache.items;
  if(this.pending)return this.pending;
  this.pending=(async()=>{
   const res=await this.fetcher(API,{signal:AbortSignal.timeout(10000),redirect:'error',headers:{accept:'application/json'}});
   if(!res.ok||!res.body)throw new UserError('Emoji.gg no está disponible ahora.');
   const reader=res.body.getReader();let size=0;const parts=[];
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>LIMIT){await reader.cancel();throw new UserError('El catálogo de Emoji.gg excede el límite.');}parts.push(Buffer.from(value));}}finally{reader.releaseLock();}
   const items=JSON.parse(Buffer.concat(parts).toString('utf8'));
   if(!Array.isArray(items)||items.length>20000)throw new UserError('Emoji.gg devolvió un catálogo inesperado.');
   this.cache={items,until:Date.now()+TTL};return items;
  })();
  try{return await this.pending;}catch(error){if(this.cache)return this.cache.items;throw new UserError('No pude consultar Emoji.gg. Puedes buscar manualmente en https://emoji.gg/.');}finally{this.pending=null;}
 }
 async find(query,guild){
  const rows=select(await this.load(),query);
  let local=[];
  try{const emojis=await guild.emojis.fetch();local=[...emojis.values()];}catch{}
  return localMatches(rows,local);
 }
}
function describe(rows){
 return rows.map(x=>(x.local||'✦')+' **'+x.name+'** · [Ver y descargar]('+x.url+')'+(x.local?' · disponible en el servidor':'')).join('\n');
}
module.exports={EmojiFinder,request,select,localMatches,describe};
