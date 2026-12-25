'use strict';
// The live dispatcher and slash registration are the source of truth, not AI memory.
const {reservedCustomNames, validCustomName} = require('./custom-commands');
const {CREATOR_ID}=require('./sensei');
const GUIDE = 'Para recomendar comandos, usa únicamente las entradas del CATÁLOGO VERIFICADO. Copia el nombre completo (incluido el comando padre y subcomando), respeta el prefijo y los argumentos documentados; nunca inventes abreviaturas, opciones ni rutas slash. Usa ejemplos entre comillas invertidas. No conviertas un subcomando en un comando independiente. Si el catálogo no permite confirmar la sintaxis o el acceso, dilo y recomienda >help. Los permisos y requisitos finales siempre se comprueban al ejecutar.';
const serverActions={
 check:'>serverpro check',security:'>serverpro security',test:'>serverpro test comando [@usuario]',analytics:'>serverpro analytics 7|30',staff:'>serverpro staff [7|30]',history:'>serverpro history @usuario',design:'>serverpro design community|competitive|support',backup:'>serverpro backup create|list|export|preview|restore'
};
const tsbActions={
 help:'>tsb help',torneo:'>tsb torneo ver | unir | salir',top:'>tsb top',vs:'>tsb vs @jugador1 @jugador2',leave:'>tsb leave',join:'>tsb join',invite:'>tsb invite [@rival]',swap:'>tsb swap [marcador solicitante-rival]',add:'>tsb add 1 @usuario',remove:'>tsb remove @usuario',score:'>tsb score @jugador1 @jugador2 10-7 [nota]',phase:'>tsb phase 1 low weak @usuario',syncroles:'>tsb syncroles @usuario',publish:'>tsb publish',reset:'>tsb reset @usuario CONFIRMAR',clearboard:'>tsb clearboard CONFIRMAR',deletematch:'>tsb deletematch ID CONFIRMAR'
};
// These member commands send private replies in Discord; their usage is public documentation.
const directoryReplies = new Set(['help','ticket','sorteos','cumple','rc','privacy','forget','emojis','spotify','tiktok','clips']);
const publicTsb = ['help', 'top', 'vs', 'leave', 'join', 'torneo'];

const tournamentPublic=['ver','unir','salir'];
const tournamentStaff=['crear','iniciar','resultado','match','quitar','cancelar'];
const tournamentAllowed=(op,manager,owner)=>tournamentPublic.includes(op)||manager&&tournamentStaff.includes(op)||owner&&op==='trasladar';
const tournamentUsage=(manager,owner=false)=>'>tsb torneo ver ; >tsb torneo unir ; >tsb torneo salir'+(manager?' ; >tsb torneo crear "nombre" 2-15 "premio" ; >tsb torneo iniciar ; >tsb torneo match @A vs @B winner=@B [10-0] ; >tsb torneo resultado <partida> <A-B> ; >tsb torneo quitar @jugador ; >tsb torneo cancelar CONFIRMAR':'')+(owner?' ; >tsb torneo trasladar CONFIRMAR (si se eliminó el canal)':'');
function competitiveEntries(actions, tournamentManager=false, owner=false) {
    return [
        {name:'profile', usage:'>profile [@usuario]', description:'Crea o consulta un perfil competitivo de Roblox.', category:'TSB'},
        {name:'tsb', usage:[...actions].map(action => action==='torneo'?tournamentUsage(tournamentManager,owner):tsbActions[action]).join(' ; '), tournamentManager, description:'The Strongest Battlegrounds competitivo.', category:'TSB'}
    ];
}

