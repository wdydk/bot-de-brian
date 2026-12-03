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
function createLoveVideo({ file = videoPath, fallback = file === videoPath ? originalVideoPath : null, stat = fs.stat, cooldown = new ExpiringCache(20000, 5000) } = {}) {
    return async function respond(message) {
        if (!message.guild || message.author?.bot || message.webhookId || !matchesLove(message.content)) return false;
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
module.exports = { matchesLove, createLoveVideo };
