'use strict';
const {randomUUID}=require('node:crypto');
const {EmbedBuilder,escapeMarkdown}=require('discord.js');
const {UserError,Serial}=require('./core');
const {isAdmin}=require('./access');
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
function board(s,guildName,avatars=new Map()){
    const slots=new Map(standings(s).map(([uid,p])=>[p.position,[uid,p]]));
    return Array.from({length:10},(_,i)=>{
        const entry=slots.get(i+1),e=new EmbedBuilder().setColor(i===0?0xe8b44f:0x5865f2);
        if(i===0)e.setAuthor({name:('TSB Competitive · '+guildName).slice(0,256)});
        if(!entry)e.setDescription('**#'+(i+1)+' · Vacante**');
        else{
            const [uid,p]=entry;
            e.setDescription('**#'+(i+1)+' · '+clean(p.displayName||p.username)+'** | <@'+uid+'>\n[ '+clean(p.username)+' ](https://www.roblox.com/users/'+p.roblox+'/profile)\n╭ **Rank:** '+phaseLabel(p)+'\n├ **Host:** '+clean(p.host)+'\n├ **State:** '+clean(p.status||'Disponible')+'\n╰ **Country:** '+flag(p.country)+' · '+p.wins+'V / '+p.losses+'D');
            const avatar=avatars.get(p.roblox);if(avatar)e.setThumbnail(avatar);
        }
        if(i===9)e.setFooter({text:'Timmy Max · Top 10 · Puestos asignados por árbitros'}).setTimestamp();
        return e;
    });
}
async function resultCards(ctx,match,players){
    const [left,right]=match.score.split('-');
    const summary=new EmbedBuilder().setColor(0x5865f2).setAuthor({name:'TIMMY MAX  /  COMPETITIVE'})
        .setTitle('Resultado oficial · 1v1')
        .setDescription('# '+left+' : '+right+'\n<@'+match.a+'>  **VS**  <@'+match.b+'>')
        .addFields({name:'Ganador',value:'🏆 <@'+match.winner+'>',inline:true},{name:'Árbitro',value:'<@'+match.referee+'>',inline:true},
            {name:'Nota',value:match.note?escapeMarkdown(match.note):'Sin nota'})
        .setFooter({text:'Partida '+match.id.slice(0,8)}).setTimestamp(match.at);
    const cards=await Promise.all([match.a,match.b].map(async(uid,i)=>{
        const p=players[uid],won=uid===match.winner;
        const member=await ctx.guild.members.fetch({user:uid,force:true}).catch(()=>null);
        const name=member?.displayName||member?.user?.username||p.displayName||p.username||'Jugador';
        const e=new EmbedBuilder().setColor(won?0x57f287:0xed4245)
            .setTitle((won?'VICTORIA':'DERROTA')+' · '+name.slice(0,80))
            .setDescription('<@'+uid+'> · **'+(i===0?left:right)+' puntos**')
            .addFields({name:'Rank',value:phaseLabel(p),inline:true},{name:'Récord',value:p.wins+'V / '+p.losses+'D',inline:true},
                {name:'Top',value:p.position?'#'+p.position:'Sin puesto',inline:true});
        const avatar=member?.displayAvatarURL?.({size:256,extension:'png',forceStatic:true})||member?.user?.displayAvatarURL?.({size:256,extension:'png',forceStatic:true});
        if(avatar)e.setThumbnail(avatar);
        return e;
    }));
    return [summary,...cards];
}
class Competitive{
    constructor(store,roblox){this.store=store;this.roblox=roblox;this.serial=new Serial();}
    async configure(ctx,key,value){
        return this.serial.run(ctx.guild.id,async()=>{
            const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
            if(!isAdmin(member,ctx.guild))throw new UserError('Solo administradores configuran TSB.');
            const s=state(this.store.guild(ctx.guild.id));
            if(key==='enabled')s.enabled=Boolean(value);
            else if(key==='refereeRole'){
                const role=await ctx.guild.roles.fetch(value,{force:true});
                if(!role||role.id===ctx.guild.id||role.managed)throw new UserError('Elige un rol normal de árbitro.');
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
        return board(valid,guildName,await this.roblox.avatars(ids));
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
    async run(ctx,args){
        if(!ctx.guild)throw new UserError('Usa >tsb dentro del servidor.');
        return this.serial.run(ctx.guild.id,async()=>{
            let s=state(this.store.guild(ctx.guild.id));
            const action=(args[0]||'help').toLowerCase(), rest=args.slice(1);
            if(action==='help')return ctx.reply('**TSB Competitive**\n>profile | >tsb top | >tsb vs @a @b | >tsb leave\nÁrbitros: >tsb add 1 @usuario | >tsb remove @usuario | >phase 1 low weak @usuario | >tsb score @a @b 10-7 [nota] · /tsb score\nAdmins: >tsb publish. Configura canales y árbitros en /setup.');
            if(!s.enabled&&action!=='leave')throw new UserError('Activa TSB Competitive en /setup.');
            const save=()=>this.store.patchGuild(ctx.guild.id,{tsb:s});
            const refresh=()=>this.publish(ctx,s).catch(()=>{});
            const get=uid=>{if(!id.test(uid||'')||!Object.hasOwn(s.players,uid))throw new UserError('El jugador debe crear su perfil con >profile.');return s.players[uid];};
            if(action==='join')return ctx.reply('Usa >profile para verificar Roblox y crear tu perfil. Solo los árbitros pueden añadirte al top.');
            if(action==='add'||action==='remove'){
                await this.referee(ctx,s);
                if(rest.length!==(action==='add'?2:1))throw new UserError('Uso: >tsb add 1 @usuario o >tsb remove @usuario.');
                const uid=this.resolve(s,rest[action==='add'?1:0]),p=get(uid);
                if(!p.roblox||this.roblox.linked(uid)?.roblox!==p.roblox)throw new UserError('El perfil no tiene una vinculación Roblox válida.');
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
                const players={...s.players};delete players[ctx.user.id];s={...s,players,matches:s.matches.filter(m=>m.a!==ctx.user.id&&m.b!==ctx.user.id)};save();await refresh();return ctx.reply('Saliste de la clasificación y retiré tus partidas del historial almacenado.');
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
                save();await refresh();return ctx.reply('Rango actualizado: '+phaseLabel(s.players[uid])+'.');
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
                return ctx.reply({embeds:await resultCards(ctx,match,s.players),allowedMentions:{parse:[]}});
            }
            throw new UserError('Usa >tsb help.');
        });
    }
}
module.exports={Competitive,state,standings,phaseLabel,board,flag,PHASES,resultCards};