// Build the same prefix and slash indexes from the entries visible in this context.
function indexCommands(entries, slashDefinitions, allowedTsb = new Set(), owner = false) {
    const prefix = new Map(), slash = new Map(), lines = [];
    for (const entry of entries) {
        const aliases = entry.aliases || [];
        prefix.set(entry.name, entry);
        for (const alias of aliases) prefix.set(alias, entry);
        lines.push(entry.usage+' — '+entry.description+(aliases.length ? ' (alias de prefijo: '+aliases.map(a=>'>'+a).join(', ')+')' : ''));
    }
    function addSlash(path, key, definition) {
        const options = definition.options || [];
        slash.set(path, {name:path, key, usage:'/'+path, description:definition.description, options});
        lines.push('/'+path+slashOptions(options));
    }
    for (const def of slashDefinitions) {
        const subs = (def.options || []).filter(option => option.type === 1);
        const groups = (def.options || []).filter(option => option.type === 2);
        if(def.name==='tsb'&&!subs.length&&!groups.length&&allowedTsb.has('torneo')){
            const manager=prefix.get('tsb')?.tournamentManager;
            const options=def.options.map(o=>({...o,choices:o.choices?.filter(c=>o.name==='accion'?(c.value!=='score'||allowedTsb.has('score')):o.name==='operacion'?tournamentAllowed(c.value,manager,owner):true)}));
            addSlash('tsb','tsb torneo',{...def,options});
            lines.push('Para torneos usa /tsb accion:torneo y elige la operación; Timmy abre un formulario específico.'+(allowedTsb.has('score')?' Para 1v1 usa /tsb accion:score.':''));
        }else if (!subs.length && !groups.length && prefix.has(def.name)) addSlash(def.name, def.name, def);
        for (const group of groups) {
            if(def.name==='tsb'&&group.name==='torneo'&&allowedTsb.has('torneo')){
                const manager=prefix.get('tsb')?.tournamentManager;
                for(const sub of group.options||[]){
                    if(tournamentAllowed(sub.name,manager,owner))addSlash('tsb torneo '+sub.name,'tsb torneo',sub);
                }
            } else if(def.name!=='tsb'&&prefix.has(def.name)) {
                for(const sub of group.options||[])if(sub.type===1)addSlash(def.name+' '+group.name+' '+sub.name,def.name,sub);
            }
        }
        for (const sub of subs) {
            const path = def.name+' '+sub.name;
            if (def.name === 'tsb') {
                if (allowedTsb.has(sub.name)) addSlash(path, path, sub);
            } else {
                const key=def.name==='musica'&&sub.name==='dj'?'djrole':sub.name;
                if(prefix.has(key))addSlash(path,key,sub);
            }
        }
    }
    return {prefix, slash, lines, allowedTsb, owner};
}

function publicCatalog(definitions, slashDefinitions, extraDocs = []) {
    const {publicDefinitions} = require('./official-community');
    const allowedTsb = new Set(publicTsb);
    return indexCommands([...publicDefinitions(definitions,directoryReplies), ...competitiveEntries(allowedTsb), ...extraDocs], slashDefinitions, allowedTsb);
}

