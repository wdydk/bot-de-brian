'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { PermissionsBitField, Collection } = require('discord.js');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { P, safeRole } = require('../src/permissions');
const { guardCommunityRole, guardSelfAssignable } = require('../src/delegation');
const { automaticRoleIds } = require('../src/role-policy');
const { checkedRole } = require('../src/rewards');
const { Competitive } = require('../src/competitive');
const { ExtraTickets } = require('../src/extra-tickets');
const { CommunityExpansion, volunteer } = require('../src/community-expansion');
const { saveSettings } = require('../src/dashboard');
const { permissionReport } = require('../src/server-pro');

const id = '310000000000000001', guildId = '110000000000000001', panelId = '510000000000000001';
function fixture(cfg = {}) {
    const guild = { id: guildId, ownerId: '210000000000000001', name: 'Comunidad', channels: { cache: new Collection() } };
    const member = { guild, id: guild.ownerId, user: { id: guild.ownerId }, permissions: new PermissionsBitField(P.Administrator) };
    const bot = { guild, id: '210000000000000002', permissions: new PermissionsBitField(P.Administrator),
        roles: { highest: { comparePositionTo: () => 1 } } };
    const changes = [], reads = [];
    const recipient = { id: '210000000000000003', guild, user: { id: '210000000000000003', bot: false },
        permissions: new PermissionsBitField(P.ViewChannel), roles: { cache: new Collection(),
            add: async r => changes.push(r.id), remove: async r => changes.push('-' + r.id) } };
    const role = { id, guild, editable: true, managed: false, name: 'Comunidad', permissions: new PermissionsBitField() };
    guild.members = { fetchMe: async () => bot, fetch: async m => (m.user || m) === member.id ? member : recipient };
    guild.roles = { cache: new Collection([[id, role]]), everyone: { permissions: new PermissionsBitField() },
        fetch: async (key, options) => { reads.push(options?.force); return guild.roles.cache.get(key); } };
    const channel = { id: '410000000000000001', permissionsFor: m => m.permissions, isThread: () => false,
        send: async () => ({ id: panelId }) };
    const ctx = { guild, user: member.user, member, channel, isSlash: true, reply: async () => {} };
    const store = { guild: () => cfg, patchGuild: (_, patch) => Object.assign(cfg, patch), data: { tickets: {} } };
    return { guild, member, role, bot, recipient, ctx, store, changes, reads };
}

test('roles comunitarios rechazan permisos sensibles globales y de canal', async () => {
    const { guild, role, bot } = fixture();
    for (const flag of [P.ViewAuditLog, P.MuteMembers, P.DeafenMembers, P.MoveMembers, P.ManageGuildExpressions,
        P.PinMessages, P.BypassSlowmode, P.ViewGuildInsights, P.ViewCreatorMonetizationAnalytics]) {
        role.permissions = new PermissionsBitField(flag);
        assert.throws(() => safeRole(role, bot), /moderación/);
        await assert.rejects(volunteer(guild, {}, id), /moderación/);
        await assert.rejects(checkedRole(guild, id, {}, null, 'levels'), /moderación/);
    }
    role.permissions = new PermissionsBitField(P.ViewChannel);
    safeRole(role, bot);
    const allow = new PermissionsBitField(P.ManageMessages);
    guild.channels.cache.set('texto', { permissionOverwrites: { cache: new Map([[id, {allow}]]) } });
    assert.throws(() => safeRole(role, bot), /moderación/);
});

test('los equipos de soporte, árbitros y Snipe rechazan todas las fuentes de entrega automática', async () => {
    for (const cfg of [
        { autorole: id }, { serverTag: { roleId: id } }, { roleButtons: { panel: id } }, { voluntaryPanels: { panel: { role: id } } },
        { birthday: { roleId: id } }, { boosts: { roleId: id } }, { verification: { roleId: id } },
        { birthdayDeliveries: { member: { roleId: id } } }, { boostMembers: { member: { roleId: id } } },
        { verification: { removeRoleId: id } }, { personalRoles: { member: id } },
        { levelRoles: { 'xp:500': id } }, { tsb: { rankRoles: { low: id } } }
    ]) {
        const { guild, member, ctx, store } = fixture(cfg);
        assert.ok(automaticRoleIds(cfg).has(id));
        assert.throws(() => guardSelfAssignable(id, cfg), /automáticamente/);
        await assert.rejects(new Competitive(store).configure(ctx, 'refereeRole', id), /automáticamente|rango/);
        assert.ok(!cfg.tsb?.refereeRole);
        await assert.rejects(new ExtraTickets(store).verify(guild, member, { role: id }), /automáticamente/);
        const revision = createHash('sha256').update(JSON.stringify([cfg.snipe,cfg.snipeRole])).digest('hex').slice(0,24);
        const form = new URLSearchParams({ section: 'snipe', role: id, revision });
        await assert.rejects(saveSettings({ form, guild, member, store }), /automáticamente/);
    }
});

