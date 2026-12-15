'use strict';
const { AttachmentBuilder } = require('discord.js');
const { UserError } = require('./core');
const { isAdmin } = require('./access');
const { requireConfiguredAdmin }=require('./ai-role-actions');
const {working}=require('./work-cards');
const {clean}=require('./admin-conversation');
const finderTools=require('./emoji-finder');
const { parseTemplate, validateTemplate, renderTemplate, greetings, saveGreetings, DEFAULT_TEMPLATE } = require('./templates');
const { embedPresets } = require('./embed-presets');
const { initialTemplates } = require('./greeting-design');
function take(text) { const m = /^\s*(\S+)(?:\s+([\s\S]*))?$/.exec(text || ''); return [m?.[1] || '', m?.[2] || '']; }
function raw(ctx,args) { return ctx.rawArgs ?? args.join(' '); }
function embedRequest(text,options={}){
    const raw=clean(text,options.botId,Boolean(options.requireAddress));
    if(raw===null)return null;
    const folded=raw.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    return /^(?:por favor[, ]+)?(?:crea(?:me|nos)?|crear|haz(?:me|nos)?|hacer|disena(?:me|nos)?|genera(?:me|nos)?|redacta(?:me|nos)?|prepara(?:me|nos)?|(?:quiero|necesito) (?:que (?:me )?(?:crees|hagas|disenes)|crear|hacer))\s+[\s\S]{0,100}\bembeds?\b/u.test(folded)?raw:null;
}
function normalizeDraftText(model){
    // The AI sometimes emits JSON-style escapes inside the non-JSON template DSL.
    // Only decode generated textual fields, never links, IDs or manual templates.
    const decode=s=>typeof s==='string'?s.replace(/\\r\\n|\\n|\\r/gu,'\n'):s;
    model.content=decode(model.content);
    for(const e of model.embeds){
        for(const k of ['title','description'])if(e[k])e[k]=decode(e[k]);
        for(const k of ['author','footer'])if(e[k]?.text)e[k].text=decode(e[k].text);
        for(const f of e.fields||[]){f.name=decode(f.name);f.value=decode(f.value);}
    }
    return model;
}
function sanitizeDraftEmojis(model,available){
    const map=new Map(available.map(e=>[e.name.toLowerCase(),e]));
    const code=e=>'<'+(e.animated?'a':'')+':'+e.name+':'+e.id+'>';
    const safe=text=>typeof text==='string'?text.replace(/<a?:([a-zA-Z0-9_]{2,32}):(\d{17,20})>|:([a-zA-Z0-9_]{2,32}):/gu,(m,name,id,short)=>{
      const e=map.get((name||short).toLowerCase());
      return e?code(e):name?'✦':m;
    }):text;
    for(const e of model.embeds){
      for(const k of ['title','description'])if(e[k])e[k]=safe(e[k]);
      for(const k of ['footer','author'])if(e[k]?.text)e[k].text=safe(e[k].text);
      for(const f of e.fields||[]){f.name=safe(f.name);f.value=safe(f.value);}
    }
    if(model.content)model.content=safe(model.content);
    for(const b of model.buttons||[])if(b.emoji&&/^<a?:/u.test(b.emoji)){const v=safe(b.emoji);if(v==='✦')delete b.emoji;else b.emoji=v;}
    return model;
}
async function ticketOptionEmoji(guild,value) {
    const text=String(value||'').trim();
    if(text==='-')return null;
    if(/^\p{RGI_Emoji}$/v.test(text))return text;
    const id=/^<a?:\w{2,32}:(\d{17,20})>$/.exec(text)?.[1] || /^\d{17,20}$/.exec(text)?.[0];
    if(!id)throw new UserError('Usa un solo emoji Unicode, un emoji de este servidor o de Timmy, o - para omitirlo.');
    for(const manager of [guild.emojis,guild.client?.application?.emojis]){
        if(!manager?.fetch)continue;
        let emoji;
        try{emoji=await manager.fetch(id,{force:true});}catch{continue;}
        if(emoji?.id!==id||emoji.available===false||!/^\w{2,32}$/.test(emoji.name||''))continue;
        const roles=emoji.roles?.cache;
        if(roles?.size&&![...roles.keys()].some(role=>guild.members.me?.roles.cache.has(role)))continue;
        return '<'+(emoji.animated?'a':'')+':'+emoji.name+':'+id+'>';
    }
    throw new UserError('No pude verificar que ese emoji esté disponible para Timmy. Elige otro o usa - para omitirlo.');
}
function installDesignCommands({add,store,studio,ai,tickets,getChannel,optConfig,openSetup,emojiFinder}) {
    for (const kind of ['welcome','goodbye']) add(kind, kind === 'welcome' ? 'Bienvenidas con texto, embeds y editor' : 'Despedidas con texto, embeds y editor', `>${kind} add #canal <plantilla> | setup | edit|view|test|remove #canal | list | off`, {...optConfig(),raw:true}, async (ctx,args)=>{
        const cfg=store.guild(ctx.guild.id);
        const [action,tail]=take(raw(ctx,args));
        const entries=greetings(cfg,kind);
        if(action==='setup') return openSetup(ctx,kind,tail);
        if(action==='off') { saveGreetings(cfg,kind,[]); store.save(); return ctx.reply('Mensajes automáticos desactivados en este servidor.'); }
        if(action==='list') return ctx.reply(entries.map(e=>`• <#${e.channelId}>`).join('\n') || 'No hay mensajes configurados.');
        if(['view','test','edit','remove'].includes(action)) {
            const ch=await getChannel(ctx,tail.trim() || entries[0]?.channelId);
            const entry=entries.find(e=>e.channelId===ch.id);
            if (!entry && action!=='edit') throw new UserError('Ese canal no tiene un mensaje configurado.');
            if(action==='remove') { saveGreetings(cfg,kind,entries.filter(e=>e.channelId!==ch.id)); store.save(); return ctx.reply('Mensaje automático eliminado de ese canal.'); }
            if(action==='view') return ctx.reply({files:[new AttachmentBuilder(Buffer.from(entry.text),{name:`${kind}.txt`})]});
            if(action==='test') { await ch.send(renderTemplate(validateTemplate(entry.text,ctx.member),ctx.member,{pingUser:kind==='welcome'})); return ctx.reply('Prueba enviada.'); }
            return openGreeting(ctx,kind,ch.id,'',entry?.text || initialTemplates[kind]);
        }
        const [channelInput,source]=action==='add' ? take(tail) : [action,tail];
        if(!channelInput) throw new UserError(`Usa >${kind} add #canal {embed}$v{description: Hola {user.mention}}`);
        const ch=await getChannel(ctx,channelInput);
        const text=source || initialTemplates[kind];
        return openGreeting(ctx,kind,ch.id,'',text);
    });
    const opts={...optConfig(),category:'Diseño',adminOnly:true,raw:true};
    add('embed','Crea un borrador con editor visual y publicación','>embed [#canal] [plantilla | --diseno anuncio|evento|reglas]',{...opts,aliases:['ce'],params:[{type:3,name:'opciones',description:'Canal opcional y plantilla {embed}$v{description: texto}',required:false}]},async(ctx,args)=>{
        if (ctx.isSlash) {
            const [channel, source] = args;
            const channelId = channel ? (await getChannel(ctx,channel)).id : ctx.channel.id;
            return studio.create(ctx,source || DEFAULT_TEMPLATE,{channelId});
        }
        let source=raw(ctx,args), channelId=ctx.channel.id;
        const [first,rest]=take(source);
        if (/^(?:<#\d{17,20}>|\d{17,20})$/.test(first)) { channelId=(await getChannel(ctx,first)).id; source=rest; }
        const [option, presetId] = take(source);
        if (option === '--diseno') {
            const preset = embedPresets.find(p => p.value === presetId.trim().toLowerCase());
            if (!preset) throw new UserError('Elige un diseño: --diseno anuncio, --diseno evento o --diseno reglas.');
            source = preset.source;
        }
        await studio.create(ctx,source || DEFAULT_TEMPLATE,{channelId});
    });
    async function draftAI(ctx,text,{natural=false}={}) {
        if(!isAdmin(ctx.member,ctx.guild)) throw new UserError('Solo el dueño o un administrador puede preparar anuncios con el bot.');
        if(!store.guild(ctx.guild.id).ai) throw new UserError('La IA está desactivada en este servidor.');
        if(natural)await requireConfiguredAdmin(ctx,store.guild(ctx.guild.id));
        return working(ctx,async ctx=>{
            const mentioned=text.match(/<#(\d{17,20})>/)?.[1];
            const channel=mentioned ? await getChannel(ctx,mentioned) : ctx.channel;
            const wantsEmoji=/\bemojis?\b/iu.test(text);
            let available=[],matches=[],suggestions=[];
            const query=wantsEmoji?finderTools.searchQuery(text):'';
            if(wantsEmoji){
                try{const list=await ctx.guild.emojis.fetch();available=[...list.values()].filter(e=>e.available!==false&&/^\d{17,20}$/u.test(e.id||'')&&/^[a-zA-Z0-9_]{2,32}$/u.test(e.name||''));}catch{}
                if(query)matches=finderTools.localSuggestions(available,query);
            }
            const missing=query&&(!matches.length||finderTools.facets(query).colors.some(k=>!matches.some(e=>e.colors.includes(k)))||finderTools.facets(query).themes.some(k=>!matches.some(e=>e.themes.includes(k))));
            if(missing&&emojiFinder){try{suggestions=(await emojiFinder.find(query,ctx.guild)).filter(x=>!x.local).slice(0,4);}catch{}}
            let prompt=text;
            if(wantsEmoji)prompt+='\nDiseña un embed real, elegante y legible. Usa los emojis reales siguientes si encajan, sin inventar IDs: '+(matches.map(e=>e.local).join(' ')||'ninguno compatible')+'. Si faltan estrellas de colores, utiliza símbolos Unicode como 🔴✦ y 🔵✦ según los colores solicitados, no afirmes que son emojis personalizados. No pongas enlaces de descarga en el contenido final.';
            prompt+='\nUsa saltos de línea reales entre cada regla, no escribas las secuencias literales \\n o \\n\\n. Prefiere una regla por bloque con título breve en negrita y texto conciso. No incluyas la palabra vista previa en el pie del embed publicado.';
            const source=await ai.draft(ctx.user.id,prompt);
            let model;
            try { model=normalizeDraftText(parseTemplate(source)); if(!model.embeds.length) throw new Error(); if(wantsEmoji)model=sanitizeDraftEmojis(model,available); model=validateTemplate(model,ctx.member); }
            catch { throw new UserError('La IA devolvió un formato inválido. Pídeme otra vista previa o usa el editor manual.'); }
            const note=missing?'\nNo encontré todos los emojis personalizados solicitados en el servidor. El diseño usa los disponibles y/o símbolos provisionales.'+(suggestions.length?'\nOpciones de Emoji.gg: '+suggestions.map(x=>'['+x.name+']('+x.url+')'+(x.reference?' (referencia)':'')).join(' · ')+'\nDescárgalos, súbelos a Discord y vuelve a pedir el diseño con sus nombres.':'\nEl catálogo no devolvió coincidencias. Puedes buscar '+query+' en https://emoji.gg/.'):'';
            await studio.create(ctx,model,{channelId:channel.id,previewNote:note});
        });
    }
    add('embedai','Diseña un anuncio con IA antes de publicarlo','>embedai #canal <instrucciones>',opts,async(ctx,args)=>draftAI(ctx,raw(ctx,args)));
    add('ticketdesign','Edita el aspecto del panel de tickets','>ticketdesign [plantilla | reset]',{...opts,category:'Tickets',params:[{type:3,name:'opciones',description:'Plantilla opcional o reset',required:false}]},async(ctx,args)=>{
        const cfg=store.guild(ctx.guild.id), source=ctx.isSlash ? args[1] : raw(ctx,args);
        if((ctx.isSlash ? args[0] : source)==='reset') {
            store.patchGuild(ctx.guild.id, { ticketTemplate: null, ticketPanelTheme: null });
            return ctx.reply('Diseño predeterminado restaurado. Usa /ticketpanel para publicarlo.');
        }
        const initialTemplate = cfg.ticketTemplate, initialStyle = cfg.ticketPanelTheme;
        await studio.create(ctx,source || tickets.panelSource(cfg),{save:text=>{
            const live = store.guild(ctx.guild.id);
            if (live.ticketTemplate !== initialTemplate || live.ticketPanelTheme !== initialStyle) throw new UserError('Cambió el diseño del panel. Abre un borrador nuevo con /ticketdesign.');
            store.patchGuild(ctx.guild.id, { ticketTemplate: text, ticketPanelTheme: 'personalizado' });
        }});
    });
    add('ticketstyle','Elige menú o botones para abrir tickets','>ticketstyle menu|buttons',{...opts,category:'Tickets'},async(ctx,args)=>{
        const style=args[0]; if(!['menu','buttons'].includes(style)) throw new UserError('Usa menu o buttons.');
        store.guild(ctx.guild.id).ticketStyle=style;store.save();await ctx.reply('Estilo guardado. Usa >ticketpanel para publicar el panel actualizado.');
    });
    add('ticketoption','Configura las opciones y preguntas del ticket','>ticketoption add clave "Etiqueta" "Emoji" "Pregunta" | remove clave | list | reset',{...optConfig(),category:'Tickets',adminOnly:true},async(ctx,args)=>{
        const cfg=store.guild(ctx.guild.id), options=tickets.options(cfg);
        if(args[0]==='list') return ctx.reply(options.map(o=>`• ${o.key}: ${o.label} — ${o.question}`).join('\n'));
        if(args[0]==='reset') cfg.ticketOptions=null;
        else if(args[0]==='remove') {
            if(!options.some(o=>o.key===args[1])) throw new UserError('Esa opción no existe.');
            if(options.length===1) throw new UserError('Conserva al menos una opción.');
            cfg.ticketOptions=options.filter(o=>o.key!==args[1]);
        } else if(args[0]==='add') {
            const [,key,label,rawEmoji,question]=args;
            if(!/^[a-z0-9_-]{1,24}$/.test(key || '') || !label || label.length>45 || !question || question.length>45 || args.length!==5) throw new UserError('Usa add clave "Etiqueta (máx. 45)" "Emoji o -" "Pregunta (máx. 45)".');
            const emoji=await ticketOptionEmoji(ctx.guild,rawEmoji);
            const next=[...tickets.options(cfg).filter(o=>o.key!==key),{key,label,question,...(emoji?{emoji}: {})}];
            if(next.length>5) throw new UserError('Máximo 5 opciones.');
            tickets.menu({...cfg,ticketOptions:next}); // Validate component limits before saving.
            cfg.ticketOptions=next;
        } else throw new UserError('Usa add, remove, list o reset.');
        store.save();await ctx.reply('Opciones guardadas para este servidor. Vuelve a publicar con >ticketpanel.');
    });

    async function openGreeting(ctx,kind,channelId,prompt='',source=null) {
        const current=greetings(store.guild(ctx.guild.id),kind);
        const old=current.find(e=>e.channelId===channelId);
        if(!old && current.length>=5)throw new UserError('Máximo 5 canales por bienvenida o despedida.');
        let text=source || old?.text || initialTemplates[kind];
        if(!source && prompt && ai.available && store.guild(ctx.guild.id).ai){
            try {
                const proposed=await ai.draft(ctx.user.id,'Diseña una plantilla de '+kind+' para mensajes automáticos de Discord. Usa variables de usuario y servidor, sin menciones masivas. Petición: '+prompt.slice(0,1500));
                if(validateTemplate(proposed,ctx.member).embeds.length)text=proposed;
            }catch{await ctx.reply('No pude generar un diseño con IA; puedes personalizar la plantilla del editor.');}
        }
        return studio.create(ctx,text,{channelId,save:next=>{
            validateTemplate(next,ctx.member);
            const cfg=store.guild(ctx.guild.id), live=greetings(cfg,kind), entry=live.find(e=>e.channelId===channelId);
            if(JSON.stringify(entry)!==JSON.stringify(old))throw new UserError('La configuración cambió mientras editabas. Abre un nuevo borrador.');
            const others=live.filter(e=>e.channelId!==channelId);
            if(others.length>=5)throw new UserError('Máximo 5 canales por bienvenida o despedida.');
            saveGreetings(cfg,kind,[...others,{...entry,channelId,text:next}]);store.save();
        }});
    }
    return {draftAI,openGreeting};
}
async function sendGreeting(member,store,kind) {
    for(const entry of greetings(store.guild(member.guild.id),kind)) {
        if (entry.ignoreBots && member.user.bot) continue;
        try {
            const ch=await member.guild.channels.fetch(entry.channelId);
            await ch.send(renderTemplate(validateTemplate(entry.text,member),member,{pingUser:kind==='welcome'}));
        } catch(error) { console.error(`[${kind.toUpperCase()}]`,entry.channelId,error.message); }
    }
}
module.exports={installDesignCommands,sendGreeting,take,embedRequest,sanitizeDraftEmojis,normalizeDraftText};