function catalog({definitions,slashDefinitions,ctx,cfg,ticket,canShow,canConfigure,isAdmin}) {
    const owner = !!ctx.guild && ctx.user.id === ctx.guild.ownerId;
    const access = {...ctx, delegatedRoles:cfg?.delegatedRoles, supportRole:cfg?.supportRole, staffPolicy:cfg?.staffPolicy, snipeRole:cfg?.snipeRole};
    const thread = ctx.guild && ctx.channel?.isThread?.();
    const entries = definitions.filter(d => canShow(d,access,ticket)
        && (!thread || ['help','ping','ask','forget','privacy','sorteos'].includes(d.name))
        && (d.name !== 'serverpro' || canConfigure(ctx.member,ctx.guild,cfg))).map(d => {
        if (d.name !== 'serverpro') return d;
        const usage = Object.entries(serverActions).filter(([key]) => key !== 'backup' || owner).map(([,value]) => value).join(' ; ');
        return {...d, usage:usage+(owner ? ' ; >serverpro backup export ID ; >serverpro backup preview ID ; >serverpro backup restore ID CONFIRMAR ; >serverpro analytics on|off' : '')};
    });
    const add = (name, usage, description) => entries.push({name, usage, description});
    if (ctx.user.id === CREATOR_ID) {
        add('filtros','>filtros on|off','Preferencia de conversación del creador');
        add('imagenes18','>imagenes18 on|off|estado','Imágenes de adultos con ropa, solo para el creador en un canal +18');
    }
    const allowedTsb = new Set();
    if (ctx.guild && !thread) {
        const referee = cfg?.tsb?.refereeRole && cfg.tsb.refereeRole !== ctx.guild.id && ctx.member?.roles?.cache?.has(cfg.tsb.refereeRole);
        for (const name of publicTsb) allowedTsb.add(name);
        if (ticket?.competitive) {
            allowedTsb.add('invite');
            if (referee) allowedTsb.add('swap');
        }
        if (referee) for (const name of ['add','remove','score','phase','syncroles']) allowedTsb.add(name);
        if (isAdmin(ctx.member,ctx.guild)) allowedTsb.add('publish');
        if (owner) for (const name of ['reset','clearboard','deletematch']) allowedTsb.add(name);
        entries.push(...competitiveEntries(allowedTsb,Boolean(referee||isAdmin(ctx.member,ctx.guild)||require('./tournaments').canManage(ctx.member,ctx.guild,cfg)),owner));
        if (referee) add('phase','>phase 1 low weak @usuario','Asignar fase, nivel y fuerza (árbitros)');
    }
    // Dispatcher names (including inaccessible commands and aliases) take precedence over custom replies.
    const reserved = reservedCustomNames(definitions);
    const validCustom = name => validCustomName(name, reserved);
    if (cfg) {
        for (const [name,action] of Object.entries(cfg.customActions || {})) {
            if (!validCustom(name) || action?.type !== 'timeout') continue;
            reserved.add(name);
            if (entries.some(d => d.name === 'timeout')) add(name,'>'+name+' @usuario motivo','Timeout personalizado del servidor');
        }
        for (const name of Object.keys(cfg.custom || {})) {
            if (validCustom(name)) add(name,'>'+name,'Respuesta personalizada de este servidor');
        }
    }
    const verified = indexCommands(entries, slashDefinitions, allowedTsb, owner);
    verified.prefixes = [...new Set([cfg?.prefix, process.env.PREFIX, '>', ','].filter(Boolean))];
    return verified;
}
function slashOptions(options=[]){return options.map(o=>{const kind={6:'usuario',7:'canal',8:'rol',4:'entero',5:'sí/no',11:'archivo'}[o.type];const detail=o.choices?o.choices.map(c=>c.value).join('|'):kind||o.description;return ' '+o.name+':'+(o.required?'<'+detail+'>':'['+detail+']');}).join('');}
function guide(c){return GUIDE+(c.prefixes ? '\nPrefijos activos en este contexto: '+c.prefixes.join(' · ')+'. Los ejemplos con > también funcionan.' : '')+'\nCATÁLOGO VERIFICADO (sintaxis de prefijo y slash; las etiquetas de argumentos son descriptivas):\n'+c.lines.join('\n');}

function knownSlashFields(text, options, inline) {
    // Read only a run of name:value fields. A quoted value or a documented
    // placeholder may contain spaces and colons without starting a new field.
    const field = /^[ \t]+([\p{L}_][\p{L}\p{N}_-]*):(?![ \t]*\/\/)([ \t]*)(?:"((?:[^"\\\r\n]|\\.)*)"|'((?:[^'\\\r\n]|\\.)*)'|(<[^>\r\n]+>|\[[^\]\r\n]+\])|([^\s`"'\[<]+))/u;
    for (let match; (match = field.exec(text)); text = text.slice(match[0].length)) {
        const [, name, spacing, doubleQuoted, singleQuoted, placeholder, token] = match;
        if (spacing && !inline) break;
        const option = options.find(item => item.name === name.toLowerCase());
        if (!option) return false;
        if (!option.choices || placeholder) continue;
        const value = (doubleQuoted ?? singleQuoted ?? token).toLowerCase();
        const withoutPunctuation = token ? value.replace(/[.!?,;)*]+$/u, '') : value;
        if (!option.choices.some(choice => [choice.value, choice.name].some(candidate => {
            const label = String(candidate).toLowerCase();
            return label === value || label === withoutPunctuation;
        }))) return false;
    }
    return true;
}

