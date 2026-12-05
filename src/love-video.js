'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { ExpiringCache } = require('./core');
const videoPath = path.join(__dirname, 'i-love.mp4');
const originalVideoPath = path.join(__dirname, 'i-love.mov');
const trigger = /(?<![\p{L}\p{M}\p{N}_])(?:i\s+love|ilove|ilv)(?![\p{L}\p{M}\p{N}_])/iu;
function matchesLove(content) {
    const visible = String(content || '').replace(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|https?:\/\/\S+/gu, ' ');
    return trigger.test(visible);
}
const mujerGif = 'https://cdn.discordapp.com/attachments/1397339926114336769/1549061231829328072/caption.57cd4dea.gif';
const mujerTrigger = /(?<![\p{L}\p{M}\p{N}_])mujer(?![\p{L}\p{M}\p{N}_])/iu;
function matchesMujer(content) {
    return mujerTrigger.test(String(content || ''));
}
const pendejoVideoPath = path.join(__dirname, 'pendejo.mp4');
const originalPendejoVideoPath = path.join(__dirname, 'pendejo.mov');
const pendejoTrigger = /(?<![\p{L}\p{M}\p{N}_])pendejo+s?(?![\p{L}\p{M}\p{N}_])/iu;
function matchesPendejo(content) {
    return pendejoTrigger.test(String(content || ''));
}
function createLoveVideo({ file = videoPath, fallback = file === videoPath ? originalVideoPath : null, pendejoFile = pendejoVideoPath, pendejoFallback = pendejoFile === pendejoVideoPath ? originalPendejoVideoPath : null, stat = fs.stat, cooldown = new ExpiringCache(20000, 5000) } = {}) {
    return async function respond(message) {
        if (!message.guild || message.author?.bot || message.webhookId) return false;
        if (matchesPendejo(message.content)) {
            // If the asset is not installed, leave the other triggers operational.
            let selected;
            for (const candidate of [pendejoFile, pendejoFallback].filter(Boolean)) {
                try {
                    const info = await stat(candidate);
                    if (info.isFile() && info.size > 0 && info.size <= 10 * 1024 * 1024) { selected = candidate; break; }
                } catch { /* try the original MOV */ }
            }
            if (selected) {
                try {
                    await message.reply({ files: [{ attachment: selected, name: path.basename(selected) }], allowedMentions: { parse: [], repliedUser: false } });
                } catch (error) {
                    console.warn('[PENDEJO VIDEO]', error.code || 'send failed');
                }
                return true;
            }
        }
        if (matchesMujer(message.content)) {
            try {
                await message.reply({ embeds: [{ image: { url: mujerGif } }], allowedMentions: { parse: [], repliedUser: false } });
            } catch (error) {
                console.warn('[MUJER GIF]', error.code || 'send failed');
            }
            return true;
        }
        if (!matchesLove(message.content)) return false;
        const key = message.guild.id + ':' + message.channel.id;
        if (cooldown.get(key)) return true;
        cooldown.set(key, true);
        let selected;
        for (const candidate of [file, fallback].filter(Boolean)) {
            try {
                const info = await stat(candidate);
                if (info.isFile() && info.size > 0 && info.size <= 10 * 1024 * 1024) { selected = candidate; break; }
            } catch { /* try original video */ }
        }
        if (!selected) {
            console.warn('[LOVE VIDEO] No usable video file found');
            return true;
        }
        try {
            await message.reply({ files: [{ attachment: selected, name: path.basename(selected) }], allowedMentions: { parse: [], repliedUser: false } });
            return true;
        } catch (error) {
            console.warn('[LOVE VIDEO]', error.code || 'send failed');
            return true;
        }
    };
}
module.exports = { matchesLove, matchesMujer, matchesPendejo, createLoveVideo };
