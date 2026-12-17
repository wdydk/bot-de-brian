'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, Guild, ChannelType, OverwriteType, PermissionsBitField } = require('discord.js');
const { UserError } = require('../src/core');
const { P } = require('../src/permissions');
const { execute } = require('../src/selected-channel-access');

const guildId = '110000000000000001', owner = '210000000000000001', bot = '210000000000000002';
const admin = '210000000000000003', member = '210000000000000004', other = '210000000000000005';
const adminRole = '310000000000000001', botRole = '310000000000000002', memberRole = '310000000000000003';
const id = n => String(410000000000000000n + BigInt(n));
const bits = value => new PermissionsBitField(value).bitfield.toString();
const overwrite = (id, type, allow = [], deny = []) => ({ id, type, allow: bits(allow), deny: bits(deny) });
const role = (id, allow, deny) => overwrite(id, OverwriteType.Role, allow, deny);
const user = (id, allow, deny) => overwrite(id, OverwriteType.Member, allow, deny);

// Keep separate REST data so an optimistic cache update alone cannot pass verification.
function fixture(t, { botPermissions = [P.ManageChannels, P.ManageRoles], afterWrite, beforeRead } = {}) {
    const client = new Client({ intents: [] });
    t.after(() => client.destroy());
    const roles = [[guildId, [P.ViewChannel, P.SendMessages]], [memberRole, []],
        [botRole, botPermissions], [adminRole, [P.Administrator]]].map(([id, p], position) =>
        ({ id, name: id, permissions: bits(p), position }));
    const members = [[owner, []], [bot, [botRole]], [admin, [adminRole]], [member, [memberRole]], [other, []]]
        .map(([id, roles]) => ({ user: { id, username: 'u' + id, bot: id === bot }, roles }));
    const guild = new Guild(client, { id: guildId, owner_id: owner, roles, members, channels: [] });
    client.guilds.cache.set(guildId, guild);
    client.user = guild.members.cache.get(bot).user;
    const channels = new Map(), writes = [], reads = new Map();
    function add(n, type = ChannelType.GuildText, overwrites = [], more = {}) {
        const data = { id: id(n), guild_id: guildId, type, name: 'canal-' + n, permission_overwrites: overwrites, ...more };
        channels.set(data.id, data);
        return data.id;
    }
    client.rest.get = async url => {
        const key = url.split('/').at(-1);
        if (url.endsWith('/roles')) return structuredClone(roles);
        if (url.includes('/roles/')) return structuredClone(roles.find(r => r.id === key));
        if (url.includes('/members/')) return structuredClone(members.find(m => m.user.id === key));
        if (!url.startsWith('/channels/') || !channels.has(key)) throw new Error('Canal desconocido');
        reads.set(key, (reads.get(key) || 0) + 1);
        beforeRead?.(channels.get(key), reads.get(key));
        return structuredClone(channels.get(key));
    };
    client.rest.patch = async (url, { body }) => {
        const key = url.split('/').at(-1), channel = channels.get(key);
        writes.push(key);
        const result = { ...channel, permission_overwrites: body.permission_overwrites };
        channels.set(key, structuredClone(result));
        afterWrite?.(channels, key, members);
        return result;
    };
    const ctx = { guild, user: { id: admin }, channel: { id: id(1) } };
    const cfg = { staffPolicy: { admin: adminRole }, logChannel: id(1), welcome: { channelId: id(2) } };
    return { ctx, cfg, guild, roles, add, channels, writes };
}

test('oculta solo los destinos, incluidos logs, bienvenida y el propio canal de la orden', async t => {
    const { ctx, cfg, guild, add, channels, writes } = fixture(t);
    const parent = add(9, ChannelType.GuildCategory), sibling = add(8, ChannelType.GuildText, [], { parent_id: parent });
    const logs = add(1, ChannelType.GuildText, [
        role(guildId, [P.ViewChannel, P.SendMessages], P.AttachFiles),
        role(memberRole, [P.ViewChannel, P.AddReactions], P.EmbedLinks),
        user(other, [P.ViewChannel, P.ReadMessageHistory], P.SendMessages),
        user(bot, P.ReadMessageHistory, P.AttachFiles)
    ], { name: 'logs', parent_id: parent });
    const welcome = add(2, ChannelType.GuildText, [], { name: 'bienvenidas' });
    const ids = [logs, welcome, add(3, ChannelType.GuildVoice), add(4, ChannelType.GuildAnnouncement),
        add(5, ChannelType.GuildForum), add(6, ChannelType.GuildMedia), add(7, ChannelType.GuildStageVoice)];
    const result = await execute(ctx, cfg, [...ids, logs]);
    assert.deepEqual(result, { done: ids, unchanged: [], error: null });
    assert.deepEqual(writes, ids);
    for (const key of ids) {
        const ch = guild.channels.cache.get(key);
        for (const privileged of [owner, admin, bot]) assert.ok(ch.permissionsFor(privileged).has(P.ViewChannel));
        for (const excluded of [member, other]) assert.equal(ch.permissionsFor(excluded).has(P.ViewChannel), false);
        assert.ok(ch.permissionsFor(bot).has([P.ManageChannels, P.ManageRoles, P.SendMessages]));
    }
    assert.deepEqual(channels.get(logs).permission_overwrites, [
        role(guildId, P.SendMessages, [P.AttachFiles, P.ViewChannel]),
        role(memberRole, P.AddReactions, P.EmbedLinks),
        user(other, P.ReadMessageHistory, P.SendMessages),
        user(bot, [P.ViewChannel, P.ReadMessageHistory], P.AttachFiles)
    ]);
    assert.equal(channels.get(logs).parent_id, parent);
    for (const key of [parent, sibling]) assert.deepEqual(channels.get(key).permission_overwrites, []);
    assert.deepEqual(await execute(ctx, cfg, ids), { done: [], unchanged: ids, error: null });
    assert.deepEqual(writes, ids);
});

