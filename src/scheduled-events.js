'use strict';

const { randomBytes } = require('node:crypto');
const {
    ButtonStyle, ChannelType, GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, MessageFlags,
    REST, RESTJSONErrorCodes, Routes, escapeMarkdown
} = require('discord.js');
const { ExpiringCache, UserError, idOf } = require('./core');
const { canUse } = require('./access');
const { P } = require('./permissions');
const { policyOf } = require('./staff-policy');
const { announcementStyle, compactDetails } = require('./announcement-design');

const usage = '>evento "nombre" inicio fin "lugar o #voz" [#avisos|-] ["descripción"]';
const command = { name: 'evento', guild: true, adminOnly: true };
const quiet = { parse: [], repliedUser: false };
const voiceAccess = [P.ViewChannel, P.Connect];
const mention = /^<#(\d{17,20})>$/;
const fullTime = ms => '<t:' + Math.floor(ms / 1000) + ':F>';
const row = (...components) => ({ type: 1, components });
const link = url => row({ type: 2, style: ButtonStyle.Link, label: 'Ver evento en Discord', url });

function timestamp(input) {
    const text = String(input || '').trim();
    const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?:Z|[+-]\d{2}:\d{2})$/.exec(text);
    const time = Date.parse(text);
    if (parts && Number.isFinite(time)) {
        const local = new Date(parts[1] + 'Z');
        if (Number.isFinite(local.getTime()) && local.toISOString().slice(0, 16) === parts[1]) return time;
    }
    throw new UserError('Usa una fecha válida con zona horaria, como 2026-12-19T18:00-06:00 o 2026-12-20T00:00Z.');
}

function requireFuture(start) {
    if (start <= Date.now()) throw new UserError('El inicio del evento debe estar en el futuro.');
}

function readDraft(args) {
    if (args.length < 4 || args.length > 6) throw new UserError('Usa ' + usage + ' o /server evento.');
    const [name, start, end, venue, notice = '', description = ''] = args.map(value => value.trim());
    if (!name || name.length > 100) throw new UserError('Escribe un nombre de 1 a 100 caracteres.');
    if (!venue || venue.length > 100) throw new UserError('Escribe un lugar de 1 a 100 caracteres o selecciona un canal de voz.');
    if (description.length > 1000) throw new UserError('La descripción puede tener hasta 1000 caracteres.');
    const starts = timestamp(start), ends = timestamp(end);
    requireFuture(starts);
    if (ends <= starts) throw new UserError('El fin debe ser posterior al inicio.');
    const voiceId = mention.exec(venue)?.[1] || null;
    const noticeId = notice && notice !== '-' ? idOf(notice) : null;
    return { name, starts, ends, voiceId, location: voiceId ? null : venue, noticeId, description };
}

async function fetchChannel(guild, id, types, message) {
    const channel = await guild.channels.fetch(id, { force: true }).catch(() => null);
    if (!channel || channel.guildId !== guild.id || !types.includes(channel.type)) throw new UserError(message);
    return channel;
}

function openVoice(channel, guild) {
    const overwrites = channel.permissionOverwrites.cache;
    return channel.permissionsFor(guild.roles.everyone)?.has(voiceAccess)
        && !overwrites.some(overwrite => overwrite.deny.any(voiceAccess));
}

async function targets(guild, member, draft) {
    const bot = await guild.members.fetchMe({ force: true });
    if (draft.voiceId) {
        const voice = await fetchChannel(guild, draft.voiceId, [ChannelType.GuildVoice], 'Elige un canal de voz de este servidor.');
        if (!voice.permissionsFor(member)?.has(voiceAccess) || !voice.permissionsFor(bot)?.has([...voiceAccess, P.CreateEvents])) {
            throw new UserError('En el canal de voz, Timmy necesita Ver canal, Conectar y Crear eventos. Comprueba que tú también puedas entrar.');
        }
        if ((draft.noticeId || !draft.privatePreview) && !openVoice(voice, guild)) {
            throw new UserError('Para programar un evento en voz restringida, usa /server evento y deja el campo aviso vacío.');
        }
    } else if (!bot.permissions.has(P.CreateEvents)) {
        throw new UserError('Timmy necesita el permiso Crear eventos en el servidor.');
    }
    if (!draft.noticeId) return null;
    const notice = await fetchChannel(guild, draft.noticeId, [ChannelType.GuildText, ChannelType.GuildAnnouncement], 'Elige un canal de texto o de anuncios de este servidor.');
    const permissions = [P.ViewChannel, P.SendMessages];
    if (!notice.permissionsFor(bot)?.has(permissions) || !notice.permissionsFor(member)?.has(permissions)) {
        throw new UserError('Comprueba que tú y Timmy puedan ver el canal del aviso y enviar mensajes allí.');
    }
    if (draft.design !== 'clasico' && !notice.permissionsFor(bot)?.has(P.EmbedLinks)) {
        throw new UserError('Timmy necesita Insertar enlaces en el canal del aviso para enviar este diseño.');
    }
    return notice;
}

