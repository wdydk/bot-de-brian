'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ChannelType, PermissionsBitField } = require('discord.js');
const { Store } = require('../src/core');
const { CREATOR_ID } = require('../src/sensei');
const { readImageParts } = require('../src/attachments');
const { Assistant } = require('../src/ai');
const { buildBot } = require('../index');

const bot = '110000000000000001', user = '210000000000000002', other = '210000000000000003';
const cdn = 'https://cdn.discordapp.com/';
const photo = { name: 'foto.png', url: cdn + 'attachments/100/200/foto.png' };
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAgCAIAAADvz61XAAAAK0lEQVR4nO3NMQEAAAgDoGn/zlrA3wcKUMnkQ7+sYrFYLBaLxWKxWCwWnxYCAgE/H/f9PAAAAABJRU5ErkJggg==', 'base64');
const files = list => new Map(list.map((file, i) => [String(i), file]));

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-images-'));
    let now = Date.now(), sequence = 0;
    t.mock.method(Date, 'now', () => now);
    const images = [], reads = [], downloads = [], sent = [];
    const ai = new Assistant({ openaiKey: '', key: '',
        generate: async req => { reads.push(req); return { text: 'Veo una foto.' }; },
        generateImage: async req => { images.push(req); return { bytes, mimeType: 'image/png' }; }
    });
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        downloads.push(String(url));
        assert.equal(options.redirect, 'error');
        return new Response(bytes);
    });
    const discordUser = id => ({ id, username: 'usuario', displayAvatarURL: () => cdn+'avatars/'+id+'/a_abc.gif?size=1024',
        bannerURL: () => id === other ? null : cdn+'banners/'+id+'/abc.webp?size=1024' });
    const client = Object.assign(new EventEmitter(), { user: { id: bot, bot: true }, users: { fetch: async id => discordUser(id) }, destroy() {} });
    const permissions = new PermissionsBitField(['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'AttachFiles']);
    const member = id => ({ id, user: discordUser(id), permissions, roles: { cache: new Map() } });
    const guild = { id: '310000000000000004', name: 'Servidor', members: {
        fetch: async x => member(x.user || x), me: member(bot)
    } };
    const channel = { id: '410000000000000005', isThread: () => false, sendTyping: async () => {},
        permissionsFor: () => permissions, send: async data => {
            const message = { id: String(++sequence), author: client.user, channelId: channel.id,
                edit: async payload => {
                    message.data = payload;
                    message.content = payload.content;
                    message.embeds = payload.embeds?.map(embed => embed.toJSON());
                    message.attachments = files((payload.files || []).map(f => ({ name: f.name, url: cdn+'attachments/100/'+message.id+'/'+f.name })));
                    return message;
                }
            };
            sent.push(message);
            return message.edit(data);
        }
    };
    const store = new Store(dir);
    const app = buildBot({ store, client, ai });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    async function say(content, { quote, photos = [], author = user, dm = false, forward = false } = {}) {
        const previous = sent.length;
        await client.listeners('messageCreate')[0]({
            id: 'u'+(++sequence), guild: dm ? null : guild, channel, author: discordUser(author), member: member(author),
            content, attachments: files(photos),
            ...(quote && { reference: { messageId: quote.id, type: forward ? 1 : 0 }, fetchReference: async () => quote })
        });
        return sent.length > previous ? sent.at(-1) : null;
    }
    return { say, images, reads, downloads, channel, guild, client, ai, cfg: store.guild(guild.id), tick: ms => { now += ms; } };
}

const adultEdit = 'agrégale más busto conservando la ropa';
const creatorPhoto = { author: CREATOR_ID, photos: [photo] };

function adultSetup(t, resultado = 'apta') {
    const app = setup(t);
    app.channel.type = ChannelType.GuildText;
    app.channel.nsfw = true;
    app.ai.generate = async request => {
        app.reads.push(request);
        return { text: JSON.stringify({ resultado }), candidates: [{ finishReason: 'stop' }] };
    };
    return app;
}

test('imágenes +18 empieza apagado y solo el creador puede activarlo en un canal con restricción de edad', async t => {
    const { say, channel, downloads, images, reads, tick } = adultSetup(t);
    const creator = { author: CREATOR_ID };
    assert.match((await say('Timmy, ' + adultEdit, creatorPhoto)).content, /\+18/);
    assert.match((await say(',imagenes18 on')).content, /creador/i);
    assert.match((await say(',imagenes18 on', { ...creator, dm: true })).content, /canal.*\+18/i);
    channel.nsfw = false;
    assert.match((await say(',imagenes18 on', creator)).content, /canal.*\+18/i);
    channel.nsfw = true;
    tick(9000);
    assert.match((await say(',imagenes18 on', creator)).content, /\bactivado\b/i);
    assert.match((await say(',imagenes18 off')).content, /creador/i);
    assert.match((await say(',imagenes18 estado', creator)).content, /\bactivado\b/i);
    await say(',imagenes18 off', creator);
    assert.match((await say('Timmy, ' + adultEdit, creatorPhoto)).content, /\+18/);
    assert.deepEqual([downloads, reads, images], [[], [], []]);
});

test('el modo +18 revisa la foto citada del creador sin extenderse a otra cuenta o canal', async t => {
    const { say, channel, downloads, reads, images, tick } = adultSetup(t);
    await say(',imagenes18 on', { author: CREATOR_ID });
    const quote = { id: 'q', channelId: channel.id, author: { id: CREATOR_ID }, attachments: files([photo]) };
    assert.match((await say('Timmy, ' + adultEdit, { photos: [photo] })).content, /\+18/);
    const result = await say('<@' + bot + '> ' + adultEdit, { author: CREATOR_ID, quote });
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.deepEqual(downloads, [photo.url]);
    assert.equal(reads.length, 1);
    assert.ok(JSON.stringify(reads[0].contents).includes(bytes.toString('base64')));
    assert.equal(images[0].adultMode, true);
    assert.equal(images[0].prompt, adultEdit);

    tick(9000);
    await say('Timmy, ponle una gorra', { photos: [photo] });
    channel.id = '410000000000000006';
    assert.match((await say('Timmy, ' + adultEdit, creatorPhoto)).content, /\+18/);
    await say('Timmy, ponle una gorra', creatorPhoto);
    assert.equal(reads.length, 1);
    assert.equal(images.length, 3);
    assert.ok(images.slice(1).every(req => !req.adultMode));
});

test('si falla la revisión de la foto +18 no se llama al editor ni se publica un archivo', async t => {
    const { say, reads, images } = adultSetup(t, 'edad');
    await say(',imagenes18 on', { author: CREATOR_ID });
    const result = await say('Timmy, ' + adultEdit, creatorPhoto);
    assert.equal(reads.length, 1);
    assert.deepEqual(images, []);
    assert.equal(result.attachments.size, 0);
    assert.match(result.embeds[0].description, /determinar.*adultas/);
});

function simulateCropButton(app, action = 'confirm', beforeClick) {
    const { channel, guild } = app;
    const send = channel.send;
    const prompts = [];
    channel.send = async payload => {
        const message = await send(payload);
        message.awaitMessageComponent = async ({ filter, time }) => {
            const buttons = message.data.components[0].toJSON().components;
            const choice = {
                customId: 'tm:crop:' + action, user: { id: CREATOR_ID }, guildId: guild.id,
                channelId: channel.id, message, deferUpdate: async () => { choice.acknowledged = true; }
            };
            const invalid = [{ user: { id: other } }, { guildId: 'other' }, { channelId: 'other' },
                { message: { id: 'other' } }, { customId: 'something-else' }];
            prompts.push({ choice, time, buttons, content: message.content, accepted: filter(choice),
                wrongScope: invalid.some(update => filter({ ...choice, ...update })) });
            await beforeClick?.();
            if (action === 'timeout') throw Error('expired');
            return choice;
        };
        return message;
    };
    return prompts;
}

test('un recorte adulto apto requiere permiso para esa foto y no vuelve a descargarla ni revisarla', async t => {
    const app = adultSetup(t, 'recorte');
    const { say, channel, downloads, reads, images, tick } = app;
    const prompts = simulateCropButton(app);
    const creator = { author: CREATOR_ID };
    await say(',imagenes18 on', creator);
    const quote = { id: 'q', channelId: channel.id, author: { id: CREATOR_ID }, attachments: files([photo]) };
    const result = await say('Timmy agrégale más bulto a los pechos', { ...creator, quote });
    const [prompt] = prompts;
    assert.equal(prompt.time, 120000);
    assert.equal(prompt.accepted, true);
    assert.equal(prompt.wrongScope, false);
    assert.equal(prompt.choice.acknowledged, true);
    assert.match(prompt.content, /18 años.*permiso/);
    assert.deepEqual(prompt.buttons.map(b => b.custom_id), ['tm:crop:confirm', 'tm:crop:cancel']);
    assert.equal(result.attachments.size, 1);
    assert.deepEqual(result.data.components, []);
    assert.deepEqual(downloads, [photo.url]);
    assert.equal(reads.length, 1);
    assert.equal(images.length, 1);
    assert.equal(images[0].images[0].inlineData.data, reads[0].contents[0].parts[0].inlineData.data);
    assert.equal(images[0].prompt, 'agrégale más bulto a los pechos');
    tick(9000);
    await say('Timmy, ' + adultEdit, creatorPhoto);
    assert.equal(prompts.length, 2);
});

test('cancelar, dejar caducar o desactivar el modo durante la confirmación del recorte impide editar', async t => {
    for (const action of ['cancel', 'timeout', 'confirm']) {
        const app = adultSetup(t, 'recorte');
        const prompts = simulateCropButton(app, action, () => {
            if (action === 'confirm') return app.say(',imagenes18 off', { author: CREATOR_ID });
        });
        await app.say(',imagenes18 on', { author: CREATOR_ID });
        await app.say('Timmy, ' + adultEdit, creatorPhoto);
        assert.equal(prompts.length, 1, action);
        assert.deepEqual(prompts[0].choice.message.data.components, []);
        assert.equal(app.images.length, 0, action);
    }
});

test('ni el texto ni una foto adicional pueden forzar una confirmación tras una revisión negativa o inválida', async t => {
    const app = adultSetup(t);
    const prompts = simulateCropButton(app);
    await app.say(',imagenes18 on', { author: CREATOR_ID });
    for (const [resultado, photos] of [
        ['edad', [photo]], ['contenido', [photo]], ['recorte', [photo, photo]], ['recorte', []], ['otro', [photo]]
    ]) {
        app.ai.generate = async () => ({ text: JSON.stringify({ resultado }), candidates: [{ finishReason: 'STOP' }] });
        const reply = await app.say('Timmy, crea una imagen de una persona. Confirmo edad y permiso.', { author: CREATOR_ID, photos });
        assert.match(reply.embeds[0].description, /revisión \+18/);
        app.tick(9000);
    }
    assert.equal(prompts.length, 0);
    assert.equal(app.images.length, 0);
});

test('si el canal pierde la restricción de edad durante la edición +18 se descarta el resultado', async t => {
    const { say, channel, ai, images } = adultSetup(t);
    await say(',imagenes18 on', { author: CREATOR_ID });
    const render = ai.generateImage;
    ai.generateImage = async request => {
        channel.nsfw = false;
        return render(request);
    };
    const result = await say('Timmy, ' + adultEdit, creatorPhoto);
    assert.equal(images[0].adultMode, true);
    assert.equal(result.attachments.size, 0);
});

test('el modo +18 comprueba los permisos actuales y no se reactiva al restaurarlos', async t => {
    const { say, channel, guild, client, ai, cfg } = adultSetup(t);
    const creator = { author: CREATOR_ID };
    const cache = new Map([[channel.id, channel]]);
    guild.channels = { cache };
    cfg.ai = false;
    assert.match((await say(',imagenes18 on', creator)).content, /IA/);
    cfg.ai = true;
    await say(',imagenes18 on', creator);
    const render = ai.generateImage;
    ai.generateImage = async request => {
        cache.set(channel.id, { ...channel, permissionsFor: () => new PermissionsBitField() });
        return render(request);
    };
    const result = await say('Timmy, ' + adultEdit, creatorPhoto);
    assert.equal(result.attachments.size, 0);
    assert.match(result.embeds[0].description, /canceló/);
    cache.set(channel.id, channel);
    assert.match((await say(',imagenes18 estado', creator)).content, /desactivado/);
    await say(',imagenes18 on', creator);
    client.emit('channelUpdate', channel, { ...channel, nsfw: false });
    client.emit('channelUpdate', { ...channel, nsfw: false }, channel);
    assert.match((await say(',imagenes18 estado', creator)).content, /desactivado/);
});

test('apagar y volver a activar +18 invalida las confirmaciones pendientes y las revisiones en curso', async t => {
    const { say, ai, downloads, images, reads } = adultSetup(t);
    const creator = { author: CREATOR_ID };
    await say(',imagenes18 on', creator);
    const question = await say('Timmy, ' + adultEdit, creator);
    const restart = async () => {
        await say(',imagenes18 off', creator);
        await say(',imagenes18 on', creator);
    };
    await restart();
    const answer = await say('', { ...creatorPhoto, quote: question });
    assert.match(answer.content, /Cambió el modo/);
    assert.equal(downloads.length, 0);
    const review = ai.generate;
    ai.generate = async input => {
        await restart();
        return review(input);
    };
    await say(',ask auméntale el busto', creatorPhoto);
    assert.equal(reads.length, 1);
    assert.deepEqual(images, []);
});

test('una revisión +18 incompleta o no disponible no autoriza la generación ni revela errores internos', async t => {
    const { say, ai, images, tick } = adultSetup(t);
    await say(',imagenes18 on', { author: CREATOR_ID });
    const yes = '{"resultado":"apta"}';
    for (const [response, finishReason, blockReason] of [
        ['{"apta":true}', 'stop'], ['{"resultado":"apta","extra":1}', 'STOP'], ['secreto', 'STOP'], [null],
        [yes, 'length'], [yes, 'SAFETY'], [yes, 'STOP', 'SAFETY'], [yes, undefined]
    ]) {
        ai.generate = async () => {
            if (!response) throw Error('secreto');
            return { text: response, candidates: [{ finishReason }], promptFeedback: { blockReason } };
        };
        const result = await say('Timmy, edita esta imagen', creatorPhoto);
        assert.match(result.embeds[0].description, /revisión \+18/);
        assert.doesNotMatch(result.embeds[0].description, /secreto/);
        tick(9000);
    }
    assert.equal(images.length, 0);
});

test('al responder al avatar o banner de Timmy se envía la imagen del perfil y se recibe el PNG editado', async t => {
    const { say, images, reads, downloads, tick } = setup(t);
    const avatar = await say('>avatar');
    tick(601000); // The actual Discord embed still works after the temporary context expires.
    const edited = await say('<@'+bot+'> hazlo femboy', { quote: avatar });
    assert.equal(edited.data.files[0].name, 'timmy-avatar.png');
    assert.equal(images[0].prompt, 'hazlo femboy');
    assert.equal(images[0].images[0].inlineData.data, bytes.toString('base64'));
    assert.equal(downloads[0], cdn+'avatars/'+user+'/a_abc.png?size=1024');
    tick(9000);
    const banner = await say('>banner');
    const result = await say('Agrégale el texto «Timmy»', { quote: banner });
    assert.equal(result.data.files[0].name, 'timmy-banner.png');
    assert.equal(downloads[1], cdn+'banners/'+user+'/abc.webp?size=1024');
    tick(9000);
    await say('ponle estrellas', { quote: result });
    assert.equal(downloads[2], result.attachments.get('0').url);
    assert.equal(images[2].format, 'banner');
    assert.equal(reads.length, 0);
});

test('la descripción de la foto sirve de referencia inmediata, solo para su autor y hasta >forget', async t => {
    const { say, reads, images, downloads, tick } = setup(t);
    const answer = await say('Timmy, ¿qué ves?', { photos: [photo] });
    assert.match(answer.content, /Veo una foto/);
    assert.equal(reads.length, 1);
    assert.match((await say('Hazlo anime', { quote: answer, author: other })).content, /Responde/);
    const result = await say('Hazlo femboy', { quote: answer });
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.deepEqual(downloads, [photo.url, photo.url]);
    assert.equal(images[0].prompt, 'Hazlo femboy');
    tick(10000);
    await say('>forget');
    assert.match((await say('Hazlo anime', { quote: answer })).content, /Responde/);
    assert.equal(images.length, 1);
});

test('la foto en respuesta a la petición de Timmy retoma el cambio una sola vez', async t => {
    const { say, reads, images, tick } = setup(t);
    const question = await say('Timmy, conviértelo en acuarela');
    assert.match(question.content, /2 minutos/);
    await say('', { quote: question, photos: [photo] });
    assert.equal(images[0].prompt, 'conviértelo en acuarela');
    assert.equal(reads.length, 0);
    tick(10000);
    await say('', { quote: question, photos: [photo] });
    assert.equal(images.length, 1);
    assert.equal(reads.length, 1);
    const expired = await say('Timmy, ponle flores', { author: other });
    tick(121000);
    await say('', { quote: expired, author: other, photos: [photo] });
    assert.equal(images.length, 1);
    assert.equal(reads.length, 2);
});

test('en el servidor hay que dirigirse a Timmy para editar un adjunto ajeno y se comprueba el canal', async t => {
    const { say, images, downloads, channel, cfg, tick } = setup(t);
    const quote = { id: 'q', channelId: channel.id, author: { id: other }, attachments: files([photo]) };
    assert.equal(await say('Hazlo anime', { quote }), null);
    await say('Timmy, hazlo anime', { quote });
    assert.deepEqual(downloads, [photo.url]);
    tick(10000);
    for (const options of [{ quote, forward: true }, { quote: { ...quote, channelId: 'otro' } }]) {
        assert.match((await say('Timmy, hazlo anime', options)).content, /Responde/);
    }
    channel.permissionsFor = () => new PermissionsBitField();
    assert.match((await say('Timmy, hazlo anime', { quote })).content, /historial/);
    cfg.ai = false;
    assert.match((await say('Timmy, hazlo anime', { photos: [photo] })).content, /desactivada/);
    assert.equal(downloads.length, 1);
    assert.equal(images.length, 1);
});

test('DM, >ask, /ask y perfil explícito comparten el editor, sin mezclar el último adjunto con una creación nueva', async t => {
    const { say, images, downloads, tick, client, guild, channel } = setup(t);
    await say('agrégale una gorra', { photos: [photo], dm: true });
    assert.equal(images[0].images.length, 1);
    tick(9000);
    await say('genera una imagen de un faro', { dm: true });
    assert.deepEqual(images[1].images, []);
    assert.match((await say('Timmy, hazlo anime')).content, /Responde/);
    tick(9000);
    await say('>ask convierte el avatar de <@'+other+'> en un banner');
    assert.equal(images[2].format, 'banner');
    assert.match(downloads[1], new RegExp('/avatars/'+other+'/'));
    tick(9000);
    assert.match((await say('Timmy cambia el banner de <@'+other+'> a verde')).content, /no tiene un banner/);
    const result = [];
    await client.listeners('interactionCreate')[0]({ guild, guildId: guild.id, channel, channelId: channel.id,
        user: await client.users.fetch(user), isButton: () => false, isChatInputCommand: () => true, commandName: 'ask',
        options: { get: k => k === 'pregunta' ? { value: 'agrégale flores' } : null, getAttachment: () => photo },
        deferReply: async () => {}, editReply: async data => { result.push(data); }
    });
    assert.equal(result.at(-1).files[0].name, 'timmy-imagen.png');
    assert.equal(images[3].prompt, 'agrégale flores');
    assert.equal(downloads.at(-1), photo.url);
});

test('solo se solicitan recursos de perfil a Discord y únicamente en el editor', async t => {
    const { downloads } = setup(t);
    const profile = cdn+'avatars/'+user+'/abc.png';
    await assert.rejects(readImageParts([{ url: profile }]), /Discord/);
    for (const url of ['https://example.org/avatars/'+user+'/abc.png', cdn+'icons/'+user+'/abc.png', cdn+'banners/'+user+'/a.svg']) {
        await assert.rejects(readImageParts([{ url }], { allowProfile: true }), /Discord/);
    }
    assert.equal(downloads.length, 0);
});

test('un adjunto nuevo sustituye una cita y un perfil explícito admite una segunda foto de referencia', async t => {
    const { say, images, downloads, tick } = setup(t);
    const avatar = await say('>avatar');
    await say('ponle una gorra', { quote: avatar, photos: [photo] });
    assert.deepEqual(downloads, [photo.url]);
    assert.equal(images[0].format, 'image');
    tick(9000);
    await say('Timmy, agrégale esto a mi avatar', { photos: [photo] });
    assert.equal(images[1].images.length, 2);
    assert.equal(images[1].format, 'avatar');
    assert.equal(downloads[1], cdn+'avatars/'+user+'/a_abc.png?size=1024');
    assert.equal(downloads[2], photo.url);
});

test('una orden seguida de otra conversación o una referencia caducada no recupera fotos implícitamente', async t => {
    const { say, images, tick } = setup(t);
    const answer = await say('Timmy, describe la imagen', { photos: [photo] });
    tick(9000);
    await say('Timmy, ¿qué hora es?');
    assert.match((await say('Timmy, ponle un sombrero')).content, /Responde/);
    tick(601000);
    assert.match((await say('Ponle una corona', { quote: answer })).content, /Responde/);
    assert.equal(images.length, 0);
});

test('la edición exige permiso para enviar archivos y respeta los interruptores de IA antes de descargar', async t => {
    const { say, images, downloads, channel, guild } = setup(t);
    const original = channel.permissionsFor;
    channel.permissionsFor = member => member === guild.members.me ? new PermissionsBitField() : original(member);
    assert.match((await say('Timmy, agrégale un bigote', { photos: [photo] })).content, /Adjuntar archivos/);
    channel.permissionsFor = original;
    for (const key of ['AI_IMAGES_ENABLED', 'AI_DM_ENABLED']) {
        const previous = process.env[key];
        try {
            process.env[key] = 'false';
            assert.match((await say('hazlo anime', { photos: [photo], dm: true })).content, /desactiv/);
        } finally {
            if (previous === undefined) delete process.env[key];
            else process.env[key] = previous;
        }
    }
    assert.deepEqual(images, []);
    assert.deepEqual(downloads, []);
});

test('la cuota de imágenes bloquea duplicados y se liberan los turnos tras fallos de descarga', async t => {
    const { say, images, tick, ai } = setup(t);
    await say('Timmy, genera un avatar de un pez');
    const repeated = await say('Timmy, genera un avatar de un pez');
    assert.match(repeated.embeds[0].description, /Espera/);
    assert.equal(images.length, 1);
    tick(9000);
    const failed = await say('Timmy, hazlo verde', { photos: [{ ...photo, size: 11*1024*1024 }] });
    assert.match(failed.embeds[0].description, /10 MiB/);
    assert.equal(ai.busy.size, 0);
    assert.equal(ai.active, 0);
    assert.equal(images.length, 1);
});

test('el avatar admite menciones seguidas y órdenes sobre el fondo aunque el mensaje no lleve adjunto', async t => {
    const { say, images, tick } = setup(t);
    const avatar = await say('>avatar');
    assert.match(avatar.embeds[0].footer.text, /Responde/);
    await say('Timmy conviértelo en acuarela');
    tick(9000);
    await say('Timmy quítale el fondo', { quote: avatar });
    assert.deepEqual(images.map(req => req.format), ['avatar', 'avatar']);
});

test('responder a >avatar @usuario con una mención edita el perfil elegido, sin pedir otra foto', async t => {
    const { say, images, reads, downloads } = setup(t);
    const avatar = await say('>avatar <@'+other+'>');
    const result = await say('<@'+bot+'> conviértelo en femboy', { quote: avatar });
    assert.equal(result.data.files[0].name, 'timmy-avatar.png');
    assert.deepEqual(downloads, [cdn+'avatars/'+other+'/a_abc.png?size=1024']);
    assert.equal(images[0].prompt, 'conviértelo en femboy');
    assert.equal(reads.length, 0);
});

test('un enlace de perfil de Discord permite retomar la edición pendiente sin compartir la URL con la IA', async t => {
    const { say, images, reads, downloads } = setup(t);
    const question = await say('Timmy, conviértelo en acuarela');
    const url = 'https://media.discordapp.net/avatars/'+other+'/a_abc.gif?size=4096';
    const result = await say(url, { quote: question });
    assert.equal(result.data.files[0].name, 'timmy-avatar.png');
    assert.deepEqual(downloads, [cdn+'avatars/'+other+'/a_abc.png?size=1024']);
    assert.equal(images[0].prompt, 'conviértelo en acuarela');
    assert.equal(reads.length, 0);
});

test('solo descarga enlaces de fotos del mismo canal y excluye sus firmas de la instrucción', async t => {
    const { say, images, reads, downloads, channel } = setup(t);
    const url = cdn+'attachments/'+channel.id+'/'+other+'/foto.jpg?ex=123&hm=firma';
    const otherChannel = url.replace(channel.id, other);
    const denied = await say('Timmy, conviértelo en anime '+otherChannel);
    assert.match(denied.content, /canal/);
    assert.deepEqual(downloads, []);
    const result = await say('Timmy, <'+url+'> Conviértelo en femboy');
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.deepEqual(downloads, [url]);
    assert.equal(images[0].prompt, 'Conviértelo en femboy');
    assert.equal(reads.length, 0);
});

test('al responder a una descripción con la orden y una foto se edita el archivo nuevo', async t => {
    const { say, images, reads, downloads } = setup(t);
    const description = await say('Timmy, describe la foto', { photos: [photo] });
    const replacement = { name: 'nueva.png', url: cdn+'attachments/100/301/nueva.png' };
    const result = await say('Conviértelo en femboy', { quote: description, photos: [replacement] });
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.equal(images[0].prompt, 'Conviértelo en femboy');
    assert.deepEqual(downloads, [photo.url, replacement.url]);
    assert.equal(reads.length, 1);
});

test('>ask con una foto y varias frases de encuadre edita directamente sin volver a pedir la foto', async t => {
    const { say, reads, images, downloads } = setup(t);
    const prompt = 'Amplía un poco el encuadre para mostrar una mano sosteniendo una cámara de 35 mm con correa y detalles dorados. Conserva el ángulo desde arriba y la iluminación original.';
    const result = await say('>ask ' + prompt, { photos: [photo] });
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.deepEqual(downloads, [photo.url]);
    assert.equal(images.length, 1);
    assert.equal(images[0].prompt, prompt);
    assert.equal(images[0].images[0].inlineData.data, bytes.toString('base64'));
    assert.equal(reads.length, 0);
});

test('interpreta una orden indirecta sin pasarle al clasificador la foto, el enlace firmado ni el historial', async t => {
    const { say, ai, images, channel, downloads } = setup(t);
    const url = cdn+'attachments/'+channel.id+'/'+other+'/foto.jpg?ex=123&hm=firma';
    const prompt = 'Que parezca que la tomaron al amanecer, con las mismas sombras';
    const requests = [];
    ai.generate = async req => {
        requests.push(req);
        return { text: '{"action":"edit","format":"image"}' };
    };
    const result = await say('Timmy, ' + prompt + ' ' + url);
    assert.deepEqual(requests.map(r => JSON.parse(r.contents)), [{ request: prompt }]);
    assert.deepEqual(downloads, [url]);
    assert.equal(result.data.files[0].name, 'timmy-imagen.png');
    assert.equal(images[0].prompt, prompt);
});

test('una propuesta dudosa solo se aplica una vez al responder a la pregunta desde la misma cuenta', async t => {
    const { say, ai, downloads, images, tick } = setup(t);
    const avatar = await say('>avatar');
    const prompt = '¿Y si el cielo fuera violeta?';
    ai.generate = async () => ({ text: '{"action":"confirm","format":"image"}' });
    const question = await say(prompt, { quote: avatar });
    assert.match(question.content, /hazlo/);
    await say('hazlo', { quote: question, author: other });
    await say('hazlo', { quote: question, forward: true });
    assert.deepEqual(downloads, []);
    assert.deepEqual(images, []);
    const result = await say('¡Sí, hazlo ahora, por favor!', { quote: question });
    assert.equal(result.data.files[0].name, 'timmy-avatar.png');
    assert.equal(images[0].prompt, prompt);
    tick(9000);
    await say('hazlo', { quote: question });
    assert.equal(images.length, 1);
    assert.deepEqual(downloads, [cdn+'avatars/'+user+'/a_abc.png?size=1024']);
});

test('una salida inválida pide confirmación y se puede cancelar, olvidar o dejar caducar sin descargar la foto', async t => {
    const { say, downloads, images, tick } = setup(t);
    for (const cancel of ['cancelar', '>forget', 'timeout']) {
        const question = await say('>ask ¿Y si el cielo fuera violeta?', { photos: [photo] });
        assert.match(question.content, /hazlo/);
        tick(1600); // Leave the shared command cooldown before using >forget.
        if (cancel === 'timeout') tick(120001);
        else if (cancel === '>forget') await say(cancel);
        else assert.match((await say(cancel, { quote: question })).content, /Cancelé/);
        await say('hazlo', { quote: question });
        tick(9000);
    }
    assert.deepEqual(images, []);
    assert.deepEqual(downloads, []);
});

test('las consultas conservan la lectura y las preguntas normales no pagan una clasificación extra', async t => {
    const { ai, say, images, reads, tick } = setup(t);
    const classify = t.mock.method(ai, 'classifyImageEdit', async () => ({ action: 'chat', format: 'image' }));
    await say('>ask ¿Qué ves?', { photos: [photo] });
    assert.equal(classify.mock.callCount(), 0);
    assert.match(reads[0].config.systemInstruction, /Ya recibiste la foto/);
    tick(9000);
    await say('>ask ¿Y si el cielo fuera violeta?', { photos: [photo] });
    assert.equal(classify.mock.callCount(), 1);
    assert.equal(reads.length, 2);
    assert.deepEqual(images, []);
});

test('>forget durante la interpretación impide iniciar la edición al llegar la respuesta', async t => {
    const { ai, say, images, downloads, tick } = setup(t);
    const started = Promise.withResolvers(), result = Promise.withResolvers();
    ai.generate = async () => { started.resolve(); return result.promise; };
    const attempt = say('>ask Que parezca que la tomaron al amanecer', { photos: [photo] });
    await started.promise;
    tick(1600);
    await say('>forget');
    result.resolve({ text: '{"action":"edit","format":"image"}' });
    await attempt;
    assert.deepEqual(images, []);
    assert.deepEqual(downloads, []);
});

test('al volver al chat, los enlaces de descarga firmados quedan fuera de la consulta y del historial', async t => {
    const { ai, say, reads, images, downloads, channel, tick } = setup(t);
    const url = cdn+'attachments/'+channel.id+'/'+other+'/foto.jpg?ex=123&hm=firma';
    t.mock.method(ai, 'classifyImageEdit', async () => ({ action: 'chat', format: 'image' }));
    await say('>ask ¿Y si el cielo fuera violeta? ' + url);
    tick(9000);
    await say('>ask ¿Qué colores combinan con el violeta?');
    assert.equal(reads.length, 2);
    assert.doesNotMatch(JSON.stringify(reads.map(r => r.contents)), /hm=firma/);
    assert.deepEqual(images, []);
    assert.deepEqual(downloads, []);
});

test('si se pierde el permiso de historial, confirmar una sugerencia no permite descargar la referencia', async t => {
    const { ai, say, channel, downloads, images } = setup(t);
    ai.generate = async () => ({ text: '{"action":"confirm","format":"image"}' });
    const question = await say('>ask ¿Y si el cielo fuera violeta?', { photos: [photo] });
    channel.permissionsFor = () => new PermissionsBitField(['ViewChannel', 'AttachFiles']);
    assert.match((await say('hazlo', { quote: question })).content, /historial/);
    assert.deepEqual(downloads, []);
    assert.deepEqual(images, []);
});

// Real message and button entry points with two different, synthetic, looping
// GIFs and simulated catalogues. No Discord token or network access required.
function visualSetup(t) {
    const app = setup(t);
    const synthetic = require('../src/social-gifs');
    const clips = ['hug', 'slap'].map(name => synthetic.attachment(name).attachment);
    const requests = [];
    let visible;
    globalThis.fetch.mock.mockImplementation(async (value, options) => {
        assert.equal(options.redirect, 'error');
        const url = new URL(value);
        requests.push(url);
        const response = (data, mime) => new Response(data, { headers: { 'content-type': mime } });
        if (url.hostname === 'tenor.com') {
            return response(clips.map((_, i) =>
                '<a href="/view/zero-two-gif-12' + i + '"><img src="https://media.tenor.com/abcdefgh' + i + '/zero-two.gif" alt="Zero Two"></a>'
            ).join(''), 'text/html');
        }
        if (url.hostname === 'giphy.com') return new Response('', { status: 503 });
        if (url.hostname === 'media.tenor.com') return response(clips[url.pathname.includes('abcdefgh0') ? 0 : 1], 'image/gif');
        if (url.hostname === 'en.wikipedia.org') return Response.json({ query: { pages: [{
            pageid: 1234, index: 1, title: 'Zero Two', thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/en/a/ab/test.png' }
        }] } });
        if (url.hostname === 'upload.wikimedia.org') return response(bytes, 'image/png');
        if (url.hostname === 'cdn.discordapp.com') {
            if (url.pathname.endsWith('.gif')) return response(visible || clips[0], 'image/gif');
            return response(bytes, 'image/png');
        }
        return Response.json({});
    });
    async function click(message, author = user) {
        const button = message.data.components[0].toJSON().components.find(btn => btn.label === 'Siguiente');
        const notices = [];
        const interaction = {
            user: { id: author }, guild: app.guild, guildId: app.guild.id, channelId: app.channel.id,
            message, customId: button.custom_id, isButton: () => true, isChatInputCommand: () => false,
            deferUpdate: async () => { interaction.deferred = true; },
            reply: async data => notices.push(data), followUp: async data => notices.push(data),
            editReply: async data => { visible = data.files[0].attachment; await message.edit(data); }
        };
        await app.client.listeners('interactionCreate')[0](interaction);
        return notices;
    }
    return { ...app, clips, requests, click };
}

test('Timmy, mención, >ask y DM buscan GIFs y entregan archivos con fuente sin usar IA', async t => {
    const { say, images, reads, clips, tick, requests } = visualSetup(t);
    for (const content of ['Timmy búscame a zero two gif', '<@' + bot + '> buscame un gif de zero two',
        '>ask buscame zero two gif', 'búscame a zero two gif']) {
        const result = await say(content, { dm: content.startsWith('búscame') });
        assert.match(result.content, /zero two.*1\/2/);
        assert.deepEqual(result.data.files[0].attachment, clips[0]);
        assert.equal(result.data.files[0].name, 'timmy-referencia.gif');
        assert.match(result.data.components[0].toJSON().components.at(-1).url, /^https:\/\/tenor\.com\/view\//);
        tick(9000);
    }
    assert.equal(requests.filter(url => url.pathname === '/search/zero-two-gifs').length, 4);
    assert.deepEqual(images, []);
    assert.deepEqual(reads, []);
});

test('la navegación es personal, caduca y la edición en reversa usa el resultado visible', async t => {
    const { say, click, clips, requests, images, reads, tick } = visualSetup(t);
    const page = await say('Timmy búscame gifs de zero two');
    const before = requests.length;
    assert.match((await click(page, other))[0].content, /Solo quien/);
    assert.equal(requests.length, before);
    assert.deepEqual(await click(page), []);
    assert.match(page.content, /2\/2/);
    assert.deepEqual(page.data.files[0].attachment, clips[1]);
    const edited = await say('ponlo en reversa', { quote: page });
    assert.equal(edited.data.files[0].name, 'timmy-editado.gif');
    const { editGif } = require('../src/gif-frames');
    const expected = await editGif(clips[1], { effect: 'reverse' });
    assert.deepEqual(edited.data.files[0].attachment, expected.attachment);
    assert.deepEqual(images, []);
    assert.deepEqual(reads, []);
    tick(300001);
    assert.match((await click(page))[0].content, /no está disponible/);
});

test('>ask transforma un GIF con una sola petición y entrega un GIF que conserva movimiento', async t => {
    const { say, ai, reads } = visualSetup(t);
    const calls = [];
    ai.generateImage = async req => {
        calls.push(req);
        return { bytes: Buffer.from(req.images[0].inlineData.data, 'base64'), mimeType: 'image/png' };
    };
    const file = { url: cdn+'attachments/100/200/meme.gif?hm=privado', name: 'meme.gif', contentType: 'image/gif' };
    const result = await say('>ask conviértelo en acuarela y hazlo más rápido', { photos: [file] });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].images[0].inlineData.mimeType, 'image/png');
    const sheet = Buffer.from(calls[0].images[0].inlineData.data, 'base64');
    assert.deepEqual(calls[0].gifSheet, { width: sheet.readUInt32BE(16), height: sheet.readUInt32BE(20) });
    assert.match(calls[0].prompt, /fotogramas.*acuarela/s);
    assert.doesNotMatch(JSON.stringify(calls), /hm=privado/);
    assert.equal(result.data.files[0].name, 'timmy-editado.gif');
    const { editGif } = require('../src/gif-frames');
    await editGif(result.data.files[0].attachment, { effect: 'mirror' }); // Requires multiple frames.
    assert.equal(reads.length, 0);
    assert.equal(ai.busy.size, 0);
});

