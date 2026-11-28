'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Client, Guild, ChannelType, PermissionsBitField } = require('discord.js');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { P } = require('../src/permissions');
const { parsePrivateChannel } = require('../src/private-channels');

const guildId = '110000000000000001', owner = '210000000000000001', bot = '210000000000000002';
const member = '210000000000000003', outsider = '210000000000000004', admin = '210000000000000005';
const membersRole = '310000000000000001', extraRole = '310000000000000002', adminRole = '310000000000000003';
const membersOrder = 'Timmy haz un canal privado que solo lo puedan ver miembros el rol es <@&' + membersRole + '>';
const adminOrder = 'Oye Timmy créame un canal admin y que sea privado y solo tenga el permiso de admin';
const allow = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages];

// Real discord.js channel creation, serialization and permission calculation. Only the HTTP transport is simulated.
function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-private-'));
    const store = new Store(dir), client = new Client({ intents: [] });
    const role = (id, name, permissions) => ({ id, name, permissions: new PermissionsBitField(permissions).bitfield.toString() });
    const roles = [
        role(guildId, '@everyone', allow), role(membersRole, 'Miembros', []),
        role(extraRole, 'Admin', [P.AttachFiles, P.AddReactions, P.ManageRoles, P.ManageChannels, P.ManageMessages,
            P.CreatePublicThreads, P.ManageWebhooks, P.EmbedLinks, P.PinMessages, P.BypassSlowmode]),
        role(adminRole, 'Dirección', [P.Administrator])
    ];
    roles.forEach((role, position) => { role.position = position; });
    const users = new Map([[owner, []], [bot, [adminRole]], [member, [membersRole, extraRole]],
        [outsider, [extraRole]], [admin, [adminRole]]].map(([id, roles]) =>
        [id, { user: { id, username: 'user' + id, bot: id === bot }, roles }]));
    const guild = new Guild(client, { id: guildId, name: 'Servidor', owner_id: owner, roles, members: [...users.values()], channels: [] });
    client.guilds.cache.set(guild.id, guild);
    client.user = guild.members.cache.get(bot).user;
    const channels = [], replies = [], route = '/guilds/' + guildId;
    t.mock.method(client.rest, 'get', async url => {
        if (url === route + '/roles') return roles;
        if (url.startsWith(route + '/roles/')) return roles.find(r => r.id === url.split('/').at(-1));
        if (url === route + '/channels') return channels;
        if (url.startsWith(route + '/members/')) return users.get(url.split('/').at(-1));
        assert.fail('GET inesperado ' + url);
    });
    const post = t.mock.method(client.rest, 'post', async (url, { body }) => {
        assert.equal(url, route + '/channels');
        const data = { ...body, guild_id: guild.id, id: String(410000000000000001n + BigInt(channels.length)) };
        channels.push(data);
        return data;
    });
    const put = t.mock.method(client.rest, 'put', async url => {
        const match = new RegExp('^' + route + '/members/(\\d+)/roles/(\\d+) = { mode: 'audit', admin: adminRole };
    const app = buildBot({ store, client, ai: { ask: async () => 'Respuesta informativa' } });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    const chat = { id: '410000000000000000', send: async payload => replies.push(payload), sendTyping: async () => {}, isThread: () => false };
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    async function send(content, id = admin, extra = {}) {
        now += 3000;
        await client.listeners('messageCreate')[0]({ guild, channel: chat, member: guild.members.cache.get(id),
            author: guild.members.cache.get(id).user, content, ...extra });
        return replies.at(-1)?.content;
    }
    async function slash(question) {
        now += 3000;
        await client.listeners('interactionCreate')[0]({ isButton: () => false, isChatInputCommand: () => true,
            commandName: 'ask', guild, channel: chat, user: guild.members.cache.get(admin).user,
            options: { get: key => key === 'pregunta' ? { value: question } : null, getAttachment: () => null },
            deferReply: async () => {}, editReply: chat.send });
    }
    return { send, slash, post, put, guild, channels, roles, users, replies, cfg: store.guild(guildId), chat };
}

test('las dos órdenes de Brian crean canales con los permisos efectivos pedidos', async t => {
    const h = fixture(t);
    assert.match(await h.send(membersOrder), /Creé.*leer el historial y enviar mensajes/);
    const room = h.guild.channels.cache.get(h.channels[0].id);
    assert.equal(room.type, ChannelType.GuildText);
    assert.equal(room.name, 'miembros');
    assert.deepEqual(room.permissionsFor(member).toArray().sort(), new PermissionsBitField(allow).toArray().sort());
    assert.equal(room.permissionsFor(outsider).has(P.ViewChannel), false);
    assert.ok(room.permissionsFor(admin).has(P.ViewChannel));
    const acl = room.permissionOverwrites.cache.get(membersRole);
    assert.deepEqual(acl.allow.toArray().sort(), new PermissionsBitField(allow).toArray().sort());
    assert.ok(acl.deny.has([P.CreateInstantInvite, P.SendVoiceMessages, P.SendPolls, P.UseExternalApps, P.SendMessagesInThreads]));
    assert.deepEqual(h.replies.at(-1).allowedMentions.parse, []);

    assert.match(await h.send(adminOrder, admin), /Creé.*dueño.*Administrador/);
    const privateAdmin = h.guild.channels.cache.get(h.channels[1].id);
    assert.equal(privateAdmin.name, 'admin');
    assert.deepEqual([...privateAdmin.permissionOverwrites.cache.keys()], [guildId]);
    for (const id of [owner, admin]) assert.ok(privateAdmin.permissionsFor(id).has(P.ViewChannel));
    for (const id of [member, outsider]) assert.equal(privateAdmin.permissionsFor(id).has(P.ViewChannel), false);
    assert.equal(h.post.mock.callCount(), 2);
});

test('la mención real, >ask y /ask resuelven nombres y roles en el servidor', async t => {
    const h = fixture(t);
    await h.send('<@!' + bot + '>, abre un canal de texto #club solo para @Miembros');
    await h.send('>ask crea un canal privado llamado «Sala del clan» para el rol Miembros');
    await h.slash('¿Me puedes crear un canal privado llamado directiva solo para administradores?');
    await h.send('Timmy, haz un canal privado #charla que solo lo puedan ver miembros y el rol es <@&' +
        membersRole + '>. Solo activa leer, enviar mensajes y ver canal. Todo lo demás desactivado.');
    await h.send('Timmy, abre un canal privado llamado dirección para <@&' + adminRole + '>');
    assert.deepEqual(h.channels.map(c => c.name), ['club', 'sala-del-clan', 'directiva', 'charla', 'direccion']);
    assert.deepEqual(h.channels.map(c => c.permission_overwrites.length), [2, 2, 1, 2, 1]);
});

test('los roles ambiguos, públicos o incompatibles nunca producen un canal', async t => {
    const h = fixture(t);
    h.roles.push({ ...h.roles[1], id: '310000000000000004' });
    for (const order of ['para miembros', 'para @Miembros', 'para @Desconocido', 'para @everyone',
        'para <@&' + guildId + '>', 'para <@&999999999999999999>', 'para <@' + outsider + '>',
        'para <@&' + membersRole + '> y <@&' + extraRole + '>',
        'solo para administradores con el rol <@&' + extraRole + '>', 'solo para administradores con el rol Miembros',
        'para miembros y avisa a <@&' + extraRole + '>', 'oculto para <@&' + extraRole + '>',
        'para miembros con el rol <@&' + adminRole + '>']) {
        assert.match(await h.send('Timmy, crea un canal privado ' + order), /❌/, order);
    }
    assert.equal(h.post.mock.callCount(), 0);
    assert.match(await h.send(membersOrder), /Creé/);
});

test('un canal público con el mismo nombre conserva sus permisos', async t => {
    const h = fixture(t);
    const previous = { id: '490000000000000000', guild_id: guildId, name: 'admin', type: ChannelType.GuildText, permission_overwrites: [] };
    h.channels.push(previous);
    assert.match(await h.send(adminOrder), /Ya existe/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.deepEqual(h.channels[0].permission_overwrites, []);
});

test('comprueba al solicitante, la jerarquía configurada, el bot y el contexto antes de escribir', async t => {
    const h = fixture(t);
    assert.match(await h.send(membersOrder, outsider), /Solo los miembros con el rol Admin/);
    assert.match(await h.send(membersOrder, owner), /Solo los miembros con el rol Admin/);
    h.cfg.staffPolicy = { mode: 'audit', mod: adminRole };
    assert.match(await h.send(adminOrder, admin), /configurar el rol Admin/);
    h.cfg.staffPolicy = { mode: 'audit', admin: adminRole };
    h.users.get(admin).roles = [extraRole];
    assert.match(await h.send(adminOrder, admin), /Solo los miembros con el rol Admin/);
    h.users.get(admin).roles = [adminRole];
    h.cfg.ai = false;
    assert.match(await h.send(adminOrder), /desactivada/);
    h.cfg.ai = true;
    h.cfg.verificationTickets[h.chat.id] = {};
    assert.match(await h.send(membersOrder), /tickets e hilos/);
    delete h.cfg.verificationTickets[h.chat.id];
    assert.match(await h.send(adminOrder, owner, { guild: null }), /dentro del servidor/);
    h.users.get(bot).roles = [];
    assert.match(await h.send(adminOrder), /Gestionar canales/);
    h.users.get(bot).roles = [extraRole];
    assert.match(await h.send(membersOrder), /Discord exige.*Administrador/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.match(await h.send(adminOrder), /Creé/);
});

test('repetir la orden en paralelo crea un único canal y el fallo de Discord permite reintentar', async t => {
    const h = fixture(t);
    t.mock.method(console, 'error', () => {});
    h.post.mock.mockImplementationOnce(async () => { throw new Error('fallo de transporte'); });
    assert.match(await h.send(membersOrder), /❌/);
    assert.equal(h.channels.length, 0);
    assert.ok(h.replies.every(r => !r.content.includes('Creé')));
    await Promise.all([h.send(membersOrder), h.send(membersOrder)]);
    assert.equal(h.channels.length, 1);
    assert.ok(h.replies.some(r => r.content.includes('Ya existe')));
});

test('preguntas, citas y órdenes sin dirigirse a Timmy no disparan la creación', () => {
    for (const text of ['Crea un canal privado para @Miembros', 'Timmy no crees un canal privado para @Miembros',
        'Timmy ¿cómo creo un canal privado para @Miembros?', 'Si te digo «Timmy crea un canal privado»',
        '<@' + outsider + '> crea un canal privado para @Miembros', 'Me dijo: <@' + bot + '> crea un canal privado']) {
        assert.equal(parsePrivateChannel(text, { botId: bot, requireAddress: true }), null, text);
    }
    for (const text of ['Timmy crea un canal privado si gana @Miembros', 'Timmy crea un canal privado para @Miembros de solo lectura',
        'Timmy crea un canal privado llamado miembros solo para VIP', 'Timmy crea un canal privado para @Amigos sin permiso para escribir']) {
        assert.ok(parsePrivateChannel(text)?.problem, text);
    }
});
).exec(url);
        assert.ok(match, 'PUT inesperado ' + url);
        const data = users.get(match[1]);
        if (!data.roles.includes(match[2])) data.roles.push(match[2]);
    });
    store.guild(guildId).staffPolicy = { mode: 'audit', admin: adminRole };
    const app = buildBot({ store, client, ai: { ask: async () => 'Respuesta informativa' } });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    const chat = { id: '410000000000000000', send: async payload => replies.push(payload), sendTyping: async () => {}, isThread: () => false };
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    async function send(content, id = admin, extra = {}) {
        now += 3000;
        await client.listeners('messageCreate')[0]({ guild, channel: chat, member: guild.members.cache.get(id),
            author: guild.members.cache.get(id).user, content, ...extra });
        return replies.at(-1)?.content;
    }
    async function slash(question) {
        now += 3000;
        await client.listeners('interactionCreate')[0]({ isButton: () => false, isChatInputCommand: () => true,
            commandName: 'ask', guild, channel: chat, user: guild.members.cache.get(admin).user,
            options: { get: key => key === 'pregunta' ? { value: question } : null, getAttachment: () => null },
            deferReply: async () => {}, editReply: chat.send });
    }
    return { send, slash, post, guild, channels, roles, users, replies, cfg: store.guild(guildId), chat };
}