function eventNotice(draft) {
    const action = 'Abre el evento y pulsa **Interesado** para recibir el aviso de Discord.';
    if (draft.design === 'clasico') {
        return { content: '📅 **' + escapeMarkdown(draft.name) + '** · ' + fullTime(draft.starts) + '\n' + action };
    }
    const description = [draft.description, action].filter(Boolean).join('\n\n');
    const fields = [
        { name: 'Inicio', value: fullTime(draft.starts), inline: true },
        { name: 'Fin previsto', value: fullTime(draft.ends), inline: true },
        { name: draft.voiceId ? 'Canal de voz' : 'Lugar', value: draft.voiceId ? '<#' + draft.voiceId + '>' : draft.location }
    ];
    const embed = { title: draft.name, color: draft.design === 'ficha' ? 0x4bb6c3 : 0x939dc1,
        ...(draft.design === 'ficha' ? { author: { name: 'Timmy Max · Agenda' }, description, fields }
            : { description: compactDetails(description, fields) }) };
    return { embeds: [embed] };
}

function previewEventDesign(style, now = Date.now()) {
    return eventNotice({ design: announcementStyle(style), name: 'Noche de juegos', starts: now + 86400000,
        ends: now + 93600000, location: 'Servidor de la comunidad', description: 'Únete al equipo para jugar unas rondas.' });
}

function preview(draft, id) {
    const button = (action, label, style) => ({ type: 2, style, label, custom_id: 'tm:event:' + action + ':' + id });
    const notice = draft.noticeId && draft.design !== 'clasico' ? eventNotice(draft).embeds : [];
    return {
        content: 'Revisa el horario y el destino. El borrador caduca en 15 minutos.',
        embeds: [{
            title: draft.name,
            color: 0x7c83ff,
            description: draft.description || undefined,
            fields: [
                { name: 'Inicio', value: fullTime(draft.starts), inline: true },
                { name: 'Fin previsto', value: fullTime(draft.ends), inline: true },
                { name: draft.voiceId ? 'Canal de voz' : 'Lugar', value: draft.voiceId ? '<#' + draft.voiceId + '>' : draft.location },
                ...(draft.noticeId ? [{ name: 'Aviso', value: '<#' + draft.noticeId + '>' }] : [])
            ],
            ...(draft.voiceId ? { footer: { text: 'Cuando llegue la hora, inicia el evento desde Eventos.' } } : {})
        }, ...notice],
        components: [row(button('create', 'Crear evento', ButtonStyle.Success), button('cancel', 'Cancelar', ButtonStyle.Secondary))],
        allowedMentions: quiet
    };
}

class ScheduledEvents {
    constructor(store, client) {
        this.store = store;
        this.client = client;
        this.drafts = new ExpiringCache(15 * 60_000, 500);
    }

    canSchedule(guild, member) {
        return Boolean(guild) && canUse(command, { guild, member, staffPolicy: policyOf(this.store.guild(guild.id)) });
    }

    async prepare(ctx, args) {
        if (!this.canSchedule(ctx.guild, ctx.member)) throw new UserError('Solo el dueño o un administrador autorizado puede programar eventos.');
        const draft = {
            ...readDraft(args), guildId: ctx.guild.id, channelId: ctx.channel.id, userId: ctx.user.id, privatePreview: ctx.isSlash,
            design: announcementStyle(this.store.guild(ctx.guild.id).eventEmbedStyle)
        };
        await targets(ctx.guild, ctx.member, draft);
        const id = randomBytes(12).toString('hex');
        this.drafts.set(id, draft);
        try {
            await ctx.reply(preview(draft, id));
        } catch (error) {
            this.drafts.delete(id);
            throw error;
        }
    }