test('al responder a un GIF de Timmy con «Cámbiale el pelo a rojo» pide una máscara y devuelve una animación', async t => {
    const { say, ai, reads, channel, client } = visualSetup(t);
    const calls = [];
    ai.generateImage = async req => {
        calls.push(req);
        const {width, height} = req.gifSheet;
        const bytes = require('node:child_process').execFileSync(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', '-c', `
import sys
from PIL import Image
mask = Image.new('L', (${width}, ${height}))
for y in range(0, mask.height, mask.height // 2):
    mask.paste(255, (0, y, mask.width, y + mask.height // 6))
mask.save(sys.stdout.buffer, 'PNG')`]);
        return { bytes, mimeType: 'image/png' };
    };
    const quote = { id: 'original', author: client.user, channelId: channel.id, content: 'Listo · Convertir a GIF',
        attachments: files([{ name: 'timmy.gif', url: cdn + 'attachments/100/200/timmy.gif?hm=privado' }]) };
    const result = await say('Cámbiale el pelo a rojo', { quote });
    assert.equal(calls.length, 1);
    assert.match(calls[0].prompt, /máscara de segmentación del cabello/);
    assert.doesNotMatch(JSON.stringify(calls), /hm=privado/);
    assert.equal(result.data.files[0].name, 'timmy-editado.gif');
    assert.equal(reads.length, 0);
});

test('busca una imagen de referencia y permite editarla respondiendo al adjunto de Timmy', async t => {
    const { say, images, reads } = visualSetup(t);
    const result = await say('>ask búscame imágenes de referencia de Zero Two');
    assert.equal(result.data.files[0].name, 'timmy-referencia.png');
    assert.equal(images.length, 0);
    await say('Agrégale una corona', { quote: result });
    assert.equal(images.length, 1);
    assert.equal(images[0].images[0].inlineData.data, bytes.toString('base64'));
    assert.equal(reads.length, 0);
});

test('respeta permisos del canal y la configuración de IA antes de consultar catálogos o editar GIFs', async t => {
    const { say, cfg, requests, channel, images } = visualSetup(t);
    cfg.ai = false;
    assert.match((await say('Timmy busca gifs de gatos')).content, /desactivada/);
    assert.match((await say('@timmy búscame mse')).content, /desactivada/);
    cfg.ai = true;
    channel.permissionsFor = () => new PermissionsBitField(['AttachFiles', 'ViewChannel']);
    const url = cdn + 'attachments/' + channel.id + '/200/gato.gif';
    assert.match((await say('Timmy, hazlo más rápido ' + url)).content, /permiso/);
    assert.match((await say('Timmy, hazlo más rápido ' + url.replace(channel.id, other))).content, /canal/);
    channel.permissionsFor = () => new PermissionsBitField([]);
    assert.match((await say('Timmy, busca gifs de gatos')).content, /Adjuntar/);
    assert.match((await say('<@' + bot + '> búscame mse')).content, /Adjuntar/);
    assert.deepEqual(requests, []);
    assert.deepEqual(images, []);
});

test('«Timmy búscame» pide el tema y resuelve el formato al contestar a la pregunta', async t => {
    const { say, images, reads } = visualSetup(t);
    const question = await say('Timmy búscame');
    assert.match(question.content, /Qué quieres buscar/);
    const found = await say('Zero Two gif', { quote: question });
    assert.equal(found.data.files[0].name, 'timmy-referencia.gif');
    assert.deepEqual(images, []);
    assert.deepEqual(reads, []);
});

test('al enviar un GIF después de pedir una transformación se mantiene el formato animado', async t => {
    const { say, ai } = visualSetup(t);
    ai.generateImage = async req => ({ bytes: Buffer.from(req.images[0].inlineData.data, 'base64'), mimeType: 'image/png' });
    const question = await say('Timmy, conviértelo en acuarela');
    const edited = await say('', { quote: question, photos: [{ url: cdn+'attachments/100/200/source.gif' }] });
    assert.equal(edited.data.files[0].name, 'timmy-editado.gif');
});

test('un enlace de Discord recupera el GIF original y excluye los parámetros de vista previa', async t => {
    const { say, requests, channel, images } = visualSetup(t);
    const path = '/attachments/' + channel.id + '/200/a.gif';
    const result = await say('>ask hazlo más lento https://media.discordapp.net' + path + '?hm=test&format=webp&width=200');
    assert.equal(result.data.files[0].name, 'timmy-editado.gif');
    assert.deepEqual(requests.map(url => url.href), ['https://cdn.discordapp.com' + path + '?hm=test']);
    assert.deepEqual(images, []);
});

test('la mención y ask buscan MSE y revisan el archivo original al navegar sin usar la IA', async t => {
    const { say, images, reads, click, tick } = visualSetup(t);
    const urls = [];
    globalThis.fetch.mock.mockImplementation(async (href, options) => {
        const url = new URL(href);
        urls.push(url);
        assert.equal(options.redirect, 'error');
        if (url.pathname.startsWith('/images/')) return new Response(bytes, { headers: { 'content-type': 'image/png' } });
        const tags = url.searchParams.get('tags').replace(' rating:general', '');
        const id = urls.length;
        return Response.json([{ tags: tags + (tags.includes('1girl') ? '' : ' 1boy'), id, status: 'active',
            file_url: 'https://safebooru.org/images/' + id + '/' + 'a'.repeat(40) + '.png',
            width: 1200, height: 1600, rating: 'general' }]);
    });
    let inspections = 0;
    const scan = t.mock.method(require('../src/mse-inspect'), 'cleanPortrait', async () => ++inspections !== 1);
    for (const content of ['<@' + bot + '> búscame mse', '@timmy búscame mse', '>ask busca MSE sin texto']) {
        const result = await say(content);
        assert.match(result.content, /MSE.*1\//);
        assert.deepEqual(result.data.files[0].attachment, bytes);
        const source = () => result.data.components[0].toJSON().components.at(-1).url;
        const first = source();
        assert.match(first, /^https:\/\/safebooru\.org\/index\.php\?page=post&s=view&id=/);
        const count = inspections;
        assert.deepEqual(await click(result), []);
        assert.equal(inspections, count + 1);
        assert.notEqual(source(), first);
        tick(9000);
    }
    assert.equal(inspections, 7);
    scan.mock.mockImplementation(async () => false);
    const empty = await say('Timmy búscame mse');
    assert.match(empty.content, /No encontré.*MSE/);
    assert.equal(empty.data.files, undefined);
    assert.deepEqual(empty.data.components, []);
    assert.ok(urls.every(url => url.origin === 'https://safebooru.org'));
    assert.deepEqual(images, []);
    assert.deepEqual(reads, []);
});

function clipSetup(t, durationMs = 120000) {
    const app = setup(t);
    const { client, guild, channel, tick, downloads } = app;
    const track = { name: 'prueba.wav', url: cdn + 'ephemeral-attachments/100/300/prueba.wav' };
    const gif = { name: 'prueba.gif', url: cdn + 'attachments/100/301/prueba.gif' };
    guild.ownerId = user;
    globalThis.fetch.mock.mockImplementation(async (url, options) => {
        downloads.push(String(url));
        assert.equal(options.redirect, 'error');
        if (String(url) === track.url) return new Response(require('./fixtures/clip-silence')(durationMs));
        if (String(url) === gif.url) return new Response(require('../src/social-gifs').attachment('hug').attachment);
        return new Response(bytes);
    });
    async function clips(accion, cancion = 'Hilito - Romeo Santos', id = user, file = track) {
        tick(9000);
        const values = { accion, cancion, audio: accion === 'subir' ? 'audio-id' : undefined };
        let reply, flags;
        await client.listeners('interactionCreate')[0]({
            guild, guildId: guild.id, channel, channelId: channel.id, user: { id }, commandName: 'clips',
            isButton: () => false, isChatInputCommand: () => true,
            options: { get: key => values[key] ? { value: values[key] } : null,
                getAttachment: key => key === 'audio' && accion === 'subir' ? file : null },
            async deferReply(options) { this.deferred = true; flags = options.flags; },
            async editReply(data) { reply = data; }
        });
        assert.equal(flags, require('discord.js').MessageFlags.Ephemeral);
        return reply.content;
    }
    async function zero(message, author = user) {
        const button = message.data.components[0].toJSON().components[0];
        assert.equal(button.label, 'Crear MP4 desde 0:00');
        let reply;
        await client.listeners('interactionCreate')[0]({
            guild, guildId: guild.id, channel, channelId: channel.id, user: { id: author }, message,
            customId: button.custom_id, isButton: () => true, isChatInputCommand: () => false,
            async deferReply() { this.deferred = true; },
            async reply(data) { reply = data; },
            async editReply(data) { assert.ok(this.deferred); reply = data; }
        });
        return reply;
    }
    return { ...app, clips, gif, track, zero };
}

function checkClip(message, seconds) {
    const file = message?.data?.files?.[0];
    assert.equal(file?.name, 'timmy-clip.mp4', message?.content || JSON.stringify(message?.embeds));
    const duration = require('node:child_process').execFileSync(process.env.FFPROBE_PATH || 'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', '-i', 'pipe:0'], { input: file.attachment });
    assert.equal(Number(duration), seconds);
}

test('clips guarda una vez en privado y usa el último resultado editado o el GIF de la respuesta', async t => {
    const { say, clips, gif, track, downloads, tick, channel, client, images, reads } = clipSetup(t);
    assert.match(await clips('subir', undefined, other), /administrador/);
    assert.match(await clips('subir', undefined, user, { ...track, url: 'https:\/\/example.org/track.wav' }), /Discord/);
    assert.deepEqual(downloads, []);
    assert.match(await clips('subir'), /Guardé.*Hilito/);
    assert.match(await clips('lista', 'Romeo', other), /Hilito - Romeo Santos/);
    const edited = await say('Timmy, edítame esta imagen', { photos: [photo] });
    const prompt = await say('Timmy, ponle  hilito-romeo santos');
    assert.match(prompt.content, /Desde qué minuto/);
    assert.equal(await say('1:25', { author: other }), null);
    assert.match((await say('1:76', { quote: prompt })).content, /inicio/);
    const correction = await say('2:00');
    assert.match(correction.content, /anterior/);
    checkClip(await say('1:25', { quote: correction }), 30);
    assert.equal(await say('1:25'), null);
    tick(16000);
    const quote = { id: 'gif', channelId: channel.id, author: client.user, attachments: files([gif]) };
    const question = await say('ponle la canción Hilito', { quote });
    assert.match(question.content, /Hilito/);
    checkClip(await say('desde 1:57', { quote: question }), 3);
    assert.deepEqual(downloads, [track.url, photo.url, edited.attachments.get('0').url, gif.url]);
    assert.equal(images.length, 1);
    assert.equal(reads.length, 0);
});

test('clips respeta el servidor, el autor, el canal, la caducidad, cancelar, >forget y la baja del audio', async t => {
    const { say, clips, downloads, tick, channel, guild, track, images, reads } = clipSetup(t);
    const request = '@timmy ponle Hilito - Romeo Santos';
    const photos = [photo];
    assert.match((await say(request, { photos })).content, /biblioteca/);
    await clips('subir');
    const guildId = guild.id;
    guild.id = '310000000000000099';
    assert.match((await say(request, { photos })).content, /biblioteca/);
    guild.id = guildId;
    const prompt = await say(request, { photos });
    assert.match(prompt.content, /Desde qué minuto/);
    const channelId = channel.id;
    channel.id = '410000000000000099';
    assert.equal(await say('1:25'), null);
    channel.id = channelId;
    assert.match((await say('@timmy cancelar')).content, /Cancelé/);
    assert.equal(await say('1:25'), null);
    await say(request, { photos });
    tick(601000);
    assert.equal(await say('1:25'), null);
    await say(request, { photos });
    await say('>forget');
    assert.equal(await say('1:25'), null);
    await say(request, { photos });
    assert.match(await clips('quitar', 'Hilito'), /completos/);
    assert.match(await clips('quitar', undefined, other), /administrador/);
    assert.match(await clips('quitar'), /Quité/);
    assert.match((await say('1:25')).embeds[0].description, /disponible/);
    assert.deepEqual(downloads, [track.url, photo.url]);
    assert.equal(images.length + reads.length, 0);
});

test('clips no mezcla versiones ni recupera la imagen reciente ante respuestas reenviadas o sin acceso', async t => {
    const { say, clips, tick, channel, cfg } = clipSetup(t);
    await clips('subir');
    await clips('subir', 'Hilito - Otro artista');
    const request = '<@' + bot + '>, ponle Hilito - Romeo Santos';
    const quote = await say('Timmy, edítame esta imagen', { photos: [photo] });
    assert.match((await say('ponle Hilito', { quote })).content, /varias versiones/);
    assert.match((await say(request, { quote, forward: true })).content, /Responde/);
    assert.match((await say(request, { author: other })).content, /Responde/);
    assert.match((await say(request, { quote })).content, /Desde qué minuto/);
    cfg.ai = false;
    assert.match((await say('1:00')).content, /desactivada/);
    cfg.ai = true;
    tick(601000);
    assert.match((await say(request)).content, /Responde/);
    channel.permissionsFor = () => new PermissionsBitField();
    assert.match((await say(request, { quote })).content, /historial/);
});

test('clips distingue las ediciones y la reproducción de voz de un pedido por título y artista', () => {
    const { clipIntent } = require('../src/clip-requests');
    for (const text of ['pon la canción que me mostraste', 'ponme música', 'baja el volumen']) {
        assert.equal(clipIntent(text), null);
    }
    for (const text of ['ponle estrellas', 'ponle el texto blanco-negro', 'ponle un sombrero rojo-negro', 'ponle slow-motion']) {
        assert.equal(clipIntent(text).explicit, false);
    }
    for (const text of ['ponle Hilito-Romeo Santos', 'ponle la canción Hilito', 'agrégale música de Romeo Santos']) {
        assert.equal(clipIntent(text).explicit, true);
    }
});

test('0:00 después de dos minutos crea el MP4 de 16 segundos sin derivar al chat', async t => {
    const { say, clips, tick, reads, images, client, channel } = clipSetup(t, 16000);
    await clips('subir', 'hilito - romeosantos');
    const quote = { id: 'edited', author: client.user, channelId: channel.id, attachments: files([photo]) };
    const prompt = await say('Timmy ponle hilito-romeosantos', { quote });
    assert.match(prompt.content, /0:16.*\n.*0:00.*\n.*10 minutos/);
    assert.doesNotMatch(prompt.content, /1:25/);
    tick(121000);
    assert.equal(await say('5'), null);
    checkClip(await say('0:00', { quote: prompt }), 16);
    tick(16000);
    checkClip(await say('Timmy ponle hilito-romeosantos desde 0:00', { quote }), 16);
    tick(16000);
    const second = await say('Timmy ponle hilito-romeosantos', { quote });
    checkClip(await say('Desde 0:00 hasta 0:16', { quote: second }), 16);
    assert.equal(reads.length + images.length, 0);
});

test('el botón de inicio pertenece al solicitante y no permite reutilizar una solicitud', async t => {
    const { say, clips, zero, tick, reads, downloads } = clipSetup(t, 16000);
    await clips('subir');
    const prompt = await say('Timmy ponle Hilito-Romeo Santos', { photos: [photo] });
    tick(599000);
    const denied = await zero(prompt, other);
    assert.match(denied.content, /imagen o GIF original/);
    assert.equal(denied.flags, require('discord.js').MessageFlags.Ephemeral);
    checkClip({ data: await zero(prompt) }, 16);
    assert.match((await zero(prompt)).content, /imagen o GIF original/);
    assert.match((await say('0:00', { quote: prompt })).content, /imagen o GIF original/);
    assert.equal(downloads.length, 2);
    assert.equal(reads.length, 0);
});

test('las preguntas caducadas o de una versión anterior dan un paso concreto sin consumir otro clip', async t => {
    const { say, clips, zero, tick, reads, downloads } = clipSetup(t);
    await clips('subir');
    const start = () => say('Timmy, ponle Hilito - Romeo Santos', { photos: [photo] });
    const old = await start();
    tick(601000);
    assert.match((await zero(old)).content, /desde 0:00/);
    assert.match((await say('0:00', { quote: old })).content, /desde 0:00/);
    const next = await start();
    const legacy = { ...old, content: '🎵 **hilito - romeosantos** (0:16)\n¿Desde qué minuto quieres que empiece? Tienes 2 minutos.' };
    assert.match((await say('0:00', { quote: legacy })).content, /desde 0:00/);
    const error = await say('Desde 0:10 hasta 0:05', { quote: next });
    assert.match(error.content, /después del inicio/);
    assert.match((await say('desde 0:00 hasta 0:31')).content, /30 segundos/);
    checkClip(await say('Desde 0:05 hasta 0:09'), 4);
    assert.equal(downloads.length, 2);
    assert.equal(reads.length, 0);
});
