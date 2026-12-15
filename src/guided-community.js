'use strict';
const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder, ChannelType, MessageFlags } = require('discord.js');
const { UserError, ExpiringCache, Serial } = require('./core');
const { isAdmin } = require('./access');
const { P } = require('./permissions');
const { volunteer, voluntaryText } = require('./community-expansion');
const { greetings, renderTemplate, validateTemplate } = require('./templates');
const { greetingDesigns, initialTemplates } = require('./greeting-design');

function topic(text) {
    // Full server requests must never be mistaken for the welcome channel name.
    if(require('./server-builder').request(text)?.kind==='server')return null;
    const t = String(text || '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    if (/\b(?:reaction\s*roles?|roles?\s+(?:por|de|con)\s+reacci[oó]n(?:es)?|roles?\s+voluntarios?)\b/u.test(t) ||
        /\b(?:reacciona\w*|reaccion\w*)\b/u.test(t) && /\brol(?:es)?\b/u.test(t)) return 'reaction';
    if (/\b(?:crea\w*|configura\w*|haz\w*|pon\w*|activa\w*|disena\w*|quiero|personaliza\w*|prepara\w*)\s+(?:(?:un|una|el|la|los|las|mi|mis|mensaje|mensajes|sistema|de)\s+){0,4}(?:bienvenidas?|welcome|despedidas?|goodbye)\b/u.test(t) && !/\b(?:canal(?:es)?|categorias?|roles?)\s+(?:llamad[oa]s?\s+|de nombre\s+)?(?:welcome|goodbye)\b/u.test(t))
        return /\b(?:despedidas?|goodbye)\b/u.test(t) ? 'goodbye' : 'welcome';
    return null;
}
class GuidedCommunity {
    constructor(store,community,openGreeting,canDraftGreeting=()=>false) {
        this.store=store; this.community=community; this.openGreeting=openGreeting; this.canDraftGreeting=canDraftGreeting;
        this.drafts=new ExpiringCache(15*60000,250); this.serial=new Serial();
    }
    async admin(g,userId) {
        const member=await g.members.fetch({user:userId,force:true});
        if(!isAdmin(member,g)) throw new UserError('Solo el dueño o un administrador puede configurar estos paneles.');
        return member;
    }
    async destination(g,member,id,kind,bot) {
        const c=await g.channels.fetch(id).catch(()=>null), me=bot||await g.members.fetchMe({force:true});
        const types=kind==='reaction'?[ChannelType.GuildText]:[ChannelType.GuildText,ChannelType.GuildAnnouncement];
        if(!types.includes(c?.type)||!c.permissionsFor(member)?.has([P.ViewChannel,P.SendMessages])||
          !c.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks,...(kind==='reaction'?[P.ReadMessageHistory,P.AddReactions]:[])]))
            throw new UserError('Elige un canal accesible y revisa los permisos de Timmy.');
        return c;
    }
    async selectSavedChannel(d,member) {
        const saved=greetings(this.store.guild(d.guild),d.kind);
        if(!saved.length)return;
        const me=await member.guild.members.fetchMe({force:true}).catch(()=>null);
        if(!me)return;
        for(const {channelId} of saved){
            const channel=await this.destination(member.guild,member,channelId,d.kind,me).catch(()=>null);
            if(channel){d.channel=channel.id;return;}
        }
    }
    greetingSource(d) {
        const selected=greetingDesigns.find(style=>style.value===d.design);
        const saved=greetings(this.store.guild(d.guild),d.kind).find(entry=>entry.channelId===d.channel);
        return selected?.[d.kind]||saved?.text||initialTemplates[d.kind];
    }
    greetingView(id,d,member) {
        const key=action=>'tm:guided:'+id+':'+action;
        const name=d.kind==='welcome'?'Bienvenida':'Despedida';
        const cancel=new ButtonBuilder().setCustomId(key('cancel')).setLabel('Cancelar').setStyle(ButtonStyle.Secondary);
        if(!d.privateView)return {
            content:'Configura '+name.toLowerCase()+' en el editor privado de Timmy.',
            components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(key('open')).setLabel('Elegir diseño').setStyle(ButtonStyle.Primary))],
            allowedMentions:{parse:[]}
        };
        const channel=new ChannelSelectMenuBuilder().setCustomId(key('channel')).setPlaceholder('Selecciona el canal')
            .setChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement);
        if(d.channel)channel.setDefaultChannels(d.channel);
        const styles=greetingDesigns.map(({value,label,description})=>({value,label,description,default:d.design===value}));
        if(d.offerAI)styles.push({value:'ai',label:'Diseño con IA',description:'Genera un borrador a partir de tu petición.',default:d.design==='ai'});
        const picker=new StringSelectMenuBuilder().setCustomId(key('design')).setPlaceholder('Elige cómo se verá').addOptions(styles);
        let preview={content:'',embeds:[],components:[]}, invalid=false;
        const instructions=[`**${name} · Vista previa**`,d.channel?`Destino <#${d.channel}>`:`Selecciona el canal para el mensaje de ${name.toLowerCase()}.`];
        if(d.design==='ai')instructions.push('Abre el editor para generar el borrador con tu petición.');
        else {
            try {
                const source=this.greetingSource(d);
                preview=renderTemplate(validateTemplate(source,member),member);
            }catch{
                invalid=true;
                instructions.push('El diseño guardado no se pudo mostrar. Elige otro diseño para abrir el editor.');
            }
        }
        const content=[instructions.join('\n'),preview.content].filter(Boolean).join('\n\n');
        return {
            content:content.length<=2000?content:preview.content,
            embeds:preview.embeds,
            components:[...preview.components,new ActionRowBuilder().addComponents(channel),new ActionRowBuilder().addComponents(picker),
                new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(key('confirm')).setLabel('Abrir editor').setStyle(ButtonStyle.Success).setDisabled(!d.channel||invalid),cancel)],
            allowedMentions:{parse:[],repliedUser:false}
        };
    }
    view(id,d,member) {
        if(d.kind!=='reaction')return this.greetingView(id,d,member);
        const key=a=>'tm:guided:'+id+':'+a;
        const rows=[new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId(key('channel'))
            .setPlaceholder('1. Selecciona el canal').setChannelTypes(ChannelType.GuildText))];
        rows.push(new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(key('role')).setPlaceholder('2. Selecciona el rol')));
        const ready=Boolean(d.channel&&d.role);
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(key('confirm')).setLabel('Confirmar y publicar').setStyle(ButtonStyle.Success).setDisabled(!ready),
            new ButtonBuilder().setCustomId(key('cancel')).setLabel('Cancelar').setStyle(ButtonStyle.Danger)));
        const content='**Timmy · Roles por reacción**\n1. Canal: '+(d.channel?'<#'+d.channel+'>':'pendiente')+'\n2. Rol: '+(d.role?'<@&'+d.role+'>':'pendiente')+
            '\n3. Revisa la vista previa y confirma. Nada se publica todavía.';
        const embeds=ready?[{title:'Vista previa del panel',description:voluntaryText(d.roleName,'reaction'),color:0xb8a5ff}]:[];
        return {content,embeds,components:rows,allowedMentions:{parse:[]}};
    }
    async start(ctx,kind,prompt='',{privateView=ctx.source?.ephemeral===true}={}) {
        if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa un canal normal del servidor.');
        const id=randomUUID(),d={guild:ctx.guild.id,user:ctx.user.id,origin:ctx.channel.id,kind,prompt,channel:null,role:null,privateView};
        const c=prompt.match(/<#(\d{17,20})>/)?.[1], role=prompt.match(/<@&(\d{17,20})>/)?.[1];
        const member=await this.admin(ctx.guild,ctx.user.id);
        if(c)d.channel=(await this.destination(ctx.guild,member,c,kind)).id;
        if(role&&kind==='reaction'){const selected=await volunteer(ctx.guild,this.store.guild(ctx.guild.id),role,member,this.store.data?.tickets);d.role=selected.id;d.roleName=selected.name;}
        if(kind!=='reaction') {
            d.offerAI=Boolean(prompt.replace(/<#\d{17,20}>/gu,'').trim()&&this.canDraftGreeting(d.guild));
            d.design=d.offerAI?'ai':'current';
            if(privateView&&!d.channel)await this.selectSavedChannel(d,member);
        }
        this.drafts.set(id,d);
        await ctx.reply(this.view(id,d,member));
    }
    async route(ctx,text) {
        const kind=topic(text);
        if(!kind||!ctx.guild||!this.store.guild(ctx.guild.id).ai)return false;
        if(!isAdmin(await ctx.guild.members.fetch({user:ctx.user.id,force:true}),ctx.guild)){
            await ctx.reply('Sí, Timmy permite '+(kind==='reaction'?'roles por reacción con ✅ y ❌. Pide a un administrador que use >reactionrole.':'mensajes automáticos. Pide a un administrador que use >'+kind+' setup.')+'');return true;
        }
        await this.start(ctx,kind,text);return true;
    }
    async handle(i) {
        if(!i.customId?.startsWith('tm:guided:'))return false;
        const [,,id,action]=i.customId.split(':');
        return this.serial.run(id,async()=>{
            const d=this.drafts.get(id);
            if(!d||d.done||d.guild!==i.guildId||d.user!==i.user.id||d.origin!==i.channelId)throw new UserError('Este asistente caducó o pertenece a otra persona.');
            const member=await this.admin(i.guild,i.user.id);
            if(d.kind!=='reaction'&&!d.privateView){
                if(action!=='open'||!i.isButton())throw new UserError('Abre el editor privado para elegir el diseño.');
                await i.deferReply({flags:MessageFlags.Ephemeral});
                if(!d.channel)await this.selectSavedChannel(d,member);
                await i.editReply(this.view(id,{...d,privateView:true},member));
                d.privateView=true;
                return true;
            }
            if(action==='cancel'&&i.isButton()){d.done=true;await i.update({content:'Configuración cancelada. No se realizaron cambios.',embeds:[],components:[]});return true;}
            if(action==='channel'&&i.isChannelSelectMenu()){await i.deferUpdate();d.channel=(await this.destination(i.guild,member,i.values[0],d.kind)).id;await i.editReply(this.view(id,d,member));return true;}
            if(action==='design'&&i.isStringSelectMenu()&&d.kind!=='reaction'){
                const design=i.values[0];
                if(!(design==='ai'&&d.offerAI)&&!greetingDesigns.some(style=>style.value===design))throw new UserError('Elige un diseño disponible.');
                d.design=design;
                await i.update(this.view(id,d,member));
                return true;
            }
            if(action==='role'&&i.isRoleSelectMenu()&&d.kind==='reaction'){await i.deferUpdate();const selected=await volunteer(i.guild,this.store.guild(i.guild.id),i.values[0],member,this.store.data?.tickets);d.role=selected.id;d.roleName=selected.name;await i.editReply(this.view(id,d));return true;}
            if(action!=='confirm'||!i.isButton()||!d.channel||(d.kind==='reaction'&&!d.role))throw new UserError('Completa los pasos antes de confirmar.');
            await i.deferUpdate();
            await this.destination(i.guild,member,d.channel,d.kind);
            if(d.kind==='reaction'){
                const selected=await volunteer(i.guild,this.store.guild(i.guild.id),d.role,member,this.store.data?.tickets);
                if(selected.name!==d.roleName){d.roleName=selected.name;await i.editReply(this.view(id,d));return true;}
                const fields=new Map(Object.entries({section:'volunteer',action:'publish',confirm:'yes',channel:d.channel,role:d.role,kind:'reaction'}));
                await this.community.save(i.guild,member,fields,{discord:true});
                d.done=true;
                await i.editReply({content:'Panel de roles publicado en <#'+d.channel+'>.',embeds:[],components:[],allowedMentions:{parse:[]}});
            }else{
                const ctx={guild:i.guild,member,user:i.user,channel:i.channel,source:i,isSlash:true,reply:payload=>i.followUp(typeof payload==='string'?{content:payload,flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}}:{...payload,flags:MessageFlags.Ephemeral})};
                await this.openGreeting(ctx,d.kind,d.channel,d.design==='ai'?d.prompt:'',d.design==='ai'?null:this.greetingSource(d));
                d.done=true;await i.editReply({content:'Editor abierto. Guarda el diseño para activar la configuración.',embeds:[],components:[]});
            }
            return true;
        });
    }
}
module.exports={GuidedCommunity,topic};
