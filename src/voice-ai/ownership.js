'use strict';

// A lease covers signalling, playback and both sides of connection teardown.
function createVoiceOwnership() {
    const owners = new Map();

    function ownerFor(lease) {
        const owner = owners.get(lease?.guildId);
        return owner?.lease === lease ? owner : undefined;
    }

    function acquire({ guildId, channelId, mode, botId }) {
        if (owners.has(guildId)) return null;
        let resolveReleased;
        const released = new Promise(resolve => { resolveReleased = resolve; });
        const lease = Object.freeze({ guildId, channelId, mode, botId });
        owners.set(guildId, { lease, closing: false, discordExited: false, backendClosed: false, released, resolveReleased });
        return lease;
    }

    function status(guildId) {
        const owner = owners.get(guildId);
        if (!owner) return null;
        return { mode: owner.lease.mode, channelId: owner.lease.channelId, closing: owner.closing };
    }

    function isActive(lease) {
        return ownerFor(lease)?.closing === false;
    }

    function beginClose(lease) {
        const owner = ownerFor(lease);
        if (!owner || owner.closing) return false;
        owner.closing = true;
        return true;
    }

    function forgetGuild(guildId) {
        const owner = owners.get(guildId);
        if (!owner) return false;
        owners.delete(guildId);
        owner.resolveReleased(true);
        return true;
    }

    function releaseIfClosed(owner) {
        return owner.closing && owner.discordExited && owner.backendClosed && forgetGuild(owner.lease.guildId);
    }

    function confirmClose(lease, confirmation) {
        const owner = ownerFor(lease);
        if (!owner?.closing) return false;
        owner[confirmation] = true;
        return releaseIfClosed(owner);
    }

    function observeBotVoiceState(old, next) {
        const owner = owners.get(next?.guild?.id);
        if (!owner?.lease.botId || next?.id !== owner.lease.botId) return false;
        if (next.channelId) owner.discordExited = false;
        else if (next.channelId === null && old?.channelId) owner.discordExited = true;
        return releaseIfClosed(owner);
    }

    async function waitForRelease(lease, timeoutMs = 5000) {
        const owner = ownerFor(lease);
        if (!owner) return true;
        let timer;
        try {
            return await Promise.race([owner.released, new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); })]);
        } finally { clearTimeout(timer); }
    }

    return {
        acquire, status, isActive, owns: lease => Boolean(ownerFor(lease)), beginClose, observeBotVoiceState, waitForRelease, forgetGuild,
        confirmDiscordExit: lease => confirmClose(lease, 'discordExited'),
        confirmBackendClosed: lease => confirmClose(lease, 'backendClosed')
    };
}

module.exports = { createVoiceOwnership };
