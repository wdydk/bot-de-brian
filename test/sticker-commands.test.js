'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Collection, PermissionsBitField } = require('discord.js');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { attachment } = require('../src/social-gifs');
const { create } = require('../src/expression-import');

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-sticker-'));
    const replies = [], uploads = [];
    const user = { id: '210000000000000001' };
    const owner = { id: user.id, user, permissions: new PermissionsBitField(['Administrator']) };
    const bot = { id: '210000000000000002', bot: true };
    const me = { id: bot.id, user: bot, permissions: new PermissionsBitField(['CreateGuildExpressions']) };
    const guild = {
        id: '110000000000000001', ownerId: user.id,
        members: { me, fetchMe: async () => me, fetch: async () => owner },
        stickers: { create: async data => {
            uploads.push(data);
            return { id: '510000000000000003', name: data.name };
        } }
    };
    const channel = { id: '310000000000000001', send: async data => replies.push(data.content), permissionsFor: m => m.permissions };
    const file = { id: '510000000000000001', name: 'timmy-referencia.gif', contentType: 'image/gif' };
    file.url = 'https://cdn.discordapp.com/attachments/' + channel.id + '/' + file.id + '/' + file.name;
    const download = t.mock.method(globalThis, 'fetch', async url => {
        assert.equal(String(url), file.url);
        return new Response(attachment('hug').attachment);
    });
    const client = Object.assign(new EventEmitter(), { user: bot, destroy() {} });
    const app = buildBot({ client, store: new Store(dir) });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    function checkUpload() {
        assert.equal(uploads.length, 1, replies.join('\n'));
        assert.equal(download.mock.callCount(), 1);
        assert.equal(uploads[0].name, 'olashy');
        assert.equal(uploads[0].tags, '😳');
        const bytes = uploads[0].file.attachment;
        assert.ok(bytes.length <= 512 * 1024);
        assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert.equal(bytes.readUInt32BE(16), 320);
        assert.equal(bytes.readUInt32BE(20), 320);
        const animation = bytes.indexOf('acTL');
        assert.ok(animation > 0 && bytes.readUInt32BE(animation + 4) > 1 && bytes.includes('fdAT'));
        assert.match(replies.at(-1), /Sticker creado.*olashy/i);
    }
    return { client, guild, channel, user, owner, file, checkUpload, download, uploads };
}

test('>stealsticker olashy 😳 al responder al GIF de Timmy conserva la animación y la etiqueta', async t => {
    const { client, guild, channel, user, owner, file, checkUpload } = setup(t);
    const quote = { id: '510000000000000002', author: client.user, guild, channelId: channel.id,
        attachments: new Collection([[file.id, file]]) };
    await client.listeners('messageCreate')[0]({
        guild, channel, author: user, member: owner, content: '>stealsticker olashy 😳',
        attachments: new Collection(), reference: { messageId: quote.id, type: 0 }, fetchReference: async () => quote
    });
    checkUpload();
});

test('/server stealsticker acepta un GIF adjunto y un emoji Unicode como etiqueta', async t => {
    const { client, guild, channel, user, owner, file, checkUpload } = setup(t);
    const values = { nombre: 'olashy', emoji: '😳', imagen: file.id };
    await client.listeners('interactionCreate')[0]({
        guild, guildId: guild.id, channel, channelId: channel.id, user, member: owner,
        commandName: 'server', isButton: () => false, isChatInputCommand: () => true,
        options: { getSubcommand: () => 'stealsticker', get: name => ({ value: values[name] }),
            getString: name => values[name], getAttachment: name => name === 'imagen' ? file : null },
        async deferReply() { this.deferred = true; }, editReply: channel.send
    });
    checkUpload();
});

test('la etiqueta es opcional y admite secuencias Unicode completas sin sustituir el archivo', async t => {
    const { guild, channel, user, file, uploads } = setup(t);
    const ctx = { guild, channel, user, source: { attachments: new Collection([[file.id, file]]) }, reply() {} };
    for (const [input, expected] of [[undefined, 'smile'], ['👍🏽', '👍🏽'], ['👩‍💻', '👩‍💻'], ['❤', '❤️']]) {
        await create(ctx, {}, 'sticker', 'saludo', input, async () => {});
        assert.equal(uploads.at(-1).tags, expected);
    }
});

test('el emoji personalizado sigue sirviendo como imagen de origen para el sticker', async t => {
    const { guild, channel, user, download, uploads } = setup(t);
    download.mock.mockImplementation(async url => {
        assert.equal(String(url), 'https://cdn.discordapp.com/emojis/510000000000000006.gif');
        return new Response(attachment('hug').attachment);
    });
    await create({ guild, channel, user, source: {}, reply() {} }, {}, 'sticker', 'saludo',
        '<a:hola:510000000000000006>', async () => {});
    assert.equal(download.mock.callCount(), 1);
    assert.equal(uploads[0].tags, 'smile');
});

test('rechaza etiquetas ambiguas, un emoji sin archivo y una respuesta de otro canal antes de descargar', async t => {
    const { guild, channel, user, file, download, uploads } = setup(t);
    const ctx = { guild, channel, user, source: {} };
    const run = (input, type = 'sticker') => create(ctx, {}, type, 'saludo', input, async () => {});
    await assert.rejects(run('😳'), /Adjunta un GIF/);
    await assert.rejects(run('😳', 'emoji'), /emoji personalizado/);
    ctx.source = { reference: { messageId: 'ref' }, fetchReference: async () => ({
        guild, channelId: 'otro', attachments: new Collection([[file.id, file]])
    }) };
    await assert.rejects(run('😳'), /Adjunta un GIF/);
    ctx.source = { attachments: new Collection([[file.id, file]]) };
    for (const input of ['😳😳', 'hola', '😳 hola', '<:hola:510000000000000006> 😳']) {
        await assert.rejects(run(input), /un solo emoji/);
    }
    assert.equal(download.mock.callCount(), 0);
    assert.equal(uploads.length, 0);
});
