'use strict';

const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType, PermissionFlagsBits: P, Routes } = require('discord.js');
const discordVoice = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');
const { createActivation } = require('./activation');
const { createPlayback, downsampleStereo48 } = require('./audio');
const { openDialogue } = require('./dialogue');
const { startWakeWorker } = require('./wake-worker');

const { VoiceConnectionStatus, EndBehaviorType, AudioPlayerStatus } = discordVoice;
const ROOM_PERMISSIONS = [P.ViewChannel, P.Connect, P.Speak, P.SendMessages];
const OFFER_BUTTON = 'Timmy Voice AI · Pulsa **Activar Timmy** para iniciar la conversación. Solo escucha la pista de tu cuenta.';
const OFFER_WAKE = 'Timmy Voice AI · Pulsa **Activar Timmy** o di «Oye, Timmy». Mientras espera, Timmy verifica la frase localmente.';
const WAITING_FOR_MODEL = 'Timmy Voice AI · Conectando con OpenAI. Espera el aviso para hablar.';
const LISTENING = 'Timmy Voice AI · Escuchando al creador. El audio se procesa en tiempo real con OpenAI.';
const FINISHED = 'Timmy Voice AI · Sesión finalizada. Micrófono desactivado.';

function issue(code, message) {
    return Object.assign(new UserError(message), { code });
}

function daveIsReady(connection) {
    const dave = connection?.state?.networking?.state.dave;
    return connection?.state?.status === VoiceConnectionStatus.Ready &&
        dave?.protocolVersion > 0 && dave.session?.ready === true;
}

function hasMicrophoneSignal(pcm) {
    for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
        if (Math.abs(pcm.readInt16LE(offset)) >= 120) return true;
    }
    return false;
}

function roomAllowsVoice(room, botUser) {
    if (room?.type !== ChannelType.GuildVoice || !botUser?.id) return false;
    if (room.permissionsFor(room.guild.roles.everyone)?.has(P.ViewChannel) !== false) return false;
    if (!room.permissionsFor(botUser)?.has(ROOM_PERMISSIONS)) return false;
    const voiceStates = room.guild.voiceStates.cache;
    return voiceStates.get(CREATOR_ID)?.channelId === room.id && voiceStates.every(state =>
        state.channelId !== room.id || state.id === CREATOR_ID || state.id === botUser.id);
}