test('las dos órdenes de Brian crean canales con los permisos efectivos pedidos', async t => {
    const h = fixture(t);
    assert.match(await h.send(membersOrder), /Creé.*leer el historial y enviar mensajes/);
    const room = h.guild.channels.cache.get(h.channels[0].id);
    assert.equal(room.type, ChannelType.GuildText);
    assert.equal(room.name, 'miembros');
    assert.deepEqual(room.permissionsFor(member).toArray().sort(), new PermissionsBitField(allow).toArray().sort());
    assert.equal(room.permissionsFor(outsider).has(P.ViewChannel), false);
    assert.ok(room.permissionsFor(admin).has(P.ViewChannel));
    const acl = room.permissionOverwrites.cache.get(membersRole);
    assert.deepEqual(acl.allow.toArray().sort(), new PermissionsBitField(allow).toArray().sort());
    assert.ok(acl.deny.has([P.CreateInstantInvite, P.SendVoiceMessages, P.SendPolls, P.UseExternalApps, P.SendMessagesInThreads]));
    assert.deepEqual(h.replies.at(-1).allowedMentions.parse, []);

    assert.match(await h.send(adminOrder, admin), /Creé.*dueño.*Administrador/);
    const privateAdmin = h.guild.channels.cache.get(h.channels[1].id);
    assert.equal(privateAdmin.name, 'admin');
    assert.deepEqual([...privateAdmin.permissionOverwrites.cache.keys()], [guildId]);
    for (const id of [owner, admin]) assert.ok(privateAdmin.permissionsFor(id).has(P.ViewChannel));
    for (const id of [member, outsider]) assert.equal(privateAdmin.permissionsFor(id).has(P.ViewChannel), false);
    assert.equal(h.post.mock.callCount(), 2);
});

