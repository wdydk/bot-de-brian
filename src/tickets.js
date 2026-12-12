'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, AttachmentBuilder, MessageFlags
} = require('discord.js');
const { UserError, Serial, cut } = require('./core');
const { P } = require('./permissions');
const { validateTemplate, renderTemplate } = require('./templates');
const CATEGORIES = { soporte: 'Dudas / soporte', reporte: 'Reportar a un usuario', recompensa: 'Reclamar recompensa', postulacion: 'Postulación a staff' };
const ticketThemes = [
    { value: 'clasico', label: 'Clásico', description: 'Morado y con instrucciones en el texto.' },
    { value: 'guiado', label: 'Guiado', description: 'Verde y con campos para los pasos y el estado.' },
    { value: 'compacto', label: 'Compacto', description: 'Azul y con las instrucciones esenciales.' }
];
const panelSources = {
    clasico: '{embed}$v{color: #b8a5ff}$v{title: Soporte • {guild.name}}$v{description: Abre un ticket privado para recibir ayuda. Describe el problema y adjunta pruebas si hace falta.\n\nLa IA puede ayudar; las decisiones de moderación corresponden al staff.}',
    guiado: '{embed}$v{color: #5caa92}$v{title: Centro de ayuda de {guild.name}}$v{description: Habla con el equipo en un canal privado.}$v{field: 1. Elige un motivo && Usa el control de abajo. && false}$v{field: 2. Completa la solicitud && Explica qué pasó y agrega pruebas en el ticket si las tienes. && false}$v{footer: El equipo de soporte revisará tu solicitud.}',
    compacto: '{embed}$v{color: #459fd7}$v{title: Soporte privado}$v{description: Selecciona un motivo para abrir un ticket y hablar con el equipo de {guild.name}.}'
};
const validTheme = value => ticketThemes.some(theme => theme.value === value) ? value : 'clasico';

function openingEmbed(ticket) {
    const {label, summary, aiActive, claimedBy, createdAt} = ticket;
    const state = aiActive ? 'IA activa' : 'IA pausada';
    const info = cut(summary,1000);
    const embed = new EmbedBuilder();
    if (ticket.openingTheme === 'guiado') {
        return embed.setColor(0x5caa92).setTitle('Ticket abierto').setDescription('Continúa la conversación aquí. Puedes adjuntar pruebas en este canal.')
            .addFields({name:'Motivo',value:cut(label,256),inline:true},{name:'Estado',value:state,inline:true},{name:'Solicitud',value:info})
            .setFooter({text:claimedBy ? 'Asignado a una persona de soporte.' : 'Esperando al equipo de soporte.'}).setTimestamp(createdAt);
    }
    if (ticket.openingTheme === 'compacto') {
        return embed.setColor(0x459fd7).setTitle(cut(label,256)).setDescription(info)
            .setFooter({text:claimedBy ? `${state} · En atención` : state});
    }
    const guidance = aiActive ? 'Escribe tu consulta. La IA está activa; el staff puede pausarla.' : 'La IA está pausada. El equipo seguirá la conversación en este canal.';
    return embed.setColor(0x7c83ff).setTitle(cut(label,256)).setDescription(info).setFooter({text:guidance});
}

function disableTicketControls(row) {
    return {...row,components:row.components.map(control=>({...control,disabled:true}))};
}

