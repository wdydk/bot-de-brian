'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { ChannelType, Collection, PermissionsBitField } = require('discord.js');
const { Store } = require('../src/core');
const { Tickets } = require('../src/tickets');
const { ExtraTickets } = require('../src/extra-tickets');
const { Verification } = require('../src/verification');
const { P } = require('../src/permissions');

const noop = async () => {};
function fixture(t, count = 1) {
    const directory = fs.mkdtempSync(join(tmpdir(), 'timmy-transcript-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const store = new Store(directory);
    const tickets = new Tickets({}, store, noop);
    const member = { id: '42', permissions: new PermissionsBitField(), roles: { cache: new Collection() } };
    const bot = { id: '43', permissions: new PermissionsBitField(P.Administrator) };
    const guild = { id: '44', members: { me: bot, fetch: async () => member, fetchMe: async () => bot } };
    const channel = { id: '45', name: 'ayuda', guild, type: ChannelType.GuildText, permissionsFor: m => m.permissions };
    const filename = join(tickets.directory, channel.id + '.txt');
    const history = Array.from({length: count}, (_, n) => ({
        id: String(n + 1), createdTimestamp: n, author: { tag: 'Miembro', id: member.id },
        content: 'mensaje ' + (n + 1), embeds: [], attachments: new Collection()
    }));
    channel.messages = {
        async fetch({before, limit, cache}) {
            assert.equal(cache, false);
            const end = before ? Number(before) - 1 : history.length;
            const batch = history.slice(Math.max(0, end - limit), end).reverse();
            return new Collection(batch.map(m => [m.id, m]));
        }
    };
    channel.delete = async () => {
        assert.ok(fs.statSync(filename).isFile(), 'el archivo debe existir antes del borrado');
        channel.deleted = true;
    };
    guild.channels = { fetch: async () => channel };
    store.data.tickets[channel.id] = { guildId: guild.id, ownerId: member.id };
    const confirm = () => tickets.handle({ guild, guildId: guild.id, channel, channelId: channel.id, user: member,
        customId: 'tm:ticket:confirm:' + member.id, isStringSelectMenu: () => false,
        isModalSubmit: () => false, isButton: () => true, editReply: noop, deferReply: noop });
    return { store, tickets, guild, channel, history, filename, confirm };
}

test('descarga y cierre recuperan más de mil mensajes en orden y el formulario de un ticket anterior', async t => {
    const { store, tickets, channel, history, filename, confirm } = fixture(t, 1001);
    const fetch = channel.messages.fetch;
    channel.messages.fetch = arg => fetch({...arg, limit: Math.min(85, arg.limit)});
    const summary = 'á'.repeat(1129) + 'fin';
    store.data.tickets[channel.id].summary = summary;
    history[0].embeds = [{ title: 'Solicitud', description: summary.slice(0, 1000) }];
    history[0].attachments.set('adjunto', { name: 'prueba.png', url: 'https://ejemplo.test/prueba' });
    const manual = await tickets.transcript(channel);
    await confirm();
    assert.ok(channel.deleted);
    assert.equal(tickets.get(channel.id), undefined);
    assert.deepEqual(fs.readdirSync(tickets.directory), [channel.id + '.txt']);
    if (process.platform !== 'win32') assert.equal(fs.statSync(filename).mode & 0o777, 0o600);
    for (const text of [manual.toString(), fs.readFileSync(filename, 'utf8')]) {
        assert.ok(text.includes(summary));
        assert.ok(text.includes('Adjunto: prueba.png https://ejemplo.test/prueba'));
        assert.deepEqual(text.match(/^mensaje \d+$/gm), history.map(m => m.content));
    }
});

test('las tres tarjetas muestran las tres respuestas máximas del formulario extra', async t => {
    const panelId = '11111111-1111-4111-8111-111111111111';
    const panel = { role: '46', category: '47', channel: '48', title: 'Ayuda', reasons: ['M'.repeat(80)],
        questions: ['A', 'B', 'C'].map(s => s.repeat(45)) };
    const answers = ['a', 'b', 'c'].map(s => s.repeat(300));
    const expected = 'Motivo: ' + panel.reasons[0] + '\n' + panel.questions.map((q, n) => q + ': ' + answers[n]).join('\n');
    assert.equal(expected.length, 1132);
    for (const theme of ['clasico', 'compacto', 'guiado']) {
        const {store, tickets, guild, channel} = fixture(t);
        delete store.data.tickets[channel.id];
        store.patchGuild(guild.id, {ticketOpeningTheme: theme, extraTicketPanels: {[panelId]: panel}});
        guild.roles = { everyone: { permissions: new PermissionsBitField() },
            fetch: async id => ({id, permissions: new PermissionsBitField()}) };
        guild.channels = {
            fetch: async id => ({id, type: ChannelType.GuildCategory, permissionsFor: () => guild.members.me.permissions}),
            create: async () => channel
        };
        let card;
        channel.send = async data => { card = data.embeds[0].toJSON(); return {id: '12'}; };
        const extra = new ExtraTickets(store, tickets);
        await extra.handle({ guild, guildId: guild.id, user: {id: '42', username: 'usuario'}, channelId: panel.channel,
            customId: 'tm:extra:form:' + panelId + ':0', isModalSubmit: () => true, editReply: noop,
            deferReply: noop, fields: {getTextInputValue: key => answers[Number(key.slice(1))]} });
        assert.ok(card.description.includes(expected), theme);
        assert.equal(tickets.get(channel.id).summary, expected);
    }
});

test('una descarga demasiado grande avisa y el cierre guarda todas las páginas', async t => {
    const { tickets, channel, history, filename, confirm } = fixture(t, 1800);
    const text = 'á'.repeat(3000);
    for (const m of history) m.content = text;
    await assert.rejects(tickets.transcript(channel), /10 MiB/);
    assert.ok(!channel.deleted);
    await confirm();
    assert.ok(fs.statSync(filename).size > 10 * 1024 * 1024);
    assert.ok(channel.deleted);
});

test('no borra el ticket ante historial vacío, sin permisos, incompleto o repetido', async t => {
    const { channel, tickets, filename, confirm } = fixture(t, 100);
    fs.writeFileSync(filename, 'anterior');
    const fetch = channel.messages.fetch;
    for (const [read, expected] of [
        [async () => new Collection(), /historial/],
        [arg => arg.before ? Promise.reject(new Error('sin red')) : fetch(arg), /sin red/],
        [arg => fetch({...arg, before: null}), /página repetida/]
    ]) {
        channel.messages.fetch = read;
        await assert.rejects(confirm(), expected);
    }
    channel.permissionsFor = () => new PermissionsBitField(P.ViewChannel);
    await assert.rejects(confirm(), /leer su historial/);
    assert.ok(tickets.get(channel.id));
    assert.ok(!channel.deleted);
    assert.equal(fs.readFileSync(filename, 'utf8'), 'anterior');
    assert.deepEqual(fs.readdirSync(tickets.directory), [channel.id + '.txt']);
});

test('un archivo sin publicar o un mensaje nuevo impide el borrado hasta reintentar', async t => {
    const { channel, history, tickets, filename, confirm } = fixture(t);
    fs.mkdirSync(filename);
    await assert.rejects(confirm(), error => ['EISDIR', 'EPERM', 'EACCES'].includes(error.code));
    assert.ok(!channel.deleted);
    assert.ok(tickets.get(channel.id));
    fs.rmdirSync(filename);
    const fetch = channel.messages.fetch;
    channel.messages.fetch = async arg => {
        if (arg.limit === 1) history.push({...history[0], id: '2', content: 'respuesta nueva'});
        return fetch(arg);
    };
    await assert.rejects(confirm(), /historial cambió/);
    assert.ok(!channel.deleted);
    assert.ok(tickets.get(channel.id));
    channel.messages.fetch = fetch;
    await confirm();
    assert.ok(channel.deleted);
    assert.match(fs.readFileSync(filename, 'utf8'), /respuesta nueva/);
});

test('la verificación automática conserva la solicitud si falla el archivo y reintenta', async t => {
    const { channel, store, guild, tickets, filename } = fixture(t, 1002);
    delete store.data.tickets[channel.id];
    const now = Date.now();
    store.patchGuild(guild.id, {verification: {enabled: true, autoClose: true},
        verificationTickets: {[channel.id]: {userId: '42', status: 'aprobada', closeAt: now}}});
    const verify = new Verification(store, tickets, noop);
    fs.mkdirSync(filename);
    await verify.sweep(guild, now);
    assert.ok(!channel.deleted);
    assert.equal(store.guild(guild.id).verificationTickets[channel.id].closeAt, now + 300000);
    fs.rmdirSync(filename);
    await verify.sweep(guild, now + 300000);
    assert.ok(channel.deleted);
    assert.equal(store.guild(guild.id).verificationTickets[channel.id], undefined);
    assert.equal(fs.readFileSync(filename, 'utf8').match(/^mensaje \d+$/gm).length, 1002);
});
