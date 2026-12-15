'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, Guild, PermissionsBitField } = require('discord.js');
const { P } = require('../src/permissions');
const { validate, inspect, description, execute } = require('../src/admin-intent');

const guildId = '110000000000000001', owner = '210000000000000001', bot = '210000000000000002';
const reader = '210000000000000003', writer = '210000000000000004', both = '210000000000000005';
const outsider = '210000000000000006', channelId = '310000000000000001';
const readRole = '410000000000000001', writeRole = '410000000000000002', botRole = '410000000000000003';
const writeBits = [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads];

// Keep Discord.js's real overwrite resolution. Replace only the REST transport.
function fixture(t, { inherited = writeBits, botPermissions = [P.Administrator] } = {}) {
    const client = new Client({ intents: [] });
    t.after(() => client.destroy());
    const role = (id, name, flags, position) => ({
        id, name, position, permissions: new PermissionsBitField(flags).bitfield.toString()
    });
    const roles = [
        role(guildId, '@everyone', [P.ViewChannel, P.AddReactions, ...inherited], 0),
        role(readRole, 'Lectores', [], 1),
        role(writeRole, 'Editores', [], 2),
        role(botRole, 'Timmy', botPermissions, 3)
    ];
    const members = [
        [owner, []], [bot, [botRole]], [outsider, []],
        [reader, [readRole]], [writer, [writeRole]], [both, [readRole, writeRole]]
    ].map(([id, roles]) => ({ user: { id, username: 'u' + id, bot: id === bot }, roles }));
    const guild = new Guild(client, { id: guildId, name: 'Local', owner_id: owner, roles, members, channels: [] });
    client.guilds.cache.set(guildId, guild);
    client.user = guild.members.cache.get(bot).user;
    client.rest.get = async url => {
        if (url.endsWith('/roles')) return roles;
        if (url.endsWith('/channels')) return [];
        return members.find(m => url.endsWith(m.user.id));
    };
    const created = [];
    client.rest.post = async (url, { body }) => {
        created.push(body);
        return { ...body, guild_id: guildId, id: channelId };
    };
    return { ctx: { guild, user: { id: owner } }, created };
}

function privateText(extra = []) {
    return validate({ kind: 'plan', actions: [{
        type: 'create_channel', channelType: 'text', visibility: 'private', name: 'archivo',
        access: [
            { role: readRole, permissions: ['ViewChannel', 'ReadMessageHistory', ...extra] },
            { role: writeRole, permissions: ['ViewChannel', 'ReadMessageHistory', 'SendMessages'] }
        ]
    }] });
}

test('el canal privado de lectura bloquea mensajes e hilos heredados sin quitar el envío explícito', async t => {
    const { ctx, created } = fixture(t);
    const plan = privateText();
    await inspect(ctx, plan, {});
    assert.equal(created.length, 0);
    const result = await execute(ctx, plan, {});
    assert.equal(result.error, null);
    const channel = ctx.guild.channels.cache.get(channelId);
    assert.ok(channel.permissionsFor(reader).has([P.ViewChannel, P.ReadMessageHistory]));
    assert.equal(channel.permissionsFor(reader).any([...writeBits, P.AddReactions]), false);
    assert.equal(channel.permissionsFor(outsider).has(P.ViewChannel), false);
    assert.ok(channel.permissionsFor(writer).has(writeBits));
    assert.ok(channel.permissionsFor(both).has(P.SendMessages));
    assert.ok(channel.permissionsFor(owner).has(P.SendMessages));
    assert.match(description(plan), /sin envío ni creación de hilos/);
    assert.match(description(plan), /administradores conservan acceso total/);
});

test('un permiso explícito para reaccionar no se incluye en las denegaciones de lectura', async t => {
    const { ctx } = fixture(t, { inherited: [] });
    const result = await execute(ctx, privateText(['AddReactions']), {});
    assert.equal(result.error, null);
    const channel = ctx.guild.channels.cache.get(channelId);
    const permissions = channel.permissionsFor(reader);
    assert.ok(permissions.has(P.AddReactions));
    assert.equal(permissions.any(writeBits), false);
    assert.ok(channel.permissionsFor(writer).has(P.SendMessages));
    const { allow, deny } = channel.permissionOverwrites.cache.get(readRole);
    assert.ok(deny.has(writeBits));
    assert.equal(allow.bitfield & deny.bitfield, 0n);
});

test('se comprueban los permisos de hilo de Timmy antes de crear el canal de lectura', async t => {
    const { ctx, created } = fixture(t, {
        inherited: [P.SendMessages, P.CreatePublicThreads, P.CreatePrivateThreads],
        botPermissions: [P.ManageRoles, P.ManageChannels, P.ReadMessageHistory]
    });
    await assert.rejects(execute(ctx, privateText(), {}), /faltan permisos/);
    assert.equal(created.length, 0);
});

test('un canal privado de voz no recibe las restricciones de texto', async t => {
    const { ctx, created } = fixture(t);
    const plan = validate({ kind: 'plan', actions: [{
        type: 'create_channel', name: 'Voz', channelType: 'voice', visibility: 'private',
        access: [{ role: readRole, permissions: ['ViewChannel', 'Connect', 'Speak'] }]
    }] });
    assert.equal((await execute(ctx, plan, {})).error, null);
    assert.equal(BigInt(created[0].permission_overwrites.find(o => o.id === readRole).deny), 0n);
});
