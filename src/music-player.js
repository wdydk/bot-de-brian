'use strict';
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { UserError } = require('./core');
const {effectLabel}=require('./music-effects');

const actions = new Set(['pause','resume','skip','stop','down','up','shuffle','loop','queue']);
function parseControl(id) {
    const match = /^tm:music:([a-f0-9-]{36}):([a-z]+)$/.exec(String(id));
    if (!match || !actions.has(match[2])) throw new UserError('Control musical inválido.');
    return { token: match[1], action: match[2] };
}
function assertCurrentPanel(session, panel) {
    if (!session || session.destroyed || !session.current || session.current.track.test ||
        session.current.token !== panel.token || session.current.panel?.id !== panel.messageId ||
        session.current.panel?.channelId !== panel.channelId) {
        throw new UserError('Este reproductor ya no está activo. Usa el panel de la canción actual.');
    }
}
function nextVolume(volume, step) {
    return Math.max(0, Math.min(100, Math.round(volume * 100) + step));
}
function nextLoop(mode) {
    return mode === 'off' ? 'song' : mode === 'song' ? 'queue' : 'off';
}
function durationText(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    const whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2,'0');
}
function playerPayload(session, current, ended = false) {
    const t = current.track;
    const paused = session.player.state.status === 'paused' || session.player.state.status === 'autopaused';
    const volume = Math.round(session.volume * 100);
    const label = ended ? ({error:'Error de reproducción',skip:'Canción saltada',stop:'Detenida'})[ended] || 'Finalizada' : paused ? 'En pausa' : 'Reproduciendo';
    const source = t.lavaCatalog ? (t.catalogSource === 'lavahost' ? 'Lavahost' : t.catalogSource === 'soundcloud' ? 'SoundCloud · Lavalink' : 'Spotify · Lavalink') : t.lavaEncoded ? 'Lavalink · HTTP autorizado' : t.audiusId ? 'Audius' : t.local ? 'Biblioteca autorizada' : t.spotify ? 'YouTube · resultado aproximado de Spotify' : 'YouTube';
    const e = new EmbedBuilder().setColor(ended === 'error' ? 0xdc565b : ended ? 0x6b7280 : paused ? 0xf0b35c : 0x7c83ff)
        .setAuthor({ name:'Timmy Max • '+label })
        .setTitle(String(t.title || 'Pista').slice(0,256))
        .setDescription([t.artist ? String(t.artist).slice(0,120) : null,
            label+' · '+source+' · '+durationText(t.duration),
            t.requester && /^\d{17,20}$/.test(t.requester) ? 'Solicitada por <@'+t.requester+'>' : null].filter(Boolean).join('\n'))
        .addFields(
            { name:'Volumen',value:volume+'%',inline:true },
            { name:'Cola / Loop',value:String(session.queue.filter(x=>!x.page).length)+(session.remoteQueueHeld?' · Retenida':'')+' · '+(({off:'Off',song:'Pista',queue:'Cola'})[session.loop] || 'Off'),inline:true });
    if(session.effects&&(session.effects.bass||session.effects.slowed!==1))e.addFields({name:'Efectos'+(session.backend!=='lavalink'?' (próxima pista)':''),value:effectLabel(session.effects),inline:false});
    if (t.url && !t.local) e.setURL(t.url);
    try { const u = new URL(t.thumbnail || t.cover); if (u.protocol === 'https:' && !u.username && !u.password && !u.port) e.setThumbnail(u.href); } catch {}
    if (ended) return {embeds:[e],components:[],allowedMentions:{parse:[]}};
    const button = (action,label,emoji,style=ButtonStyle.Secondary,disabled=false) =>
        new ButtonBuilder().setCustomId('tm:music:'+current.token+':'+action).setLabel(label).setEmoji(emoji).setStyle(style).setDisabled(disabled);
    return {embeds:[e],components:[
        new ActionRowBuilder().addComponents(
            button(paused?'resume':'pause',paused?'Resume':'Pause',paused?'▶️':'⏸️',ButtonStyle.Primary),
            button('skip','Skip','⏭️'),button('stop','Stop','⏹️',ButtonStyle.Danger),button('queue','Queue','📋')),
        new ActionRowBuilder().addComponents(
            button('down','Vol −','🔉',ButtonStyle.Secondary,volume===0),
            button('up','Vol +','🔊',ButtonStyle.Secondary,volume===100),
            button('shuffle','Shuffle','🔀'),button('loop','Loop','🔁',session.loop==='off'?ButtonStyle.Secondary:ButtonStyle.Success))
    ],allowedMentions:{parse:[]}};
}
module.exports = {parseControl,assertCurrentPanel,nextVolume,nextLoop,playerPayload};