test('la mención real, >ask y /ask resuelven nombres y roles en el servidor', async t => {
    const h = fixture(t);
    await h.send('<@!' + bot + '>, abre un canal de texto #club solo para @Miembros');
    await h.send('>ask crea un canal privado llamado «Sala del clan» para el rol Miembros');
    await h.slash('¿Me puedes crear un canal privado llamado directiva solo para administradores?');
    await h.send('Timmy, haz un canal privado #charla que solo lo puedan ver miembros y el rol es <@&' +
        membersRole + '>. Solo activa leer, enviar mensajes y ver canal. Todo lo demás desactivado.');
    await h.send('Timmy, abre un canal privado llamado dirección para <@&' + adminRole + '>');
    assert.deepEqual(h.channels.map(c => c.name), ['club', 'sala-del-clan', 'directiva', 'charla', 'direccion']);
    assert.deepEqual(h.channels.map(c => c.permission_overwrites.length), [2, 2, 1, 2, 1]);
});

test('los roles ambiguos, públicos o incompatibles nunca producen un canal', async t => {
    const h = fixture(t);
    h.roles.push({ ...h.roles[1], id: '310000000000000004' });
    for (const order of ['para miembros', 'para @Miembros', 'para @Desconocido', 'para @everyone',
        'para <@&' + guildId + '>', 'para <@&999999999999999999>', 'para <@' + outsider + '>',
        'para <@&' + membersRole + '> y <@&' + extraRole + '>',
        'solo para administradores con el rol <@&' + extraRole + '>', 'solo para administradores con el rol Miembros',
        'para miembros y avisa a <@&' + extraRole + '>', 'oculto para <@&' + extraRole + '>',
        'para miembros con el rol <@&' + adminRole + '>']) {
        assert.match(await h.send('Timmy, crea un canal privado ' + order), /❌/, order);
    }
    assert.equal(h.post.mock.callCount(), 0);
    assert.match(await h.send(membersOrder), /Creé/);
});

