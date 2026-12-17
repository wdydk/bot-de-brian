'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Client, Guild, ChannelType, PermissionsBitField } = require('discord.js');
const { buildBot } = require('../index');
const { Store, ExpiringCache } = require('../src/core');
const { P } = require('../src/permissions');
const { parsePrivateChannel } = require('../src/private-channels');

const guildId = '110000000000000001', owner = '210000000000000001', bot = '210000000000000002';
const member = '210000000000000003', outsider = '210000000000000004', admin = '210000000000000005';
const membersRole = '310000000000000001', extraRole = '310000000000000002', adminRole = '310000000000000003';
const membersOrder = 'Timmy haz un canal privado que solo lo puedan ver miembros el rol es <@&' + membersRole + '>';
const adminOrder = 'Oye Timmy créame un canal admin y que sea privado y solo tenga el permiso de admin';
const allow = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages];

// Real discord.js channel creation, serialization and permission calculation. Only the HTTP transport is simulated.
function fixture(t, ai = { ask: async () => 'Respuesta informativa' }) {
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
        if (url.startsWith('/channels/')) return structuredClone(channels.find(c => url.endsWith('/' + c.id)));
        if (url.startsWith(route + '/members/')) return users.get(url.split('/').at(-1));
        assert.fail('GET inesperado ' + url);
    });
    const post = t.mock.method(client.rest, 'post', async (url, { body }) => {
        if (url === '/channels/410000000000000000/messages') {
            return { id: '610000000000000001', channel_id: '410000000000000000',
                author: users.get(bot).user, content: '', type: 0, embeds: body.embeds };
        }
        if (url === route + '/roles') {
            const data = role('310000000000000004', body.name, body.permissions);
            roles.push(data);
            return data;
        }
        assert.equal(url, route + '/channels');
        const data = { ...body, guild_id: guild.id, id: String(410000000000000001n + BigInt(channels.length)) };
        channels.push(data);
        return data;
    });
    const put = t.mock.method(client.rest, 'put', async url => {
        const match = new RegExp('^' + route + '/members/(\\d+)/roles/(\\d+)$').exec(url);
        assert.ok(match, 'PUT inesperado ' + url);
        const data = users.get(match[1]);
        if (!data.roles.includes(match[2])) data.roles.push(match[2]);
    });
    store.guild(guildId).staffPolicy = { mode: 'audit', admin: adminRole };
    const app = buildBot({ store, client, ai });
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
    return { send, slash, post, put, guild, channels, roles, users, replies, cfg: store.guild(guildId), chat,
        advance(ms) { now += ms; } };
}

const setupRequest = 'Puedes crearme un catálogo hasta arriba y crear dos canales llamados «entrada» y «salida» en una categoría privada y también créame un role llamado «si» que pueda leer y escribir sin mandar fotos';

function dialogue(t, answers) {
    const requests = [], ask = t.mock.fn(async () => 'Respuesta informativa');
    const h = fixture(t, { available: true, active: 0, cooldown: new ExpiringCache(8000), ask,
        async generate({ contents }) {
            requests.push(JSON.parse(contents));
            const result = answers.shift();
            return { text: JSON.stringify(typeof result === 'string' ? { kind: 'clarify', message: result } : result) };
        } });
    h.chat.send = async payload => {
        if (typeof payload === 'string') payload = { content: payload };
        const sent = { ...payload, id: String(510000000000000001n + BigInt(h.replies.length)),
            author: { id: bot }, channelId: h.chat.id, async edit(data) { return Object.assign(this, data); } };
        h.replies.push(sent);
        return sent;
    };
    const greeting = { id: '510000000000000000', author: { id: bot }, channelId: h.chat.id, content: '¡Hola!' };
    async function reply(content, quote = h.replies.at(-1) || greeting, user = admin, channel = h.chat) {
        h.advance(10000);
        await h.send(content, user, { channel, reference: { messageId: quote.id }, fetchReference: async () => quote });
        return h.replies.at(-1);
    }
    return { ...h, requests, ask, reply, greeting };
}

