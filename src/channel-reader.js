'use strict';

const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType, MessageType } = require('discord.js');
const { AudioPlayerStatus, createAudioResource, StreamType, VoiceConnectionStatus } = require('@discordjs/voice');
const { P } = require('./permissions');
const { UserError, Serial, idOf } = require('./core');
const { synthesize } = require('./reader-speech');

const usage = 'Entra a una llamada y usa **>leer on** aquí o **>leer on #canal**. Usa **>leer prueba**, **>leer lento**, **>leer normal**, **>leer estado** o **>leer off**.';
const greeting = 'Hola, soy Timmy. Lectura activada.';
const testLine = 'Prueba de voz de Timmy. Uno, dos, tres.';
const frameBytes = 960 * 2 * 2; // 20 ms at 48 kHz, stereo, signed 16-bit.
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

// The voice gateway may report Ready before the negotiated DAVE session can send.
async function waitForOutput(player, connection, signal) {
    for (let i = 0; i < 160; i++) {
        signal.throwIfAborted();
        const { status, networking, subscription } = connection.state;
        if (status === VoiceConnectionStatus.Destroyed || subscription?.player !== player)
            throw new Error('READER_NO_SUBSCRIPTION');
        const net = networking?.state;
        if (status === VoiceConnectionStatus.Ready && player.playable.includes(connection) &&
            (net?.dave?.protocolVersion === 0 || net?.dave?.session?.ready === true) &&
            Number.isSafeInteger(net.connectionData?.packetsPlayed)) return net.connectionData;
        await delay(50, undefined, { signal });
    }
    throw new Error('READER_VOICE_NOT_READY');
}

// Prime Discord's speaking indicator before the first syllable and keep the
// last partial frame. Feeding small chunks also avoids encoding a long clip in one turn.
function* frames(pcm) {
    yield Buffer.alloc(frameBytes * 10);
    for (let offset = 0; offset < pcm.length; offset += frameBytes) {
        const chunk = pcm.subarray(offset, offset + frameBytes);
        if (chunk.length === frameBytes) yield chunk;
        else {
            const padded = Buffer.alloc(frameBytes);
            chunk.copy(padded);
            yield padded;
        }
    }
    yield Buffer.alloc(frameBytes * 6);
}