test('usa permisos efectivos en el destino y mantiene el acceso de Timmy sin Administrador global', async t => {
    const { ctx, cfg, guild, add } = fixture(t, { botPermissions: [] });
    const key = add(1, ChannelType.GuildText, [
        role(guildId, [], P.ViewChannel),
        role(botRole, [P.ViewChannel, P.ManageChannels, P.ManageRoles]),
        user(member, P.ViewChannel)
    ]);
    assert.deepEqual((await execute(ctx, cfg, [key])).done, [key]);
    const ch = guild.channels.cache.get(key);
    assert.ok(ch.permissionsFor(bot).has([P.ViewChannel, P.ManageChannels, P.ManageRoles, P.SendMessages]));
    assert.equal(ch.permissionsFor(member).has(P.ViewChannel), false);
    assert.equal(ch.permissionsFor(botRole).has(P.ViewChannel), false);
});

test('exige dueño o Admin designado y rechaza un servidor con Administrador en @everyone', async t => {
    const { ctx, cfg, roles, add, writes } = fixture(t);
    const ids = [add(1)];
    await assert.rejects(execute({ ...ctx, user: { id: member } }, cfg, ids), UserError);
    await assert.rejects(execute(ctx, {}, ids), UserError);
    roles.find(r => r.id === adminRole).permissions = bits(P.ManageRoles);
    await assert.rejects(execute(ctx, cfg, ids), UserError);
    ctx.user.id = owner;
    roles[0].permissions = bits(P.Administrator);
    await assert.rejects(execute(ctx, cfg, ids), /@everyone/);
    assert.deepEqual(writes, []);
    roles[0].permissions = bits(P.ViewChannel);
    assert.deepEqual((await execute(ctx, {}, ids)).done, ids);
});

test('valida todos los destinos y los permisos efectivos de Timmy antes de cambiar el primero', async t => {
    const { ctx, cfg, guild, add, writes } = fixture(t);
    const first = add(1), ticket = add(2);
    cfg.verification = { enabled: true, channelId: add(3) };
    cfg.verificationTickets = { [add(4)]: {} };
    guild.rulesChannelId = add(5);
    guild.publicUpdatesChannelId = add(6);
    guild.safetyAlertsChannelId = add(7);
    const blocked = [ticket, id(3), id(4), id(5), id(6), id(7), add(8, ChannelType.GuildCategory),
        add(9, ChannelType.PublicThread), add(10, ChannelType.GuildText, [user(bot, [], P.ManageRoles)]),
        add(11, ChannelType.GuildText, [user(bot, [], P.ManageChannels)]),
        add(12, ChannelType.GuildText, [user(bot, [], P.ViewChannel)]),
        add(13, ChannelType.GuildText, [], { guild_id: '110000000000000099' }), id(99), 'logs'];
    for (const key of blocked) await assert.rejects(execute(ctx, cfg, [first, key], [ticket]), UserError);
    await assert.rejects(execute(ctx, cfg, []), UserError);
    assert.deepEqual(writes, []);
});

test('un canal ya oculto a @everyone pierde excepciones sin conceder permisos extra al bot administrador', async t => {
    const { ctx, cfg, add, channels } = fixture(t, { botPermissions: [P.Administrator] });
    const a = add(1, ChannelType.GuildText, [role(guildId, [], P.ViewChannel), user(other, P.ViewChannel)]);
    const b = add(2, ChannelType.GuildText, [role(guildId, [], P.ViewChannel)]);
    assert.deepEqual(await execute(ctx, cfg, [a, b]), { done: [a], unchanged: [b], error: null });
    assert.deepEqual(channels.get(a).permission_overwrites, [role(guildId, [], P.ViewChannel)]);
});

test('se detiene si el canal cambió entre la revisión inicial y la escritura', async t => {
    const { ctx, cfg, add, writes } = fixture(t, {
        beforeRead(ch, n) { if (n === 2) ch.permission_overwrites.push(user(other, P.AddReactions)); }
    });
    await assert.rejects(execute(ctx, cfg, [add(1)]), /cambiaron/);
    assert.deepEqual(writes, []);
});

test('revalida al administrador en cada canal y comunica los cambios parciales', async t => {
    const { ctx, cfg, add, writes } = fixture(t, {
        afterWrite(channels, key, members) { members.find(m => m.user.id === admin).roles = []; }
    });
    const result = await execute(ctx, cfg, [add(1), add(2), add(3)]);
    assert.deepEqual(writes, [id(1)]);
    assert.deepEqual(result.done, [id(1)]);
    assert.equal(result.failed, id(2));
    assert.match(result.error, /Admin/);
});

test('una respuesta PATCH exitosa sin persistencia no cuenta como un cambio confirmado', async t => {
    const { ctx, cfg, add, writes } = fixture(t, {
        afterWrite(channels, key) { if (key === id(2)) channels.get(key).permission_overwrites = []; }
    });
    const result = await execute(ctx, cfg, [add(1), add(2), add(3)]);
    assert.deepEqual(writes, [id(1), id(2)]);
    assert.deepEqual(result.done, [id(1)]);
    assert.equal(result.failed, id(2));
    assert.match(result.error, /no confirmó/);
});