test('las aclaraciones se acumulan y solo el autor puede confirmar la vista previa una vez', async t => {
    const questions = ['¿Texto o voz?', '¿Doy acceso al rol «si» sin adjuntos?',
        '¿Cómo llamo a la categoría?', '¿Qué nombre pongo a la categoría privada?'];
    const permissions = ['ViewChannel', 'ReadMessageHistory', 'SendMessages'];
    const channel = { type: 'create_channel', visibility: 'private', access: [{ role: 'si', permissions, denyAttachments: true }] };
    const h = dialogue(t, [...questions, { kind: 'plan', actions: [
        { type: 'create_role', name: 'si', permissions: [] },
        { ...channel, name: '##^', channelType: 'category', position: 'top' },
        ...['bienvenido', 'despedida'].map(name => ({ ...channel, name, channelType: 'text', category: '##^' }))
    ] }]);
    const answers = ['Texto', 'Si confirmar', 'Créalos', 'una categoría llamada ##^ y dos canales llamados bienvenido y despedida'];
    let message = await h.reply(setupRequest);
    assert.deepEqual(h.requests, [{ request: setupRequest }]);
    for (const [index, answer] of answers.entries()) {
        assert.ok(message.content?.includes(questions[index]), message.content);
        message = await h.reply(answer);
    }
    assert.deepEqual(h.requests.at(-1), { request: setupRequest,
        clarifications: answers.map((answer, i) => ({ question: questions[i], answer })) });
    assert.match(message.embeds[0].toJSON().description, /si[\s\S]*##\^[\s\S]*bienvenido[\s\S]*despedida/);
    assert.equal(message.components[0].toJSON().components[0].label, 'Ejecutar plan');
    assert.match((await h.reply('Créalos', message, owner)).content, /otra persona/);
    assert.equal(h.ask.mock.callCount(), 0);
    assert.equal(h.requests.length, 5);
    assert.equal(h.post.mock.callCount(), 0);

    const customId = message.components[0].toJSON().components[0].custom_id;
    async function press(user) {
        let response;
        const capture = async data => { response = data; };
        await h.guild.client.listeners('interactionCreate')[0]({
            isButton: () => true, customId, guild: h.guild, guildId, channel: h.chat, channelId: h.chat.id,
            user: h.guild.members.cache.get(user).user, deferUpdate: async () => {}, reply: capture, editReply: capture
        });
        return response;
    }
    assert.match((await press(owner)).content, /otra persona/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.equal((await press(admin)).embeds[0].toJSON().title, 'Plan aplicado');
    assert.deepEqual(h.channels.map(c => c.name), ['##^', 'bienvenido', 'despedida']);
    assert.match((await press(admin)).content, /caducó/);
    assert.equal(h.post.mock.callCount(), 4);
});

test('la vista previa acepta confirmación escrita, rechaza cambios de autor y se consume una sola vez', async t => {
    const makePlan = name => ({ kind: 'plan', actions: [
        { type: 'create_channel', channelType: 'text', visibility: 'private', name, access: [] }
    ] });
    const h = dialogue(t, [makePlan('uno'), makePlan('dos'), makePlan('tres'), makePlan('cuatro')]);
    const preview = await h.reply(setupRequest);
    assert.match((await h.reply('Créalos', preview, owner)).content, /otra persona/);
    assert.equal(h.post.mock.callCount(), 0);
    assert.equal((await h.reply('Créalos', preview)).embeds[0].toJSON().title, 'Plan aplicado');
    assert.match((await h.reply('Confirmo', preview)).content, /no está activo/);
    const next = await h.reply(setupRequest, h.greeting);
    assert.equal((await h.reply('Sí, confirmar', next)).embeds[0].toJSON().title, 'Plan aplicado');
    const third = await h.reply(setupRequest, h.greeting);
    assert.match((await h.reply('cancelar', third)).content, /cancelado/);
    assert.match((await h.reply('confirmo', third)).content, /no está activo/);
    const last = await h.reply(setupRequest, h.greeting);
    h.advance(121000);
    assert.match((await h.reply('confirmo', last)).content, /no está activo/);
    assert.deepEqual(h.channels.map(c => c.name), ['uno', 'dos']);
    assert.equal(h.ask.mock.callCount(), 0);
});

function existingChannels(t) {
    const h = dialogue(t, ['¿Qué nombre quieres para la categoría?']);
    const writes = [];
    const ids = ['bienvenidas', 'despedidas', 'logs', 'bienvenido', 'despedida'].map((name, i) => {
        const id = i === 2 ? h.chat.id : String(420000000000000000n + BigInt(i));
        h.channels.push({ id, name, type: ChannelType.GuildText, guild_id: guildId, permission_overwrites: [] });
        return id;
    });
    h.cfg.logChannel = ids[2];
    h.guild.client.rest.patch = async (url, { body }) => {
        const ch = h.channels.find(c => url === '/channels/' + c.id);
        writes.push(ch.id);
        if (body.permission_overwrites) ch.permission_overwrites = body.permission_overwrites;
        if (body.name) ch.name = body.name;
        return structuredClone(ch);
    };
    const order = '<@' + bot + '> hazme privado el canal <#' + ids[0] + '> y el canal <#' + ids[1] + '> y en canal <#' + ids[2] + '>';
    return { ...h, ids, writes, order };
}

test('órdenes exactas de rol sin permisos y cambio de nombre por mención funcionan directamente', async t => {
    const h = existingChannels(t);
    await h.send('Timmy, créame un rol llamado Ayudante sin permisos');
    assert.equal(h.roles.at(-1).name, 'Ayudante');
    assert.equal(BigInt(h.roles.at(-1).permissions), 0n);
    await h.send('Timmy, renombra el canal <#' + h.ids[0] + '> a entradas');
    assert.equal(h.channels[0].name, 'entradas');
    assert.deepEqual(h.writes, [h.ids[0]]);
    assert.equal(h.requests.length, 0);
    assert.equal(h.ask.mock.callCount(), 0);
});

test('una orden nueva reemplaza el borrador anterior y resuelve los tres canales de la captura sin IA', async t => {
    const h = existingChannels(t);
    const old = await h.reply(setupRequest);
    await h.send(h.order);
    const question = h.replies.at(-1);
    assert.equal(h.writes.length, 0);
    for (const id of h.ids.slice(0,3)) assert.ok(question.content.includes('<#' + id + '>'));
    assert.doesNotMatch(question.content, /categoría/);
    const answer = await h.reply('Hacerlos privado solo que lo vean admins y dueños', question);
    assert.match(answer.content, /Hice privados/);
    assert.match((await h.reply('Confirmo hacerlos privados', answer)).content, /Ya procesé/);
    assert.equal(h.ask.mock.callCount(), 0);
    assert.equal(h.requests.length, 1);
    await h.reply('Confirmo hacerlos privados', old);
    assert.deepEqual(h.writes, h.ids.slice(0,3));
    assert.deepEqual(h.post.mock.calls.map(call => call.arguments[0]), ['/channels/' + h.chat.id + '/messages']);
    for (const id of h.writes) {
        const ch = h.guild.channels.cache.get(id);
        assert.equal(ch.permissionsFor(member).has(P.ViewChannel), false);
        assert.equal(ch.permissionsFor(admin).has(P.ViewChannel), true);
    }
});

test('una sola frase cambia solo los destinos indicados, también por /ask y sin repetir escrituras', async t => {
    const h = existingChannels(t);
    const command = 'haz privados #bienvenidas, #despedidas y #logs solo para admins y dueños';
    assert.match(await h.send('Timmy, ' + command), /Hice privados/);
    await h.slash(command);
    assert.match(h.replies.at(-1).content, /ya tenían/);
    assert.deepEqual(h.writes, h.ids.slice(0,3));
    assert.equal(h.requests.length, 0);
    assert.equal(h.ask.mock.callCount(), 0);
});

test('el cambio requiere autorización y una respuesta a la solicitud precisa, vigente y sin ambigüedad', async t => {
    const h = existingChannels(t);
    assert.match(await h.send(h.order, outsider), /Admin/);
    await h.send(h.order);
    const first = h.replies.at(-1);
    await h.reply('Solo admins', first, owner);
    await h.reply('Solo admins', h.greeting);
    await h.reply('Cancelar', first);
    await h.reply('Solo admins', first);
    await h.send(h.order);
    const second = h.replies.at(-1);
    h.advance(300001);
    await h.reply('Confirmo hacerlos privados', second);
    h.channels[3].name = 'bienvenidas';
    assert.match(await h.send('Timmy haz privados #logs y #bienvenidas solo para admins'), /varios canales/);
    assert.match(await h.send('Timmy haz privados #logs y #inventado solo para admins'), /No encontré/);
    await h.send(h.order);
    h.channels[0].name = 'nuevo';
    assert.match((await h.reply('Solo admins')).content, /cambió de nombre/);
    assert.deepEqual(h.writes, []);
});

test('una respuesta rápida respeta la pausa y una consulta intermedia conserva la pregunta pendiente', async t => {
    const h = dialogue(t, ['¿Texto o voz?', { kind: 'question', message: 'Un canal de voz admite audio.' }, '¿Qué nombre?']);
    const question = await h.reply(setupRequest);
    const pause = t.mock.method(require('node:timers/promises'), 'setTimeout', async ms => h.advance(ms));
    await h.send('¿Qué es voz?', admin, { reference: { messageId: question.id }, fetchReference: async () => question });
    assert.equal(pause.mock.callCount(), 1);
    assert.match(h.replies.at(-1).content, /admite audio.*\n¿Texto o voz\?/);
    assert.match((await h.reply('Texto')).content, /¿Qué nombre/);
    assert.deepEqual(h.requests.at(-1).clarifications, [{ question: '¿Texto o voz?', answer: 'Texto' }]);
    assert.equal(h.post.mock.callCount(), 0);
});

test('solo el autor puede continuar en la última pregunta del mismo canal antes de cancelar o caducar', async t => {
    const h = dialogue(t, ['¿Texto o voz?', '¿Qué nombre?', '¿Texto o voz?']);
    const first = await h.reply(setupRequest);
    await h.reply('Texto', first, owner);
    const other = { ...h.chat, id: '410000000000000099' };
    await h.reply('Texto', { ...first, channelId: other.id }, admin, other);
    assert.equal(h.requests.length, 1);
    const second = await h.reply('Texto', first);
    assert.equal(h.requests.length, 2);
    await h.reply('Texto', first);
    assert.match((await h.reply('cancelar', second)).content, /cancel/i);
    await h.reply('Privado', second);
    assert.equal(h.requests.length, 2);
    const third = await h.reply(setupRequest, h.greeting);
    h.advance(300001);
    await h.reply('Texto', third);
    assert.equal(h.requests.length, 3);
    assert.equal(h.post.mock.callCount(), 0);
});

test('una aclaración vuelve a comprobar el rol Admin antes de consultar a la IA', async t => {
    const h = dialogue(t, ['¿Texto o voz?']);
    const question = await h.reply(setupRequest);
    h.users.get(admin).roles = [];
    const denied = await h.reply('Texto', question);
    assert.match(denied.content, /rol Admin configurado/);
    assert.equal(h.requests.length, 1);
    assert.equal(h.post.mock.callCount(), 0);
});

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
    assert.match(await h.send(membersOrder, outsider), /rol Admin configurado/);
    h.cfg.staffPolicy = { mode: 'audit', mod: adminRole };
    assert.match(await h.send(adminOrder, admin), /rol Admin configurado/);
    h.cfg.staffPolicy = { mode: 'audit', admin: adminRole };
    h.users.get(admin).roles = [extraRole];
    assert.match(await h.send(adminOrder, admin), /rol Admin configurado/);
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
    assert.match(await h.send(self, outsider), /rol Admin configurado/);
    assert.equal(h.put.mock.callCount(), 0);
    assert.match(await h.send(self), /Asignado.*correctamente/);
    assert.ok(h.users.get(admin).roles.includes(membersRole));
    assert.match(await h.send('Oye Timmy, dale el rol ' + role + ' a <@' + outsider + '>'), /Asignado.*correctamente/);
    assert.ok(h.users.get(outsider).roles.includes(membersRole));
    assert.match(await h.send('>ask dame el rol <@&' + adminRole + '>'), /❌/);
    assert.match(await h.send('Timmy, dale el rol ' + role + ' a <@' + owner + '>'), /❌/);
    assert.equal(h.put.mock.callCount(), 2);
});

test('real guild owner can create a private channel before setting up Admin roles', async t => {
    const h=fixture(t);
    h.cfg.staffPolicy={mode:'off'};
    assert.match(await h.send(adminOrder,owner),/Creé/);
    assert.equal(h.post.mock.callCount(),1);
    assert.equal(h.channels[0].name,'admin');
    assert.match(await h.send(membersOrder,outsider),/rol Admin configurado/);
    assert.equal(h.post.mock.callCount(),1);
});