test('un canal público con el mismo nombre conserva sus permisos', async t => {
    const h = fixture(t);
    const previous = { id: '490000000000000000', guild_id: guildId, name: 'admin', type: ChannelType.GuildText, permission_overwrites: [] };
    h.channels.push(previous);
    assert.match(await h.send(adminOrder), /Ya existe/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.deepEqual(h.channels[0].permission_overwrites, []);
});

test('comprueba al solicitante, la jerarquía configurada, el bot y el contexto antes de escribir', async t => {
    const h = fixture(t);
    assert.match(await h.send(membersOrder, outsider), /Solo los miembros con el rol Admin/);
    assert.match(await h.send(membersOrder, owner), /Solo los miembros con el rol Admin/);
    h.cfg.staffPolicy = { mode: 'audit', mod: adminRole };
    assert.match(await h.send(adminOrder, admin), /configurar el rol Admin/);
    h.cfg.staffPolicy = { mode: 'audit', admin: adminRole };
    h.users.get(admin).roles = [extraRole];
    assert.match(await h.send(adminOrder, admin), /Solo los miembros con el rol Admin/);
    h.users.get(admin).roles = [adminRole];
    h.cfg.ai = false;
    assert.match(await h.send(adminOrder), /desactivada/);
    h.cfg.ai = true;
    h.cfg.verificationTickets[h.chat.id] = {};
    assert.match(await h.send(membersOrder), /tickets e hilos/);
    delete h.cfg.verificationTickets[h.chat.id];
    assert.match(await h.send(adminOrder, owner, { guild: null }), /dentro del servidor/);
    h.users.get(bot).roles = [];
    assert.match(await h.send(adminOrder), /Gestionar canales/);
    h.users.get(bot).roles = [extraRole];
    assert.match(await h.send(membersOrder), /Discord exige.*Administrador/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.match(await h.send(adminOrder), /Creé/);
});

test('repetir la orden en paralelo crea un único canal y el fallo de Discord permite reintentar', async t => {
    const h = fixture(t);
    t.mock.method(console, 'error', () => {});
    h.post.mock.mockImplementationOnce(async () => { throw new Error('fallo de transporte'); });
    assert.match(await h.send(membersOrder), /❌/);
    assert.equal(h.channels.length, 0);
    assert.ok(h.replies.every(r => !r.content.includes('Creé')));
    await Promise.all([h.send(membersOrder), h.send(membersOrder)]);
    assert.equal(h.channels.length, 1);
    assert.ok(h.replies.some(r => r.content.includes('Ya existe')));
});

test('preguntas, citas y órdenes sin dirigirse a Timmy no disparan la creación', () => {
    for (const text of ['Crea un canal privado para @Miembros', 'Timmy no crees un canal privado para @Miembros',
        'Timmy ¿cómo creo un canal privado para @Miembros?', 'Si te digo «Timmy crea un canal privado»',
        '<@' + outsider + '> crea un canal privado para @Miembros', 'Me dijo: <@' + bot + '> crea un canal privado']) {
        assert.equal(parsePrivateChannel(text, { botId: bot, requireAddress: true }), null, text);
    }
    for (const text of ['Timmy crea un canal privado si gana @Miembros', 'Timmy crea un canal privado para @Miembros de solo lectura',
        'Timmy crea un canal privado llamado miembros solo para VIP', 'Timmy crea un canal privado para @Amigos sin permiso para escribir']) {
        assert.ok(parsePrivateChannel(text)?.problem, text);
    }
});

test('natural role assignment requires the configured Admin and preserves hierarchy', async t => {
    const h = fixture(t);
    const role = '<@&' + membersRole + '>';
    const self = '<@' + bot + '> dame el role ' + role;
    assert.match(await h.send(self, outsider), /Solo los miembros con el rol Admin/);
    assert.match(await h.send(self, owner), /Solo los miembros con el rol Admin/);
    assert.equal(h.put.mock.callCount(), 0);
    assert.match(await h.send(self), /Asignado.*correctamente/);
    assert.ok(h.users.get(admin).roles.includes(membersRole));
    assert.match(await h.send('Oye Timmy, dale el rol ' + role + ' a <@' + outsider + '>'), /Asignado.*correctamente/);
    assert.ok(h.users.get(outsider).roles.includes(membersRole));
    assert.match(await h.send('>ask dame el rol <@&' + adminRole + '>'), /❌/);
    assert.match(await h.send('Timmy, dale el rol ' + role + ' a <@' + owner + '>'), /❌/);
    assert.equal(h.put.mock.callCount(), 2);
});
