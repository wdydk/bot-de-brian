'use strict';

const { logCode } = require('./index');

function attachVoiceEvents(client, voiceAi, allowedGuild = () => true) {
    if (!voiceAi.sessions) return;
    function relay(id, action) {
        if (!allowedGuild(id)) return;
        const report = error => console.warn('[VOICE AI]', logCode(error, 'VOICE_EVENT_FAILED'));
        try { Promise.resolve(action()).catch(report); }
        catch (error) { report(error); }
    }
    const noticeRemoved = message => relay(message.guildId ?? message.guild?.id, () => voiceAi.onNoticeRemoved(message));
    client.on('voiceStateUpdate', (old, next) => relay(next.guild.id, () => voiceAi.onVoiceStateUpdate(old, next)));
    client.on('guildMemberUpdate', (old, member) => relay(member.guild.id, () => voiceAi.onMemberUpdate(old, member)));
    client.on('guildMemberRemove', member => relay(member.guild.id, () => voiceAi.onMemberUpdate(member, null)));
    client.on('roleDelete', role => relay(role.guild.id, () => voiceAi.onRoleDelete(role)));
    client.on('guildUnavailable', guild => relay(guild.id, () => voiceAi.onPolicyChanged(guild.id)));
    client.on('messageDelete', noticeRemoved);
    client.on('messageDeleteBulk', messages => { for (const message of messages.values()) noticeRemoved(message); });
    client.on('channelUpdate', (old, next) => relay(old.guildId ?? old.guild?.id, () => voiceAi.onChannelChanged(old, next)));
    client.on('channelDelete', channel => relay(channel.guildId ?? channel.guild?.id, () => voiceAi.onChannelChanged(channel, null)));
}

module.exports = { attachVoiceEvents };
