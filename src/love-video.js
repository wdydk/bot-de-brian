'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { ExpiringCache } = require('./core');
const videoPath = path.join(__dirname, 'i-love.mp4');
const trigger = /(?<![\p{L}\p{M}\p{N}_])(?:i\s+love|ilove|ilv)(?![\p{L}\p{M}\p{N}_])/iu;
function matchesLove(content) {
    const visible = String(content || '').replace(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60]*\x60|https?:\/\/\S+/gu, ' ');
    return trigger.test(visible);
}
function createLoveVideo({ file = videoPath, stat = fs.stat, cooldown = new ExpiringCache(20000, 5000) } = {}) {
    return async function respond(message) {
        if (!message.guild || message.author?.bot || message.webhookId || !matchesLove(message.content)) return false;
        const key = message.guild.id + ':' + message.channel.id;
        if (cooldown.get(key)) return false;
        // Missing media or attach permission must not break normal message routing.
        try {
            const info = await stat(file);
            if (!info.isFile() || !info.size || info.size > 10 * 1024 * 1024) return false;
        } catch { return false; }
        if (cooldown.get(key)) return false;
        cooldown.set(key, true);
        try {
            await message.reply({ files: [{ attachment: file, name: 'i-love.mp4' }], allowedMentions: { parse: [], repliedUser: false } });
            return true;
        } catch (error) {
            console.warn('[LOVE VIDEO]', error.code || 'send failed');
            return false;
        }
    };
}
module.exports = { matchesLove, createLoveVideo };