async function play(player, pcm, signal, connection) {
    const stats = await waitForOutput(player, connection, signal);
    signal.throwIfAborted();
    const before = stats.packetsPlayed;
    const expected = 10 + Math.ceil(pcm.length / frameBytes);
    return new Promise((resolve, reject) => {
        const resource = createAudioResource(Readable.from(frames(pcm)), { inputType: StreamType.Raw });
        const timeout = setTimeout(() => finish(new Error('READ_TIMEOUT')), 45000);
        const abort = () => { finish(); player.stop(true); };
        function idle(old) {
            if (old.resource !== resource) return;
            const sent = stats.packetsPlayed - before;
            if (sent < expected || resource.playbackDuration < expected * 20) return finish(new Error('READER_SHORT_SEND'));
            finish(null, sent);
        }
        function finish(error, sent) {
            clearTimeout(timeout);
            player.off(AudioPlayerStatus.Idle, idle);
            signal.removeEventListener('abort', abort);
            if (error) reject(error);
            else resolve(sent);
        }
        player.on(AudioPlayerStatus.Idle, idle);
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
        if (me?.voice.serverMute || me?.voice.selfMute || me?.voice.suppress)
            return 'Timmy está silenciado en la llamada. Quita el silencio y usa **>leer on**.';
        if (!me || !text.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]) ||
            !voice.permissionsFor(me)?.has([P.ViewChannel, P.Connect, P.Speak]))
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

    function probe(s, line) {
        if (s.current?.probe || s.queue.some(item => item.probe)) return;
        s.queue.unshift({ id: Symbol('probe'), approved: true, probe: true, text: line });
        pump(s);
    }

    function fail(s, reason) {
        if (!active(s)) return;
        const chat = source(s);
        end(s, reason);
        if (chat) void chat.send({ content: '⚠️ ' + reason + ' Vuelve a intentarlo con **>leer on**.',
            allowedMentions: { parse: [] } }).catch(() => {});
    }

    async function command(ctx, args) {
        const { guild, member } = ctx;
        const action = (args[0] || 'estado').toLowerCase();
        const existing = sessions.get(guild.id);
        if (args.length > (action === 'on' ? 2 : 1)) throw new UserError(usage);
        if (action === 'estado') {
            if (!existing) return ctx.reply('Lectura apagada. ' + usage);
            const status = !existing.notice ? 'Conectando' : existing.current ? 'Procesando audio' : 'Esperando mensajes';
            return ctx.reply('🔊 ' + status + ' · <#' + existing.textId + '> → <#' + existing.voiceId +
                '>\nRitmo: ' + existing.pace + ' · Mensajes leídos: ' + existing.read + ' · En espera: ' + existing.queue.length +
                '\nPaquetes de audio enviados: ' + existing.packets + '. Usa **>leer prueba** para comprobar el sonido.');
        }
        if (action === 'off') {
            if (existing) end(existing, 'Un administrador la detuvo.');
            return ctx.reply(existing ? '🔇 Lectura detenida y cola vaciada.' : 'La lectura ya estaba apagada.');
        }
        if (!['on', 'prueba', 'lento', 'normal'].includes(action)) throw new UserError(usage);
        if (action !== 'on' && !existing) throw new UserError('Activa primero la lectura con **>leer on** en el chat elegido.');
        const voiceId = member.voice?.channelId;
        if (!voiceId) throw new UserError('Primero entra al canal de voz donde quieres escucharme.');
        const target = args[1] ? idOf(args[1]) : ctx.channel.id;
        if (guild.channels.cache.get(target)?.type === ChannelType.GuildVoice && target !== voiceId)
            throw new UserError('Entra a esa llamada y usa **>leer on** en el canal de texto que quieres escuchar.');
        const textId = target === voiceId ? ctx.channel.id : target;
        if (existing) {
            if (existing.voiceId !== voiceId || (action === 'on' && existing.textId !== textId))
                throw new UserError('Ya hay una lectura en otro canal. Usa **>leer off** antes de cambiarlo.');
            if (!existing.notice) return ctx.reply('Todavía me estoy conectando.');
            if (!check(existing)) return ctx.reply('Se detuvo la lectura. Revisa los permisos de la llamada.');
            if (action === 'lento' || action === 'normal') {
                existing.pace = action;
                probe(existing, testLine);
                return ctx.reply('🔊 Ritmo **' + action + '** para esta llamada. Puedes cambiarlo con **>leer normal** o **>leer lento**.');
            }
            probe(existing, testLine);
            return ctx.reply('🔊 Probaré el sonido en <#' + voiceId + '>. Puedes comprobar el envío con **>leer estado**.');
        }
        const s = { guild, voiceId, textId, queue: [], read: 0, packets: 0, pace: 'normal' };
        if (!source(s)?.permissionsFor(member)?.has(P.ViewChannel)) throw new UserError('Elige un canal al que tengas acceso.');
        if (music.sessions.has(guild.id) || music.voiceOwnership.status(guild.id) || guild.members.me?.voice.channelId)
            throw new UserError('La voz está ocupada. Termina la música, la radio o la sesión de voz antes de activar la lectura.');
        const reason = problem(s);
        if (reason) throw new UserError(reason);
        sessions.set(guild.id, s);
        try {
            s.transport = music.openReader(guild, voiceId, () => {
                console.warn('[LECTOR] VOICE_DISCONNECTED');
                if (s.notice) fail(s, 'Se perdió la conexión de voz.');
                else end(s, 'Se perdió la conexión de voz.');
            });
            await s.transport.ready;
            s.connected = true;
            if (!check(s)) return ctx.reply('Se canceló la lectura antes de empezar.');
            const notice = await source(s).send({
                content: '🔊 **Lectura en vivo** · Leeré los mensajes nuevos de este chat en <#' + voiceId +
                    '>. Evita compartir datos privados.\nUsa **>leer prueba** para comprobar el sonido, **>leer lento** para bajar el ritmo o **>leer off** para parar.',
                allowedMentions: { parse: [] }
            });
            if (!active(s)) {
                await notice.delete().catch(() => {});
                return ctx.reply('Lectura cancelada.');
            }
            s.notice = notice;
            if (!check(s)) return ctx.reply('La llamada cambió. Vuelve a iniciar la lectura.');
            probe(s, greeting);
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
                let stage = 'SYNTHESIS';
                try {
                    // Keep at most one local voice model in memory across all guilds.
                    const pcm = await synthesis.run('local', () => {
                        if (!signal.aborted && check(s)) return speak(item.text, signal, s.pace);
                    });
                    if (signal.aborted || !check(s)) continue;
                    stage = 'PLAYBACK';
                    const sent = await playback(s.transport.player, pcm, signal, s.transport.connection);
                    if (signal.aborted || !active(s)) continue;
                    s.packets += sent;
                    if (!item.probe) s.read++;
                    if (item.probe || s.read === 1) console.info('[LECTOR]', item.probe ? 'PROBE' : 'FIRST_MESSAGE', 'packets', sent);
                } catch (error) {
                    if (signal.aborted) continue;
                    const code = ['READER_NO_SUBSCRIPTION', 'READER_VOICE_NOT_READY', 'READER_SHORT_SEND', 'READ_TIMEOUT'].includes(error.message)
                        ? error.message : stage;
                    console.warn('[LECTOR]', code);
                    fail(s, stage === 'SYNTHESIS' ? 'No pude generar la voz.' :
                        code === 'READER_VOICE_NOT_READY' ? 'Discord no terminó de preparar el audio de la llamada.' :
                        'No pude enviar el audio completo a la llamada.');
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
                if (item.approved) return;
                const index = s.queue.indexOf(item);
                if (index < 0) return;
                s.queue.splice(index, 1);
                pump(s);
            }
        };
    }

    function remove(message) {
        const s = sessions.get(message.guildId ?? message.guild?.id);
        if (!s || !message.id) return;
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
