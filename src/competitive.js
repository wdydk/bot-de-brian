'use strict';
const {randomUUID}=require('node:crypto');
const {EmbedBuilder,escapeMarkdown}=require('discord.js');
const {UserError,Serial}=require('./core');
const {isAdmin}=require('./access');
const {guardSelfAssignable}=require('./delegation');
const {ensureRankRoles,syncRankRoles}=require('./competitive-ranks');
const tournaments=require('./tournaments');
const PHASES=['Elite','Avanzado','Intermedio','Aprendiz','Principiante'];
const subranks=['low','mid','high'];
const id=/^\d{17,20}$/u;
const userId=s=>/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(s||'')?.slice(1).find(Boolean);
const defaults=()=>({enabled:false,refereeRole:null,channelId:null,messageId:null,players:{},matches:[]});
function state(cfg){return {...defaults(),...cfg.tsb};}
function standings(s){
    return Object.entries(s.players).filter(([,p])=>Number.isInteger(p.position)&&p.position>=1&&p.position<=10).sort((a,b)=>a[1].position-b[1].position);
}
function flag(code){
    return /^[A-Z]{2}$/u.test(code||'')?String.fromCodePoint(...[...code].map(x=>127397+x.charCodeAt(0))):'—';
}
const capital=s=>s.charAt(0).toUpperCase()+s.slice(1);
function phaseLabel(p){return p.phase==null?'Sin evaluar':'Phase '+p.phase+' '+capital(p.tier||'mid')+(p.strength?' '+capital(p.strength):'');}
const clean=x=>escapeMarkdown(String(x||'—').replace(/[<>\r\n]/gu,'').slice(0,80)||'—');
function board(s,guildName,avatars=new Map(),occupied=new Set()){
    const slots=new Map(standings(s).map(([uid,p])=>[p.position,[uid,p]]));
    return Array.from({length:10},(_,i)=>{
        const entry=slots.get(i+1),e=new EmbedBuilder().setColor(i===0?0xe8b44f:0x5865f2);
        if(i===0)e.setAuthor({name:('TSB Competitive · '+guildName).slice(0,256)});
        if(!entry)e.setDescription('**#'+(i+1)+' · '+(occupied.has(i+1)?'Reservado · vínculo pendiente':'Vacante')+'**');
        else{
            const [uid,p]=entry;
            e.setDescription('**#'+(i+1)+' · '+clean(p.displayName||p.username)+'** | <@'+uid+'>\n[ '+clean(p.username)+' ](https://www.roblox.com/users/'+p.roblox+'/profile)\n╭ **Rank:** '+phaseLabel(p)+'\n├ **Host:** '+clean(p.host)+'\n├ **State:** '+clean(p.status||'Disponible')+'\n╰ **Country:** '+flag(p.country)+' · '+p.wins+'V / '+p.losses+'D');
            const avatar=avatars.get(p.roblox);if(avatar)e.setThumbnail(avatar);
        }
        if(i===9)e.setFooter({text:'Timmy Max · Top 10 · Puestos asignados por árbitros'}).setTimestamp();
        return e;
    });
}
async function resultPayload(ctx,match,players){
    const {scoreImage}=require('./score-image');
    const description='Resultado '+match.score+' · '+players[match.a].username+' vs '+players[match.b].username+' · Ganador: '+players[match.winner].username+' · Nota: '+(match.note||'Sin nota');
    try{
        const {P}=require('./permissions');
        const me=ctx.guild.members.me;
        if(me&&ctx.channel?.permissionsFor&&!ctx.channel.permissionsFor(me)?.has(P.AttachFiles))throw Error('Missing AttachFiles');
        const image=await scoreImage(ctx,match,players,phaseLabel);
        return {files:[{attachment:image,name:'tsb-score-'+match.id.slice(0,8)+'.png',description:description.slice(0,1024)}],allowedMentions:{parse:[]}};
    }catch(error){
        console.warn('[TSB SCORE IMAGE]',error.name);
        return {embeds:[new EmbedBuilder().setColor(0x5865f2).setTitle('TSB · '+match.score)
            .setDescription('<@'+match.a+'> VS <@'+match.b+'>\nGanador: <@'+match.winner+'> · Árbitro: <@'+match.referee+'>\nNota: '+escapeMarkdown(match.note||'Sin nota'))
            .setFooter({text:'Partida '+match.id.slice(0,8)}).setTimestamp(match.at)],allowedMentions:{parse:[]}};
    }
}
class Competitive{
    constructor(store,roblox){this.store=store;this.roblox=roblox;this.serial=new Serial();}
    async configure(ctx,key,value){
        return this.serial.run(ctx.guild.id,async()=>{
            const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
            if(!isAdmin(member,ctx.guild))throw new UserError('Solo administradores configuran TSB.');
            const s=state(this.store.guild(ctx.guild.id));
            if(key==='enabled')s.enabled=Boolean(value);
            else if(key==='challengePhase'){
                if(!/^[0-4]$/u.test(String(value)))throw new UserError('Phase mínima inválida.');
                s.challengePhase=Number(value);
            }else if(key==='ticketCategory'||key==='ticketPanelChannel'){
                const {ChannelType}=require('discord.js');
                const ch=await ctx.guild.channels.fetch(value);
                if(!ch||ch.type!==(key==='ticketCategory'?ChannelType.GuildCategory:ChannelType.GuildText))throw new UserError('Selecciona el tipo de canal correcto.');
                if(key==='ticketPanelChannel'&&s[key]!==ch.id)s.ticketPanelMessage=null;
                s[key]=ch.id;
            }else if(key==='rankRoles'){
                await ensureRankRoles(ctx.guild,this.store,s);
            }
            else if(key==='refereeRole'){
                const role=await ctx.guild.roles.fetch(value,{force:true});
                if(!role||role.id===ctx.guild.id||role.managed)throw new UserError('Elige un rol normal de árbitro.');
                if(s.refereeRole!==role.id&&Object.values(this.store.data?.tickets||{}).some(t=>t.competitive&&t.guildId===ctx.guild.id))throw new UserError('Cierra los tickets competitivos abiertos antes de cambiar el rol Referee.');
                if(Object.values(s.rankRoles||{}).includes(role.id))throw new UserError('No uses un rol de rango como Referee.');
                guardSelfAssignable(role.id,this.store.guild(ctx.guild.id));
                s.refereeRole=role.id;
            }else if(key==='channelId'){
                const ch=await ctx.guild.channels.fetch(value);
                const me=await ctx.guild.members.fetchMe({force:true});
                const {P}=require('./permissions');
                if(!ch?.isTextBased()||ch.isThread?.()||!ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,P.ReadMessageHistory]))throw new UserError('Timmy necesita acceso al canal y permiso para publicar embeds.');
                if(s.channelId!==ch.id){s.channelId=ch.id;s.messageId=null;}
            }else throw new UserError('Ajuste desconocido.');
            this.store.patchGuild(ctx.guild.id,{tsb:s});
        });
    }
    verified(s){
        return {...s,players:Object.fromEntries(Object.entries(s.players).filter(([uid,p])=>p.roblox&&this.roblox.linked(uid)?.roblox===p.roblox))};
    }
    async renderBoard(s,guildName){
        const valid=this.verified(s),ids=standings(valid).map(([,p])=>p.roblox);
        return board(valid,guildName,await this.roblox.avatars(ids),new Set(standings(s).map(([,p])=>p.position)));
    }
    async referee(ctx,s){
        const m=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
        if(!s.refereeRole||s.refereeRole===ctx.guild.id||!m.roles.cache.has(s.refereeRole))throw new UserError('Solo el rol de árbitro configurado puede asignar fases y puestos.');
    }
    resolve(s,input){
        const mention=userId(input);
        if(mention&&Object.hasOwn(s.players,mention))return mention;
        const matches=Object.entries(s.players).filter(([,p])=>p.roblox===input||p.username?.toLowerCase()===input?.toLowerCase());
        if(matches.length!==1)throw new UserError('No encontré un perfil único. El jugador debe crear su perfil con >profile.');
        return matches[0][0];
    }
    async saveProfile(ctx,details){
        return this.serial.run(ctx.guild.id,async()=>{
            const s=state(this.store.guild(ctx.guild.id));
            if(!s.enabled)throw new UserError('Activa TSB Competitive en /setup.');
            const linked=this.roblox.linked(ctx.user.id);
            if(!linked)throw new UserError('Primero verifica tu cuenta Roblox.');
            const p=await this.roblox.profile(linked.roblox);
            if(this.roblox.linked(ctx.user.id)?.roblox!==linked.roblox)throw new UserError('La vinculación cambió. Abre >profile otra vez.');
            const old=s.players[ctx.user.id];
            if(old&&old.roblox!==linked.roblox)throw new UserError('El perfil pertenece a otra cuenta Roblox. Usa >tsb leave para retirarlo antes de crear otro.');
            const next={...(old||{phase:null,tier:'mid',wins:0,losses:0,rankHistory:[]}),roblox:linked.roblox,username:p.name,
                displayName:details.displayName,host:details.host,country:details.country,status:details.status||old?.status||'Disponible'};
            s.players={...s.players,[ctx.user.id]:next};this.store.patchGuild(ctx.guild.id,{tsb:s});
            await this.publish(ctx,s).catch(()=>{});
            return next;
        });
    }
    async profileCard(ctx,uid){
        const s=state(this.store.guild(ctx.guild.id)),p=this.verified(s).players[uid];
        if(!p)return null;
        const e=new EmbedBuilder().setColor(0x5865f2).setTitle('Perfil · '+clean(p.displayName||p.username)).setDescription('<@'+uid+'> · [ '+clean(p.username)+' ](https://www.roblox.com/users/'+p.roblox+'/profile)');
        const fields=[['Host',p.host||'Sin elegir'],['País',flag(p.country)],['Puesto',p.position?'#'+p.position:'Sin puesto'],['Rank',phaseLabel(p)],['State',p.status||'Disponible'],['V/D',p.wins+'V / '+p.losses+'D']];
        for(const [name,value] of fields)e.addFields({name,value:String(value),inline:true});
        const hist=(p.rankHistory||[]).slice(-5).reverse().map(r=>phaseLabel(r)+' · <@'+r.referee+'> · <t:'+Math.floor(r.at/1000)+':d>');
        e.addFields({name:'Historial de rango',value:hist.join('\n')||'Sin evaluaciones registradas.'});
        const recent=s.matches.filter(m=>m.a===uid||m.b===uid).slice(-3).reverse().map(m=>(m.winner===uid?'Victoria':'Derrota')+' · '+m.score+' · <t:'+Math.floor(m.at/1000)+':d>');
        e.addFields({name:'Partidas recientes',value:recent.join('\n')||'Aún no hay partidas.'});
        const avatar=(await this.roblox.avatars([p.roblox])).get(p.roblox);if(avatar)e.setThumbnail(avatar);
        return e.setFooter({text:'Identidad Roblox verificada · Timmy Competitive'});
    }
    async authorise(ctx,s){
        const m=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
        if(!s.refereeRole||s.refereeRole===ctx.guild.id||!m.roles.cache.has(s.refereeRole))throw new UserError('Solo el rol de árbitro configurado puede registrar resultados.');
    }
    async publish(ctx,s,create=false){
        if(!s.channelId)return;
        const ch=await ctx.guild.channels.fetch(s.channelId);
        if(!ch?.isTextBased())throw new UserError('El canal de clasificación no está disponible.');
        const payload={embeds:await this.renderBoard(s,ctx.guild.name),allowedMentions:{parse:[]}};
        if(s.messageId){
            const old=await ch.messages.fetch(s.messageId).catch(()=>null);
            if(old&&old.author.id===ctx.guild.client.user.id){await old.edit(payload);return;}
            if(!create)return;
        }
        if(create){
            const message=await ch.send(payload);
            this.store.patchGuild(ctx.guild.id,{tsb:{...s,messageId:message.id}});
        }
    }
    async run(ctx,args,{expectedTournament=undefined}={}){
        if(!ctx.guild)throw new UserError('Usa >tsb dentro del servidor.');
        return this.serial.run(ctx.guild.id,async()=>{
            let s=state(this.store.guild(ctx.guild.id));
            const action=(args[0]||'help').toLowerCase(), rest=args.slice(1);
            if(action==='help')return ctx.reply('**TSB Competitive**\n>profile | >tsb top | >tsb vs @a @b | >tsb leave | >tsb torneo ver | unir | salir\nStaff/Mod/Admin/Árbitros: >tsb torneo crear "nombre" 2-15 "premio" | iniciar | match @A vs @B winner=@B [10-0] | resultado <partida> <A-B> | cancelar CONFIRMAR\nEn ticket de reto: >tsb invite (añade al rival registrado). Árbitros: >tsb swap [marcador solicitante-rival] para revisar puestos de una prueba.\nÁrbitros: >tsb add 1 @usuario | >tsb remove @usuario | >phase 1 low weak @usuario | >tsb score @a @b 10-7 [nota] · /tsb accion:score\nÁrbitros: >tsb syncroles @usuario. Admins: >tsb publish y /setup. Dueño (si se eliminó el canal): >tsb torneo trasladar CONFIRMAR desde el nuevo canal o >tsb torneo cancelar CONFIRMAR.\nDueño: >tsb reset @usuario CONFIRMAR | >tsb clearboard CONFIRMAR | >tsb deletematch ID CONFIRMAR.');
            if(!s.enabled&&action!=='leave')throw new UserError('Activa TSB Competitive en /setup.');
            if(action==='torneo'){
                const sub=(rest[0]||'ver').toLowerCase(),cfg=this.store.guild(ctx.guild.id),current=cfg.tsbTournament;
                if(expectedTournament!==undefined&&(expectedTournament?.id!==current?.id||expectedTournament?.channelId!==current?.channelId||(['match','resultado'].includes(sub)&&expectedTournament?.round!==(current?.rounds?.length||0))))throw new UserError('El torneo o la ronda cambió mientras tenías abierto el menú. Abre /tsb de nuevo.');
                const {imagePayload,publishBoard,ensureBoardAccess}=require('./tournament-image');
                const isButton=Boolean(ctx.source?.isButton?.());
                if(isButton&&(!current?.messageId||rest[1]!==current.id||ctx.source.message.id!==current.messageId))throw new UserError('Este botón pertenece a un panel anterior.');
                if(!['ver','unir','salir','crear','iniciar','resultado','match','quitar','cancelar','trasladar'].includes(sub))throw new UserError(tournaments.usage);
                const managing=!['ver','unir','salir'].includes(sub);
                const actor=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
                if(managing&&!tournaments.canManage(actor,ctx.guild,cfg))throw new UserError('Solo Staff, Mod, Admin, árbitro configurado o dueño pueden gestionar torneos.');
                if(sub==='ver'&&!current)return ctx.reply(tournaments.panel(null));
                if(current&&sub!=='crear'&&ctx.channel.id!==current.channelId){
                    if(sub!=='trasladar'&&sub!=='cancelar'){
                        throw new UserError((current.channelId?'Usa el canal original del torneo: <#'+current.channelId+'>. ':'')+'Si se eliminó, el dueño puede usar >tsb torneo trasladar CONFIRMAR en el nuevo canal.');
                    }
                    if(actor.id!==ctx.guild.ownerId||actor.id!==ctx.user.id)throw new UserError('Solo el dueño puede recuperar un torneo sin su canal original.');
                    if(rest.length!==2||rest[1]!=='CONFIRMAR')throw new UserError('Confirma con >tsb torneo '+sub+' CONFIRMAR.');
                    if(current.channelId){
                        // An empty cache, missing permissions or a timeout are not evidence of deletion.
                        try {
                            await ctx.guild.channels.fetch(current.channelId,{force:true});
                            throw new UserError('El canal original sigue registrado. Usa <#'+current.channelId+'>.');
                        } catch(error) {
                            if(error.code!==10003)throw error;
                        }
                    }
                    if(sub==='cancelar'){
                        const next=tournaments.transition(current,sub,{uid:actor.id,referee:true,args:rest.slice(1)});
                        this.store.patchGuild(ctx.guild.id,{tsbTournament:next});
                        return ctx.reply('Torneo cancelado. Se conservaron los inscritos y los resultados.');
                    }
                    await ensureBoardAccess(ctx);
                    const next={...current,channelId:ctx.channel.id,messageId:null};
                    const msg=await publishBoard(ctx,next,await imagePayload(ctx,next,s.players));
                    try{this.store.patchGuild(ctx.guild.id,{tsbTournament:{...next,messageId:msg.id}});}
                    catch(error){await msg.delete().catch(()=>{});throw error;}
                    return ctx.reply({content:'Torneo trasladado a este canal. Tablero: <'+msg.url+'>',allowedMentions:{parse:[]}});
                }
                if(sub==='trasladar')throw new UserError('Elige otro canal para recuperar un torneo cuyo canal original se haya eliminado.');
                await ensureBoardAccess(ctx);
                if(sub==='ver'){
                    const next={...current,channelId:current.channelId||ctx.channel.id};
                    const msg=await publishBoard(ctx,next,await imagePayload(ctx,next,s.players));
                    if(next.messageId!==msg.id||!current.channelId)this.store.patchGuild(ctx.guild.id,{tsbTournament:{...next,messageId:msg.id}});
                    return ctx.reply({content:'Tablero actualizado: <'+msg.url+'>',allowedMentions:{parse:[]}});
                }
                if(sub==='unir'&&actor.user?.bot)throw new UserError('Los bots no pueden inscribirse.');
                if(sub==='iniciar'&&current?.status==='registration'&&current.players.length===tournaments.capacity(current)){
                    for(const uid of current.players){const member=await ctx.guild.members.fetch({user:uid,force:true}).catch(()=>null);if(!member||member.user?.bot)throw new UserError('Un inscrito ya no pertenece al servidor. Usa >tsb torneo quitar @jugador antes de iniciar o cancela el torneo.');}
                }
                const verified=uid=>Boolean(this.verified(s).players[uid]);
                const next=tournaments.transition(current,sub,{uid:ctx.user.id,verified,referee:managing,args:rest.slice(1)});
                next.channelId=next.channelId||ctx.channel.id;
                if(sub==='crear')next.channelId=ctx.channel.id;
                const history=sub==='crear'&&current?[...(cfg.tsbTournamentHistory||[]),current].slice(-10):cfg.tsbTournamentHistory||[];
                // Render before persistence; no invisible registration if PNG generation fails.
                const payload=await imagePayload(ctx,next,s.players);
                if(sub==='crear'){
                    const msg=await publishBoard(ctx,next,payload);
                    try{this.store.patchGuild(ctx.guild.id,{tsbTournament:{...next,messageId:msg.id},tsbTournamentHistory:history});}
                    catch(error){await msg.delete().catch(()=>{});throw error;}
                    if(ctx.isSlash)return ctx.reply({content:'Torneo creado. Tablero publicado en este canal.',allowedMentions:{parse:[]}});
                    return;
                }
                this.store.patchGuild(ctx.guild.id,{tsbTournament:next,tsbTournamentHistory:history});
                let msg;try{
                    msg=await publishBoard(ctx,next,payload);
                    if(next.messageId!==msg.id)this.store.patchGuild(ctx.guild.id,{tsbTournament:{...next,messageId:msg.id}});
                }catch(error){
                    return ctx.reply('Cambio guardado, pero no pude actualizar la imagen. Usa >tsb torneo ver para reparar el panel.');
                }
                if(sub==='iniciar'||['resultado','match'].includes(sub)&&next.rounds.length>current.rounds.length){
                    const pending=next.rounds.at(-1).filter(m=>m.a&&m.b&&!m.winner);
                    const users=[...new Set(pending.flatMap(m=>[m.a,m.b]))];
                    if(users.length)await ctx.channel.send({content:'Nuevos cruces:\n'+pending.map(m=>'<@'+m.a+'> vs <@'+m.b+'>').join('\n'),allowedMentions:{parse:[],users}});
                }
                const text=sub==='unir'?'Inscripción guardada: '+next.players.length+'/'+tournaments.capacity(next)+'.':sub==='salir'?'Inscripción retirada.':next.status==='finished'?'Campeón: <@'+next.winner+'>.':'Tablero actualizado.';
                return ctx.reply({content:text,allowedMentions:{parse:[]}});
            }
            const save=()=>this.store.patchGuild(ctx.guild.id,{tsb:s});
            const refresh=()=>this.publish(ctx,s).catch(()=>{});
            const sync=async(uid,rank)=>{try{await syncRankRoles(ctx.guild,this.store,s,uid,rank);return '';}catch(e){return ' Rango guardado, pero no pude sincronizar los roles de Discord. Revisa permisos y usa >tsb syncroles @usuario.';}};
            const get=uid=>{if(!id.test(uid||'')||!Object.hasOwn(s.players,uid))throw new UserError('El jugador debe crear su perfil con >profile.');return s.players[uid];};
            if(action==='syncroles'){
                await this.referee(ctx,s);
                if(rest.length!==1)throw new UserError('Uso: >tsb syncroles @usuario.');
                const uid=this.resolve(s,rest[0]),p=get(uid);
                if(this.roblox.linked(uid)?.roblox!==p.roblox)throw new UserError('Perfil sin vínculo válido.');
                await syncRankRoles(ctx.guild,this.store,s,uid,p);
                return ctx.reply('Roles competitivos sincronizados.');
            }
            if(['reset','clearboard','deletematch'].includes(action)){
                if(ctx.user.id!==ctx.guild.ownerId)throw new UserError('Solo el dueño del servidor puede borrar registros competitivos.');
                if(rest.at(-1)!=='CONFIRMAR'||rest.length!==(action==='clearboard'?1:2))throw new UserError('Confirma la operación: >tsb reset @usuario CONFIRMAR | >tsb clearboard CONFIRMAR | >tsb deletematch ID CONFIRMAR.');
                const players={...s.players};let matches=s.matches,removed=[];let uid;
                if(action==='clearboard'){
                    for(const [id,p] of Object.entries(players))players[id]={...p,position:null};
                }else if(action==='reset'){
                    uid=this.resolve(s,rest[0]);delete players[uid];removed=matches.filter(m=>m.a===uid||m.b===uid);
                }else{
                    if(!/^[a-f0-9-]{8,36}$/iu.test(rest[0]))throw new UserError('Usa el ID de la partida (mínimo 8 caracteres).');
                    removed=matches.filter(m=>m.id.startsWith(rest[0].toLowerCase()));
                    if(removed.length!==1)throw new UserError('No encontré una partida única en el historial conservado.');
                }
                if(removed.length){
                    const ids=new Set(removed.map(m=>m.id));matches=matches.filter(m=>!ids.has(m.id));
                    for(const m of removed)for(const id of [m.a,m.b])if(players[id]){
                        const p=players[id],field=m.winner===id?'wins':'losses';players[id]={...p,[field]:Math.max(0,p[field]-1)};
                    }
                }
                s={...s,players,matches,audit:[...(s.audit||[]),{action,by:ctx.user.id,target:rest[0],at:Date.now()}].slice(-100)};save();await refresh();
                let warning='';if(uid&&Object.keys(s.rankRoles||{}).length){try{await syncRankRoles(ctx.guild,this.store,s,uid,null);}catch{warning=' No pude retirar los roles de Discord; revísalos manualmente.';}}
                return ctx.reply((action==='clearboard'?'Top 10 vaciado. Perfiles, rangos y resultados conservados.':action==='reset'?'Perfil competitivo eliminado. Roblox sigue vinculado. Se retiraron '+removed.length+' partidas del historial conservado.':'Partida eliminada y estadísticas corregidas.')+warning);
            }
            if(action==='join')return ctx.reply('Usa >profile para verificar Roblox y crear tu perfil. Solo los árbitros pueden añadirte al top.');
            if(action==='add'||action==='remove'){
                await this.referee(ctx,s);
                if(rest.length!==(action==='add'?2:1))throw new UserError('Uso: >tsb add 1 @usuario o >tsb remove @usuario.');
                const uid=this.resolve(s,rest[action==='add'?1:0]),p=get(uid);
                if(!p.roblox||this.roblox.linked(uid)?.roblox!==p.roblox){
                    if(action==='add')throw new UserError('El perfil no tiene una vinculación Roblox válida.');
                    if(userId(rest[0])!==uid)throw new UserError('Para retirar un puesto sin vínculo válido, usa >tsb remove con el ID de Discord o una mención.');
                }
                if(action==='add'){
                    const pos=Number(rest[0]);
                    if(!/^(?:[1-9]|10)$/u.test(rest[0]))throw new UserError('El puesto debe estar entre 1 y 10.');
                    if(Object.entries(s.players).some(([other,q])=>other!==uid&&q.position===pos))throw new UserError('Ese puesto está ocupado. Retira al jugador anterior antes de asignarlo.');
                    s.players={...s.players,[uid]:{...p,position:pos}};
                }else s.players={...s.players,[uid]:{...p,position:null}};
                save();await refresh();return ctx.reply(action==='add'?'Puesto #'+rest[0]+' asignado a <@'+uid+'>.':'Puesto retirado; su perfil y estadísticas se conservan.');
            }
            if(action==='leave'){
                if(rest.length)throw new UserError('Uso: >tsb leave.');
                const players={...s.players};delete players[ctx.user.id];s={...s,players,matches:s.matches.filter(m=>m.a!==ctx.user.id&&m.b!==ctx.user.id)};save();await refresh();let warning='';if(Object.keys(s.rankRoles||{}).length){try{await syncRankRoles(ctx.guild,this.store,s,ctx.user.id,null);}catch{warning=' No pude retirar tus roles competitivos; avisa al staff.';}}return ctx.reply('Saliste de la clasificación y retiré tus partidas del historial almacenado.'+warning);
            }
            if(action==='top'){
                const origin=require('./web').publicOrigin();
                return ctx.reply({content:origin?'Clasificación web: '+origin+'/servers/'+ctx.guild.id+'/tsb':undefined,embeds:await this.renderBoard(s,ctx.guild.name),allowedMentions:{parse:[]}});
            }
            if(action==='publish'){
                const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
                if(!isAdmin(member,ctx.guild))throw new UserError('Solo administradores pueden publicar el panel.');
                if(!s.channelId)throw new UserError('Configura un canal de clasificación en /setup.');
                await this.publish(ctx,s,true);return ctx.reply('Panel de clasificación actualizado.');
            }
            if(action==='phase'){
                await this.referee(ctx,s);
                const legacy=!/^[0-4]$/u.test(rest[0]||'');
                const phase=legacy?rest[1]:rest[0],tier=(legacy?(rest[2]||''):(rest[1]||'')).toLowerCase();
                const strength=legacy?null:(rest[2]||'').toLowerCase(),target=legacy?rest[0]:rest[3];
                if(!/^[0-4]$/u.test(phase||'')||!subranks.includes(tier)||(!legacy&&!['weak','stable','strong'].includes(strength))||rest.length!==(legacy?3:4))throw new UserError('Uso: >phase 1 low weak @usuario.');
                const uid=this.resolve(s,target),p=get(uid);
                if(!p.roblox||this.roblox.linked(uid)?.roblox!==p.roblox)throw new UserError('El perfil no tiene una vinculación Roblox válida.');
                const rank={phase:Number(phase),tier,strength,referee:ctx.user.id,at:Date.now()};
                s.players={...s.players,[uid]:{...p,phase:rank.phase,tier,strength,rankHistory:[...(p.rankHistory||[]),rank].slice(-100)}};
                save();const warning=await sync(uid,s.players[uid]);await refresh();return ctx.reply('Rango actualizado: '+phaseLabel(s.players[uid])+'.'+warning);
            }
            if(action==='vs'||action==='score'){
                const a=userId(rest[0]),b=userId(rest[1]);if(a===b)throw new UserError('Selecciona dos jugadores diferentes.');
                const pa=get(a),pb=get(b);
                if(this.roblox.linked(a)?.roblox!==pa.roblox||this.roblox.linked(b)?.roblox!==pb.roblox||!pa.roblox||!pb.roblox)throw new UserError('Los dos jugadores necesitan una cuenta Roblox vinculada.');
                if(action==='vs'){
                    if(rest.length!==2)throw new UserError('Uso: >tsb vs @jugador1 @jugador2.');
                    return ctx.reply({embeds:[new EmbedBuilder().setColor(0x5865f2).setTitle('TSB · Versus').setDescription('**<@'+a+'> VS <@'+b+'>**\n'+phaseLabel(pa)+' · '+phaseLabel(pb)+'\n'+pa.wins+'V / '+pa.losses+'D — '+pb.wins+'V / '+pb.losses+'D')],allowedMentions:{parse:[]}});
                }
                await this.authorise(ctx,s);
                const score=/^(\d{1,2})-(\d{1,2})$/u.exec(rest[2]||'');
                if(!score||score[1]===score[2])throw new UserError('Indica un marcador sin empate, por ejemplo 10-7.');
                const x=Number(score[1]),y=Number(score[2]);if(x===y)throw new UserError('No se permiten empates.');
                const winner=x>y?a:b;
                const note=rest.slice(3).join(' ').trim();
                if(note.length>300)throw new UserError('La nota admite hasta 300 caracteres.');
                const match={id:randomUUID(),a,b,score:x+'-'+y,winner,referee:ctx.user.id,at:Date.now(),note};
                s={...s,players:{...s.players,[a]:{...pa,wins:pa.wins+Number(winner===a),losses:pa.losses+Number(winner!==a)},[b]:{...pb,wins:pb.wins+Number(winner===b),losses:pb.losses+Number(winner!==b)}},matches:[...s.matches,match].slice(-500)};
                save();await refresh();
                return ctx.reply(await resultPayload(ctx,match,s.players));
            }
            throw new UserError('Usa >tsb help.');
        });
    }
}
module.exports={Competitive,state,standings,phaseLabel,board,flag,PHASES,resultPayload};
