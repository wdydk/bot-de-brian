'use strict';
const {UserError}=require('./core');
const {clean}=require('./admin-conversation');
const API='https://emoji.gg/api';
const LIMIT=12*1024*1024, TTL=3600000;
const normalize=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/([a-z0-9])([A-Z])/gu,'$1 $2').toLowerCase().replace(/[^a-z0-9]+/gu,' ').trim();
const aliases={morado:['purple','violet','lavender'],morados:['purple','violet','lavender'],rosa:['pink','rose'],rosados:['pink','rose'],rojo:['red'],azul:['blue'],negro:['black'],blanco:['white'],estrellas:['star','sparkle'],estrella:['star','sparkle'],corazones:['heart','love'],corazon:['heart','love'],corona:['crown'],coronas:['crown'],escudo:['shield'],gato:['cat'],gatos:['cat'],luna:['moon'],flores:['flower','rose'],roles:['role','badge','rank'],verificacion:['check','verified'],aesthetic:['aesthetic','flower','sparkle','heart'],anime:['anime','kawaii']};
function request(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));
 if(t===null)return null;
 const m=/^(?:busca(?:me)?|encuentra(?:me)?|recomienda(?:me)?)\s+(?:unos?\s+)?emojis\s+(?:(?:de|para|con estilo)\s+)?(.+?)(?:\s+en\s+emoji\.gg)?[.!]?$/iu.exec(t);
 if(!m||m[1].length>100||!normalize(m[1]))return null;
 return m[1];
}
const colors={purple:['purple','purples','violet','lavender','morado','morados','morada','moradas','purpura','lila','violeta'],red:['red','reds','rojo','rojos','roja','rojas','crimson','scarlet'],blue:['blue','blues','azul','azules','cyan'],pink:['pink','rose','rosa','rosas','rosado','rosados','rosada','rosadas'],black:['black','negro','negros','negra','negras'],white:['white','blanco','blancos','blanca','blancas'],green:['green','verde','verdes'],yellow:['yellow','amarillo','amarillos','amarilla','amarillas'],gold:['gold','golden','dorado','dorados','dorada','doradas']};
const themes={star:['star','stars','estrella','estrellas','sparkle','sparkles','twinkle','twinkles'],crown:['crown','crowns','corona','coronas','tiara','tiaras'],heart:['heart','hearts','corazon','corazones'],shield:['shield','shields','escudo','escudos'],moon:['moon','moons','luna','lunas'],cat:['cat','cats','gato','gatos'],flower:['flower','flowers','flor','flores'],anime:['anime','kawaii'],aesthetic:['aesthetic'],role:['role','roles','badge','badges','rank','ranks'],verified:['check','verified','verificacion']};
const words=s=>{
 const set=new Set(normalize(s).split(' ').filter(Boolean));
 // Recognize complete joined colour/subject names, never arbitrary substrings.
 for(const token of [...set]){
  for(const c of Object.keys(colors))for(const k of Object.keys(themes)){
   if(token===c+k||token===k+c){set.add(c);set.add(k);}
  }
 }
 return set;
};
const has=(set,values)=>values.some(x=>set.has(x));
function facets(query){
 const q=words(query);
 const subjects=Object.keys(themes).filter(k=>has(q,themes[k]));
 return {colors:Object.keys(colors).filter(k=>has(q,colors[k])),themes:subjects.some(k=>k!=='aesthetic')?subjects.filter(k=>k!=='aesthetic'):subjects};
}
function imageURL(value){
 try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^(?:cdn\d*\.|www\.)?emoji\.gg$/u.test(u.hostname)&&/^\/emojis\/[A-Za-z0-9_.%-]+\.(?:png|gif|webp|jpe?g)$/iu.test(u.pathname))return u.href;}catch{}
 return null;
}
function select(items,query,limit=8){
 const q=facets(query), tokens=[...words(query)].filter(x=>x.length>=2&&!['de','del','la','las','los','el','en','con','para','que','sean','estilo','bonitos','emoji','emojis','y','o','and','or'].includes(x)).slice(0,8);
 if(!tokens.length)return [];
 const choices=[];
 for(const item of items){
  if(!item||typeof item.slug!=='string'||!/^[0-9]+[_-][A-Za-z0-9_-]{1,100}$/u.test(item.slug)||typeof item.title!=='string')continue;
  const name=item.title.replace(/[^a-zA-Z0-9_ -]/gu,'').trim().slice(0,64);
  if(!name)continue;
  const primary=words(item.title+' '+item.slug);
  const meta=[item.description,item.tags,item.keywords].flat(2).filter(x=>typeof x==='string').join(' ').slice(0,2000);
  const all=words(item.title+' '+item.slug+' '+meta);
  const matchedColors=q.colors.filter(k=>has(all,colors[k])),matchedThemes=q.themes.filter(k=>has(all,themes[k]));
  if(q.colors.length&&!matchedColors.length||q.themes.length&&!matchedThemes.length)continue;
  // Require the named subject in title or tags, not merely a substring such as "stare".
  const score=matchedColors.length*4+matchedThemes.length*4+q.colors.filter(k=>has(primary,colors[k])).length*3+q.themes.filter(k=>has(primary,themes[k])).length*3+tokens.reduce((s,k)=>s+(has(all,[k,...(aliases[k]||[])])?1:0),0);
  if(score)choices.push({name,slug:item.slug,score,url:'https://emoji.gg/emoji/'+encodeURIComponent(item.slug),image:imageURL(item.image),colors:matchedColors,themes:matchedThemes});
 }
 const seen=new Set();
 const sorted=choices.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).filter(x=>{const k=normalize(x.name);if(seen.has(k))return false;seen.add(k);return true;});
 const result=[];
 // Give each requested subject and color a representative before filling the list.
 for(const theme of q.themes){const hit=sorted.find(x=>x.themes.includes(theme)&&!result.includes(x));if(hit)result.push(hit);}
 for(const color of q.colors){if(result.some(x=>x.colors.includes(color)))continue;const hit=sorted.find(x=>x.colors.includes(color)&&!result.includes(x));if(hit)result.push(hit);}
 return [...result,...sorted.filter(x=>!result.includes(x))].slice(0,limit);
}
function localSuggestions(emojis,query){
 const candidates=(emojis||[]).filter(e=>e.available!==false&&/^\d{17,20}$/u.test(e.id||'')&&/^[a-zA-Z0-9_]{2,32}$/u.test(e.name||''));
 const rows=select(candidates.map(e=>({title:e.name,slug:e.id+'_'+e.name})),query,12);
 return localMatches(rows,candidates).filter(x=>x.local);
}
function searchQuery(text){
 const q=facets(text);
 return [...q.colors,...q.themes].join(' ');
}
// Small, manually verified reference list, not fabricated API results.
const references=[
 {title:'red_star',slug:'4559-red-star',image:'https://cdn3.emoji.gg/emojis/4559-red-star.png'},
 {title:'blue_star',slug:'1105-blue-star',image:'https://cdn3.emoji.gg/emojis/1105-blue-star.png'}
];
function referenceFallback(rows,query,limit=8){
 const q=facets(query),result=[...rows];
 for(const candidate of select(references,query)){
  if(!candidate.colors.length||!candidate.themes.length)continue;
  if(result.some(x=>x.slug===candidate.slug))continue;
  if(candidate.colors.some(c=>q.colors.includes(c)&&candidate.themes.some(k=>q.themes.includes(k)&&!result.some(x=>x.colors.includes(c)&&x.themes.includes(k))))){
   result.unshift({...candidate,reference:true});
  }
 }
 return result.slice(0,limit);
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
  let rows;
  try{rows=select(await this.load(),query);}catch(error){
   rows=referenceFallback([],query);
   if(!rows.length)throw error;
  }
  rows=referenceFallback(rows,query);
  let local=[];
  try{const emojis=await guild.emojis.fetch();local=[...emojis.values()];}catch{}
  return localMatches(rows,local);
 }
}
function describe(rows){
 return rows.map(x=>(x.local||'✦')+' **'+x.name+'** · [Ver y descargar]('+x.url+')'+(x.local?' · disponible en el servidor':'')).join('\n');
}
module.exports={EmojiFinder,request,select,localMatches,describe,facets,searchQuery,localSuggestions,imageURL,referenceFallback};
