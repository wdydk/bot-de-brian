'use strict';

const { Readable } = require('node:stream');
const { ChannelType, MessageType } = require('discord.js');
const { AudioPlayerStatus, createAudioResource, StreamType } = require('@discordjs/voice');
const { P } = require('./permissions');
const { UserError, Serial, idOf } = require('./core');
const { synthesize } = require('./reader-speech');

const usage = 'Entra a una llamada y usa **>leer on** aquí o **>leer on #canal**. Consulta **>leer estado** o termina con **>leer off**.';
const maxPending = 15;
const maxChars = 240;

function spokenText(message) {
    if (!message.author || message.author.bot || message.webhookId || message.system ||
        ![MessageType.Default, MessageType.Reply].includes(message.type) || message.editedTimestamp) return '';
    const text = (message.content || '').trim();
    if (!text || text.startsWith('/') || text.startsWith('>') || text.includes('||') || text.includes('`')) return '';
    const clean = text
        .replace(/(?:https?:\/\/|www\.|discord\.gg\/)\S+/giu, ' ')
        .replace(/<a?:([\w]+):\d+>/g, ' $1 ')
        .replace(/<[^>]*>|@(everyone|here)\b/gi, ' ')
        .replace(/[^\p{L}\p{M}\p{N}¿?¡!.,:;'-]+/gu, ' ')
        .replace(/(.)\1{5,}/gu, '$1$1$1')
        .trim();
    if (!/[\p{L}\p{N}]/u.test(clean)) return '';
    return Array.from(clean).slice(0, maxChars).join('');
}

function play(player, pcm, signal) {
    return new Promise((resolve, reject) => {
        const resource = createAudioResource(Readable.from([pcm]), { inputType: StreamType.Raw });
        const timeout = setTimeout(() => finish(new Error('READ_TIMEOUT')), 45000);
        const abort = () => { finish(); player.stop(true); };
        const idle = () => finish();
        function finish(error) {
            clearTimeout(timeout);
            player.off(AudioPlayerStatus.Idle, idle);
            signal.removeEventListener('abort', abort);
            if (error) reject(error);
            else resolve();
        }
        player.once(AudioPlayerStatus.Idle, idle);
        signal.addEventListener('abort', abort, { once: true });
        try { player.play(resource); } catch (error) { finish(error); }
    });
}

function createChannelReader({ client, music, allowed, speak = synthesize, playback = play }) {
    const sessions = new Map();
    const synthesis = new Serial();
    const active = s => sessions.get(s.guild.id) === s;
    const source = s => s.guild.channels.cache.get(s.textId);

    function problem(s) {
        const { guild, voiceId, textId } = s;
        const me = guild.members.me;
        const text = source(s);
        const voice = guild.channels.cache.get(voiceId);
        if (!allowed(guild.id, textId) || text?.type !== ChannelType.GuildText || voice?.type !== ChannelType.GuildVoice)
            return 'Usa un canal de texto normal fuera de tickets y verificación, y una llamada de voz normal.';
        if (!me || !text.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]) ||
            !voice.permissionsFor(me)?.has([P.ViewChannel, P.Connect, P.Speak]) || me.voice.serverMute)
            return 'Necesito ver ambos canales, enviar mensajes en el chat y poder conectarme y hablar en la llamada.';
        if ((s.connected || me.voice.channelId) && me.voice.channelId !== voiceId)
            return 'Timmy ya no está en la llamada elegida.';
        let humans = 0;
        // VoiceChannel.members can omit participants who are missing from the member cache.
        for (const state of guild.voiceStates.cache.values()) {
            if (state.channelId !== voiceId || state.id === me.id) continue;
            const member = guild.members.cache.get(state.id);
            if (!member || !text.permissionsFor(member)?.has([P.ViewChannel, P.ReadMessageHistory]))
                return 'Todos los participantes de la llamada deben poder ver el canal de texto y leer su historial.';
            if (!member.user.bot) humans++;
        }
        if (!humans) return 'La llamada está vacía.';
        return null;
    }

    function end(s, reason) {
        if (!active(s)) return;
        sessions.delete(s.guild.id);
        s.queue.length = 0;
        s.current?.controller.abort();
        s.transport?.close();
        if (s.notice) void s.notice.edit({ content: '🔇 Lectura finalizada. ' + reason, allowedMentions: { parse: [] } }).catch(() => {});
    }

    function check(s) {
        if (!active(s)) return false;
        const reason = problem(s);
        if (reason) end(s, reason);
        return !reason;
    }

    async function command(ctx, args) {
        const { guild, member } = ctx;
        const action = (args[0] || 'estado').toLowerCase();
        const existing = sessions.get(guild.id);
        if (args.length > (action === 'on' ? 2 : 1)) throw new UserError(usage);
        if (action === 'estado') {
            return ctx.reply(existing ? '🔊 ' + (existing.notice ? 'Leyendo' : 'Conectando') + ' <#' + existing.textId +
                '> en <#' + existing.voiceId + '>. En espera: ' + existing.queue.length + '. Usa **>leer off** para detenerme.' :
                'Lectura apagada. ' + usage);
        }
        if (action === 'off') {
            if (existing) end(existing, 'Un administrador la detuvo.');
            return ctx.reply(existing ? '🔇 Lectura detenida y cola vaciada.' : 'La lectura ya estaba apagada.');
        }
        if (action !== 'on') throw new UserError(usage);
        if (existing) throw new UserError('Ya hay una lectura en curso. Usa >leer off antes de cambiar de canal.');
        const voiceId = member.voice?.channelId;
        if (!voiceId) throw new UserError('Primero entra al canal de voz donde quieres escucharme.');
        const textId = args[1] ? idOf(args[1]) : ctx.channel.id;
        const s = { guild, voiceId, textId, queue: [] };
        if (!source(s)?.permissionsFor(member)?.has(P.ViewChannel)) throw new UserError('Elige un canal al que tengas acceso.');
        if (music.sessions.has(guild.id) || music.voiceOwnership.status(guild.id) || guild.members.me?.voice.channelId)
            throw new UserError('La voz está ocupada. Termina la música, la radio o la sesión de voz antes de activar la lectura.');
        const reason = problem(s);
        if (reason) throw new UserError(reason);
        sessions.set(guild.id, s);
        try {
            s.transport = music.openReader(guild, voiceId, () => end(s, 'Se perdió la conexión de voz.'));
            await s.transport.ready;
            s.connected = true;
            if (!check(s)) return ctx.reply('Se canceló la lectura antes de empezar.');
            const notice = await source(s).send({
                content: '🔊 **Lectura en vivo** · Leeré los mensajes nuevos de este chat en <#' + voiceId +
                    '>. Evita compartir datos privados. Para detenerme, un administrador puede usar **>leer off**.',
                allowedMentions: { parse: [] }
            });
            if (!active(s)) {
                await notice.delete().catch(() => {});
                return ctx.reply('Lectura cancelada.');
            }
            s.notice = notice;
            if (!check(s)) return ctx.reply('La llamada cambió. Vuelve a iniciar la lectura.');
        } catch (error) {
            end(s, 'No se pudo iniciar la lectura.');
            if (error instanceof UserError) throw error;
            throw new UserError('No pude conectar la llamada o publicar el aviso. Revisa mis permisos e inténtalo de nuevo.');
        }
        if (ctx.isSlash || textId !== ctx.channel.id) return ctx.reply('🔊 Lectura activa. Usa **>leer off** para terminar.');
    }

    async function drain(s) {
        if (s.running) return;
        s.running = true;
        try {
            while (s.queue[0]?.approved && check(s)) {
                const item = s.current = s.queue.shift();
                const { signal } = item.controller = new AbortController();
                try {
                    // Keep at most one local voice model in memory across all guilds.
                    const pcm = await synthesis.run('local', () => {
                        if (!signal.aborted && check(s)) return speak(item.text, signal);
                    });
                    if (!signal.aborted && check(s)) await playback(s.transport.player, pcm, signal);
                } catch {
                    if (!signal.aborted) end(s, 'No pude reproducir el audio. Inténtalo de nuevo con >leer on.');
                } finally { s.current = null; }
            }
        } finally { s.running = false; }
    }

    function pump(s) {
        void drain(s).catch(() => end(s, 'Falló la reproducción.'));
    }

    // Reserve in gateway order, before asynchronous moderation. A deletion,
    // edit or rejection must be able to remove even a still-pending message.
    function reserve(message) {
        const s = sessions.get(message.guild.id);
        if (!s?.notice || message.channel.id !== s.textId || message.createdTimestamp < s.notice.createdTimestamp ||
            s.queue.length >= maxPending) return;
        const item = { id: message.id };
        s.queue.push(item);
        return {
            approve() {
                if (!s.queue.includes(item)) return;
                item.text = spokenText(message);
                if (!item.text) return this.discardPending();
                item.approved = true;
                pump(s);
            },
            discardPending() {
                if (!item.approved && s.queue.includes(item)) remove(message);
            }
        };
    }

    function remove(message) {
        const s = sessions.get(message.guildId ?? message.guild?.id);
        if (!s) return;
        if (s.notice?.id === message.id) return end(s, 'Se retiró el aviso de lectura.');
        if (message.channelId && message.channelId !== s.textId) return;
        s.queue = s.queue.filter(item => item.id !== message.id);
        if (s.current?.id === message.id) s.current.controller.abort();
        pump(s);
    }

    function recheck(entity) {
        const s = sessions.get(entity.guild?.id);
        if (s) check(s);
    }
    client.on('messageDelete', remove);
    client.on('messageDeleteBulk', messages => { for (const message of messages.values()) remove(message); });
    client.on('messageUpdate', (old, next) => { if (next.editedTimestamp || next.content !== old.content) remove(next); });
    client.on('voiceStateUpdate', (old, next) => {
        const s = sessions.get(next.guild.id);
        if (!s) return;
        if (next.id === client.user.id && next.channelId !== s.voiceId) end(s, 'Salí de la llamada.');
        else if (old.channelId === s.voiceId || next.channelId === s.voiceId) check(s);
    });
    for (const name of ['channelUpdate', 'guildMemberUpdate', 'roleUpdate'])
        client.on(name, (old, next) => recheck(next));
    for (const name of ['roleDelete', 'guildMemberRemove']) client.on(name, recheck);
    client.on('channelDelete', channel => {
        const s = sessions.get(channel.guild?.id);
        if (s && [s.textId, s.voiceId].includes(channel.id)) end(s, 'Se eliminó un canal.');
    });
    for (const name of ['guildDelete', 'guildUnavailable']) client.on(name, guild => {
        const s = sessions.get(guild.id);
        if (s) end(s, 'Servidor no disponible.');
    });
    return { command, reserve, shutdown() {
        for (const s of sessions.values()) end(s, 'Timmy se está reiniciando.');
    } };
}

module.exports = { createChannelReader, spokenText, play };
