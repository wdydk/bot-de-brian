'use strict';

const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType, PermissionFlagsBits: P, Routes } = require('discord.js');
const discordVoice = require('@discordjs/voice');
const OpusScript = require('opusscript');
const { UserError } = require('../core');
const { CREATOR_ID } = require('../sensei');
const { createParticipationControls, replyPrivate, followUpPrivate } = require('./participation');
const { createPlayback, downsampleStereo48 } = require('./audio');
const { openDialogue, END_OF_SPEECH_MS } = require('./dialogue');
const { createSpeechGate, ONSET_WINDOW_MS } = require('./speech-gate');
const { activationFailure } = require('./diagnostics');
const { startWakeWorker } = require('./wake-worker');

const { VoiceConnectionStatus, EndBehaviorType } = discordVoice;
const ROOM_PERMISSIONS = [P.ViewChannel, P.Connect, P.Speak, P.SendMessages];
const FINISHED = 'Timmy Voice AI · Sesión finalizada. Micrófono desactivado.';
const CONSENT = 'Timmy Voice AI · Pulsa **Activar Timmy** una vez si aceptas que se procese tu voz con OpenAI. Cuando recibas la confirmación privada, habla con naturalidad. Se escucha únicamente a los participantes autorizados que acepten. Las respuestas de Timmy pueden ser oídas por los participantes del canal. Usa **Retirar consentimiento** para dejar de participar.';
const ACTIVATION_READY = 'Ya puedes hablar con Timmy. Tu consentimiento se mantiene durante esta sesión.';
const WAKE_CONSENT = ' Si prefieres usar la frase experimental, elige **Aceptar y esperar «Oye, Timmy»**. Hasta detectar la frase, tu voz se procesa solo en local.';
const LIMITS = Object.freeze({ guilds: 3, participants: 4, realtime: 8, wake: 2, turnMs: 120_000 });
const SPEECH_CONFIRMATION_MS = 1_000;

function issue(code, message) {
    return Object.assign(new UserError(message), { code });
}

function daveIsReady(connection) {
    const dave = connection?.state?.networking?.state.dave;
    return connection?.state?.status === VoiceConnectionStatus.Ready && dave?.protocolVersion > 0 && dave.session?.ready === true;
}

