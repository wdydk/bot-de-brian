'use strict';
const {randomUUID}=require('node:crypto');
const {EmbedBuilder}=require('discord.js');
const {UserError,Serial}=require('./core');
const {isAdmin}=require('./access');
const PHASES=['Elite','Avanzado','Intermedio','Aprendiz','Principiante'];
const subranks=['low','mid','high'];
const id=/^\d{17,20}$/u;
const userId=s=>/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/u.exec(s||'')?.slice(1).find(Boolean);
const defaults=()=>({enabled:false,refereeRole:null,channelId:null,messageId:null,players:{},matches:[]});
function state(cfg){return {...defaults(),...cfg.tsb};}
function standings(s){
    return Object.entries(s.players).sort((a,b)=>(a[1].phase??5)-(b[1].phase??5) ||
        subranks.indexOf(b[1].tier)-subranks.indexOf(a[1].tier) ||
        (b[1].wins-b[1].losses)-(a[1].wins-a[1].losses)||a[0].localeCompare(b[0]));
}
const phaseLabel=p=>p.phase===null?'Sin evaluar':'Phase '+p.phase+' '+(p.tier||'mid');
function board(s,guildName){
    const lines=standings(s).slice(0,20).map(([id,p],i)=>'**#'+(i+1)+'** <@'+id+'> · '+phaseLabel(p)+' · '+p.wins+'V / '+p.losses+'D');
    return new EmbedBuilder().setColor(0x5865f2).setTitle(('TSB Competitive · '+guildName).slice(0,256))
        .setDescription(lines.join('\n')||'Todavía no hay jugadores. Usa >tsb join.').setFooter({text:'Clasificación comunitaria · Phase 0 es la máxima'}).setTimestamp();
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
    async authorise(ctx,s){
        const m=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
        if(!isAdmin(m,ctx.guild)&&(!s.refereeRole||!m.roles.cache.has(s.refereeRole)))throw new UserError('Solo un administrador o árbitro configurado puede registrar resultados.');
    }
    async publish(ctx,s,create=false){
        if(!s.channelId)return;
        const ch=await ctx.guild.channels.fetch(s.channelId);
        if(!ch?.isTextBased())throw new UserError('El canal de clasificación no está disponible.');
        const payload={embeds:[board(s,ctx.guild.name)],allowedMentions:{parse:[]}};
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
            if(action==='help')return ctx.reply('**TSB Competitive**\n>tsb join | leave | top | vs @a @b\nÁrbitros: >tsb phase @usuario 0-4 low|mid|high\n>tsb score @a @b 10-7\nAdmins: >tsb publish. Configura canales y árbitros en /setup.');
            if(!s.enabled&&action!=='leave')throw new UserError('Activa TSB Competitive en /setup.');
            const save=()=>this.store.patchGuild(ctx.guild.id,{tsb:s});
            const refresh=()=>this.publish(ctx,s).catch(()=>{});
            const get=uid=>{if(!id.test(uid||'')||!Object.hasOwn(s.players,uid))throw new UserError('Ambos jugadores deben inscribirse con >tsb join.');return s.players[uid];};
            if(action==='join'){
                if(rest.length)throw new UserError('Uso: >tsb join.');
                const linked=this.roblox.linked(ctx.user.id);
                if(!linked)throw new UserError('Primero vincula tu Roblox con >robloxlink.');
                const profile=await this.roblox.profile(linked.roblox);
                if(this.roblox.linked(ctx.user.id)?.roblox!==linked.roblox)throw new UserError('Tu vinculación cambió. Reintenta.');
                const old=s.players[ctx.user.id];
                if(old&&old.roblox!==linked.roblox)throw new UserError('Tu cuenta Roblox cambió. Usa >tsb leave y vuelve a inscribirte.');
                s={...s,players:{...s.players,[ctx.user.id]:{...(old||{phase:null,tier:'mid',wins:0,losses:0}),roblox:linked.roblox,username:profile.name}}};save();await refresh();
                return ctx.reply('Inscripción confirmada. Tu perfil Roblox y estadísticas se muestran a miembros del servidor. Usa >tsb leave para salir.');
            }
            if(action==='leave'){
                if(rest.length)throw new UserError('Uso: >tsb leave.');
                const players={...s.players};delete players[ctx.user.id];s={...s,players,matches:s.matches.filter(m=>m.a!==ctx.user.id&&m.b!==ctx.user.id)};save();await refresh();return ctx.reply('Saliste de la clasificación y retiré tus partidas del historial almacenado.');
            }
            if(action==='top'){
                const origin=require('./web').publicOrigin();
                return ctx.reply({content:origin?'Clasificación web: '+origin+'/servers/'+ctx.guild.id+'/tsb':undefined,embeds:[board(s,ctx.guild.name)],allowedMentions:{parse:[]}});
            }
            if(action==='publish'){
                const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
                if(!isAdmin(member,ctx.guild))throw new UserError('Solo administradores pueden publicar el panel.');
                if(!s.channelId)throw new UserError('Configura un canal de clasificación en /setup.');
                await this.publish(ctx,s,true);return ctx.reply('Panel de clasificación actualizado.');
            }
            if(action==='phase'){
                await this.authorise(ctx,s);
                const uid=userId(rest[0]),phase=rest[1],tier=(rest[2]||'mid').toLowerCase();
                if(!/^[0-4]$/u.test(phase||'')||!subranks.includes(tier)||rest.length>3)throw new UserError('Uso: >tsb phase @usuario 0-4 low|mid|high.');
                const p=get(uid);s={...s,players:{...s.players,[uid]:{...p,phase:Number(phase),tier}}};save();await refresh();return ctx.reply('Rango actualizado: '+phaseLabel(s.players[uid])+'.');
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
                if(rest.length!==3||!score||score[1]===score[2])throw new UserError('Indica un marcador sin empate, por ejemplo 10-7.');
                const x=Number(score[1]),y=Number(score[2]);if(x===y)throw new UserError('No se permiten empates.');
                const winner=x>y?a:b;
                const match={id:randomUUID(),a,b,score:x+'-'+y,winner,referee:ctx.user.id,at:Date.now()};
                s={...s,players:{...s.players,[a]:{...pa,wins:pa.wins+Number(winner===a),losses:pa.losses+Number(winner!==a)},[b]:{...pb,wins:pb.wins+Number(winner===b),losses:pb.losses+Number(winner!==b)}},matches:[...s.matches,match].slice(-500)};
                save();await refresh();
                const result=new EmbedBuilder().setColor(0x5865f2).setTitle('TSB · Resultado confirmado')
                    .setDescription('**<@'+a+'> VS <@'+b+'>**\n# '+match.score+'\nGanador: <@'+winner+'>\nÁrbitro: <@'+ctx.user.id+'>')
                    .addFields({name:pa.username,value:phaseLabel(pa)+' · '+s.players[a].wins+'V / '+s.players[a].losses+'D',inline:true},
                        {name:pb.username,value:phaseLabel(pb)+' · '+s.players[b].wins+'V / '+s.players[b].losses+'D',inline:true})
                    .setFooter({text:'Partida '+match.id.slice(0,8)}).setTimestamp();
                return ctx.reply({embeds:[result],allowedMentions:{parse:[]}});
            }
            throw new UserError('Usa >tsb help.');
        });
    }
}
module.exports={Competitive,state,standings,phaseLabel,board,PHASES};
