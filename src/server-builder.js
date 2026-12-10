'use strict';
const {ChannelType}=require('discord.js');
const {P}=require('./permissions');
const {UserError}=require('./core');
const {clean,profiles,parseCreate}=require('./admin-conversation');
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
function request(text,options={}){
 const t=clean(text,options.botId,Boolean(options.requireAddress));if(t===null)return null;
 const f=fold(t).replace(/^[¿¡]+/u,'');
 if(/^(?:no|como|que|cual|explica|dime|imagina|si|ejemplo)\b/u.test(f))return null;
 const verb=/\b(?:crea\w*|haz\w*|arma\w*|disena\w*|monta\w*|organiza\w*|configura\w*|quiero)\b/u;
 if(!verb.test(f))return null;
 if(/\b(?:servidor|server)\b/u.test(f)&&(/\b(?:competitiv\w*|tsb|the strongest battlegrounds|gaming|comunidad|community|soporte|support|estructura|plantilla)\b/u.test(f)||/\b(?:canales?|categorias?)\b/u.test(f)&&/\broles?\b/u.test(f))){
  // Do not mistake a request for a single channel/role in a server for a whole server.
  if(/\b(?:crea\w*|haz\w*|configura\w*)\s+(?:un\s+|una\s+|el\s+|la\s+)?(?:canal|rol|categoria)\b[^\n]*\b(?:en|del|de mi)\s+(?:mi\s+|el\s+|este\s+)?(?:servidor|server)\b/u.test(f))return null;
  if(!/\b(?:servidor|server)\s+(?:competitiv\w*|de\b|gaming|community|comunitari\w*|profesional|completo|con\b|minimalista|aesthetic|nuevo)/u.test(f)&&!/\b(?:estructura|plantilla)\s+(?:del?|para)\s+(?:el\s+)?(?:servidor|server)/u.test(f))return null;
  return {kind:'server',theme:/\b(?:soporte|support)\b/u.test(f)&&!/\b(?:competitiv\w*|tsb)\b/u.test(f)?'support':/\b(?:competitiv\w*|tsb|the strongest battlegrounds)\b/u.test(f)?'competitive':'community',reuse:/\b(?:reutiliza\w*|aprovecha\w*|sin duplicar|canales existentes)\b/u.test(f),style:/\b(?:aesthetic|estetico|decorado|elegante|unicode|simbolos|letras bonitas)\b/u.test(f)?'aesthetic':/\b(?:gamer|gaming|emojis)\b/u.test(f)?'gaming':'minimal',text:t};
 }
 const simple=/^(?:crea(?:me)?|haz(?:me)?|(?:me )?puedes crear(?:me)?|quiero crear)\s+(?:un\s+)?rol\s+(?:(?:llamad[oa]|de nombre|que se llame)\s+)?(staff|mod|moderador|referee|arbitro|member|miembro|admin|administrador|helper|support|soporte)[.!]?$/u.exec(f);
 if(simple){const key=simple[1];return {kind:'role',name:({staff:'Staff',mod:'Mod',moderador:'Moderador',referee:'Referee',arbitro:'Árbitro',member:'Member',miembro:'Miembro',admin:'Admin',administrador:'Administrador',helper:'Helper',support:'Support',soporte:'Soporte'})[key],preset:key};}
 const named=parseCreate(t);
 if(named?.preset)return {kind:'role',name:named.name,preset:named.preset};
 return null;
}
const rolePermissions=k=>['staff','helper','support','soporte'].includes(k)?(k==='staff'?[...profiles.staff]:[]):['mod','moderador'].includes(k)?[...profiles.mod]:[];
const role=(name,preset,color)=>({type:'create_role',name,permissions:rolePermissions(preset),...(color?{color}: {})});
const read=['ViewChannel','ReadMessageHistory'],write=[...read,'SendMessages'],voice=['ViewChannel','Connect','Speak'];
const access=(role,permissions)=>({role,permissions});
const palette={Admin:0xc084fc,Moderator:0x60a5fa,Staff:0x34d399,Referee:0xfbbf24,Member:0x94a3b8};
function names(style){
 const marks={INFORMATION:'✦',COMMUNITY:'✧',COMPETITIVE:'⚔',STAFF:'◆',VOICE:'♫',SUPPORT:'◇'};
 const cat=n=>style==='minimal'?n:style==='aesthetic'?'〔 '+marks[n]+' 〕 '+n:marks[n]+' '+n;
 const ch=(n,category)=>style==='aesthetic'?'・'+n:style==='gaming'?(marks[category]||'✦')+'・'+n:n;
 return {cat,ch};
}
function build(spec,inventory={roles:[],channels:[]}){
 if(spec.kind==='role'){
  if(['admin','administrador'].includes(spec.preset))throw new UserError('Por seguridad no crearé un rol con Administrador automáticamente. El dueño debe configurar esa autoridad de forma explícita. Puedo crear un rol de coordinación sin privilegios si lo pides.');
  return {kind:'plan',actions:[role(spec.name,spec.preset)]};
 }
 // Exact custom layouts are not silently replaced by presets. The supplied example matches this layout.
 const f=fold(spec.text);
 const hasList=/\n\s*[-*]\s+\S/u.test(spec.text);
 const standardList=['welcome','rules','announcements','general','media','suggestions','rankings','match-results','challenges','player-profiles','tournaments','staff-chat','referee-chat','moderation-logs','1v1 arena','training'];
 if(hasList&&!(spec.theme==='competitive'&&standardList.every(n=>f.includes(n))))throw new UserError('Veo una lista personalizada. Este constructor tiene plantillas completas, pero no voy a sustituir tu lista exacta por una distinta. Pide una estructura competitiva, comunidad o soporte sin lista, o crea los canales personalizados en grupos.');
 if(/\b(?:borra\w*|elimina\w*|reemplaza\w*|renombra\w*|mueve\w*)\b/u.test(f)&&!/\b(?:no|sin)\s+(?:borra\w*|elimina\w*|reemplaza\w*|renombra\w*|mueve\w*)\b/u.test(f))throw new UserError('El constructor solo añade elementos; no elimina ni modifica los existentes.');
 const {cat,ch}=names(spec.style),actions=[],usedRoles=new Set(inventory.roles.map(r=>fold(r.name))),usedChannels=new Set(inventory.channels.map(c=>fold(c.name)));
 const unique=(name,set)=>{let n=name,i=2;while(set.has(fold(n)))n=name+'-'+i++;set.add(fold(n));return n;};
 function planRole(n,k,color){
  const expected=rolePermissions(k);
  const matches=inventory.roles.filter(r=>fold(r.name)===fold(n));
  if(spec.reuse&&matches.length){
   const bits=expected.reduce((value,key)=>value|P[key],0n);
   const r=matches[0];
   if(matches.length!==1||r.managed||r.permissions?.bitfield!==bits&&!(n==='Admin'&&r.permissions?.has(P.Administrator)))throw new UserError('El rol '+n+' coincide por nombre pero su autoridad es distinta o ambigua. Revisa los roles antes de aplicar.');
   actions.push({type:'reuse_role',role:r.id,name:r.name,expectedBits:String(r.permissions.bitfield)});
   return r.id;
  }
  const label=unique(n,usedRoles);actions.push(role(label,k,color));return label;
 }
 const roleNames={};
 for(const [n,k] of [['Admin','label'],['Moderator','mod'],['Staff','staff'],['Member','member'],...(spec.theme==='competitive'?[['Referee','referee']]:[])]){
  roleNames[n]=planRole(n,k,palette[n]);
 }
 if(spec.theme==='competitive'){
  for(let i=1;i<=3;i++)planRole('Top '+i,'member',[0xfbbf24,0xcbd5e1,0xcd7f32][i-1]);
  const phases=/\bphase\s*1\s+hasta\s+phase\s*5\b/u.test(f)?[1,2,3,4,5]:[0,1,2,3,4];
  for(const i of phases)planRole('Phase '+i,'member',[0xf59e0b,0xef4444,0x8b5cf6,0x3b82f6,0x22c55e,0x94a3b8][i]);
 }
 const a=(n,p)=>access(roleNames[n],p),team=['Staff','Moderator','Admin'],staff=team.map(n=>a(n,write)),ref=spec.theme==='competitive'?[a('Referee',write),...team.map(n=>a(n,write))]:staff;
 const selected=new Set();
 const existing=(name,type,parent)=>{
  if(!spec.reuse)return null;
  // A text channel and a voice channel can legitimately share the same name.
  const matches=inventory.channels.filter(c=>c.type===type&&fold(c.name)===fold(name)&&!selected.has(c.id));
  if(!matches.length)return null;
  const preferred=type===ChannelType.GuildCategory||/^\d{17,20}$/u.test(parent||'')?matches.filter(c=>(c.parentId||null)===(parent||null)):[];
  const candidates=preferred.length?preferred:matches;
  if(candidates.length!==1)throw new UserError('Canal existente ambiguo: '+name+'. Coinciden '+candidates.map(c=>'<#'+c.id+'>').join(', ')+'. Indica cuál conservar o renombra el duplicado antes de repetir.');
  const found=candidates[0];selected.add(found.id);
  // Keep in its current category even when the template proposes a different one.
  actions.push({type:'reuse_channel',channel:found.id,expectedType:type,expectedName:found.name,expectedParent:found.parentId||null});
  return found.id;
 };
 const category=(n,privateAccess=null)=>{
  const reused=existing(cat(n),ChannelType.GuildCategory,null);if(reused)return reused;
  const name=unique(cat(n),usedChannels);
  actions.push({type:'create_channel',name,channelType:'category',visibility:privateAccess?'private':'public',access:privateAccess||[],category:null,topic:''});return name;
 };
 const channel=(n,parent,group,opts={})=>{
  const reused=existing(ch(n,group),opts.voice?ChannelType.GuildVoice:ChannelType.GuildText,parent);if(reused)return;
  const name=unique(ch(n,group),usedChannels);
  actions.push({type:'create_channel',name,channelType:opts.voice?'voice':'text',visibility:opts.access?'private':opts.readonly?'readonly':'public',access:opts.access||[],category:parent,topic:opts.voice?'':(opts.topic||'')});
 };
 const info=category('INFORMATION');for(const n of ['welcome','rules','announcements'])channel(n,info,'INFORMATION',{readonly:true,topic:n==='welcome'?'Bienvenida y orientación':n==='rules'?'Reglas de la comunidad':'Anuncios oficiales'});
 const community=category('COMMUNITY');for(const n of ['general','media','suggestions'])channel(n,community,'COMMUNITY');
 if(spec.theme==='competitive'){
  const comp=category('COMPETITIVE');
  for(const n of ['rankings','match-results','challenges','player-profiles','tournaments'])channel(n,comp,'COMPETITIVE',{readonly:['rankings','match-results'].includes(n)});
 }else if(spec.theme==='support'){
  const support=category('SUPPORT');channel('help',support,'SUPPORT');channel('faq',support,'SUPPORT',{readonly:true});
 }
 const staffCat=category('STAFF',ref);
 channel('staff-chat',staffCat,'STAFF',{access:staff});
 if(spec.theme==='competitive')channel('referee-chat',staffCat,'STAFF',{access:ref});
 channel('moderation-logs',staffCat,'STAFF',{access:team.map(n=>a(n,read))});
 const v=category('VOICE');
 for(const n of spec.theme==='competitive'?['General','1v1 Arena','Training']:['General','Lounge'])channel(n,v,'VOICE',{voice:true});
 return {kind:'plan',builder:true,actions};
}
module.exports={request,build,rolePermissions,names};
