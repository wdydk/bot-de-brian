'use strict';
const { spawn } = require('node:child_process');
const { Transform, Readable, pipeline } = require('node:stream');
const { randomUUID } = require('node:crypto');
const {
    joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus,
    NoSubscriberBehavior, StreamType, entersState, VoiceConnectionStatus,
    generateDependencyReport
} = require('@discordjs/voice');
const { EmbedBuilder } = require('discord.js');
const { MusicCatalog } = require('./music-catalog');
const { TrackCache } = require('./music-track-cache');
const { RemoteLookupGate } = require('./music-lookup-gate');
const { parseControl, assertCurrentPanel, nextVolume, nextLoop, playerPayload } = require('./music-player');
const {nextEffects,lavaFilters,ffmpegFilters,effectLabel}=require('./music-effects');
const { UserError, Serial, cut } = require('./core');
const { P } = require('./permissions');
const { classify,unavailableReason,message:audioMessage,typed,MusicSafety,AudioLibrary,errorSource,sourced }=require('./music-safety');
const { parseSpotifyLink, parseVoiceInput, selectVoiceInput, MusicSelectionError } = require('./music-selection');
const { Audius } = require('./audius');
const { LavaApi, LavaVoice, approvedUrl, testUrl } = require('./lavalink-voice');
const { loadCatalogTrack, searchCatalog, soundcloudLink, loadSoundcloud, loadLavahostTrack, loadSpotifyCollection } = require('./lavalink-catalog');

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const BASE = ['--ignore-config', '--no-playlist', '--no-colors', '--socket-timeout', '15',
    '--retries', '0', '--extractor-retries', '0', '--js-runtimes', 'node'];
