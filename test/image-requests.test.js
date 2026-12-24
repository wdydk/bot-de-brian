'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PermissionsBitField } = require('discord.js');
const { Store } = require('../src/core');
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
