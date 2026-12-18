'use strict';

// Keep both directions of the configuration check in sync. Even disabled modules
// can have published buttons, existing assignments or a pending cleanup.
function automaticRoleIds(cfg, except) {
    const groups = {
        autorole: [cfg.autorole],
        serverTag: [cfg.serverTag?.roleId],
        birthday: [cfg.birthday?.roleId, ...Object.values(cfg.birthdayDeliveries || {}).map(entry => entry?.roleId)],
        boosts: [cfg.boosts?.roleId, ...Object.values(cfg.boostMembers || {}).map(entry => entry?.roleId)],
        verification: [cfg.verification?.roleId, cfg.verification?.removeRoleId],
        personal: Object.values(cfg.personalRoles || {}),
        levels: Object.values(cfg.levelRoles || {}),
        ranks: Object.values(cfg.tsb?.rankRoles || {}),
        volunteer: [
            ...Object.values(cfg.roleButtons || {}),
            ...Object.values(cfg.voluntaryPanels || {}).map(panel => panel?.role)
        ]
    };
    // A successful verification can deliberately remove the welcome role.
    if (except === 'community') {
        // The same optional role can also be given at welcome and removed on verification.
        delete groups.autorole;
        delete groups.volunteer;
        groups.verification = [cfg.verification?.roleId];
    } else if (except === 'verification-remove') {
        delete groups.autorole;
        delete groups.verification;
    } else if (except) delete groups[except];
    return new Set(Object.values(groups).flat().filter(Boolean));
}

function ticketRoleIds(cfg, guildId, tickets) {
    const ids = new Set([
        cfg.supportRole, cfg.tsb?.refereeRole,
        ...Object.values(cfg.extraTicketPanels || {}).map(panel => panel?.role)
    ].filter(Boolean));
    // An open ticket can still refer to a previous team after a panel change.
    for (const ticket of Object.values(tickets || {})) {
        if (!guildId || ticket?.guildId !== guildId || ticket.closedAt || ticket.status === 'closed') continue;
        if (ticket.supportRole) ids.add(ticket.supportRole);
        if (ticket.refereeRole) ids.add(ticket.refereeRole);
    }
    return ids;
}

module.exports = { automaticRoleIds, ticketRoleIds };