test('el panel permite apagar Snipe aunque el rol anterior tenga un conflicto', async () => {
    const cfg = { snipe: true, snipeRole: id, autorole: id };
    const { guild, member, store } = fixture(cfg);
    const revision = createHash('sha256').update(JSON.stringify([true,id])).digest('hex').slice(0,24);
    const form = new URLSearchParams({ section: 'snipe', role: id, revision });
    const community = { save: async (_, kind, settings) => settings };
    assert.deepEqual(await saveSettings({form,guild,member,store,community}), {enabled:false, roleId:id});
    form.set('enabled','on');
    await assert.rejects(saveSettings({form,guild,member,store,community}), /automáticamente/);
});

test('no se entrega un rol reservado desde premios o paneles antiguos y el diagnóstico conserva los datos', async () => {
    for (const cfg of [
        { supportRole: id }, { tsb: { refereeRole: id } }, { extraTicketPanels: { extra: { role: id } } },
        { snipeRole: id }, { delegatedRoles: { [id]: ['manage_roles'] } }, { staffPolicy: { staff: ['otro',id] } }
    ]) {
        const { guild, bot, ctx, recipient, store, changes } = fixture(cfg);
        await assert.rejects(volunteer(guild, cfg, id), /staff/);
        for (const kind of ['levels', 'verification', 'boosts', 'birthday', 'serverTag']) {
            await assert.rejects(checkedRole(guild, id, cfg, null, kind), /staff/);
        }
        cfg.voluntaryPanels = { [panelId]: { channel: ctx.channel.id, role: id, kind: 'reaction' } };
        const msg = { id: panelId, channelId: ctx.channel.id, channel: ctx.channel };
        const before = structuredClone(cfg);
        await assert.rejects(new CommunityExpansion(store).grant(guild, recipient.id, msg, 'add', 'reaction'), /staff/);
        const warnings = permissionReport(guild, guild.roles.cache, bot, cfg);
        assert.ok(warnings.some(w => w.includes(id) && w.includes('Entrega bloqueada')));
        assert.deepEqual(cfg, before);
        assert.deepEqual(changes, []);
    }
});

test('el rol del equipo anterior se reserva solo mientras haya casos abiertos en este servidor', async () => {
    const cfg = { autorole: id };
    const { guild, bot, role } = fixture(cfg);
    for (const key of ['supportRole', 'refereeRole']) {
        const tickets = { open: { guildId, [key]: id } };
        assert.throws(() => guardCommunityRole(role, cfg, tickets), /staff/);
        await assert.rejects(volunteer(guild, cfg, id, null, tickets), /staff/);
        assert.ok(permissionReport(guild, guild.roles.cache, bot, cfg, tickets).some(w => w.includes(id)));
        tickets.open.guildId = 'otro';
        guardCommunityRole(role, cfg, tickets);
        tickets.open = { guildId, [key]: id, closedAt: Date.now() };
        guardCommunityRole(role, cfg, tickets);
    }
    await checkedRole(guild, id, cfg, null, 'verification-remove');
});

test('/autorole y /rolebutton vuelven a comprobar privilegios y equipos al entregar un rol', async t => {
    const { guild, ctx, recipient, role, changes, reads, bot } = fixture();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-roles-'));
    const store = new Store(dir), cfg = store.guild(guildId);
    const client = Object.assign(new EventEmitter(), { user: { id: bot.id }, destroy: async () => {} });
    const app = buildBot({store, client});
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    const run = command => app.execute(ctx, command, [id], {fromAsk: true});
    const join = () => client.listeners('guildMemberAdd')[0](recipient);
    async function click() {
        let answer;
        await client.listeners('interactionCreate')[0]({
            guild, guildId, channel: ctx.channel, channelId: ctx.channel.id, message: { id: panelId }, user: recipient.user,
            isButton: () => true, customId: 'tm:role:' + id, isModalSubmit: () => false, isStringSelectMenu: () => false,
            deferReply: async () => {}, deferred: true, editReply: async p => { answer = p.content; }
        });
        return answer;
    }
    role.permissions.add(P.ViewAuditLog);
    for (const cmd of ['autorole', 'rolebutton']) await assert.rejects(run(cmd), /moderación/);
    assert.ok(!cfg.autorole);
    assert.ok(!cfg.roleButtons[panelId]);
    role.permissions.remove(P.ViewAuditLog);
    await run('autorole');
    await run('rolebutton');
    await join();
    assert.match(await click(), /añadido/);
    assert.deepEqual(changes, [id,id]);
    role.permissions.add(P.MuteMembers);
    await join();
    assert.match(await click(), /moderación/);
    role.permissions.remove(P.MuteMembers);
    store.data.tickets.old = { guildId, supportRole: id };
    await join();
    assert.match(await click(), /staff/);
    cfg.snipeRole = id;
    await app.execute(ctx, 'snipeconfig', ['off'], {fromAsk: true});
    await assert.rejects(app.execute(ctx, 'snipeconfig', ['on'], {fromAsk: true}), /automáticamente/);
    assert.equal(cfg.snipe, false);
    assert.deepEqual(changes, [id,id]);
    assert.ok(reads.every(Boolean));
});