    async create(guildId, draft) {
        // Discord event creation has no idempotency key. Keep ambiguous POST failures from being retried.
        this.rest ??= new REST({ ...this.client.rest?.options, retries: 0 });
        try {
            const event = await this.rest.setToken(this.client.token).post(Routes.guildScheduledEvents(guildId), {
                reason: 'Evento programado con Timmy por ' + draft.userId,
                body: {
                    name: draft.name,
                    description: draft.description || undefined,
                    privacy_level: GuildScheduledEventPrivacyLevel.GuildOnly,
                    scheduled_start_time: new Date(draft.starts).toISOString(),
                    scheduled_end_time: new Date(draft.ends).toISOString(),
                    entity_type: draft.voiceId ? GuildScheduledEventEntityType.Voice : GuildScheduledEventEntityType.External,
                    channel_id: draft.voiceId,
                    entity_metadata: draft.voiceId ? undefined : { location: draft.location }
                }
            });
            if (!/^\d{17,20}$/.test(event?.id || '')) throw new Error('Discord did not return an event ID');
            return 'https://discord.com/events/' + guildId + '/' + event.id;
        } catch (error) {
            if (error.code === RESTJSONErrorCodes.MaximumNumberOfUncompletedGuildScheduledEventsReached) {
                throw new UserError('Discord alcanzó el límite de eventos activos o programados de este servidor.');
            }
            if ([RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions].includes(error.code)) {
                throw new UserError('Discord rechazó la creación. Revisa el permiso Crear eventos de Timmy.');
            }
            if (error.code === RESTJSONErrorCodes.InvalidFormBodyOrContentType) {
                throw new UserError('Discord rechazó los datos del evento. Revisa el horario y el canal o lugar.');
            }
            console.warn('[EVENTO]', error.code || error.status || error.name);
            throw new UserError('Discord no confirmó la creación. Revisa la pestaña Eventos antes de volver a intentarlo.');
        }
    }

    async organizer(i) {
        const member = await i.guild.members.fetch({ user: i.user.id, force: true });
        if (!this.canSchedule(i.guild, member)) throw new UserError('Tu cuenta ya no tiene permiso para programar eventos.');
        return member;
    }

    async publish(i, draft, id) {
        await targets(i.guild, await this.organizer(i), draft);
        requireFuture(draft.starts);
        const url = await this.create(i.guild.id, draft);
        let content = 'Evento programado en Discord.';
        if (draft.voiceId) content += ' Inícialo desde Eventos cuando llegue la hora.';
        if (draft.noticeId) {
            try {
                const notice = await targets(i.guild, await this.organizer(i), draft);
                await notice.send({
                    ...eventNotice(draft),
                    components: [link(url)], allowedMentions: quiet, nonce: id, enforceNonce: true
                });
                content += ' Aviso enviado en <#' + notice.id + '>.';
            } catch {
                content += ' Timmy no pudo confirmar el aviso en <#' + draft.noticeId + '>. Puedes compartir el enlace del evento.';
            }
        }
        return { content, components: [link(url)] };
    }

    async handle(i) {
        if (!i.customId?.startsWith('tm:event:')) return false;
        const match = /^tm:event:(create|cancel):([a-f0-9]{24})$/.exec(i.customId);
        const id = match?.[2], draft = this.drafts.get(id);
        if (!i.isButton() || !i.guild || !draft || draft.userId !== i.user.id ||
            draft.guildId !== i.guildId || draft.channelId !== i.channelId) {
            throw new UserError('Este borrador caducó, ya se usó o pertenece a otra persona o canal.');
        }
        // Consume before yielding so concurrent clicks cannot repeat the operation.
        this.drafts.delete(id);
        await i.deferUpdate();
        let result = { content: 'Borrador cancelado.' };
        if (match[1] === 'create') {
            try {
                result = await this.publish(i, draft, id);
            } catch (error) {
                if (!(error instanceof UserError)) console.warn('[EVENTO]', error.code || error.name);
                result = { content: '❌ ' + (error instanceof UserError ? error.message : 'No pude validar el evento. Revisa los permisos de Timmy.') };
            }
        }
        try {
            await i.editReply({ embeds: [], components: [], allowedMentions: quiet, ...result });
        } catch (error) {
            if (!result.components?.length) throw error;
            await i.followUp({ ...result, flags: MessageFlags.Ephemeral, allowedMentions: quiet });
        }
        return true;
    }
}

module.exports = { ScheduledEvents, usage, previewEventDesign };
