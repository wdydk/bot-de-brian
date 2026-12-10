'use strict';

// A lease spans the entire life of a Discord voice adapter, including teardown.
function createVoiceOwnership() {
    const owners = new Map();

    function ownerFor(lease) {
        const owner = owners.get(lease?.guildId);
        return owner?.lease === lease ? owner : undefined;
    }

    function acquire({ guildId, channelId, mode }) {
        if (owners.has(guildId)) return null;

        const lease = Object.freeze({ guildId, channelId, mode });
        owners.set(guildId, { lease, closing: false, discordExited: false, backendClosed: false });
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

    function confirmClose(lease, confirmation) {
        const owner = ownerFor(lease);
        if (!owner?.closing) return false;

        owner[confirmation] = true;
        if (!owner.discordExited || !owner.backendClosed) return false;

        owners.delete(lease.guildId);
        return true;
    }

    return {
        acquire, status, isActive, beginClose,
        confirmDiscordExit: lease => confirmClose(lease, 'discordExited'),
        confirmBackendClosed: lease => confirmClose(lease, 'backendClosed')
    };
}

module.exports = { createVoiceOwnership };
