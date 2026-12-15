'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags,
    ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { randomBytes } = require('node:crypto');
const { UserError, Serial, cut, ExpiringCache } = require('./core');
const { isAdmin } = require('./access');
const { P } = require('./permissions');
const { checkedRole } = require('./rewards');
const { guardCommunityRole } = require('./delegation');

const row = (...controls) => new ActionRowBuilder().addComponents(controls);
const button = (action, label, style = ButtonStyle.Secondary) => new ButtonBuilder()
    .setCustomId('tm:verify:' + action).setLabel(label).setStyle(style);
const input = (key, label, max) => new TextInputBuilder().setCustomId(key).setLabel(label)
    .setStyle(TextInputStyle.Paragraph).setMaxLength(max).setRequired(true);
const silent = { parse: [], repliedUser: false };
const hidden = { flags: MessageFlags.Ephemeral };
const canNotify = (entry, now) => Number.isSafeInteger(entry?.notifyAt) && entry.notifyAt <= now &&
    ['aprobada', 'denegada'].includes(entry.status);
const canArchive = (settings, entry, now) => settings.autoClose && entry?.status === 'aprobada' &&
    Number.isSafeInteger(entry.closeAt) && entry.closeAt <= now;

function verificationPanel(settings, nonce) {
    const card = new EmbedBuilder().setColor(settings.color || '#84B9A6')
        .setTitle(settings.title).setDescription(settings.text)
        .setFooter({text:'Solo tú y el equipo autorizado podrán leer tu solicitud.'});
    if (settings.style !== 'compacto') {
        card.setAuthor({name:'Timmy Max  ·  Verificación'});
        if (settings.style === 'destacado') {
            card.addFields(
                { name: '1. Envía tu solicitud', value: 'Pulsa el botón y completa las preguntas si aparecen.' },
                { name: '2. Espera la revisión', value: 'El equipo responderá en tu canal privado.' }
            );
        } else {
            card.addFields({name:'Cómo continuar',value:'Abre tu solicitud con el botón. El equipo revisará tus respuestas en un canal privado.'});
        }
    }
    if (settings.banner) card.setImage(settings.banner);
    const apply = button(nonce ? 'apply:' + nonce : 'preview', 'Solicitar verificación', ButtonStyle.Primary).setDisabled(!nonce);
    return { embeds: [card], components: [row(apply)], allowedMentions: silent };
}
function verificationName(member,uid){
    const slug=String(member.displayName||member.user?.username||'usuario').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/gu,'-').replace(/^-+|-+$/gu,'').slice(0,72)||'usuario';
    return 'verificar-'+slug+'-'+uid.slice(-4);
}
class Verification {
    constructor(store, tickets, log) {
        this.store = store; this.tickets = tickets; this.log = log;
        this.serial = new Serial();this.challenges=new ExpiringCache(5*60000,5000);this.attempts=new ExpiringCache(30000,5000);
    }
    async publish(ctx, settings, channel) {
        const old = this.store.guild(ctx.guild.id).verification;
        const nonce = randomBytes(8).toString('hex');
        const data = verificationPanel(settings, nonce);
        let msg;
        if (old.channelId === channel.id && old.messageId) {
            try { msg = await channel.messages.fetch(old.messageId); }
            catch (e) { if (e.code !== 10008) throw e; }
        }
        const sent = msg ? await msg.edit(data) : await channel.send(data);
        return { messageId: sent.id, nonce };
    }
    async retire(guild, previous) {
        if (!previous.enabled || !previous.channelId || !previous.messageId) return;
        try {
            const channel = await guild.channels.fetch(previous.channelId);
            const message = await channel.messages.fetch(previous.messageId);
            await message.edit({ content: 'Este panel de verificación está cerrado.', embeds: [], components: [], allowedMentions: silent });
        } catch (e) { if (![10003, 10008].includes(e.code)) console.warn('[VERIFICACIÓN]', e.code || e.name); }
    }
    record(guild, channelId, ticket) {
        const records = { ...this.store.guild(guild.id).verificationTickets };
        if (ticket) records[channelId] = ticket;
        else delete records[channelId];
        this.store.patchGuild(guild.id, { verificationTickets: records });
    }
    current(guild, nonce) {
        const settings = this.store.guild(guild.id).verification;
        if (!settings.enabled || settings.nonce !== nonce) throw new UserError('Este panel ya no está activo. Abre el panel actual de verificación.');
        return settings;
    }
    async open(i, nonce) {
        const guild = i.guild, uid = i.user.id;
        await this.serial.run(guild.id + ':' + uid, async () => {
            const settings = this.current(guild, nonce);
            const cfg = this.store.guild(guild.id);
            const member = await guild.members.fetch({ user: uid, force: true });
            if (member.roles.cache.has(settings.roleId)) throw new UserError('Ya tienes el rol de verificación.');
            if (settings.applicantRole && !member.roles.cache.has(settings.applicantRole)) throw new UserError('Para solicitar verificación necesitas el rol de acceso indicado en el panel.');
            for (const [id, record] of Object.entries(cfg.verificationTickets)) {
                if (record.userId !== uid) continue;
                const existing = await guild.channels.fetch(id).catch(error => { if (error.code === 10003) return null; throw error; });
                if (existing) { await i.editReply({ content: 'Tu ticket ya está abierto en <#' + id + '>.' }); return; }
                this.record(guild, id, null);
            }
            const parent = await guild.channels.fetch(settings.categoryId);
            if (parent?.type !== ChannelType.GuildCategory) throw new UserError('La categoría de verificación ya no está disponible.');
            const me = await guild.members.fetchMe();
            const permissions = parent.permissionsFor(me);
            if (!permissions?.has([P.ViewChannel, P.ManageChannels, P.ManageRoles])) throw new UserError('Revisa los permisos de Timmy para crear tickets privados en la categoría.');
            const answers = settings.questions.map((q, n) => ({ name: q, value: cut(i.fields.getTextInputValue('q' + n), 900) }));
            const channel = await guild.channels.create({
                name: verificationName(member,uid), type: ChannelType.GuildText, parent: parent.id,
                permissionOverwrites: [
                    { id: guild.id, deny: [P.ViewChannel] },
                    { id: uid, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] },
                    { id: me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageChannels] }
                ], reason: 'Solicitud de verificación de ' + uid
            });
            try {
                const card = new EmbedBuilder().setAuthor({name:'Timmy Max · Verificación'}).setTitle('Solicitud pendiente de revisión').setColor(0xe5b65b)
                    .setDescription('Solicitud de <@' + uid + '>. Al aprobar se entrega <@&' + settings.roleId + '>' +
                        (settings.removeRoleId ? ' y se retira <@&' + settings.removeRoleId + '>' : '') + '.'+(Date.now()-member.user.createdTimestamp<require('./security-expansion').settings(cfg).age*86400000?'\n⚠ Cuenta reciente; revisar manualmente.':'')).addFields(answers);
                const first = await channel.send({ embeds: [card], allowedMentions: silent, components: [
                    row(button('approve', 'Aprobar', ButtonStyle.Success), button('deny', 'Denegar', ButtonStyle.Danger), button('close', 'Cerrar ticket'))] });
                this.record(guild, channel.id, { userId: uid, firstId: first.id, roleId: settings.roleId, removeRoleId: settings.removeRoleId,
                    denyReason: settings.denyReason, status: 'pendiente' });
            } catch (error) { await channel.delete('No se pudo completar la apertura del ticket').catch(() => {}); throw error; }
            await i.editReply({ content: 'Tu solicitud está en <#' + channel.id + '>. Allí puedes hablar con el equipo.' });
            await this.log(guild, 'Verificación solicitada', {target:uid,channel});
        });
    }
    async archive(guild,channel,reason){
        const entry = this.store.guild(guild.id).verificationTickets[channel.id];
        const decision = entry?.reviewedBy && entry.notice
            ? 'Verificación de ' + entry.userId + ' · Revisión de ' + entry.reviewedBy + '\n' + entry.notice
            : undefined;
        await this.tickets.archiveAndDelete(channel,reason,decision);
        this.record(guild,channel.id,null);
    }
    async notify(guild, id, channel, entry, now) {
        const next = { ...entry };
        try {
            const closing = this.store.guild(guild.id).verification.autoClose && Number.isSafeInteger(entry.closeAt);
            await this.decisionCard(channel, entry, entry.status, entry.notice, {id:entry.reviewedBy}, closing);
            delete next.notifyAt;
        } catch (error) {
            console.warn('[VERIFICACIÓN · AVISO]', error.code || error.name);
            next.notifyAt = now + (entry.closeAt > now ? 10000 : 300000);
        }
        if (this.store.guild(guild.id).verificationTickets[id] === entry) this.record(guild, id, next);
        return !next.notifyAt;
    }
    async sweep(guild,now=Date.now()){
        const cfg=this.store.guild(guild.id);
        if(!cfg.verification.enabled)return;
        for(const [id,record] of Object.entries(cfg.verificationTickets)){
            if(!canNotify(record,now)&&!canArchive(cfg.verification,record,now))continue;
            await this.serial.run(id,async()=>{
                const fresh=this.store.guild(guild.id),entry=fresh.verificationTickets[id];
                if(!fresh.verification.enabled||(!canNotify(entry,now)&&!canArchive(fresh.verification,entry,now)))return;
                try{
                    const channel=await guild.channels.fetch(id,{force:true});
                    if(!channel){this.record(guild,id,null);return;}
                    if(channel.guild?.id!==guild.id||channel.type!==ChannelType.GuildText)return;
                    if(canNotify(entry,now))await this.notify(guild,id,channel,entry,now);
                    if(!fresh.verification.enabled||!canArchive(fresh.verification,fresh.verificationTickets[id],now))return;
                    await this.archive(guild,channel,'Verificación aprobada · cierre automático');
                    await this.log(guild,'Verificación cerrada automáticamente',{target:entry.userId,detail:'Transcripción privada archivada',channel}).catch(()=>{});
                }catch(error){
                    if(error.code===10003){this.record(guild,id,null);return;}
                    console.warn('[VERIFICACIÓN · CIERRE]',error.code||error.name);
                    // Keep the ticket and retry with a bounded delay if archiving/deletion fails.
                    const current=this.store.guild(guild.id).verificationTickets[id];
                    if(current)this.record(guild,id,{...current,
                        ...(canNotify(current,now)&&{notifyAt:now+300000}),
                        ...(canArchive(fresh.verification,current,now)&&{closeAt:now+300000})});
                }
            });
        }
    }
    start(client){
        if(this.closeTimer)return;
        let busy=false;
        const tick=async()=>{
            if(busy)return;busy=true;
            try{for(const guild of client.guilds.cache.values())await this.sweep(guild);}
            catch(error){console.warn('[VERIFICACIÓN · CIERRE]',error.code||error.name);}
            finally{busy=false;}
        };
        this.closeTimer=setInterval(tick,5000);this.closeTimer.unref?.();
        void tick();
    }
    async decisionCard(channel,entry,status,notice,actor,autoClose){
        const original=await channel.messages.fetch(entry.firstId).catch(()=>null);
        const card=new EmbedBuilder().setAuthor({name:'Timmy Max · Verificación'})
            .setTitle(status==='aprobada'?'Verificación aprobada':'Verificación denegada')
            .setColor(status==='aprobada'?0x23a559:0xed4245)
            .setDescription('<@'+entry.userId+'> '+notice+'\n\n**Revisado por:** <@'+actor.id+'>')
            .setFooter({text:autoClose?'Se archivará la transcripción antes del cierre automático.':'El equipo puede cerrar y guardar la transcripción.'});
        const fields=original?.embeds?.[0]?.fields;
        if(fields?.length)card.addFields(fields.map(({name,value,inline})=>({name,value,inline:Boolean(inline)})));
        const payload={embeds:[card],components:[row(button('close','Cerrar y guardar transcripción'))],allowedMentions:silent};
        if(original?.edit){
            try{await original.edit(payload);return;}catch(error){console.warn('[VERIFICACIÓN · PANEL]',error.code||error.name);}
        }
        // Discord may have accepted a fallback message before the response was lost.
        await channel.send({...payload, nonce:'v'+channel.id, enforceNonce:true});
    }
    async handle(i) {
        if (!i.customId?.startsWith('tm:verify:')) return false;
        if (!i.guild) throw new UserError('La verificación se realiza en el servidor.');
        const [, , action, nonce] = i.customId.split(':');
        if (action === 'apply' || action === 'form') {
            const settings = this.current(i.guild, nonce);
            if (settings.channelId !== i.channelId) throw new UserError('Usa el canal de verificación de este servidor.');
            if (action === 'form') {
                const key=i.guildId+':'+i.user.id,security=require('./security-expansion').settings(this.store.guild(i.guildId));
                if(security.captcha){const c=this.challenges.get(key);this.challenges.delete(key);if(!c||c.nonce!==nonce||i.fields.getTextInputValue('captcha').trim()!==c.answer)throw new UserError('Respuesta incorrecta o caducada. Abre el panel de nuevo.');}
                await i.deferReply(hidden); await this.open(i, nonce); return true;
            }
            if (i.message.id !== settings.messageId) throw new UserError('Abre el panel de verificación actual.');
            const security=require('./security-expansion').settings(this.store.guild(i.guildId));
            if (!settings.questions.length&&!security.captcha) { await i.deferReply(hidden); await this.open(i, nonce); return true; }
            const key=i.guildId+':'+i.user.id;if(this.attempts.get(key))throw new UserError('Espera 30 segundos antes de otra solicitud.');this.attempts.set(key,true);
            const form = new ModalBuilder().setCustomId('tm:verify:form:' + nonce).setTitle('Tu verificación');
            settings.questions.forEach((q, n) => form.addComponents(row(input('q' + n, q, 900))));
            if(security.captcha){const c=require('./security-expansion').challenge();this.challenges.set(key,{...c,nonce});form.addComponents(row(input('captcha',c.label,10)));}
            await i.showModal(form); return true;
        }
        const cfg = this.store.guild(i.guild.id), id = i.channelId;
        let entry = cfg.verificationTickets[id];
        if (!entry) throw new UserError('Este ticket ya está cerrado.');
        const member = await i.guild.members.fetch({ user: i.user.id, force: true });
        if (!isAdmin(member, i.guild)) throw new UserError('Solo el dueño o un administrador puede revisar y cerrar verificaciones.');
        if (action === 'deny' && entry.denyReason) {
            const form = new ModalBuilder().setCustomId('tm:verify:reason').setTitle('Denegar verificación')
                .addComponents(row(input('reason', 'Motivo para la persona solicitante', 500)));
            await i.showModal(form); return true;
        }
        await i.deferReply(hidden);
        await this.serial.run(id, async () => {
            entry = this.store.guild(i.guild.id).verificationTickets[id];
            if (!entry) throw new UserError('El ticket ya está cerrado.');
            const actor = await i.guild.members.fetch({ user: i.user.id, force: true });
            if (!isAdmin(actor, i.guild)) throw new UserError('Se necesita Administrador para continuar.');
            if (action === 'close') {
                await this.archive(i.guild,i.channel,'Verificación cerrada por '+actor.id);
                await i.editReply({content:'Transcripción guardada. Ticket cerrado.'}).catch(()=>{});
                return;
            }
            if (entry.status !== 'pendiente' && !(entry.status === 'aprobando' && action === 'approve')) throw new UserError('Esta solicitud ya tiene una decisión.');
            if (!['approve', 'deny', 'reason'].includes(action)) throw new UserError('Acción desconocida.');
            let notice;
            if (action === 'approve') {
                if (!cfg.verification.enabled || cfg.verification.roleId !== entry.roleId || cfg.verification.removeRoleId !== entry.removeRoleId) {
                    throw new UserError('La configuración cambió. Cierra este ticket y usa el panel actual para una nueva solicitud.');
                }
                const target = await i.guild.members.fetch({ user: entry.userId, force: true });
                const grant = await checkedRole(i.guild, entry.roleId, cfg, actor, 'verification', this.store.data?.tickets);
                const remove = entry.removeRoleId && await checkedRole(i.guild, entry.removeRoleId, cfg, actor, 'verification-remove', this.store.data?.tickets);
                guardCommunityRole(grant, cfg, this.store.data?.tickets);
                // Once Discord accepts the grant, retries must finish the same decision.
                if (entry.status !== 'aprobando') this.record(i.guild, id, { ...entry, status: 'aprobando' });
                if (!target.roles.cache.has(grant.id)) await target.roles.add(grant, 'Verificación aprobada por ' + actor.id);
                if (remove && target.roles.cache.has(remove.id)) {
                    guardCommunityRole(remove, cfg, this.store.data?.tickets);
                    await target.roles.remove(remove, 'Verificación aprobada por ' + actor.id);
                }
                notice = 'Verificación aprobada. Se te asignó <@&' + grant.id + '>.';
            } else {
                if (entry.denyReason && action !== 'reason') throw new UserError('Indica el motivo de la denegación.');
                notice = 'Verificación denegada.' + (action === 'reason' ? ' Motivo: ' + cut(i.fields.getTextInputValue('reason'), 500) : '');
            }
            const status = action === 'approve' ? 'aprobada' : 'denegada';
            const autoClose=status==='aprobada'&&cfg.verification.autoClose===true;
            // Persist both deadlines with the decision, before any Discord notification.
            const now = Date.now();
            const decision = { ...entry, status, reviewedBy:actor.id, notice, notifyAt:now,
                ...(autoClose && {closeAt:now+30000}) };
            this.record(i.guild, id, decision);
            const delivered = await this.notify(i.guild, id, i.channel, decision, now);
            await this.log(i.guild, 'Verificación ' + status, {actor,actorLabel:'Revisado por',target:entry.userId,channel:i.channel});
            await i.editReply({ content: 'Decisión guardada.' +
                (delivered ? '' : ' No pude publicar el aviso. Volveré a intentarlo.') +
                (autoClose ? ' El cierre automático sigue programado.' : '') });
        });
        return true;
    }
}
module.exports = { Verification, verificationName, verificationPanel };