// Only user controls follow a same-room transport switch. A fresh join uses defaults.
function playbackSettings(previous) {
    const settings = { volume: previous?.volume ?? 0.65, loop: previous?.loop ?? 'off' };
    if (previous?.effects) settings.effects = { ...previous.effects };
    return settings;
}
function requestStatus(session,requestId) {
    if (!session || session.destroyed) return 'failed';
    if (session.current?.track?.requestId === requestId) return 'started';
    if (session.queue.some(track => track.requestId === requestId)) return 'queued';
    return 'failed';
}
function musicQuery(input) {
    const text = String(input || '').trim();
    if (!text || text.length > 300) throw new UserError('Escribe un nombre o enlace de hasta 300 caracteres.');
    if (!/^https?:\/\//i.test(text)) {
        if (/^[\w+.-]+:/.test(text)) throw new UserError('Usa un nombre de canción o un enlace HTTPS de YouTube/Spotify.');
        return { source: `ytsearch1:${text}`, spotify: false };
    }
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
        throw new UserError('Solo se aceptan enlaces HTTPS normales.');
    }
    const playlist = url.pathname.match(/^\/(?:intl-[\w-]+\/)?playlist\/([A-Za-z0-9]{22})\/?$/);
    if (url.hostname === 'open.spotify.com' && playlist) return { playlist:playlist[1],spotify:true };
    if (url.hostname === 'open.spotify.com' && /^\/(?:intl-[\w-]+\/)?track\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
        return { source: url.href, spotify: true };
    }
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(url.hostname)) {
        throw new UserError('Usa el nombre de la canción o el enlace completo de una canción o playlist de YouTube o Spotify.');
    }
    const listId = url.searchParams.get('list');
    if (listId && /^[\w-]{5,100}$/.test(listId) && (url.pathname === '/playlist' || url.pathname === '/watch' || url.hostname === 'youtu.be')) return { playlist:listId,spotify:false };
    const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
        url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live)\/([^/]+)/)?.[1];
    if (!/^[\w-]{11}$/.test(id || '')) throw new UserError('Usa un enlace de video de YouTube o de playlist con una lista válida.');
    return { source: `https://www.youtube.com/watch?v=${id}`, spotify: false };
}
function processResult(executable, args, timeout = 30000) {
    return new Promise((resolve, reject) => {
        const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '', err = '', settled = false;
        const finish = (error, value) => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            if (error) { child.kill('SIGKILL'); reject(error); } else resolve(value);
        };
        const timer = setTimeout(() => finish(new Error('Tiempo de espera agotado')), timeout);
        child.on('error', error => finish(error));
        child.stdout.on('data', data => {
            out += data;
            if (out.length > 4 * 1024 * 1024) finish(new Error('Respuesta demasiado grande'));
        });
        child.stderr.on('data', data => { err = (err + data).slice(-6000); });
        child.on('close', code => finish(code === 0 ? null : new Error(err || `Proceso terminó con código ${code}`), out));
    });
}
function explainAudioError(error) { return audioMessage(classify(error)); }
async function resolveTrack(query, catalog) {
    let source = musicQuery(query);
    let spotify = false;
    if (source.spotify) {
        const response = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(source.source)}`, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new UserError('No pude leer esa canción de Spotify. Usa título y artista.');
        const data = await response.json();
        if (!data.title) throw new UserError('Spotify no devolvió el título. Usa título y artista.');
        source = { source: `ytsearch1:${String(data.title).slice(0, 250)} audio` };
        spotify = true;
    }
    if (catalog?.env.YOUTUBE_API_KEY && source.source.startsWith('ytsearch1:')) source.source = await catalog.video(source.source.slice('ytsearch1:'.length));
    let info;
    try {
        info = JSON.parse(await processResult(YTDLP, [...BASE, '--dump-single-json', '--skip-download', '--', source.source], 40000));
    } catch (error) {
        const code=classify(error), safe=sourced(typed(code),'YTDLP_METADATA');
        if(code==='UNAVAILABLE')safe.musicDetail=unavailableReason(error);
        console.warn('[YT-DLP SEARCH]',code,safe.musicDetail||'');
        throw safe;
    }
    const video = info.entries ? info.entries.find(Boolean) : info;
    if (!video?.id || !/^[\w-]{11}$/.test(video.id)) throw new UserError('No encontré un video reproducible.');
    if (video.is_live || video.live_status === 'is_live' || !Number.isFinite(video.duration) || video.duration > 1800) {
        throw new UserError('Usa una canción de hasta 30 minutos; esta versión no admite directos.');
    }
    return { title: cut(video.title, 200), url: `https://www.youtube.com/watch?v=${video.id}`,
        duration: video.duration, thumbnail: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, spotify };
}
function toneBuffer(seconds = 3) {
    const samples = seconds * 48000;
    const buffer = Buffer.alloc(samples * 4);
    for (let i = 0; i < samples; i++) {
        const fade = Math.min(1, i / 2400, (samples - i) / 2400);
        const value = Math.round(Math.sin(2 * Math.PI * 440 * i / 48000) * 2200 * fade);
        buffer.writeInt16LE(value, i * 4); buffer.writeInt16LE(value, i * 4 + 2);
    }
    return buffer;
}
class Music {
    constructor(client, store, { voiceOwnership, voiceGuildId } = {}) {
        this.client = client; this.store = store;
        this.voiceOwnership = voiceOwnership; this.voiceGuildId = voiceGuildId;
        this.sessions = new Map(); this.serial = new Serial(); this.lastPlayback = new Map();
        this.searches = new Set(); this.catalog = new MusicCatalog(store);
        this.safety=new MusicSafety();this.library=new AudioLibrary(store.directory);
        this.trackCache = new TrackCache();
        this.lookupGate = new RemoteLookupGate();
        // Remote-first by default; explicit rollback switch preserves historical operator audio.
        this.legacyLocal = process.env.MUSIC_LEGACY_LIBRARY === 'true';
        this.lavahostCatalog = process.env.MUSIC_CATALOG === 'lavahost';
        this.multiCatalog = process.env.MUSIC_CATALOG === 'multi';
        this.catalogSources = [...new Set(String(process.env.LAVALINK_SEARCH_SOURCES || '').split(',').map(s=>s.trim().toLowerCase()))].filter(s=>['spotify','soundcloud'].includes(s));
        this.lavaCatalog = process.env.MUSIC_CATALOG === 'lavasrc';
        this.online = new Audius();
        this.onlineLookups = new RemoteLookupGate({ gap: 250, limit: 6 });
    }
    lookupTrack(query) {
        const source = musicQuery(query);
        if (source.playlist) throw new UserError('Selecciona una canción individual.');
        const key = source.spotify ? 'spotify:' + new URL(source.source).pathname : source.source;
        return this.trackCache.get(key, () => this.remoteLookup(() => resolveTrack(query, this.catalog)), () => this.safety.check());
    }
    remoteLookup(task) {
        return this.lookupGate.run(async () => {
            try{return await task();}
            catch(error){this.safety.observeRestriction(error);throw error;}
        }, () => this.safety.check());
    }
    async access(ctx) {
        if (!ctx.guild) throw new UserError('La música se usa dentro de un servidor.');
        const member = await ctx.guild.members.fetch({user:ctx.user.id,force:true});
        const voice = member.voice.channel;
        const pinned=this.store.guild(ctx.guild.id).officialRuntime?.voice;
        if(pinned&&pinned.owner!==ctx.user.id)throw new UserError('La radio oficial está reservada al propietario mientras esté activa.');
        if (!voice || voice.type !== 2) throw new UserError('Entra en un canal de voz normal (no escenario).');
        const me = await ctx.guild.members.fetchMe();
        const permissions = voice.permissionsFor(me);
        if (!permissions?.has([P.ViewChannel, P.Connect, P.Speak])) throw new UserError('Necesito Ver canal, Conectar y Hablar en ese canal.');
        if (me.voice.serverMute) throw new UserError('El servidor tiene al bot silenciado. Quita el silencio del bot.');
        const active = this.sessions.get(ctx.guild.id);
        if (active && active.voiceId !== voice.id) throw new UserError('Debes estar en el mismo canal de voz que el bot.');
        return voice;
    }
    async control(ctx) {
        await this.access(ctx);
        const role = this.store.guild(ctx.guild.id).djRole;
        const member=await ctx.guild.members.fetch({user:ctx.user.id,force:true});
        if (role && !member.roles.cache.has(role) && !member.permissions.has(P.ManageGuild)) {
            throw new UserError('Los controles están reservados al rol DJ configurado.');
        }
        const session = this.sessions.get(ctx.guild.id);
        if (!session) throw new UserError('No hay una sesión de música. Usa >play o >join.');
        return session;
    }
    _sharedVoice(guildId) {
        // In the multi-guild runtime, an authorization change must see even pre-existing music leases.
        return this.voiceGuildId === undefined || guildId === this.voiceGuildId ? this.voiceOwnership : undefined;
    }
    _voiceLease(guild, voiceId, mode) {
        const ownership = this._sharedVoice(guild.id);
        if (!ownership) return;
        if (this.voiceShutdown) throw new UserError('El servicio de voz se está cerrando.');
        if (this.client.guilds?.cache && this.client.guilds.cache.get(guild.id) !== guild) {
            throw new UserError('El servidor de voz ya no está disponible.');
        }
        const lease = ownership.acquire({ guildId: guild.id, channelId: voiceId, mode,
            botId: this.client.user.id });
        if (!lease) throw new UserError('La conexión de voz está ocupada o terminando una sesión. Intenta de nuevo.');
        return lease;
    }
    _voiceAdapter(guild, session) {
        if (!session.voiceLease) return guild.voiceAdapterCreator;
        return methods => {
            const current = () => this.voiceOwnership.isActive(session.voiceLease);
            const owned = () => this.voiceOwnership.owns(session.voiceLease);
            let attached = true;
            const adapter = guild.voiceAdapterCreator({
                onVoiceStateUpdate: data => {
                    if (!attached || !current()) return;
                    if (data.user_id === session.voiceLease.botId) {
                        if (data.channel_id) {
                            session.voiceInChannel = true;
                            session.voiceExited = false;
                        } else if (data.channel_id === null && session.voiceInChannel) {
                            session.voiceInChannel = false;
                            session.voiceExited = true;
                        }
                    }
                    methods.onVoiceStateUpdate(data);
                },
                onVoiceServerUpdate: data => { if (attached && current()) methods.onVoiceServerUpdate(data); },
                destroy: () => { if (attached && current()) methods.destroy(); }
            });
            const scoped = {
                sendPayload(payload) {
                    const isLeave = payload.d?.channel_id === null;
                    if (!attached || !owned() || (!current() && !(isLeave && session.voiceClosing))) return false;
                    if (isLeave && (!session.voiceJoinSent || session.voiceExited)) return false;
                    const sent = adapter.sendPayload(payload);
                    if (sent && !isLeave) {
                        session.voiceJoinSent = true;
                        session.voiceInChannel = false;
                        session.voiceExited = false;
                    }
                    return sent;
                },
                destroy() {
                    if (!attached) return;
                    attached = false;
                    if (owned()) adapter.destroy();
                }
            };
            session.voiceAdapter = scoped;
            return scoped;
        };
    }
    _beginVoiceClose(session) {
        if (session.voiceLease && this.voiceOwnership.beginClose(session.voiceLease)) session.voiceClosing = true;
    }
    _finishVoiceClose(session, transportClosed) {
        const lease = session.voiceLease;
        if (!lease) return;
        const ownership = this.voiceOwnership;
        if (!session.voiceJoinSent || session.voiceExited) ownership.confirmDiscordExit(lease);
        else void ownership.waitForRelease(lease, 2500).then(async released => {
            if (released) return;
            // A join can fail before the Gateway acknowledges it. Verify the server state instead of using the cache.
            try {
                const state = await session.guild.voiceStates.fetch('@me', { force: true, cache: false });
                if (state.channelId === null) ownership.confirmDiscordExit(lease);
            } catch (error) {
                if (error?.status === 404 && Number(error?.code) === 10065) ownership.confirmDiscordExit(lease);
            }
        });
        if (transportClosed === true) ownership.confirmBackendClosed(lease);
        else void Promise.resolve(transportClosed).then(closed => {
            if (closed === true) ownership.confirmBackendClosed(lease);
        });
        session.voiceRelease = ownership.waitForRelease(lease);
        return session.voiceRelease;
    }
    async _switchVoice(session) {
        const released = this._destroy(session);
        if (released && !await released) throw new UserError('Aún no se confirmó la salida de la sesión anterior.');
    }
    // Reuse the scoped Discord adapter and teardown without exposing a speech
    // player to music controls, Lavalink, or the music idle timer.
    openReader(guild, voiceId, onDisconnect) {
        const session = { guild, guildId: guild.id, voiceId, voiceLease: this._voiceLease(guild, voiceId, 'reader') };
        const close = () => this._destroy(session);
        try {
            const connection = session.connection = joinVoiceChannel({
                guildId: guild.id, channelId: voiceId, adapterCreator: this._voiceAdapter(guild, session),
                selfDeaf: true, selfMute: false, daveEncryption: true
            });
            const lost = () => { if (!session.destroyed) onDisconnect(); };
            connection.on('error', lost);
            connection.on(VoiceConnectionStatus.Disconnected, lost);
            connection.on(VoiceConnectionStatus.Destroyed, lost);
            const player = session.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
            player.on('error', lost);
            const ready = entersState(connection, VoiceConnectionStatus.Ready, 20000).then(() => {
                if (session.destroyed || !connection.subscribe(player)) throw new UserError('No pude conectar el reproductor a la llamada.');
            });
            return { player, connection, close, ready };
        } catch (error) {
            close();
            throw error;
        }
    }
    async _connect(ctx,officialVoice=null) {
        const voice = officialVoice||await this.access(ctx);
        const existing = this.sessions.get(ctx.guild.id);
        if (existing) {
            if (existing.voiceId !== voice.id) throw new UserError('Ya hay una sesión en otro canal.');
            if (existing.backend !== 'lavalink') { existing.text = ctx.channel; return existing; }
            if (existing.current || existing.queue.length) throw new UserError('Primero usa >stop para cambiar de Lavalink a Audius.');
            await this._switchVoice(existing);
        }
        const session = { guild: ctx.guild, guildId: ctx.guild.id, voiceId: voice.id, text: ctx.channel,
            voiceLease: this._voiceLease(ctx.guild, voice.id, officialVoice ? 'radio' : 'music'),
            queue: [], current: null, ...playbackSettings(existing), destroyed: false, idleTimer: null };
        let connection, player;
        try {
            connection = session.connection = joinVoiceChannel({ channelId: voice.id, guildId: ctx.guild.id,
                adapterCreator: this._voiceAdapter(ctx.guild, session), selfDeaf: true, selfMute: false });
            player = session.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
        } catch (error) {
            this._destroy(session);
            throw error;
        }
        this.sessions.set(ctx.guild.id, session);
        connection.subscribe(player);
        player.on('stateChange', (old, state) => {
            if (state.status === AudioPlayerStatus.Playing && old.status !== AudioPlayerStatus.Playing && session.current?.token === state.resource?.metadata?.token) {
                session.current.lastByte = Date.now();
            }
            if (state.status === AudioPlayerStatus.Idle && old.status !== AudioPlayerStatus.Idle) {
                this._scheduleFinish(session, old.resource?.metadata?.token, 'end');
            }
        });
        player.on('error', error => {
            this._scheduleFinish(session, error.resource?.metadata?.token, 'error', error);
        });
        connection.on('error', error => {
            console.error('[VOICE]', error.message);
            this.serial.run(session.guildId, () => this._destroy(session)).catch(console.error);
        });
        connection.on(VoiceConnectionStatus.Disconnected, async () => {
            try {
                await Promise.race([
                    entersState(connection, VoiceConnectionStatus.Signalling, 5000),
                    entersState(connection, VoiceConnectionStatus.Connecting, 5000)
                ]);
                await entersState(connection, VoiceConnectionStatus.Ready, 20000);
            } catch {
                this.serial.run(session.guildId, () => this._destroy(session)).catch(console.error);
            }
        });
        try { await entersState(connection, VoiceConnectionStatus.Ready, 20000); }
        catch { this._destroy(session); throw new UserError('No pude conectar la voz. Revisa permisos y la conexión UDP del hosting.'); }
        this._idleTimer(session);
        return session;
    }
    lavaApi() { return new LavaApi(); }
    async _connectLava(ctx) {
        const voice=await this.access(ctx), id=ctx.guild.id;
        if(this.store.guild(id).officialRuntime?.voice)throw new UserError('La radio oficial utiliza su propio motor. Detén la radio antes de probar Lavalink.');
        const existing=this.sessions.get(id);
        if(existing){
            if (existing.voiceId !== voice.id) throw new UserError('Ya hay una sesión en otro canal.');
            if (existing.backend === 'lavalink') { existing.text = ctx.channel; return existing; }
            if (existing.current || existing.queue.length || existing.officialPinned) throw new UserError('Primero usa >stop para cambiar de motor de voz.');
            await this._switchVoice(existing);
        }
        const s={backend:'lavalink',guild:ctx.guild,guildId:id,voiceId:voice.id,text:ctx.channel,queue:[],current:null,...playbackSettings(existing),destroyed:false,idleTimer:null,
            voiceLease:this._voiceLease(ctx.guild,voice.id,'lavalink'),
            player:{state:{status:'idle'},stop(){this.state.status='idle';}}};
        try{
            const connection=new LavaVoice({api:this.lavaApi(),guild:ctx.guild,voiceId:voice.id,userId:this.client.user.id,
                voiceAdapterCreator:this._voiceAdapter(ctx.guild,s),
                onClosing:()=>this._beginVoiceClose(s),
                onEvent:(token,reason,error)=>this._scheduleFinish(s,token,reason,error),
                onLost:()=>{this.serial.run(id,()=>{if(this.sessions.get(id)===s){this._destroy(s);return s.text.send({content:'❌ Se desconectó Lavalink. Puedes volver a usar Audius o intentar de nuevo.',allowedMentions:{parse:[]}}).catch(()=>{});}}).catch(()=>{});}});
            s.connection=connection;this.sessions.set(id,s);
            await connection.connect(s.volume);this._idleTimer(s);return s;
        }
        catch(error){this._destroy(s);throw error;}
    }
    async _startLava(s){
        if(s.current||s.destroyed)return;
        if(s.remoteQueueHeld)return this._idleTimer(s);
        clearTimeout(s.idleTimer);
        while(s.queue.length&&!s.destroyed){
            const track=s.queue.shift();
            if(!track.lavaEncoded)continue;
            const current={track,token:randomUUID(),children:[],stopped:false,bytes:0,lastByte:Date.now()};
            s.current=current;
            this.recordPlayback(s,track,'starting');
            try{
                await s.connection.play(track,current.token,s.volume,s.effects?lavaFilters(s.effects):undefined);
                if(current.failure)throw current.failure;
                s.player.state.status='playing';
                if(!track.test)this.safety.success(s.guildId);
                this.recordPlayback(s,track,'started');
                if(track.lavaTest){current.watchdog=setTimeout(()=>this._scheduleFinish(s,current.token,'end'),15000);current.watchdog.unref();}
                if(track.lavaTest)await s.text.send({content:'🔊 Lavalink inició el tono de prueba de 5 segundos. Confirma si lo escuchaste.',allowedMentions:{parse:[]}}).catch(()=>{});
                else try{current.panel=await s.text.send(playerPayload(s,current));}catch{}
                return;
            }catch(error){
                this._cleanup(current);s.current=null;s.player.stop();
                try{await s.connection.stop();}catch{this._destroy(s);}
                await this.reportFailure(s,error,track);
                if(s.destroyed)return;
                if(s.remoteQueueHeld||!s.queue.length)break;
                // Release the guild lock between attempts so a queued stop can run first.
                setImmediate(() => this.serial.run(s.guildId, () => {
                    if (this.sessions.get(s.guildId) === s && !s.destroyed && !s.remoteQueueHeld) return this._startLava(s);
                }).catch(e => console.warn('[MUSIC]', e.name)));
                return;
            }
        }
        if(!s.destroyed)this._idleTimer(s);
    }
    isPinned(s){return Boolean(s?.officialPinned&&this.store.guild(s.guildId).officialRuntime?.voice?.channel===s.voiceId);}
    async ensureOfficialVoice(guild,cfg){
        return this.serial.run(guild.id,async()=>{
            const live=this.store.guild(guild.id).officialRuntime?.voice;if(!live||live.channel!==cfg.channel||live.owner!==cfg.owner)return;
            const existing=this.sessions.get(guild.id);if(existing&&existing.voiceId!==cfg.channel)return;
            const owned=()=>this._sharedVoice(guild.id)?.status(guild.id);
            if(owned()&&!existing)return;
            const voice=await guild.channels.fetch(cfg.channel),text=await guild.channels.fetch(cfg.text),me=await guild.members.fetchMe({force:true});
            if(voice?.type!==2||!voice.permissionsFor(me)?.has([P.ViewChannel,P.Connect,P.Speak])||me.voice.serverMute||!text?.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks]))throw new UserError('Radio sin permisos.');
            if(me.voice.channelId&&me.voice.channelId!==voice.id)return;
            const latest=this.store.guild(guild.id).officialRuntime?.voice;if(!latest||latest.channel!==cfg.channel||latest.owner!==cfg.owner||latest.text!==cfg.text||latest.playlist!==cfg.playlist)return;
            if(owned()&&!this.sessions.has(guild.id))return;
            const s=await this._connect({guild,channel:text},voice);s.officialPinned=true;clearTimeout(s.idleTimer);
            if(!cfg.playlist||s.autoPaused||s.current||s.queue.length||Date.now()<(s.autoRetryAt||0))return;
            const p=this.library.managed.info().playlists.find(p=>p.id===cfg.playlist);
            if(!p?.tracks.length)return;
            const requestId=randomUUID();s.loop='off';s.queue=p.tracks.map(id=>({...this.library.track(id),requester:cfg.owner,requestId,officialAuto:true,officialPlaylist:cfg.playlist}));
            await this._start(s);
        });
    }
    _idleTimer(s) {
        clearTimeout(s.idleTimer);
        if(this.isPinned(s))return;
        s.idleTimer = setTimeout(() => {
            this.serial.run(s.guildId, () => { if (!s.current&&!this.isPinned(s)) this._destroy(s); }).catch(console.error);
        }, s.remoteQueueHeld ? 30*60000 : 120000);
        s.idleTimer.unref();
    }
    async refreshPanel(s) {
        const current = s.current;
        if (!current?.panel?.edit) return;
        try { await current.panel.edit(playerPayload(s,current)); }
        catch { /* Deleted panels and lost text permissions must not stop audio. */ }
    }
    async retirePanel(s,current,reason='end') {
        if (!current?.panel?.edit) return;
        const panel = current.panel; current.panel = null;
        try { await panel.edit(playerPayload(s,current,reason)); } catch {}
    }
    _cleanup(current) {
        if (!current || current.stopped) return;
        current.stopped = true;
        clearInterval(current.watchdog);
        current.controller?.abort();
        current.input?.destroy();
        for (const child of current.children || []) {
            child.stdout?.unpipe();
            child.kill('SIGKILL');
        }
        current.meter?.destroy();
    }
    _destroy(s) {
        if (!s || s.destroyed) return s?.voiceRelease;
        s.destroyed = true; s.remoteQueueHeld=false; clearTimeout(s.idleTimer);
        this._beginVoiceClose(s);
        void this.retirePanel(s,s.current,'stop');
        this._cleanup(s.current); s.current = null; s.queue = [];
        s.player?.stop(true);
        let transportClosed = true;
        if (s.backend === 'lavalink' && s.connection) transportClosed = s.connection.destroy();
        else if (s.connection && s.connection.state.status !== VoiceConnectionStatus.Destroyed) s.connection.destroy();
        else s.voiceAdapter?.destroy();
        if (this.sessions.get(s.guildId) === s) this.sessions.delete(s.guildId);
        return this._finishVoiceClose(s, transportClosed);
    }
    guildDeleted(guildId) {
        const session = this.sessions.get(guildId);
        if (session?.voiceLease) {
            session.voiceExited = true;
            this._destroy(session);
        }
    }
    _scheduleFinish(s, token, reason, error) {
        const current = s.current;
        if (!token || s.destroyed || current?.token !== token || current.stopped) return;
        // An extractor/decoder failure must take precedence over a simultaneous Idle event.
        if (reason === 'error' && !current.failure) current.failure = error || new Error('Fallo de audio');
        if (current.finishScheduled) return;
        current.finishScheduled = true;
        this.serial.run(s.guildId, () => this._finish(s, token, reason, error)).catch(e => console.warn('[MUSIC FINISH]', e.name));
    }
    async reportFailure(s,error,track){
        this.recordPlayback(s,track,'failed');
        if(error?.code==='MUSIC_LOOKUP_BUSY'){
            console.warn('[MUSIC LOOKUP] BUSY');
            await s.text.send({content:'❌ '+error.message,allowedMentions:{parse:[]}}).catch(()=>{});
            return;
        }
        if(track?.officialAuto){s.queue=s.queue.filter(t=>!t.officialAuto);s.autoRetryAt=Date.now()+10*60000;s.loop='off';}
        if(track?.lavaEncoded){
            const d=this.safety.record(s.guildId,sourced(typed('UNAVAILABLE'),'LAVALINK'),false);
            if(d.stop && !s.destroyed && s.queue.length)s.remoteQueueHeld=true;
            const detail = track.lavaCatalog ? 'Lavalink encontró la ficha, pero su fuente de audio no confirmó la reproducción de «'+track.title+'».' : 'Lavalink no pudo iniciar esa fuente.';
            if(s.remoteQueueHeld)await s.text.send({content:'❌ Varios intentos fallaron en Lavalink. Conservé las pistas pendientes. Usa /musica resume para reintentar o /musica stop para salir.',allowedMentions:{parse:[]}}).catch(()=>{});
            else if(d.notice)await s.text.send({content:'❌ '+detail+' Revisa >musicdiag y los logs de Lavalink.',allowedMentions:{parse:[]}}).catch(()=>{});
            return;
        }
        if (track?.audiusId) {
            const failure = sourced(typed('UNAVAILABLE'), 'AUDIUS');
            const diagnostic = this.safety.record(s.guildId, failure, false);
            if (diagnostic.notice) await s.text.send({content:'❌ Audius no pudo reproducir «' + track.title + '». Puedes pedir otra pista.',allowedMentions:{parse:[]}}).catch(()=>{});
            return;
        }
        const remote=!track?.local&&!track?.test;
        const d=this.safety.record(s.guildId,error,remote);
        if(d.stop){
            if(remote&&this.safety.blocked()) {
                if(s.queue.some(t=>!t.local&&!t.test)) s.remoteQueueHeld=true;
            } else { s.queue=[]; s.remoteQueueHeld=false; }
            s.loop='off';
        }
        // Only a bounded diagnostic is emitted; never include stderr, URL, cookies or tokens.
        console.warn('[MUSIC FAILURE]',d.code,errorSource(error)||'UNKNOWN_SOURCE');
        if(d.notice)await s.text.send({content:'❌ '+audioMessage(d.code)+(d.stop?(s.remoteQueueHeld?' Pistas remotas pendientes conservadas; usa >resume cuando termine la restricción.':' Cola afectada detenida para evitar más solicitudes.'):' Los errores repetidos se agrupan.'),allowedMentions:{parse:[]}}).catch(()=>{});
    }
    async _finish(s, token, reason, error) {
        if (s.destroyed || s.current?.token !== token) return;
        const old = s.current;
        if (old.failure) { reason = 'error'; error = old.failure; }
        s.current = null; this._cleanup(old); s.player.stop(true);
        if(s.backend==='lavalink'){try{await s.connection.stop();}catch{this._destroy(s);reason='error';error=new Error('Lavalink desconectado');}}
        await this.retirePanel(s,old,reason);
        if (reason === 'error') {
            await this.reportFailure(s,error,old.track);
        }
        if(s.destroyed)return;
        if(old.track.lavaTest){this._destroy(s);return;}
        if (reason === 'end' && !old.track.test) {
            if(old.track.officialAuto){if(this.isPinned(s)&&!s.autoPaused&&this.store.guild(s.guildId).officialRuntime?.voice?.playlist===old.track.officialPlaylist)s.queue.push(old.track);}
            else if (s.loop === 'song') s.queue.unshift(old.track);
            else if (s.loop === 'queue') s.queue.push(old.track);
        } else if (reason === 'skip' && s.loop === 'queue' && !old.track.test) s.queue.push(old.track);
        await this._start(s);
    }
    async _start(s) {
        if(s.backend==='lavalink')return this._startLava(s);
        if (s.current || s.destroyed) return;
        clearTimeout(s.idleTimer);
        s.remoteQueueHeld=false;
        while (s.queue.length && !s.destroyed) {
            const track=s.queue.shift();
            if(!track.test&&!track.local&&!track.audiusId){console.warn('[MUSIC] EXTERNAL_TRACK_DISABLED');continue;}
            const current = { track, token: randomUUID(), children: [], bytes: 0, lastByte: Date.now(), stopped: false };
            s.current = current;
            this.recordPlayback(s,track,'starting');
            try {
                await entersState(s.connection, VoiceConnectionStatus.Ready, 15000);
                if (current.stopped) return;
                let stream;
                let failedReject;
                const failed = new Promise((_, reject) => { failedReject = reject; });
                const fail = error => {
                    if (current.stopped) return;
                    this.safety.observeRestriction(error,!track.local&&!track.test&&!track.audiusId);
                    failedReject(error);
                    this._scheduleFinish(s, current.token, 'error', error);
                };
                // Este catch mantiene atendido el rechazo también después de iniciar.
                failed.catch(() => {});
                if (track.test) stream = Readable.from([toneBuffer()]);
                else {
                    const entry = track.local ? this.library.file(track.localId) : null;
                    if (!entry) {
                        current.controller = new AbortController();
                        current.input = await this.online.open(track, current.controller);
                        if (current.stopped) { current.input.destroy(); return; }
                    }
                    const ffmpeg = spawn(FFMPEG, ['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist',entry ? 'file,pipe' : 'pipe',
                        '-f',entry?.format || 'mp3','-i',entry?.file || 'pipe:0','-t','1800','-vn',...ffmpegFilters(s.effects),'-f','s16le','-ar','48000','-ac','2','pipe:1'],
                        {windowsHide:true,stdio:[entry ? 'ignore' : 'pipe','pipe','pipe']});
                    current.children = [ffmpeg];
                    ffmpeg.stderr.resume();
                    ffmpeg.on('error', fail);
                    ffmpeg.stdout.on('error', fail);
                    ffmpeg.on('close', code => { if (code !== 0 && !current.stopped) fail(new Error('Falló la decodificación de audio')); });
                    if (current.input) pipeline(current.input, ffmpeg.stdin, error => { if (error && error.code !== 'EPIPE') fail(error); });
                    stream = ffmpeg.stdout;
                }
                const meter = new Transform({ transform(chunk, encoding, cb) {
                    current.bytes += chunk.length; current.lastByte = Date.now(); cb(null, chunk);
                } });
                current.meter = meter;
                meter.on('error', fail);
                stream.pipe(meter);
                const resource = createAudioResource(meter, { inputType: StreamType.Raw,
                    inlineVolume: true, metadata: { token: current.token } });
                resource.volume.setVolume(s.volume);
                current.resource = resource;
                s.player.play(resource);
                await Promise.race([entersState(s.player, AudioPlayerStatus.Playing, 35000), failed]);
                if (current.failure) throw current.failure;
                if (!current.bytes) throw new Error('No se recibieron bytes de audio');
                if(!track.test)this.safety.success(s.guildId);
                this.recordPlayback(s,track,'started');
                current.watchdog = setInterval(() => {
                    if (s.player.state.status === AudioPlayerStatus.Playing && Date.now() - current.lastByte > 25000) {
                        fail(new Error('La fuente de audio dejó de enviar datos'));
                    }
                }, 5000);
                current.watchdog.unref();
                const embed = new EmbedBuilder().setColor(0x7c83ff).setTitle(track.test ? '🔊 Prueba de voz: tono de 3 segundos' : '🎶 Reproduciendo')
                    .setDescription(track.test ? 'Si oyes el tono, la conexión de voz funciona.' : track.local ? track.title : `[${track.title.replace(/[\[\]]/g, '')}](${track.url})`)
                    .setFooter({ text: `Volumen ${Math.round(s.volume * 100)}% • >musicdiag para diagnóstico` });
                if(track.local)embed.addFields({name:'Fuente',value:'Biblioteca autorizada del operador.'});
                if (track.thumbnail) embed.setThumbnail(track.thumbnail);
                if (!track.officialAuto) {
                    if (track.test) await s.text.send({ embeds: [embed] }).catch(() => {});
                    else {
                        try { current.panel = await s.text.send(playerPayload(s,current)); }
                        catch { /* Missing text permissions do not interrupt audio. */ }
                    }
                }
                return;
            } catch (error) {
                if (current.stopped) return;
                this._cleanup(current); s.current = null; s.player.stop(true);
                await this.retirePanel(s,current,'error');
                await this.reportFailure(s,current.failure || error,track);
                if (s.queue.length) {
                    // Release the voice queue between failed tracks so stop/skip can run.
                    setImmediate(() => this.serial.run(s.guildId, () => this._start(s)).catch(e => console.warn('[MUSIC]', e.name)));
                    return;
                }
            }
        }
        this._idleTimer(s);
    }
    async join(ctx) {
        return this.serial.run(ctx.guild.id, () => {
            const existing = this.sessions.get(ctx.guild.id);
            const useLava = existing ? existing.backend === 'lavalink' :
                (this.lavaCatalog || this.lavahostCatalog) && !this.store.guild(ctx.guild.id).officialRuntime?.voice;
            return useLava ? this._connectLava(ctx) : this._connect(ctx);
        });
    }
    pageEntries(list, data, user, requestId) {
        const entries = data.tracks.map(t => ({...t, requester:user, requestId}));
        if (data.next) entries.push({ title:'Más canciones de la playlist',page:list,cursor:data.next,requester:user,requestId });
        return entries;
    }
    lookupRecording(input) {
        return this.onlineLookups.run(async () => {
            if(this.lavahostCatalog){
                const track=await loadLavahostTrack(this.lavaApi(),input);
                return track || this.online.lookup(input);
            }
            if (!this.multiCatalog) return this.lavaCatalog ? loadCatalogTrack(this.lavaApi(), input) : this.online.lookup(input);
            if (input.ref) {
                // A Spotify URL identifies one specific recording. Never substitute by title.
                const providers = [() => this.online.lookup(input)];
                if (this.catalogSources.includes('spotify')) providers.unshift(async () => {
                    const api = this.lavaApi();
                    if (!(await api.call('/v4/info'))?.sourceManagers?.includes('spotify')) return null;
                    return loadCatalogTrack(api,input);
                });
                const results = await Promise.allSettled(providers.map(fn=>Promise.resolve().then(fn)));
                const match = results.find(r=>r.status==='fulfilled'&&r.value);
                if (match) return match.value;
                if (results.every(r=>r.status==='rejected')) throw new UserError('Los catálogos no respondieron. Revisa >musicdiag.');
                return null;
            }
            const providers = [() => this.online.search(input.raw)];
            if (this.catalogSources.length) providers.unshift(() => searchCatalog(this.lavaApi(),input.raw,this.catalogSources));
            const results = await Promise.allSettled(providers.map(fn=>Promise.resolve().then(fn)));
            if (results.every(r=>r.status==='rejected')) throw new UserError('Los catálogos no respondieron. Revisa >musicdiag.');
            const candidates = results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
            const distinct = new Map();
            for (const t of candidates) {
                const key=t.isrc || t.url;
                if (!distinct.has(key)) distinct.set(key,t);
            }
            if (distinct.size===1) return distinct.values().next().value;
            if (distinct.size>1) {
                const choices=[...distinct.values()].slice(0,5).map(t=>t.title.slice(0,75)+' · '+t.artist.slice(0,60)+' · '+(t.catalogSource||'Audius')+'\n<'+t.url+'>');
                throw new MusicSelectionError('Hay varias grabaciones. Elige la versión y pega su enlace con >play.\n'+choices.join('\n'));
            }
            return null;
        });
    }
    async spotifyCollection(ref) {
        const unavailable = 'No encontré pistas para voz. Prueba con una playlist pública o abre el enlace en Spotify.';
        try {
            if (this.lavahostCatalog || this.lavaCatalog || (this.multiCatalog && this.catalogSources.includes('spotify'))) {
                const collection = await this.onlineLookups.run(async () => {
                    const api = this.lavaApi();
                    if (this.multiCatalog && !(await api.call('/v4/info'))?.sourceManagers?.includes('spotify')) return null;
                    return loadSpotifyCollection(api, ref, {lavahost:this.lavahostCatalog});
                });
                if (collection) return {...collection, reference:ref};
            }
        } catch (error) {
            const message = error instanceof UserError ? error.message : 'No se pudo consultar el catálogo de voz.';
            throw new MusicSelectionError(message, {reference:ref});
        }
        throw new MusicSelectionError(unavailable, {reference:ref});
    }
    async resolveVoice(query) {
        const sc = this.multiCatalog && this.catalogSources.includes('soundcloud') && soundcloudLink(query);
        if (sc) {
            const track=await this.onlineLookups.run(()=>loadSoundcloud(this.lavaApi(),sc));
            if (!track) throw new MusicSelectionError('SoundCloud no devolvió una pista completa disponible.');
            return {track};
        }
        const approved=approvedUrl(query);
        if(approved)return {track:await this.onlineLookups.run(()=>this.lavaApi().load(approved))};
        const shared = parseSpotifyLink(query);
        if (shared?.type === 'short') {
            const canonical = await this.onlineLookups.run(() => this.online.expandSpotify(shared));
            if (canonical) query = canonical.url;
        }
        if (!this.legacyLocal) {
            const {raw,ref,audius} = parseVoiceInput(query, {allowLocal:false});
            if (ref?.type === 'playlist' || ref?.type === 'album') return {collection:await this.spotifyCollection(ref)};
            if (ref && ref.type !== 'track') throw new MusicSelectionError('Pega el enlace completo de una canción, playlist o álbum de Spotify.', {reference:ref});
            if (audius) return {track:await this.onlineLookups.run(() => this.online.lookup({audius}))};
            let track;
            try {
                track = await this.lookupRecording({ref,raw});
            } catch (cause) {
                if (cause instanceof MusicSelectionError) throw cause;
                throw new MusicSelectionError(cause.message, {reference:ref,search:ref ? null : raw});
            }
            if (!track && this.lavahostCatalog) throw new MusicSelectionError('Lavahost y Audius no devolvieron una grabación compatible. Prueba con título y artista o el enlace Spotify.',{reference:ref,search:ref?null:raw});
            if (!track && this.multiCatalog) throw new MusicSelectionError('No encontré una grabación completa en los catálogos disponibles. Prueba con título y artista.', {reference:ref,search:ref ? null : raw});
            if (!track && this.lavaCatalog) throw new MusicSelectionError(
                'LavaSrc no devolvió una canción completa para esta solicitud. Prueba con el título y el artista o revisa las fuentes en >musicdiag.',
                {reference:ref, search:ref ? null : raw});
            if (!track) throw new MusicSelectionError(ref ?
                'No encontré en Audius una grabación que coincida con ese enlace de Spotify. Si tienes el enlace de Audius de la canción, pégalo con >play.' :
                'No encontré una grabación única en el catálogo remoto de Audius. Escribe el título y el artista o pega el enlace de Audius.',
                {reference:ref,search:ref ? null : raw});
            return {track};
        }
        let selection;
        try { selection = selectVoiceInput(query, this.library); }
        catch (error) {
            if (!(error instanceof MusicSelectionError) || !error.lookup) throw error;
            let track;
            try {
                track = await this.lookupRecording({ ref: error.reference, raw: query.trim() });
            } catch (cause) {
                if (cause instanceof MusicSelectionError) throw cause;
                throw new MusicSelectionError(cause.message, { reference: error.reference, search: error.reference ? null : query.trim() });
            }
            if (!track) throw error;
            return { track };
        }
        if (selection.audius) return { track: await this.onlineLookups.run(() => this.online.lookup(selection)) };
        return selection;
    }
    async play(ctx, query) {
        await this.access(ctx);
        const {id,playlist,track,collection}=await this.resolveVoice(query);
        const user=ctx.user.id,requestId=randomUUID();
        let tracks,title;
        if(collection)tracks=collection.tracks.map(t=>({...t,requester:user,requestId}));
        else if(!playlist)tracks=[{...(track || this.library.track(id)),requester:user,requestId}];
        else {
            const p=this.library.managed.info().playlists.find(p=>p.id===id);
            if(!p?.tracks.length)throw new UserError('Playlist local vacía o no disponible.');
            title=p.title;
            tracks=p.tracks.map(id=>({...this.library.track(id),requester:user,requestId}));
        }
        return this.serial.run(ctx.guild.id,async()=>{
            // Validate every local file before connecting or mutating the queue.
            for(const t of tracks)if(t.local)this.library.file(t.localId);
            const s=tracks[0]?.lavaEncoded?await this._connectLava(ctx):await this._connect(ctx);
            if(new Set(s.queue.map(t=>t.requestId)).size>=50)throw new UserError('La cola admite hasta 50 solicitudes pendientes.');
            if(new Set(s.queue.filter(t=>t.requester===user).map(t=>t.requestId)).size>=10)throw new UserError('Ya tienes 10 solicitudes pendientes.');
            // Other requests can arrive during the lookup. Count free slots under the guild lock.
            const free=250-s.queue.length;
            if(free<=0 || (!collection && tracks.length>free))throw new UserError('La cola está llena.');
            if(collection && tracks.length>free)tracks.length=free;
            const previous=s.current;
            s.queue.push(...tracks);await this._start(s);
            if(previous&&s.current===previous)await this.refreshPanel(s);
            const status=requestStatus(s,requestId);
            if(collection) {
                const count=s.queue.filter(t=>t.requestId===requestId).length + Number(status==='started');
                return {title:collection.title,playlist:true,reference:collection.reference,count,
                    skipped:collection.skipped+tracks.length-count,truncated:collection.truncated+collection.tracks.length-tracks.length,
                    requestStatus:status};
            }
            return {...(playlist?{title,playlist:true}:tracks[0]),requestStatus:status};
        });
    }
    async test(ctx,mode) {
        await this.access(ctx);
        if(mode==='lavalink'){
            const track=await this.lavaApi().load(testUrl(),{test:true});
            return this.serial.run(ctx.guild.id,async()=>{
                if(this.sessions.has(ctx.guild.id))throw new UserError('Usa >stop antes de probar Lavalink.');
                const s=await this._connectLava(ctx);
                const tone={...track,test:true,requester:ctx.user.id};
                s.queue.push(tone);await this._start(s);
                if(s.current?.track!==tone){this._destroy(s);throw new UserError('Lavalink no inició el tono de prueba. Revisa sus logs.');}
            });
        }
        if(mode&&mode!=='audius')throw new UserError('Usa >audiotest o >audiotest lavalink.');
        return this.serial.run(ctx.guild.id, async () => {
            const s = await this._connect(ctx);
            if (s.current || s.queue.length) throw new UserError('Primero detén la música con >stop.');
            const tone = { title: 'Tono de prueba', test: true, requester: ctx.user.id };
            s.queue.push(tone);
            await this._start(s);
            if (s.current?.track !== tone) throw new UserError('El tono de prueba no llegó a reproducirse. Consulta >musicdiag para ver el estado de la conexión.');
        });
    }
    async panelAction(ctx, customId, message) {
        const {token,action} = parseControl(customId);
        if (!ctx.guild || ctx.channel?.isThread?.()) throw new UserError('Usa los controles en el canal de texto del reproductor.');
        return this.action(ctx,action,undefined,{token,messageId:message?.id,channelId:ctx.channel.id});
    }
    async action(ctx, action, value, panel) {
        return this.serial.run(ctx.guild.id, async () => {
            const s = await this.control(ctx);
            if (panel) {
                assertCurrentPanel(s,panel);
                if (action === 'queue') {
                    const upcoming = s.queue.filter(t=>!t.page).slice(0,10);
                    return (s.remoteQueueHeld?'**Cola remota retenida.** Usa `>resume` cuando termine la restricción y no haya una pista activa.\n':'')+(upcoming.length ? '**Próximas canciones**\n'+upcoming.map((t,i)=>(i+1)+'. '+String(t.title||'Pista').slice(0,150)).join('\n') : 'No hay canciones pendientes en la cola.');
                }
                if (action === 'down' || action === 'up') { value=nextVolume(s.volume,action==='up'?10:-10); action='volume'; }
                if (action === 'loop') value=nextLoop(s.loop);
            }
            if (action === 'stop') { if(this.isPinned(s)){s.autoPaused=true;s.queue=[];s.remoteQueueHeld=false;s.loop='off';await this.retirePanel(s,s.current,'stop');this._cleanup(s.current);s.current=null;s.player.stop(true);return 'Reproducción detenida.';}this._destroy(s);return 'Reproducción detenida.'; }
            if (action === 'volume') { if(!Number.isInteger(value)||value<0||value>100)throw new UserError('Volumen de 0 a 100.'); const next=value/100; if(s.current&&s.backend==='lavalink'){await s.connection.patch({volume:value});} else if(s.current){if(!s.current.resource?.volume)throw new UserError('La pista aún no tiene un control de volumen activo.');s.current.resource.volume.setVolume(next);} s.volume=next; await this.refreshPanel(s); return 'Volumen: '+Math.round(s.volume*100)+'%.'; }
            if (action === 'bass'||action==='slowed') {
                const next=nextEffects(s.effects,action,value);
                if(s.backend==='lavalink')await s.connection.patch({filters:lavaFilters(next)});
                s.effects=next;
                await this.refreshPanel(s);
                return effectLabel(next)+(s.backend!=='lavalink'&&s.current?' · Se aplicará desde la siguiente pista (motor local).':'.');
            }
            if (action === 'loop') { s.loop = value; await this.refreshPanel(s); return 'Repetición: '+({off:'desactivada',song:'canción',queue:'cola'})[value]+'.'; }
            if (action === 'shuffle') {
                for (let i = s.queue.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1)); [s.queue[i], s.queue[j]] = [s.queue[j], s.queue[i]];
                }
                await this.refreshPanel(s);
                return 'Cola mezclada.';
            }
            if (action === 'resume' && !s.current && s.remoteQueueHeld) {
                if(s.backend!=='lavalink')this.safety.check();
                s.remoteQueueHeld=false;
                await this._start(s);
                if(s.current) return 'Cola reanudada.';
                if(s.remoteQueueHeld) return s.backend==='lavalink'?'Lavalink sigue sin reproducir. Conservé la cola pendiente.':'La cola sigue retenida por una restricción.';
                return s.queue.length ? 'Se continuará con las pistas pendientes.' : 'No se pudo iniciar ninguna pista pendiente.';
            }
            if (!s.current) throw new UserError('No hay una pista activa.');
            if (action === 'skip') { await this._finish(s, s.current.token, 'skip'); return 'Canción saltada.'; }
            if(action==='pause'&&s.backend==='lavalink'){await s.connection.patch({paused:true});s.player.state.status='paused';await this.refreshPanel(s);return 'Música pausada.';}
            if(action==='resume'&&s.backend==='lavalink'){await s.connection.patch({paused:false});s.player.state.status='playing';await this.refreshPanel(s);return 'Música reanudada.';}
            if (action === 'pause') { const changed = s.player.pause(); await this.refreshPanel(s); return changed ? 'Música pausada.' : 'No se pudo pausar en el estado actual.'; }
            if (action === 'resume') { const changed = s.player.unpause(); if (changed) s.current.lastByte = Date.now(); await this.refreshPanel(s); return changed ? 'Música reanudada.' : 'No se pudo reanudar en el estado actual.'; }
        });
    }
    recordPlayback(s,track,status){
        if(!track||track.test||track.lavaTest)return;
        this.lastPlayback ||= new Map();
        const previous=this.lastPlayback.get(s.guildId);
        const title=String(track.title||'Pista').replace(/[\r\n<>]/g,' ').slice(0,150);
        this.lastPlayback.delete(s.guildId);
        this.lastPlayback.set(s.guildId,{title,backend:s.backend==='lavalink'?'Lavalink':'Discord Voice',status,started:status==='started'||status==='failed'&&previous?.title===title&&previous.started===true,at:Date.now()});
        if(this.lastPlayback.size>2000)this.lastPlayback.delete(this.lastPlayback.keys().next().value);
    }
    playbackStatus(guild){
        const s=this.sessions.get(guild.id),last=this.lastPlayback?.get(guild.id);
        return {catalog:this.lavahostCatalog?'Lavahost + Audius':this.multiCatalog?'Multi (Audius + '+(this.catalogSources.join(', ')||'sin fuentes Lavalink autorizadas')+')':this.lavaCatalog?'LavaSrc':'Audius',backend:s?.backend==='lavalink'?'Lavalink':s?'Discord Voice':'sin sesión',last:last||null};
    }
    snapshot(guild){
        const s=this.sessions.get(guild.id),diag=this.safety.snapshot(guild.id);
        return {...this.playbackStatus(guild),active:Boolean(s),voice:s?.connection.state.status||'—',player:s?.player.state.status||'idle',volume:Math.round((s?.volume??.65)*100),current:s?.current?.track.title||null,queue:(s?.queue||[]).slice(0,50).map(t=>String(t.title||'Pista').slice(0,150)),total:s?.queue.length||0,diag,library:this.library.list().map(({id,title,rights,artist,cover,managed,duration,spotifyUrl})=>({id,title,rights,artist,cover,managed,duration,spotifyUrl})),spotify:this.catalog.ready(),youtubeApi:Boolean(this.catalog.env.YOUTUBE_API_KEY)};
    }
    async webAction(ctx,action,value){
        // All web controls require an already active voice session and current DJ/access checks.
        await this.control(ctx);
        if(action==='local'||action==='local-playlist'){
            if(!this.legacyLocal)throw new UserError('La biblioteca local está desactivada. Usa >play con un enlace o título.');
            if(!/^[a-z0-9_-]{1,40}$/.test(value||''))throw new UserError('Elige un audio de la biblioteca.');
            return this.play(ctx,action+':'+value);
        }
        if(!['stop','skip','pause','resume','shuffle','volume','loop'].includes(action))throw new UserError('Control inválido.');
        if(action==='volume'){if(!/^\d{1,3}$/.test(value||'')||Number(value)>100)throw new UserError('Volumen de 0 a 100.');value=Number(value);}
        if(action==='loop'&&!['off','song','queue'].includes(value))throw new UserError('Modo de repetición inválido.');
        return this.action(ctx,action,value);
    }
    async catalogProbe(query) {
        try {
            const {raw,ref,audius}=parseVoiceInput(query,{allowLocal:false});
            if(ref?.type==='playlist'||ref?.type==='album') {
                const list=await this.spotifyCollection(ref);
                return 'Pistas aptas para la cola: '+list.tracks.length+' · Omitidas: '+list.skipped+' · Fuera del límite: '+list.truncated+'. No se inició audio.';
            }
            if(audius||ref&&ref.type!=='track')return 'Usa un título con artista o un enlace completo de canción, playlist o álbum de Spotify.';
            const track=await this.lookupRecording({raw,ref});
            if(!track)return 'El catálogo no devolvió una coincidencia completa. No se intentó reproducir.';
            const clean=value=>String(value||'').replace(/[\r\n<>]/g,' ').slice(0,150);
            return 'Ficha encontrada: '+clean(track.title)+' · '+clean(track.artist)+'\nMotor del catálogo: '+(this.lavahostCatalog?'Lavahost + Audius':this.multiCatalog?'Multi (Audius + '+(this.catalogSources.join(', ')||'sin fuentes Lavalink autorizadas')+')':this.lavaCatalog?'LavaSrc':'Audius')+'\nResultado de búsqueda únicamente; no confirma reproducción de audio.';
        }catch(error){
            if(error instanceof MusicSelectionError)return 'No se confirmó una versión única o compatible. Prueba un título con artista o el enlace completo de Spotify.';
            return 'No se pudo consultar el catálogo. Revisa la configuración y los registros de Lavalink/Audius. No se inició audio.';
        }
    }
    diagnostic(guild) {
        const s = this.sessions.get(guild.id),diag=this.safety.snapshot(guild.id),status=this.playbackStatus(guild);
        return [
            'Spotify API: ' + (this.catalog.ready() ? 'configurada' : 'pendiente'),
            'Catálogo para >play: ' + status.catalog,
            'Último intento de audio (esta instancia): '+(status.last?status.last.title+' · '+({started:'inicio confirmado por motor',starting:'iniciando',failed:'error de audio'}[status.last.status])+(status.last.status==='failed'&&status.last.started?' tras iniciar':''):'sin registro'),
            'Motor de voz: '+(s?.backend==='lavalink'?'Lavalink':s?'Discord Voice':'sin sesión') + (this.legacyLocal ? ' · compatibilidad local' : ' · sin biblioteca local'),
            `Sesión: ${s ? 'activa' : 'no conectada'}`,
            `Conexión: ${s?.connection.state.status || '—'}`,
            `Reproductor: ${s?.player.state.status || '—'}`,
            s?.backend==='lavalink'?'Audio procesado en Lavalink (PCM no disponible localmente)':`PCM recibido: ${s?.current?.bytes || 0} bytes`,
            `Volumen: ${Math.round((s?.volume ?? .65) * 100)}%`,
            `Silenciado por servidor: ${Boolean(guild.members.me?.voice.serverMute)}`,
            `Pistas pendientes: ${s?.queue.length || 0}`,
            'Pista actual: '+String(s?.current?.track?.title||'ninguna').replace(/[\r\n]/g,' ').slice(0,150),

            `Último error: ${diag.last||'ninguno'}`,
            `Detalle de disponibilidad: ${diag.lastDetail||'—'}`,
            `Origen del último error: ${diag.lastSource||'no identificado'}`,

            `Errores agrupados: ${diag.suppressed}`,
            `Modo local de compatibilidad: ${this.legacyLocal ? 'activado' : 'desactivado'}`,

            '', 'Prueba >audiotest sin música activa. Si no oyes el tono: revisa volumen del bot en tu Discord, silencio y permisos de voz.'
        ].join('\n');
    }
    closeAll() {
        this.voiceShutdown = true;
        const releases = [];
        for (const session of this.sessions.values()) {
            const release = this._destroy(session);
            if (release) releases.push(release);
        }
        this.catalog.close();
        if (releases.length) return Promise.all(releases);
    }
}
module.exports = { Music, requestStatus, musicQuery, processResult, resolveTrack, toneBuffer, explainAudioError, generateDependencyReport };