function createVoiceSessions({ client, ownership, ledger, key, guildId, channelId, policy, trial = false, wakeConfig,
    transport = discordVoice, connectDialogue = openDialogue, startWake = startWakeWorker,
    armTimeoutMs = trial ? 90_000 : 180_000, log = () => {} }) {
    const sessions = new Map();
    let shuttingDown = false;
    let realtimeSlots = 0;
    let wakeSlots = 0;

    function legacyRoomAllowed(room) {
        if (room.guild.id !== guildId || room.id !== channelId) return false;
        const states = room.guild.voiceStates.cache;
        return room.permissionsFor(room.guild.roles.everyone)?.has(P.ViewChannel) === false &&
            states.get(CREATOR_ID)?.channelId === room.id && states.every(state =>
                state.channelId !== room.id || state.id === CREATOR_ID || state.id === client.user.id);
    }

    function roomAllowed(room) {
        return room?.type === ChannelType.GuildVoice && Boolean(client.user?.id) &&
            Boolean(room.permissionsFor(client.user)?.has(ROOM_PERMISSIONS)) &&
            (policy ? policy.channelAllowed(room.guild, room.id) : legacyRoomAllowed(room));
    }

    function eligible(guild, userId, selected) {
        if (!userId || userId === client.user?.id || guild.voiceStates.cache.get(userId)?.channelId !== selected) return false;
        return policy ? policy.canParticipate(guild, userId, selected) : userId === CREATOR_ID && guild.id === guildId && selected === channelId;
    }

    async function freshlyEligible(guild, userId, selected) {
        if (!policy) return eligible(guild, userId, selected);
        if (!policy.channelAllowed(guild, selected)) return false;
        // An in-flight REST response must not overwrite a newer gateway membership or role event.
        const member = await guild.members.fetch({ user: userId, cache: false, force: true }).catch(() => null);
        return member?.id === userId && ruleAllowsMember(guild, member) && eligible(guild, userId, selected);
    }

    function ruleAllowsMember(guild, member) {
        if (!member?.user || member.user.bot || member.pending || (member.communicationDisabledUntilTimestamp ?? 0) > Date.now()) return false;
        const rule = policy.getPolicy(guild.id);
        return rule.mode !== 'roles' || rule.roles.some(roleId => member.roles?.cache.has(roleId));
    }

    function canCapture(session) {
        if (!ownership.isActive(session.lease) || session.controller.signal.aborted) return false;
        const bot = session.guild.voiceStates.cache.get(client.user.id);
        return bot?.channelId === session.channelId && !bot.serverMute && !bot.serverDeaf &&
            roomAllowed(session.room) && daveIsReady(session.connection);
    }

    function wakeAllowed(session) {
        return Boolean(wakeConfig?.model && (policy ? policy.getPolicy(session.guild.id).wake : session.settings.wake));
    }

    function validParticipant(session, participant) {
        return session.participants.get(participant.userId) === participant && !participant.controller.signal.aborted &&
            canCapture(session) && eligible(session.guild, participant.userId, session.channelId) &&
            (participant.phase !== 'wake' || wakeAllowed(session));
    }

    function status(id) {
        const session = sessions.get(id);
        if (session) {
            let phase = session.phase;
            if (phase === 'armed') {
                const participants = [...session.participants.values()];
                if (participants.some(participant => participant.phase === 'listening')) phase = 'listening';
                else if (participants.some(participant => participant.realtimeLease)) phase = 'activating';
            }
            const { channelId: roomId, settings, activatedBy } = session;
            return { phase, channelId: roomId, voice: settings.voice, wake: wakeAllowed(session), activatedBy };
        }
        const owner = ownership.status(id);
        return owner?.mode === 'voice-ai' && owner.closing ? { phase: 'closing', channelId: owner.channelId } : null;
    }

    function list() {
        return [...sessions.values()].map(session => ({ guildId: session.guild.id, ...status(session.guild.id),
            participants: [...session.participants.values()].filter(person => validParticipant(session, person)).map(person => person.userId),
            speakerId: session.turn && validParticipant(session, session.turn) ? session.turn.userId : undefined }));
    }

    function noticeText(reason) {
        if (reason === 'VOICE_DIALOGUE_IDLE' || reason === 'ARM_IDLE') return `${FINISHED} Cerrada por inactividad.`;
        if (reason === 'VOICE_DIALOGUE_BUDGET_LIMIT') return `${FINISHED} Se alcanzó el presupuesto de voz.`;
        if (reason === 'ROOM_CHANGED') return `${FINISHED} La sala dejó de estar autorizada.`;
        if (reason === 'VOICE_BOT_MOVED') return `${FINISHED} Me movieron a otro canal. Usa \`/voice join\` en el canal autorizado.`;
        if (reason === 'VOICE_DISCONNECTED') return `${FINISHED} Se perdió la conexión de voz con Discord.`;
        if (reason === 'VOICE_BOT_MUTED') return `${FINISHED} El servidor me silenció. Pide a un moderador que me permita hablar.`;
        if (reason === 'VOICE_BOT_DEAFENED') return `${FINISHED} El servidor me ensordeció. Pide a un moderador que me permita escuchar.`;
        if (reason === 'VOICE_ROOM_PERMISSIONS') return `${FINISHED} Revisa mis permisos de Discord para ver el canal, conectarme, hablar y enviar mensajes.`;
        if (reason === 'VOICE_ROOM_UNAVAILABLE') return `${FINISHED} El canal de voz o el servidor ya no está disponible.`;
        if (reason === 'VOICE_GLOBAL_PAUSE') return `${FINISHED} Timmy Voice AI está en pausa global.`;
        if (reason === 'VOICE_CHANNEL_REVOKED') return `${FINISHED} Este canal ya no está habilitado en Timmy Voice Control.`;
        if (reason === 'ACTIVATION_FAILED') return `${FINISHED} No pude conectar con OpenAI.`;
        return FINISHED;
    }

    function updateNotice(session, content, components = []) {
        const write = session.noticeWrite.catch(() => {}).then(() => session.notice.edit({ content, components, allowedMentions: { parse: [] } }));
        session.noticeWrite = write;
        return write;
    }

    function refreshNotice(session) {
        if (!session.notice || session.phase !== 'armed') return;
        const wake = wakeAllowed(session);
        const active = [...session.participants.values()].filter(person => person.phase === 'listening' || person.phase === 'announcing').length;
        const local = [...session.participants.values()].filter(person => person.phase === 'wake').length;
        const label = active ? ` **Escucha activa**, ${active} participante(s) con consentimiento.` : '';
        const localLabel = local ? ` **Detección local activa**, ${local} participante(s) con consentimiento.` : '';
        const turn = session.turn && validParticipant(session, session.turn) ? ` **Turno de <@${session.turn.userId}>**.` : '';
        const content = CONSENT + (wake ? WAKE_CONSENT : '') + label + localLabel + turn;
        if (content === session.noticeContent) return;
        session.noticeContent = content;
        return updateNotice(session, content, session.controls.components(wake)).catch(() => markClosed(session, 'NOTICE_FAILED'));
    }

    function markClosed(session, code) {
        if (!session.closePromise) void closeSession(session, code).catch(() => log({ phase: 'CLOSED', code: 'VOICE_CLEANUP_FAILED' }));
    }

    function startArmTimer(session) {
        if (session.phase !== 'armed' || session.armTimer) return;
        session.armTimer = setTimeout(() => markClosed(session, 'ARM_IDLE'), armTimeoutMs);
        session.armTimer.unref?.();
    }

    function clearArmTimer(session) {
        clearTimeout(session.armTimer);
        session.armTimer = undefined;
    }

    function releaseTurn(session, participant) {
        if (session.turn !== participant) return;
        clearTimeout(session.turnTimer);
        clearTimeout(participant.silenceTimer);
        clearTimeout(participant.confirmationTimer);
        participant.speaking = false;
        participant.awaitingSpeech = false;
        session.turn = undefined;
        refreshNotice(session);
    }

    function stopWake(participant) {
        if (!participant.wakeLease) return;
        clearTimeout(participant.wakeTimer);
        participant.wakeLease = false;
        wakeSlots--;
        const worker = participant.wakeWorker;
        participant.wakeWorker = undefined;
        worker?.close();
    }

    function dropParticipant(session, participant, reason, diagnostic = reason) {
        if (session.participants.get(participant.userId) !== participant) return;
        session.participants.delete(participant.userId);
        participant.gate?.reset();
        log({ phase: 'PARTICIPANT', code: diagnostic });
        participant.controller.abort();
        if (participant.output) session.playback.interrupt(participant.output.key);
        releaseTurn(session, participant);
        stopWake(participant);
        participant.receiver?.destroy();
        participant.decoder?.delete();
        participant.dialogue?.close();
        if (participant.realtimeLease) { realtimeSlots--; participant.realtimeLease = false; }
        if (![...session.participants.values()].some(person => person.realtimeLease)) {
            if (reason === 'VOICE_DIALOGUE_IDLE' || reason === 'VOICE_DIALOGUE_BUDGET_LIMIT' || (!policy && reason === 'ACTIVATION_FAILED')) {
                markClosed(session, reason);
            } else startArmTimer(session);
        }
        refreshNotice(session);
    }

    function closeSession(session, code) {
        if (session.closePromise) return session.closePromise;
        session.phase = 'closing';
        ownership.beginClose(session.lease);
        session.closePromise = Promise.resolve().then(async () => {
            if (session.onSpeechEnd) session.connection.receiver.speaking.off('end', session.onSpeechEnd);
            session.controls?.close();
            session.playback?.close();
            session.subscription?.unsubscribe();
            const connection = session.connection;
            if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) {
                try { connection.destroy(ownership.owns(session.lease)); }
                catch { log({ phase: 'CLOSED', code: 'VOICE_CONNECTION_DESTROY_FAILED' }); }
            }
            if (!connection || connection.state.status === VoiceConnectionStatus.Destroyed) ownership.confirmBackendClosed(session.lease);
            if (!session.joinSent || session.guildRemoved) ownership.confirmDiscordExit(session.lease);
            const message = session.notice ? updateNotice(session, noticeText(code)).catch(() => {}) : undefined;
            const released = await ownership.waitForRelease(session.lease);
            if (!released && session.joinSent && !session.guildRemoved && ownership.owns(session.lease)) await confirmAbsent(session);
            if (sessions.get(session.guild.id) === session) sessions.delete(session.guild.id);
            await message;
            log({ phase: 'CLOSED', code });
        });
        clearArmTimer(session);
        session.controller.abort();
        session.consentRequests.clear();
        for (const participant of session.participants.values()) dropParticipant(session, participant, code);
        return session.closePromise;
    }

    async function confirmAbsent(session) {
        let timer;
        const timeout = new Promise(resolve => { timer = setTimeout(resolve, 2000); timer.unref(); });
        const fresh = Promise.resolve().then(() => client.rest.get(Routes.guildVoiceState(session.guild.id, '@me'))).then(
            state => { if (state?.channel_id === null) ownership.confirmDiscordExit(session.lease); },
            error => { if (error?.status === 404 && Number(error.code) === 10065) ownership.confirmDiscordExit(session.lease); });
        try { await Promise.race([fresh, timeout]); }
        finally { clearTimeout(timer); }
    }

    function watchTurn(session, participant) {
        clearTimeout(session.turnTimer);
        session.turnTimer = setTimeout(() => dropParticipant(session, participant, 'VOICE_TURN_TIMEOUT'), LIMITS.turnMs);
        session.turnTimer.unref?.();
    }

    function claimTurn(session, participant) {
        if (session.turn) return session.turn === participant;
        for (const other of session.participants.values()) {
            if (other !== participant) other.gate?.reset();
        }
        session.turn = participant;
        participant.awaitingSpeech = true;
        watchTurn(session, participant);
        refreshNotice(session);
        return true;
    }

    function waitForSpeech(session, participant) {
        if (!participant.awaitingSpeech || session.turn !== participant) return;
        const generation = participant.generation;
        clearTimeout(participant.confirmationTimer);
        participant.confirmationTimer = setTimeout(() => {
            if (session.turn !== participant || generation !== participant.generation || !participant.awaitingSpeech ||
                participant.speaking || participant.output || !checkParticipant(session, participant)) return;
            try {
                if (participant.dialogue.discardUnconfirmed()) releaseTurn(session, participant);
            } catch { dropParticipant(session, participant, 'AUDIO_PIPELINE_ERROR'); }
        }, SPEECH_CONFIRMATION_MS);
        participant.confirmationTimer.unref?.();
    }

    function finishResponse(session, participant) {
        if (participant.speaking || participant.output || participant.dialogue.responsePending) return;
        if (participant.responseGeneration === participant.generation) releaseTurn(session, participant);
        else waitForSpeech(session, participant);
    }

    function scheduleSpeechEnd(session, participant, grace = false) {
        clearTimeout(participant.silenceTimer);
        participant.silenceTimer = setTimeout(() => {
            if (session.turn !== participant || !participant.speaking || !checkParticipant(session, participant)) return;
            // Allow one bounded check for a syllable starting just before the deadline.
            if (!grace && participant.gate.pending) return scheduleSpeechEnd(session, participant, true);
            participant.speaking = false;
            participant.gate.reset();
            try {
                participant.dialogue.endUtterance();
                waitForSpeech(session, participant);
            } catch { dropParticipant(session, participant, 'AUDIO_PIPELINE_ERROR'); }
        }, grace ? ONSET_WINDOW_MS : END_OF_SPEECH_MS);
        participant.silenceTimer.unref?.();
    }

    function subscribeParticipant(session, participant) {
        if (participant.receiver) return;
        const incoming = session.connection.receiver;
        const decoder = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
        participant.decoder = decoder;
        participant.gate = createSpeechGate();
        const receiver = incoming.subscribe(participant.userId, { end: { behavior: EndBehaviorType.Manual } });
        participant.receiver = receiver;
        receiver.on('error', () => dropParticipant(session, participant, 'RECEIVER_ERROR'));
        receiver.on('data', opus => {
            if (!validParticipant(session, participant)) return dropParticipant(session, participant, 'VOICE_PERMISSION_REVOKED');
            try {
                if (participant.phase === 'wake') return participant.wakeWorker?.input(downsampleStereo48(decoder.decode(opus), 3));
                if (participant.phase !== 'listening' || participant.dialogue.clearing || (session.turn && session.turn !== participant)) return;
                const frame = participant.gate.push(downsampleStereo48(decoder.decode(opus), 2));
                if (!frame) return;
                if (!participant.speaking) {
                    if (!claimTurn(session, participant)) return;
                    clearTimeout(participant.confirmationTimer);
                    // A second burst during playback might be an interruption, or just noise.
                    if (participant.responseGeneration === participant.generation) participant.awaitingSpeech = true;
                    participant.speaking = true;
                    participant.generation++;
                }
                if (frame.active) scheduleSpeechEnd(session, participant);
                participant.dialogue.append(frame.pcm);
            } catch { dropParticipant(session, participant, 'AUDIO_PIPELINE_ERROR'); }
        });
    }

    function checkParticipant(session, participant) {
        if (validParticipant(session, participant)) return true;
        dropParticipant(session, participant, 'VOICE_PERMISSION_REVOKED');
        return false;
    }

    function onDialogueEvent(session, participant, event) {
        const { type, ms, responseMs, audioEndMs, audioMs, costUsd, status, reason } = event;
        log({ phase: 'DIALOGUE', type, ms, responseMs, audioEndMs, audioMs, costUsd, status, reason });
        if (type === 'closed') {
            const code = typeof event.code === 'string' && /^VOICE_DIALOGUE_[A-Z0-9_]+$/.test(event.code) ? event.code : 'DIALOGUE_CLOSED';
            return dropParticipant(session, participant, code);
        }
        if (!checkParticipant(session, participant) || session.turn !== participant) return;
        if (type === 'speech_started' || type === 'response_started') {
            clearTimeout(participant.confirmationTimer);
            participant.awaitingSpeech = false;
        }
        if (type === 'speech_started') watchTurn(session, participant);
        if (type === 'response_started') participant.responseGeneration = participant.generation;
        if (type === 'audio-done' && participant.output?.itemId === event.itemId) session.playback.end(participant.output.key);
        if (type === 'response_done') finishResponse(session, participant);
    }

    async function activate(session, participant, source) {
        if (!checkParticipant(session, participant) || participant.realtimeLease) return;
        if (realtimeSlots >= LIMITS.realtime) throw issue('VOICE_CONTEXT_LIMIT', 'Timmy alcanzó su capacidad de conversaciones simultáneas.');
        realtimeSlots++;
        participant.realtimeLease = true;
        participant.phase = 'activating';
        stopWake(participant);
        clearArmTimer(session);
        const dialogue = await connectDialogue({ voice: session.settings.voice, locale: session.settings.locale,
            participant: { isCreator: participant.userId === CREATOR_ID }, idleMs: session.settings.idleSeconds * 1000,
            key, ledger: policy ? ledger.forParticipant(session.guild.id, participant.userId) : ledger,
            trial, signal: participant.controller.signal,
            inputActive: () => participant.speaking === true,
            onAudio: ({ itemId, responseId, pcm }) => {
                if (!checkParticipant(session, participant) || session.turn !== participant || participant.phase !== 'listening') return;
                const output = participant.output ?? { itemId, key: `${participant.userId}:${itemId}` };
                participant.output = output;
                session.playback.write(output.key, pcm, responseId);
            },
            onInterrupt: ({ itemId }) => {
                if (session.turn !== participant || participant.output?.itemId !== itemId) return null;
                const position = session.playback.interrupt(participant.output.key);
                participant.output = undefined;
                return position;
            },
            onEvent: event => onDialogueEvent(session, participant, event)
        });
        if (!checkParticipant(session, participant)) { dialogue.close(); return; }
        participant.dialogue = dialogue;
        participant.phase = 'announcing';
        await refreshNotice(session);
        if (!checkParticipant(session, participant)) return;
        participant.phase = 'listening';
        session.activatedBy = source;
        subscribeParticipant(session, participant);
        log({ phase: 'ACTIVATED', source });
        return true;
    }

    async function reportActivationFailure(session, participant, interaction, error) {
        // Withdrawal, disconnection or revocation already removed this participant.
        if (session.participants.get(participant.userId) !== participant) return;
        const { code, message } = activationFailure(error, participant.userId === CREATOR_ID);
        dropParticipant(session, participant, 'ACTIVATION_FAILED', code);
        await followUpPrivate(interaction, message);
    }

    async function consentWake(session, participant, interaction) {
        if (!wakeAllowed(session)) throw issue('VOICE_WAKE_UNAVAILABLE', 'La activación experimental no está disponible en esta sala.');
        if (wakeSlots >= LIMITS.wake) throw issue('VOICE_WAKE_LIMIT', 'El detector local está ocupado. Usa Activar Timmy.');
        wakeSlots++;
        participant.wakeLease = true;
        participant.phase = 'wake';
        participant.wakeWorker = startWake(wakeConfig, () => {
            void activate(session, participant, 'wake')
                .then(ready => { if (ready) return followUpPrivate(interaction, ACTIVATION_READY); })
                .catch(error => reportActivationFailure(session, participant, interaction, error));
        }, event => {
            if (/^WAKE_WORKER_[A-Z_]+$/.test(event?.code ?? '')) dropParticipant(session, participant, 'WAKE_FAILED');
        });
        if (!participant.wakeWorker) throw issue('VOICE_WAKE_UNAVAILABLE', 'El detector local no está disponible. Usa Activar Timmy.');
        participant.wakeTimer = setTimeout(() => dropParticipant(session, participant, 'VOICE_WAKE_IDLE'), armTimeoutMs);
        participant.wakeTimer.unref?.();
        await refreshNotice(session);
        if (checkParticipant(session, participant)) subscribeParticipant(session, participant);
    }

    async function onConsentClick(session, action, interaction) {
        const userId = interaction.user?.id;
        let participant = session.participants.get(userId);
        if (action === 'withdraw') {
            session.consentRequests.delete(userId);
            if (participant) dropParticipant(session, participant, 'CONSENT_WITHDRAWN');
            await replyPrivate(interaction, 'Tu pista ya no se procesa.');
            return;
        }
        if (!canCapture(session) || !eligible(session.guild, userId, session.channelId)) {
            log({ phase: 'CONSENT', code: 'VOICE_ACCESS_DENIED' });
            await replyPrivate(interaction, policy ? 'No tienes acceso a Timmy Voice AI en este canal.' : 'Disponible solo para el creador en la sala de pruebas activa.');
            return;
        }
        if (session.consentRequests.has(userId) || session.consentRequests.size >= LIMITS.participants) {
            return replyPrivate(interaction, 'Hay una verificación de acceso en curso. Inténtalo de nuevo en unos segundos.');
        }
        const request = {};
        session.consentRequests.set(userId, request);
        try {
            await interaction.deferUpdate();
            const allowed = await freshlyEligible(session.guild, userId, session.channelId);
            if (session.consentRequests.get(userId) !== request) return;
            if (!allowed || !canCapture(session)) return followUpPrivate(interaction, 'Ya no tienes acceso a Timmy Voice AI en este canal.');
        } catch { return; }
        finally {
            if (session.consentRequests.get(userId) === request) session.consentRequests.delete(userId);
        }
        participant = session.participants.get(userId);
        if (participant && (participant.phase !== 'wake' || action === 'wake')) {
            if (participant.phase === 'listening') return followUpPrivate(interaction, ACTIVATION_READY);
            return;
        }
        if (!participant) {
            if (session.participants.size >= LIMITS.participants) return followUpPrivate(interaction, 'La sala alcanzó el límite de participantes simultáneos.');
            participant = { userId, controller: new AbortController(), generation: 0 };
            session.participants.set(userId, participant);
        }
        try {
            if (action === 'wake') await consentWake(session, participant, interaction);
            else if (await activate(session, participant, 'button')) await followUpPrivate(interaction, ACTIVATION_READY);
        } catch (error) {
            await reportActivationFailure(session, participant, interaction, error);
        }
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
        if (!canCapture(session)) throw issue('ROOM_CHANGED', 'La sala cambió durante la conexión.');

        const player = transport.createAudioPlayer({ behaviors: { maxMissedFrames: 50 } });
        player.on('error', () => markClosed(session, 'PLAYER_ERROR'));
        session.playback = createPlayback(player, item => {
            const participant = session.turn;
            const output = participant?.output;
            if (!output || output.key !== item.itemId || !checkParticipant(session, participant)) return;
            participant.output = undefined;
            participant.dialogue.playbackComplete({ itemId: output.itemId, responseId: item.responseId });
            finishResponse(session, participant);
        });
        session.subscription = connection.subscribe(player);
        if (!session.subscription) throw issue('VOICE_PLAYER_FAILED', 'No pude iniciar el reproductor de voz.');
        session.onSpeechEnd = id => {
            const participant = session.participants.get(id);
            if (!participant || !checkParticipant(session, participant)) return;
            if (participant.phase === 'wake') participant.wakeWorker?.endUtterance();
            // Discord reports a packet gap after ~100 ms, often mid-sentence.
            // Validate the next burst again, without ending the existing turn.
            participant.gate?.reset();
        };
        connection.receiver.speaking.on('end', session.onSpeechEnd);
        const controls = createParticipationControls({ client, guildId: session.guild.id, channelId: session.channelId,
            onClick: (action, interaction) => onConsentClick(session, action, interaction),
            onError: () => log({ phase: 'CONSENT', code: 'VOICE_INTERACTION_FAILED' }) });
        session.controls = controls;
        const wake = wakeAllowed(session);
        const content = CONSENT + (wake ? WAKE_CONSENT : '');
        const notice = await session.room.send({ content, components: controls.components(wake), allowedMentions: { parse: [] } });
        session.notice = notice;
        session.noticeContent = content;
        if (signal.aborted) {
            await updateNotice(session, FINISHED).catch(() => {});
            signal.throwIfAborted();
        }
        if (!canCapture(session)) throw issue('ROOM_CHANGED', 'La sala cambió durante la conexión.');
        session.phase = 'armed';
        controls.bind(notice);
        startArmTimer(session);
    }

    async function join({ guild, userId, channelId: selected, settings = {} }) {
        if (!guild?.id || (!policy && (userId !== CREATOR_ID || guild.id !== guildId))) {
            throw issue('VOICE_NOT_CREATOR', 'Timmy Voice AI está disponible para el creador en el servidor piloto.');
        }
        if (shuttingDown) throw issue('VOICE_SHUTTING_DOWN', 'Timmy está cerrando el servicio de voz.');
        if (!policy && selected !== channelId) throw issue('VOICE_WRONG_CHANNEL', 'Entra a la sala de voz privada del piloto.');
        if (policy && !await freshlyEligible(guild, userId, selected)) throw issue('VOICE_ACCESS_DENIED', 'No tienes acceso a Timmy Voice AI en este canal.');
        if (!ledger || !key?.trim()) throw issue('VOICE_UNAVAILABLE', 'Timmy Voice AI aún no está disponible.');
        if (!policy && settings.wake === true && !wakeConfig?.model) throw issue('VOICE_WAKE_UNAVAILABLE', 'La activación experimental requiere el modelo local.');
        const existing = sessions.get(guild.id);
        if (existing && existing.phase !== 'closing' && existing.channelId === selected) return status(guild.id);
        if (ownership.status(guild.id) || transport.getVoiceConnection(guild.id) || guild.voiceStates.cache.get(client.user.id)?.channelId) {
            throw issue('VOICE_BUSY', 'La conexión de voz está ocupada o terminando de cerrarse.');
        }
        const room = await guild.channels.fetch(selected, { force: true }).catch(() => null);
        if (shuttingDown) throw issue('VOICE_SHUTTING_DOWN', 'Timmy está cerrando el servicio de voz.');
        if (!roomAllowed(room) || !eligible(guild, userId, selected)) throw issue('VOICE_ROOM_UNAVAILABLE', 'El canal debe estar autorizado y Timmy necesita permiso para entrar, hablar y enviar el aviso.');
        if (sessions.size >= LIMITS.guilds) throw issue('VOICE_SESSION_LIMIT', 'Timmy alcanzó el límite de salas simultáneas.');
        const lease = ownership.acquire({ guildId: guild.id, channelId: selected, mode: 'voice-ai', botId: client.user.id });
        if (!lease) throw issue('VOICE_BUSY', 'La conexión de voz está ocupada o terminando de cerrarse.');
        const session = { guild, room, channelId: selected, lease, initiator: userId, participants: new Map(), consentRequests: new Map(),
            controller: new AbortController(), phase: 'connecting', noticeWrite: Promise.resolve(),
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

    async function forceLeave(id) {
        const session = sessions.get(id);
        if (!session) return false;
        await closeSession(session, 'REQUESTED');
        return true;
    }

    async function leave(id, userId) {
        if (!policy && (userId !== CREATOR_ID || id !== guildId)) throw issue('VOICE_NOT_CREATOR', 'Solo el creador puede cerrar esta sesión de voz.');
        const session = sessions.get(id);
        if (!session) return false;
        if (userId === CREATOR_ID) return forceLeave(id);
        const pending = session.consentRequests.delete(userId);
        const participant = session.participants.get(userId);
        if (!pending && !participant && (session.initiator !== userId || !eligible(session.guild, userId, session.channelId))) return false;
        if (participant) dropParticipant(session, participant, 'CONSENT_WITHDRAWN');
        if (session.participants.size === 0 && session.initiator === userId) return forceLeave(id);
        return true;
    }

    function roomCloseReason(room) {
        if (!policy) return 'ROOM_CHANGED';
        if (policy.isEmergency()) return 'VOICE_GLOBAL_PAUSE';
        if (room?.type !== ChannelType.GuildVoice || room.guild.available === false ||
            room.guild.channels.cache.get(room.id)?.type !== ChannelType.GuildVoice) return 'VOICE_ROOM_UNAVAILABLE';
        return policy.channelAllowed(room.guild, room.id) ? 'VOICE_ROOM_PERMISSIONS' : 'VOICE_CHANNEL_REVOKED';
    }

    function revalidate(session, room = session.room) {
        if (session.phase === 'closing') return;
        if (!roomAllowed(room)) return markClosed(session, roomCloseReason(room));
        session.room = room;
        for (const userId of session.consentRequests.keys()) {
            if (!eligible(session.guild, userId, session.channelId)) session.consentRequests.delete(userId);
        }
        for (const participant of session.participants.values()) checkParticipant(session, participant);
        refreshNotice(session);
    }

    function onVoiceStateUpdate(old, next) {
        const session = sessions.get(next.guild.id);
        if (!session || session.phase === 'closing') return;
        const botStateChanged = next.id === client.user.id;
        if (botStateChanged && session.joined && (next.channelId !== session.channelId || next.serverMute || next.serverDeaf)) {
            const reason = next.channelId === null ? 'VOICE_DISCONNECTED'
                : next.channelId !== session.channelId ? 'VOICE_BOT_MOVED'
                : next.serverDeaf ? 'VOICE_BOT_DEAFENED' : 'VOICE_BOT_MUTED';
            markClosed(session, policy ? reason : 'ROOM_CHANGED');
            if (next.channelId === null && old?.channelId === session.channelId) ownership.confirmDiscordExit(session.lease);
            return;
        }
        revalidate(session);
    }

    function onMemberUpdate(old, next) {
        const member = next || old;
        const session = sessions.get(member?.guild?.id);
        if (!session) return;
        if (!next || (policy && !ruleAllowsMember(session.guild, next))) {
            session.consentRequests.delete(member.id);
            const participant = session.participants.get(member.id);
            if (participant) dropParticipant(session, participant, 'VOICE_PERMISSION_REVOKED');
        }
        revalidate(session);
    }

    function onPolicyChanged(id) {
        for (const session of sessions.values()) {
            if (!id || session.guild.id === id) revalidate(session);
        }
    }

    function onNoticeRemoved(message) {
        const session = sessions.get(message.guildId ?? message.guild?.id);
        if (session?.notice?.id === message.id) markClosed(session, 'NOTICE_REMOVED');
    }

    function onChannelChanged(old, next) {
        const session = sessions.get(old.guildId ?? old.guild?.id);
        if (!session || session.channelId !== old.id) return;
        revalidate(session, next ?? null);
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

    return { join, leave, forceLeave, status, list, onVoiceStateUpdate, onMemberUpdate,
        onRoleDelete: role => onPolicyChanged(role.guild.id), onPolicyChanged, onNoticeRemoved, onChannelChanged, onGuildDelete, shutdown };
}

module.exports = { createVoiceSessions };
