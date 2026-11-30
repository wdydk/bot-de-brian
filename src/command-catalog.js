'use strict';
// The live dispatcher and slash registration are the source of truth, not AI memory.
const {CREATOR_ID}=require('./sensei');
const GUIDE = 'Para recomendar comandos, usa únicamente las entradas del CATÁLOGO VERIFICADO. Copia el nombre completo (incluido el comando padre y subcomando), respeta el prefijo y los argumentos documentados; nunca inventes abreviaturas, opciones ni rutas slash. Usa ejemplos entre comillas invertidas. No conviertas un subcomando en un comando independiente. Si el catálogo no permite confirmar la sintaxis o el acceso, dilo y recomienda >help. Los permisos y requisitos finales siempre se comprueban al ejecutar.';
const serverActions={
 check:'>serverpro check',staff:'>serverpro staff [7|30]',history:'>serverpro history @usuario',design:'>serverpro design community|competitive|support',backup:'>serverpro backup create|list|export|preview|restore'
};
const tsbActions={
 help:'>tsb help',top:'>tsb top',vs:'>tsb vs @jugador1 @jugador2',leave:'>tsb leave',join:'>tsb join',invite:'>tsb invite [@rival]',swap:'>tsb swap [marcador solicitante-rival]',add:'>tsb add 1 @usuario',remove:'>tsb remove @usuario',score:'>tsb score @jugador1 @jugador2 10-7 [nota]',phase:'>tsb phase 1 low weak @usuario',syncroles:'>tsb syncroles @usuario',publish:'>tsb publish',reset:'>tsb reset @usuario CONFIRMAR',clearboard:'>tsb clearboard CONFIRMAR',deletematch:'>tsb deletematch ID CONFIRMAR'
};
function catalog({definitions,slashDefinitions,ctx,cfg,ticket,canShow,canConfigure,isAdmin}){
 const owner=!!ctx.guild&&ctx.user.id===ctx.guild.ownerId;
 const access={...ctx,delegatedRoles:cfg?.delegatedRoles,supportRole:cfg?.supportRole,staffPolicy:cfg?.staffPolicy,snipeRole:cfg?.snipeRole};
 const prefix=new Map(),slash=new Map(),lines=[];
 const add=(name,usage,description,aliases=[])=>{
  const entry={name,usage,description};
  prefix.set(name,entry);for(const alias of aliases)prefix.set(alias,entry);
  lines.push(usage+' — '+description+(aliases.length?' (alias de prefijo: '+aliases.map(a=>'>'+a).join(', ')+')':''));
 };
 for(const d of definitions){
  if(!canShow(d,access,ticket))continue;
  if(ctx.guild&&ctx.channel?.isThread?.()&&!['help','ping','ask','forget','privacy','sorteos'].includes(d.name))continue;
  if(d.name==='serverpro'&&!canConfigure(ctx.member,ctx.guild,cfg))continue;
  if(d.name==='serverpro'){
   add(d.name,Object.entries(serverActions).filter(([k])=>k!=='backup'||owner).map(([,v])=>v).join(' ; ')+(owner?' ; >serverpro backup export ID ; >serverpro backup preview ID ; >serverpro backup restore ID CONFIRMAR':''),d.description,d.aliases);
  }else add(d.name,d.usage,d.description,d.aliases);
 }
 if(ctx.user.id===CREATOR_ID)add('filtros','>filtros on|off','Preferencia de conversación del creador');
 const allowedTsb=new Set();
 if(ctx.guild&&!ctx.channel?.isThread?.()){
  const referee=cfg?.tsb?.refereeRole&&cfg.tsb.refereeRole!==ctx.guild.id&&ctx.member?.roles?.cache?.has(cfg.tsb.refereeRole);
  ['help','top','vs','leave','join'].forEach(x=>allowedTsb.add(x));
  if(ticket?.competitive){allowedTsb.add('invite');if(referee)allowedTsb.add('swap');}
  if(referee)['add','remove','score','phase','syncroles'].forEach(x=>allowedTsb.add(x));
  if(isAdmin(ctx.member,ctx.guild))allowedTsb.add('publish');
  if(owner)['reset','clearboard','deletematch'].forEach(x=>allowedTsb.add(x));
  add('profile','>profile [@usuario]','Perfil TSB y vinculación Roblox');
  add('tsb',[...allowedTsb].map(x=>tsbActions[x]).join(' ; '),'TSB Competitive. Requiere módulo habilitado para la mayoría de acciones.');
  if(referee)add('phase','>phase 1 low weak @usuario','Asignar fase, nivel y fuerza (árbitros)');
 }
 if(cfg){
  for(const name of Object.keys(cfg.custom||{}))if(!prefix.has(name)&&/^[a-z0-9-]{1,24}$/.test(name))add(name,'>'+name,'Respuesta personalizada de este servidor');
  if(prefix.has('timeout'))for(const [name,action] of Object.entries(cfg.customActions||{}))if(!prefix.has(name)&&action?.type==='timeout'&&/^[a-z0-9-]{1,24}$/.test(name))add(name,'>'+name+' @usuario motivo','Timeout personalizado; se comprueban permisos al ejecutar');
 }
 for(const def of slashDefinitions){
  const subs=def.options?.filter(o=>o.type===1)||[];
  if(subs.length){
   for(const sub of subs){
    if(def.name==='tsb'?!allowedTsb.has(sub.name):!prefix.has(sub.name))continue;
    const path=def.name+' '+sub.name;
    slash.set(path,{name:path,usage:'/'+path,description:sub.description});
    lines.push('/'+path+slashOptions(sub.options));
   }
  }else if(prefix.has(def.name)){
   slash.set(def.name,{name:def.name,usage:'/'+def.name,description:def.description});
   lines.push('/'+def.name+slashOptions(def.options));
  }
 }
 return {prefix,slash,lines,allowedTsb,owner};
}
function slashOptions(options=[]){return options.map(o=>' '+o.name+':'+(o.required?'<'+o.description+'>':'['+o.description+']')).join('');}
function guide(c){return GUIDE+'\nCATÁLOGO VERIFICADO (sintaxis de prefijo y slash; las etiquetas de argumentos son descriptivas):\n'+c.lines.join('\n');}
// Check emitted command references, including Markdown and plain text. URLs and
// Discord mentions do not match the left boundary. Never execute generated text.
function validateAnswer(answer,c){
 if(typeof answer!=='string'||!answer)return answer;
 const invalid=[];
 const re=/(^|[\s`("'«])([>/])([a-z0-9][a-z0-9-]*)(?:[ \t]+([a-z][a-z0-9-]*))?/gimu;
 for(const match of answer.matchAll(re)){
  const [, ,marker,rootRaw,subRaw]=match,root=rootRaw.toLowerCase(),sub=subRaw?.toLowerCase();
  const tail=answer.slice(match.index+match[0].length);
  const next=tail.match(/^[ \t]+([a-z][a-z0-9-]*)/i)?.[1]?.toLowerCase();
  if(marker==='/'){
   if(c.slash.has(root))continue;
   if(sub&&c.slash.has(root+' '+sub))continue;
   invalid.push({root,marker,sub});continue;
  }
  const e=c.prefix.get(root);
  if(!e){invalid.push({root,marker,sub});continue;}
  if(e.name==='serverpro'&&sub&&(!Object.hasOwn(serverActions,sub)||(sub==='backup'&&(!c.owner||(next&&!['create','list','export','preview','restore'].includes(next))))||(sub==='design'&&next&&!['community','competitive','support'].includes(next))))invalid.push({root,marker,sub});
  if(e.name==='tsb'&&sub&&!c.allowedTsb.has(sub))invalid.push({root,marker,sub});
 }
 if(!invalid.length)return answer;
 // Only deterministic, explicitly documented repairs; no fuzzy executable guesses.
 if(invalid.length===1&&invalid[0].marker==='>'&&invalid[0].root==='design'&&['competitive','community','support'].includes(invalid[0].sub)&&c.prefix.has('serverpro')){
  return 'El comando correcto es `>serverpro design '+invalid[0].sub+'`. Timmy mostrará una vista previa para que confirmes los cambios.';
 }
 return 'No puedo confirmar la sintaxis o el acceso de todos los comandos de esa respuesta. Usa `>help` para consultar los comandos disponibles para ti. Si me dices qué función buscas, puedo ayudarte con el comando documentado.';
}
module.exports={catalog,guide,validateAnswer};