function createVoiceSessions({ client, ownership, ledger, key, guildId, channelId, trial = false, wakeConfig,
    transport = discordVoice, connectDialogue = openDialogue, startWake = startWakeWorker,
    armTimeoutMs = trial ? 90_000 : 180_000, log = () => {} }) {
    const sessions = new Map();
    let shuttingDown = false;

    function status(id) {
        const session = sessions.get(id);
        if (session) {
            const { phase, channelId, settings, activatedBy } = session;
            return { phase, channelId, voice: settings.voice, wake: settings.wake, activatedBy };
        }
        const owner = ownership.status(id);
        return owner?.mode === 'voice-ai' && owner.closing ? { phase: 'closing', channelId: owner.channelId } : null;
    }

    function noticeText(reason) {
        if (reason === 'VOICE_DIALOGUE_IDLE' || reason === 'ARM_IDLE') return `${FINISHED} Cerrada por inactividad.`;
        if (reason === 'VOICE_DIALOGUE_BUDGET_LIMIT') return `${FINISHED} Se alcanzó el presupuesto de voz.`;
        if (reason === 'ROOM_CHANGED') return `${FINISHED} Cambió la sala privada.`;
        if (reason === 'ACTIVATION_FAILED') return `${FINISHED} No pude conectar con OpenAI.`;
        return FINISHED;
    }

    function updateNotice(session, content, components = []) {
        const write = session.noticeWrite.catch(() => {}).then(() => session.notice.edit({ content, components }));
        session.noticeWrite = write;
        return write;
    }

    function markClosed(session, code) {
        if (!session.closePromise) void closeSession(session, code).catch(() => log({ phase: 'CLOSED', code: 'VOICE_CLEANUP_FAILED' }));
    }

    function closeSession(session, code) {
        if (session.closePromise) return session.closePromise;
        session.phase = 'closing';
        ownership.beginClose(session.lease);
        session.closePromise = Promise.resolve().then(async () => {
            session.receiver?.destroy();
            if (session.onSpeechEnd) session.connection.receiver.speaking.off('end', session.onSpeechEnd);
            session.wakeWorker?.close();
            session.activation?.close();
            session.dialogue?.close();
            session.playback?.close();
            session.subscription?.unsubscribe();
            session.decoder?.delete();
            const connection = session.connection;
            if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) {
                try { connection.destroy(ownership.owns(session.lease)); }
                catch { log({ phase: 'CLOSED', code: 'VOICE_CONNECTION_DESTROY_FAILED' }); }
            }
            if (!connection || connection.state.status === VoiceConnectionStatus.Destroyed) {
                ownership.confirmBackendClosed(session.lease);
            }
            if (!session.joinSent || session.guildRemoved) ownership.confirmDiscordExit(session.lease);
            const message = session.notice ? updateNotice(session, noticeText(code)).catch(() => {}) : undefined;
            const released = await ownership.waitForRelease(session.lease);
            if (!released && session.leaveSent && !session.guildRemoved && ownership.owns(session.lease)) {
                await confirmAbsent(session);
            }
            if (sessions.get(session.guild.id) === session) sessions.delete(session.guild.id);
            await message;
            log({ phase: 'CLOSED', code });
        });
        clearTimeout(session.armTimer);
        session.controller.abort();
        return session.closePromise;
    }

    async function confirmAbsent(session) {
        // Read only after the explicit leave was sent and given time to be processed.
        let timer;
        const timeout = new Promise(resolve => { timer = setTimeout(resolve, 2000); timer.unref(); });
        const fresh = Promise.resolve().then(() => client.rest.get(Routes.guildVoiceState(session.guild.id, '@me'))).then(
            state => { if (state?.channel_id === null) ownership.confirmDiscordExit(session.lease); },
            error => { if (error?.status === 404 && Number(error.code) === 10065) ownership.confirmDiscordExit(session.lease); });
        try { await Promise.race([fresh, timeout]); }
        finally { clearTimeout(timer); }
    }

    function canCapture(session) {
        if (!ownership.isActive(session.lease) || session.controller.signal.aborted) return false;
        const botState = session.guild.voiceStates.cache.get(client.user.id);
        return botState?.channelId === session.channelId && !botState.serverMute && !botState.serverDeaf &&
            roomAllowsVoice(session.room, client.user) && daveIsReady(session.connection);
    }

    function watchReceiver(session) {
        if (session.receiver) return;
        session.decoder = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
        const incoming = session.connection.receiver;
        session.onSpeechEnd = id => {
            if (id !== CREATOR_ID || !canCapture(session)) return;
            if (session.phase === 'armed') session.wakeWorker?.endUtterance();
            if (session.speaking) {
                session.speaking = false;
                session.dialogue?.endUtterance();
            }
        };
        incoming.speaking.on('end', session.onSpeechEnd);
        session.receiver = incoming.subscribe(CREATOR_ID, { end: { behavior: EndBehaviorType.Manual } });
        session.receiver.on('error', () => markClosed(session, 'RECEIVER_ERROR'));
        session.receiver.on('data', opus => {
            if (!canCapture(session)) return;
            try {
                if (session.phase === 'armed' && session.wakeWorker) {
                    session.wakeWorker.input(downsampleStereo48(session.decoder.decode(opus), 3));
                } else if (session.phase === 'listening') {
                    const pcm = session.decoder.decode(opus);
                    if (!session.speaking && !hasMicrophoneSignal(pcm)) return;
                    session.speaking = true;
                    session.dialogue.append(downsampleStereo48(pcm, 2));
                }
            } catch { markClosed(session, 'AUDIO_PIPELINE_ERROR'); }
        });
    }

    function onDialogueEvent(session, event) {
        const { type, ms, responseMs, audioEndMs, audioMs, costUsd, status } = event;
        log({ phase: 'DIALOGUE', type, ms, responseMs, audioEndMs, audioMs, costUsd, status });
        if (event.type === 'audio-done') session.playback.end(event.itemId);
        if (event.type === 'closed') {
            const code = typeof event.code === 'string' && /^VOICE_DIALOGUE_[A-Z0-9_]+$/.test(event.code) ? event.code : 'DIALOGUE_CLOSED';
            markClosed(session, code);
        }
    }

    async function activate(session, source) {
        if (!canCapture(session)) return markClosed(session, 'ROOM_CHANGED');
        clearTimeout(session.armTimer);
        session.phase = 'activating';
        session.activatedBy = source;
        session.wakeWorker?.close();
        await updateNotice(session, WAITING_FOR_MODEL);
        if (!canCapture(session)) return markClosed(session, 'ROOM_CHANGED');
        const dialogue = await connectDialogue({ voice: session.settings.voice, locale: session.settings.locale,
            idleMs: session.settings.idleSeconds * 1000, key, ledger, trial, signal: session.controller.signal,
            onAudio: ({ itemId, responseId, pcm }) => {
                if (canCapture(session) && session.phase === 'listening') session.playback.write(itemId, pcm, responseId);
            },
            onInterrupt: ({ itemId }) => session.playback.interrupt(itemId),
            onEvent: event => onDialogueEvent(session, event)
        });
        if (!canCapture(session)) {
            dialogue.close();
            return markClosed(session, 'ROOM_CHANGED');
        }
        session.dialogue = dialogue;
        await updateNotice(session, LISTENING);
        if (!canCapture(session)) return markClosed(session, 'ROOM_CHANGED');
        session.phase = 'listening';
        watchReceiver(session);
        log({ phase: 'ACTIVATED', source: source === 'wake' ? 'wake' : 'button' });
    }

    async function connect(session) {
        const { signal } = session.controller;
        const connection = transport.joinVoiceChannel({ guildId: session.guild.id, channelId: session.channelId,
            selfDeaf: false, selfMute: false, daveEncryption: true,
            adapterCreator(methods) {
                const adapter = session.guild.voiceAdapterCreator(methods);
                return {
                    sendPayload(payload) {
                        if (!ownership.owns(session.lease)) return false;
                        const voiceState = payload.op === 4;
                        if (voiceState && payload.d?.channel_id != null && !ownership.isActive(session.lease)) return false;
                        const sent = adapter.sendPayload(payload);
                        if (sent && voiceState && payload.d?.channel_id) session.joinSent = true;
                        if (sent && voiceState && payload.d?.channel_id === null) session.leaveSent = true;
                        return sent;
                    },
                    destroy() { if (ownership.owns(session.lease)) adapter.destroy(); }
                };
            }
        });
        session.connection = connection;
        connection.on('error', () => markClosed(session, 'VOICE_CONNECTION_ERROR'));
        connection.on(VoiceConnectionStatus.Disconnected, () => markClosed(session, 'VOICE_DISCONNECTED'));
        connection.on(VoiceConnectionStatus.Destroyed, () => markClosed(session, 'VOICE_DISCONNECTED'));
        const handshake = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
        await transport.entersState(connection, VoiceConnectionStatus.Ready, handshake);
        session.joined = true;
        while (!daveIsReady(connection)) await delay(50, undefined, { signal: handshake });
        signal.throwIfAborted();
        if (!canCapture(session)) throw issue('ROOM_CHANGED', 'La sala privada cambió durante la conexión.');

        const player = transport.createAudioPlayer({ behaviors: { maxMissedFrames: 50 } });
        player.on('error', () => markClosed(session, 'PLAYER_ERROR'));
        session.playback = createPlayback(player, item => session.dialogue?.playbackComplete(item));
        session.subscription = connection.subscribe(player);
        if (!session.subscription) throw issue('VOICE_PLAYER_FAILED', 'No pude iniciar el reproductor de voz.');
        const activation = createActivation({ client, guildId: session.guild.id, channelId: session.channelId,
            maxAgeMs: armTimeoutMs, canActivate: () => canCapture(session), onActivate: ({ source }) => activate(session, source),
            onError: () => markClosed(session, 'ACTIVATION_FAILED')
        });
        session.activation = activation;
        const notice = await session.room.send({ content: session.settings.wake ? OFFER_WAKE : OFFER_BUTTON,
            components: activation.components, allowedMentions: { parse: [] } });
        session.notice = notice;
        if (signal.aborted) {
            await updateNotice(session, FINISHED).catch(() => {});
            signal.throwIfAborted();
        }
        if (!canCapture(session)) throw issue('ROOM_CHANGED', 'La sala privada cambió durante la conexión.');
        session.phase = 'armed';
        activation.bind(notice);
        if (session.settings.wake) {
            session.wakeWorker = startWake(wakeConfig, () => { void activation.triggerWake(); }, event => {
                if (!/^WAKE_WORKER_[A-Z_]+$/.test(event?.code ?? '') || session.phase !== 'armed') return;
                void updateNotice(session, OFFER_BUTTON, activation.components).catch(() => markClosed(session, 'NOTICE_FAILED'));
            });
            if (session.wakeWorker) watchReceiver(session);
        }
        session.armTimer = setTimeout(() => markClosed(session, 'ARM_IDLE'), armTimeoutMs);
        session.armTimer.unref?.();
    }

    async function join({ guild, userId, channelId: selected, settings = {} }) {
        if (userId !== CREATOR_ID || !guild?.id || guild.id !== guildId) {
            throw issue('VOICE_NOT_CREATOR', 'Timmy Voice AI está disponible para el creador en el servidor piloto.');
        }
        if (shuttingDown) throw issue('VOICE_SHUTTING_DOWN', 'Timmy está cerrando el servicio de voz.');
        if (selected !== channelId) throw issue('VOICE_WRONG_CHANNEL', 'Entra a la sala de voz privada del piloto.');
        if (!ledger || !key?.trim()) throw issue('VOICE_UNAVAILABLE', 'Timmy Voice AI aún no está disponible.');
        if (settings.wake === true && !wakeConfig?.model) {
            throw issue('VOICE_WAKE_UNAVAILABLE', 'La activación experimental requiere el modelo local. Usa el botón mientras se habilita.');
        }
        const existing = sessions.get(guild.id);
        if (existing && existing.phase !== 'closing') return status(guild.id);
        if (ownership.status(guild.id) || transport.getVoiceConnection(guild.id) || guild.voiceStates.cache.get(client.user.id)?.channelId) {
            throw issue('VOICE_BUSY', 'La conexión de voz está ocupada o terminando de cerrarse.');
        }
        const room = await guild.channels.fetch(channelId, { force: true }).catch(() => null);
        if (shuttingDown) throw issue('VOICE_SHUTTING_DOWN', 'Timmy está cerrando el servicio de voz.');
        if (!roomAllowsVoice(room, client.user)) {
            throw issue('VOICE_ROOM_UNAVAILABLE', 'Tu cuenta debe estar sola en la sala privada del piloto y Timmy necesita permiso para entrar, hablar y enviar el aviso.');
        }
        const lease = ownership.acquire({ guildId: guild.id, channelId, mode: 'voice-ai', botId: client.user.id });
        if (!lease) throw issue('VOICE_BUSY', 'La conexión de voz está ocupada o terminando de cerrarse.');
        const session = { guild, room, channelId, lease, controller: new AbortController(), phase: 'connecting', noticeWrite: Promise.resolve(),
            settings: { voice: settings.voice === 'cedar' ? 'cedar' : 'echo', wake: settings.wake === true,
                locale: ['es', 'en'].includes(settings.locale) ? settings.locale : 'auto',
                idleSeconds: Number.isInteger(settings.idleSeconds) && settings.idleSeconds > 0 ? settings.idleSeconds : 60 } };
        sessions.set(guild.id, session);
        try { await connect(session); }
        catch (error) {
            await closeSession(session, 'VOICE_JOIN_FAILED');
            if (error instanceof UserError) throw error;
            throw issue('VOICE_JOIN_FAILED', 'No pude conectarme a esa sala de voz.');
        }
        return status(guild.id);
    }

    async function leave(id, userId) {
        if (userId !== CREATOR_ID || id !== guildId) throw issue('VOICE_NOT_CREATOR', 'Solo el creador puede cerrar esta sesión de voz.');
        const session = sessions.get(id);
        if (!session) return false;
        await closeSession(session, 'REQUESTED');
        return true;
    }

    function onVoiceStateUpdate(old, next) {
        const session = sessions.get(next.guild.id);
        if (!session || session.phase === 'closing') return;
        const botStateChanged = next.id === client.user.id;
        const botOffChannel = botStateChanged && session.joined &&
            (next.channelId !== session.channelId || next.serverMute || next.serverDeaf);
        if (!botOffChannel && roomAllowsVoice(session.room, client.user)) return;
        markClosed(session, 'ROOM_CHANGED');
        if (botStateChanged && next.channelId === null && old?.channelId === session.channelId && session.joined) {
            ownership.confirmDiscordExit(session.lease);
        }
    }

    function onNoticeRemoved(message) {
        const session = sessions.get(message.guildId ?? message.guild?.id);
        if (session?.notice?.id === message.id) markClosed(session, 'NOTICE_REMOVED');
    }

    function onChannelChanged(old, next) {
        const session = sessions.get(old.guildId ?? old.guild?.id);
        if (!session || session.channelId !== old.id) return;
        if (!roomAllowsVoice(next, client.user)) return markClosed(session, 'ROOM_CHANGED');
        session.room = next;
    }

    function onGuildDelete(guild) {
        const session = sessions.get(guild.id);
        if (!session) return;
        session.guildRemoved = true;
        const closed = closeSession(session, 'GUILD_REMOVED');
        ownership.confirmDiscordExit(session.lease);
        return closed;
    }

    async function shutdown() {
        shuttingDown = true;
        await Promise.allSettled([...sessions.values()].map(session => closeSession(session, 'SHUTDOWN')));
    }

    return { join, leave, status, onVoiceStateUpdate, onNoticeRemoved, onChannelChanged, onGuildDelete, shutdown };
}

module.exports = { createVoiceSessions };