class Tickets {
    constructor(client, store, log) {
        this.client = client; this.store = store; this.log = log; this.serial = new Serial();
        this.directory = path.join(store.directory, 'transcripts');
        fs.mkdirSync(this.directory, { recursive: true });
    }
    get(channelId) { return this.store.data.tickets[channelId]; }
    staff(member, cfg, ticket) { if(ticket?.extraPanelId)return member.id===member.guild?.ownerId||member.permissions.has(P.Administrator)||Boolean(ticket.supportRole&&member.roles.cache.has(ticket.supportRole)); if(ticket?.competitive)return member.id===member.guild?.ownerId||member.permissions.has(P.Administrator)||Boolean(ticket.refereeRole&&ticket.refereeRole===cfg.tsb?.refereeRole&&member.roles.cache.has(ticket.refereeRole)); return member.permissions.has(P.ManageChannels) || Boolean(cfg.supportRole && member.roles.cache.has(cfg.supportRole)); }
    options(cfg) {
        return cfg.ticketOptions || Object.entries(CATEGORIES).map(([key,label])=>({key,label,question:'Tu solicitud y usuario de Roblox (si aplica)'}));
    }
    menu(cfg) {
        const options=this.options(cfg);
        if(cfg.ticketStyle === 'buttons') return new ActionRowBuilder().addComponents(options.map(o=>{
            const b=new ButtonBuilder().setCustomId(`tm:ticket:open:${o.key}`).setLabel(o.label).setStyle(ButtonStyle.Secondary);
            if(o.emoji) b.setEmoji(o.emoji); return b;
        })).toJSON();
        return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tm:ticket:open').setPlaceholder('Selecciona el motivo')
            .addOptions(options.map(o=>({label:o.label,value:o.key,...(o.emoji ? {emoji:o.emoji} : {})})))).toJSON();
    }
    panelSource(cfg) {
        const theme = cfg.ticketPanelTheme;
        if ((theme == null || theme === 'personalizado') && cfg.ticketTemplate) return cfg.ticketTemplate;
        return panelSources[validTheme(theme)];
    }
    panelPayload(member,cfg) {
        const payload = renderTemplate(validateTemplate(this.panelSource(cfg),member),member);
        const components = [...payload.components,this.menu(cfg)];
        return {embeds:payload.embeds,components,allowedMentions:{parse:[]},...(payload.content ? {content:payload.content} : {})};
    }
    preview(member,cfg,{target='panel',panelTheme=cfg.ticketPanelTheme,openingTheme=cfg.ticketOpeningTheme}={}) {
        if (target === 'opening') {
            const sample = {label:'Dudas / soporte',summary:'Necesito ayuda para encontrar las reglas de la comunidad.',aiActive:true,createdAt:Date.now(),openingTheme:validTheme(openingTheme)};
            return {content:null,embeds:[openingEmbed(sample)],components:[disableTicketControls(this.row(sample).toJSON())],allowedMentions:{parse:[]}};
        }
        const payload = this.panelPayload(member,{...cfg,ticketPanelTheme:panelTheme});
        return {...payload,content:payload.content || null,components:payload.components.map(disableTicketControls)};
    }
    async panel(channel, member) {
        const guildId = channel.guild.id;
        return this.serial.run('panel:' + guildId, async () => {
            const cfg = this.store.guild(guildId);
            member ||= await channel.guild.members.fetchMe();
            const data = this.panelPayload(member,cfg);
            if (cfg.ticketPanelChannel === channel.id && cfg.ticketPanelMessage) {
                try {
                    const panel = await channel.messages.fetch(cfg.ticketPanelMessage);
                    if (panel?.author.id === this.client.user.id) {
                        return await panel.edit({content:null, embeds:[], attachments:[], ...data});
                    }
                } catch (error) {
                    if (error.code !== 10008) throw new UserError('No pude actualizar el panel de tickets. Revisa el acceso de Timmy al canal y vuelve a intentarlo.');
                }
            }
            const panel = await channel.send(data);
            try {
                this.store.patchGuild(guildId, {ticketPanelChannel:channel.id, ticketPanelMessage:panel.id, setupAt:cfg.setupAt || Date.now()});
            } catch (error) {
                await panel.delete().catch(() => {});
                throw error;
            }
            return panel;
        });
    }
    row(ticket) {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('tm:ticket:claim').setLabel('Atender').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('tm:ticket:ai').setLabel(ticket.aiActive ? 'IA activa' : 'IA pausada').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('tm:ticket:transcript').setLabel('Transcripción').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('tm:ticket:close').setLabel('Cerrar').setStyle(ButtonStyle.Danger)
        );
    }
    async transcript(channel) {
        const messages = [];
        let before;
        for (let page = 0; page < 10; page++) {
            const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
            messages.push(...batch.values());
            if (batch.size < 100) break;
            before = batch.last().id;
        }
        const body = [
            `Ticket ${channel.id} | ${channel.name}`,
            `Exportado ${new Date().toISOString()}. Máximo: últimos 1000 mensajes.`,
            'Los enlaces de adjuntos pueden caducar. Guarda las pruebas importantes por separado.', ''
        ];
        for (const m of messages.reverse()) {
            body.push(`[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag} (${m.author.id})`, m.content || '');
            for (const embed of m.embeds) body.push(embed.title || '', embed.description || '', ...embed.fields.map(f => `${f.name}: ${f.value}`));
            for (const attachment of m.attachments.values()) body.push(`Adjunto: ${attachment.name} ${attachment.url}`);
            body.push('');
        }
        return Buffer.from(body.join('\n'), 'utf8');
    }
    async open(interaction, category, extra = null) {
        const guild = interaction.guild;
        const cfg = this.store.guild(guild.id);
        const key = `${guild.id}:${interaction.user.id}`;
        const option = extra ? {label:extra.title} : this.options(cfg).find(o=>o.key===category);
        if(!option) throw new UserError('Esa opción ya no está disponible. Abre el panel actualizado.');
        return this.serial.run(key, async () => {
            const parentId=extra?.category||cfg.ticketCategory, supportId=extra?.role||cfg.supportRole;
            if (!parentId || !supportId) throw new UserError('El staff debe ejecutar >ticketsetup primero.');
            const parent = await guild.channels.fetch(parentId).catch(() => null);
            const support = await guild.roles.fetch(supportId).catch(() => null);
            if (!parent || parent.type !== ChannelType.GuildCategory || !support || support.id === guild.id) throw new UserError('La categoría o rol de soporte ya no existe. Repite >ticketsetup.');
            for (const [channelId, ticket] of Object.entries(this.store.data.tickets)) {
                if (ticket.competitive || ticket.guildId !== guild.id || ticket.ownerId !== interaction.user.id || (ticket.extraPanelId||null)!==(extra?category:null)) continue;
                const exists = await guild.channels.fetch(channelId).catch(error => {
                    if (error.code === 10003) return null;
                    throw error;
                });
                if (exists) throw new UserError(`Ya tienes un ticket: <#${channelId}>.`);
                delete this.store.data.tickets[channelId];
            }
            const me = await guild.members.fetchMe();
            if (!me.permissions.has(P.ManageChannels)) throw new UserError('Necesito Gestionar canales para crear tickets.');
            if(extra){
                if(guild.roles.everyone.permissions.has(P.Administrator)||support.managed||support.permissions.has(P.Administrator)||!parent.permissionsFor(me)?.has([P.ViewChannel,P.ManageChannels,P.ManageRoles]))throw new UserError('Los permisos del equipo o categoría cambiaron. Contacta al administrador.');
                require('./delegation').guardSelfAssignable(support.id,cfg);
            }
            const summary = extra ? extra.summary : interaction.fields.getTextInputValue('detail');
            const channel = await guild.channels.create({
                name: `ticket-${interaction.user.username.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'usuario'}`,
                type: ChannelType.GuildText, parent: parent.id,
                permissionOverwrites: [
                    { id: guild.id, deny: [P.ViewChannel] },
                    { id: interaction.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
                    { id: support.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] },
                    { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageChannels, P.AttachFiles, P.EmbedLinks] }
                ], reason: 'Ticket solicitado por el usuario'
            });
            const ticket = { guildId: guild.id, ownerId: interaction.user.id, category, summary,
                label: option.label, openingTheme: validTheme(cfg.ticketOpeningTheme),
                claimedBy: null, aiActive: true, createdAt: Date.now(), ...(extra?{extraPanelId:category,supportRole:support.id,purpose:extra.purpose}:{}) };
            this.store.data.tickets[channel.id] = ticket;
            this.store.save();
            const first = await channel.send({ content: `<@${interaction.user.id}> <@&${support.id}>`,
                allowedMentions: { users: [interaction.user.id], roles: [support.id] },
                embeds: [openingEmbed(ticket)],
                components: [this.row(ticket)]
            });
            ticket.messageId = first.id; this.store.save();
            await interaction.editReply({ content: `🎫 Ticket creado: <#${channel.id}>` });
            await this.log(guild, 'Ticket abierto', {actor:interaction.user,channel,detail:'Categoría: '+category});
        });
    }
    async handle(interaction) {
        if (!interaction.customId?.startsWith('tm:ticket:')) return false;
        if (!interaction.guild) throw new UserError('Los tickets se usan en un servidor.');
        const cfg=this.store.guild(interaction.guildId);
        if ((interaction.isStringSelectMenu() && interaction.customId === 'tm:ticket:open') || (interaction.isButton() && interaction.customId.startsWith('tm:ticket:open:'))) {
            const category = interaction.customId === 'tm:ticket:open' ? interaction.values[0] : interaction.customId.split(':')[3];
            const option=this.options(cfg).find(o=>o.key===category);
            if (!option) throw new UserError('Categoría no válida. Abre el panel actualizado.');
            const modal = new ModalBuilder().setCustomId(`tm:ticket:form:${category}`).setTitle(option.label);
            modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('detail')
                .setLabel(option.question)
                .setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setMinLength(5).setRequired(true)));
            await interaction.showModal(modal); return true;
        }
        if (interaction.isModalSubmit()) {
            const category = interaction.customId.split(':')[3];
            if (!this.options(cfg).some(o=>o.key===category)) throw new UserError('Categoría no válida.');
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await this.open(interaction, category); return true;
        }
        if (!interaction.isButton()) return true;
        const ticket = this.get(interaction.channelId);
        if (!ticket || ticket.guildId !== interaction.guildId) throw new UserError('Este canal no es un ticket registrado.');
        const member = await interaction.guild.members.fetch(interaction.user.id);
        const staff = this.staff(member, this.store.guild(interaction.guildId),ticket);
        const owner = ticket.ownerId === member.id;
        if (!staff && !owner) throw new UserError('Solo el autor y soporte pueden gestionar este ticket.');
        const action = interaction.customId.split(':')[2];
        if (action === 'close') {
            await interaction.reply({ content: '¿Cerrar el ticket? Se guardará una transcripción privada y se eliminará este canal.',
                flags: MessageFlags.Ephemeral,
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`tm:ticket:confirm:${member.id}`)
                    .setLabel('Confirmar cierre').setStyle(ButtonStyle.Danger))] });
            return true;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (action === 'transcript') {
            const body = await this.transcript(interaction.channel);
            await interaction.editReply({ files: [new AttachmentBuilder(body, { name: `ticket-${interaction.channelId}.txt` })] });
        } else if (action === 'claim' || action === 'ai') {
            if (!staff) throw new UserError('Solo soporte puede hacer eso.');
            if (action === 'claim') {
                if (ticket.claimedBy && ticket.claimedBy !== member.id) throw new UserError(`Ya lo atiende <@${ticket.claimedBy}>.`);
                ticket.claimedBy = member.id; ticket.aiActive = false;
            } else ticket.aiActive = !ticket.aiActive;
            this.store.save();
            const first = await interaction.channel.messages.fetch(ticket.messageId).catch(() => null);
            if (first) {
                const components=[this.row(ticket)];
                if(ticket.competitive&&ticket.category==='tsb-challenge'&&!ticket.invitedAt)components.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:tsbticket:invite').setLabel('Añadir rival').setStyle(ButtonStyle.Primary)));
                await first.edit({...(!ticket.competitive && ticket.label ? {embeds:[openingEmbed(ticket)]} : {}),components});
            }
            await interaction.editReply({ content: action === 'claim' ? 'Ticket asignado a ti. IA pausada.' : `IA ${ticket.aiActive ? 'activada' : 'pausada'}.` });
            if (action === 'claim') await interaction.channel.send(`🙋 <@${member.id}> atenderá tu ticket.`);
        } else if (action === 'confirm') {
            if (interaction.customId.split(':')[3] !== member.id) throw new UserError('Esta confirmación pertenece a otra persona.');
            await this.serial.run(interaction.channelId, async () => {
                if (!this.get(interaction.channelId)) throw new UserError('El ticket ya está cerrado.');
                const body = await this.transcript(interaction.channel);
                fs.writeFileSync(path.join(this.directory, `${interaction.channelId}.txt`), body, { mode: 0o600 });
                await interaction.editReply({ content: 'Transcripción guardada. Cerrando el canal…' });
                await interaction.channel.delete(`Ticket cerrado por ${member.id}`);
                delete this.store.data.tickets[interaction.channelId]; this.store.save();
                await this.log(interaction.guild, 'Ticket cerrado', {actor:member,target:ticket.ownerId,targetLabel:'Solicitante',channel:{id:interaction.channelId,name:interaction.channel.name,deleted:true},detail:'Transcripción guardada en el volumen.'});
            });
        }
        return true;
    }
}
module.exports = { Tickets, ticketThemes };