// Check emitted command references, including Markdown and plain text. URLs and
// Discord mentions do not match the left boundary. Never execute generated text.
function validateAnswer(answer,c,{webPaths=[]}={}){
 if(typeof answer!=='string'||!answer)return answer;
 const invalid=[];
 const markers=[...new Set(['>','/',',',...(c.prefixes || [])])].sort((a,b)=>b.length-a.length);
 const pattern=markers.map(m=>m.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')).join('|');
 const re=new RegExp("(^|[\\s\\[\x60*(\"'«¿¡])("+pattern+")([a-z0-9][a-z0-9_-]*)(?:[ \\t]+([a-z][a-z0-9_-]*))?","gimu");
 for(const match of answer.matchAll(re)){
  const [, ,marker,rootRaw,subRaw]=match,root=rootRaw.toLowerCase(),sub=subRaw?.toLowerCase();
  // Word-like prefixes can also start ordinary words. Inspect those only in inline code.
  if (!['>','/',',','!'].includes(marker) && match[1] !== '\x60') continue;
  const tail=answer.slice(match.index+match[0].length);
  const next=tail.match(/^[ \t]+([a-z][a-z0-9-]*)/i)?.[1]?.toLowerCase();
  if(marker==='/'){
   const afterRoot=answer.slice(match.index+match[1].length+marker.length+root.length);
   if(webPaths.length && afterRoot.startsWith('/')){invalid.push({root,marker,sub});continue;}
   if(root==='tsb'&&c.slash.has(root)){
    if(sub&&Object.hasOwn(tsbActions,sub)){invalid.push({root,marker,sub});continue;}
    const action=afterRoot.match(/^\s+accion:([a-z0-9_-]+)\b/i)?.[1]?.toLowerCase();
    const op=afterRoot.match(/\boperacion:([a-z]+)\b/i)?.[1]?.toLowerCase();
    if(action&&!['torneo','score'].includes(action)||action==='score'&&(!c.allowedTsb.has('score')||op)||op&&(!action||!tournamentAllowed(op,c.prefix.get('tsb')?.tournamentManager,c.owner))){invalid.push({root,marker,sub});continue;}
   }
   if(webPaths.includes('/'+root))continue;
   const afterNext=tail.replace(/^[ \t]+[a-z][a-z0-9-]*/i,'');
   const nested=sub&&next&&!afterNext.startsWith(':')&&c.slash.get(root+' '+sub+' '+next);
   const grouped=sub&&!tail.startsWith(':')&&c.slash.get(root+' '+sub);
   const route=nested||grouped||c.slash.get(root);
   const fields=nested?afterNext:grouped?tail:afterRoot;
   if(route&&knownSlashFields(fields,route.options,match[1]==='\x60'))continue;
   invalid.push({root,marker,sub});continue;
  }
  const e=c.prefix.get(root);
  if(!e){invalid.push({root,marker,sub});continue;}
  if(e.name==='serverpro'&&sub&&(!Object.hasOwn(serverActions,sub)||(sub==='backup'&&(!c.owner||(next&&!['create','list','export','preview','restore'].includes(next))))||(sub==='design'&&next&&!['community','competitive','support'].includes(next))))invalid.push({root,marker,sub});
  if(e.name==='tsb'&&sub&&!c.allowedTsb.has(sub))invalid.push({root,marker,sub});
  if(e.name==='tsb'&&sub==='torneo'&&next&&!tournamentAllowed(next,e.tournamentManager,c.owner))invalid.push({root,marker,sub});
 }
 if(!invalid.length)return answer;
 // Only deterministic, explicitly documented repairs; no fuzzy executable guesses.
 if(invalid.length===1&&invalid[0].marker==='>'&&invalid[0].root==='design'&&['competitive','community','support'].includes(invalid[0].sub)&&c.prefix.has('serverpro')){
  return 'El comando correcto es `>serverpro design '+invalid[0].sub+'`. Timmy mostrará una vista previa para que confirmes los cambios.';
 }
 return 'No puedo confirmar la sintaxis o el acceso de todos los comandos de esa respuesta. Usa `>help` para consultar los comandos disponibles para ti. Si me dices qué función buscas, puedo ayudarte con el comando documentado.';
}
module.exports={catalog,publicCatalog,indexCommands,guide,validateAnswer,tsbActions,tournamentUsage};
