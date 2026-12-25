'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { UserError } = require('../src/core');
const { createImageProvider } = require('../src/image-provider');

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const image = { inlineData: { mimeType: 'image/png', data: png } };
const expected = { bytes: Buffer.from(png, 'base64'), mimeType: 'image/png' };
const openai = fetchImpl => createImageProvider({ provider: 'openai', openaiKey: 'secret', fetchImpl });
const gemini = generateContent => createImageProvider({ provider: 'gemini', client: { models: { generateContent } } });

test('OpenAI crea un avatar cuadrado por texto sin enviar imágenes ni contexto de chat', async () => {
    let request;
    const render = openai(async (url, options) => {
        request = { url, ...options };
        return Response.json({ data: [{ b64_json: png }] });
    });
    assert.deepEqual(await render({ prompt: 'Un gato detective', format: 'avatar' }), expected);
    assert.equal(request.url, 'https://api.openai.com/v1/images/generations');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.Authorization, 'Bearer secret');
    assert.equal(request.headers['Content-Type'], 'application/json');
    assert.ok(request.signal instanceof AbortSignal);
    const body = JSON.parse(request.body);
    assert.equal(body.model, process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare');
    assert.equal(body.size, '1024x1024');
    assert.match(body.prompt, /recorte circular/);
    assert.match(body.prompt, /Un gato detective/);
    assert.equal(body.messages, undefined);
});

test('OpenAI edita con los archivos reales en orden y pide una composición para el recorte de banner', async () => {
    const requests = [];
    const render = openai(async (url, options) => {
        requests.push({ url, ...options });
        return Response.json({ data: [{ b64_json: png }] });
    });
    const second = { inlineData: { mimeType: 'image/jpeg', data: '/9j/AA==' } };
    const prompt = 'Agrégale estas gafas';
    assert.deepEqual(await render({ prompt, images: [image, second], format: 'banner' }), expected);
    assert.deepEqual(await render({ prompt, images: [image] }), expected);
    const { url, headers, body } = requests[0];
    assert.equal(url, 'https://api.openai.com/v1/images/edits');
    assert.equal(headers['Content-Type'], undefined); // fetch adds the multipart boundary
    assert.ok(body instanceof FormData);
    assert.equal(body.get('size'), '1600x640');
    assert.match(body.get('prompt'), /5:2/);
    assert.match(body.get('prompt'), /Conserva la identidad/);
    assert.match(body.get('prompt'), /Agrégale estas gafas/);
    const files = body.getAll('image[]');
    assert.deepEqual(files.map(file => file.type), ['image/png', 'image/jpeg']);
    assert.deepEqual(Buffer.from(await files[0].arrayBuffer()), expected.bytes);
    assert.deepEqual(Buffer.from(await files[1].arrayBuffer()), Buffer.from(second.inlineData.data, 'base64'));
    assert.equal(requests[1].body.get('size'), 'auto');
});

test('Gemini genera o edita en el modelo de imágenes y descarta explicaciones e imágenes internas', async () => {
    const requests = [];
    const render = gemini(async options => {
        requests.push(options);
        const parts = [{ text: 'Listo' }, { thought: true, inlineData: { mimeType: 'image/png', data: 'wrong' } }, image];
        return { candidates: [{ content: { parts } }] };
    });
    assert.deepEqual(await render({ prompt: 'Hazlo anime', images: [image], format: 'avatar' }), expected);
    assert.deepEqual(await render({ prompt: 'Luna llena', format: 'banner' }), expected);
    await render({ prompt: 'Valle de noche' });
    const [edit, banner, plain] = requests;
    assert.equal(edit.model, process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image');
    assert.deepEqual(edit.contents[0].parts[0], image);
    assert.match(edit.contents[0].parts[1].text, /Hazlo anime/);
    assert.deepEqual(edit.config.responseModalities, ['TEXT', 'IMAGE']);
    assert.equal(edit.config.httpOptions.retryOptions.attempts, 1);
    assert.ok(edit.config.httpOptions.timeout > 0);
    assert.equal(edit.config.imageConfig.aspectRatio, '1:1');
    assert.equal(banner.config.imageConfig.aspectRatio, '21:9');
    assert.equal(banner.contents[0].parts.length, 1);
    assert.equal(plain.config.imageConfig, undefined);
});

test('el proveedor nunca devuelve texto, enlaces ni errores internos en lugar de una foto', async () => {
    for (const [render, pattern] of [
        [openai(async () => Response.json({ error: { message: 'secret' } }, { status: 429 })), /cuota/],
        [openai(async () => Response.json({ error: { code: 'moderation_blocked' } }, { status: 400 })), /bloqueó/],
        [openai(async () => Response.json({ data: [{ url: 'https://example.com/secret' }] })), /no devolvió/],
        [openai(async () => Response.json({ data: [{ b64_json: 'c2VjcmV0' }] })), /no válido/],
        [gemini(async () => { throw Object.assign(new Error('secret'), { status: 403 }); }), /acceso/],
        [gemini(async () => { throw new DOMException('secret', 'TimeoutError'); }), /tardó/],
        [gemini(async () => ({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] })), /bloqueó/],
        [gemini(async () => ({ candidates: [{ content: { parts: [{ text: 'secret' }] } }] })), /no devolvió/]
    ]) {
        await assert.rejects(render({ prompt: 'secret' }), error =>
            error instanceof UserError && pattern.test(error.message) && !error.message.includes('secret'));
    }
});

const sheet = { prompt: 'Devuelve solo la máscara.', images: [image], gifSheet: { width: 2048, height: 2048 } };

test('OpenAI aplica la opción de moderación solo al trabajo +18 revisado, nunca al GIF ni a la imagen siguiente', async () => {
    const requests = [];
    const render = openai(async (_, { body }) => {
        requests.push(typeof body === 'string' ? JSON.parse(body) : Object.fromEntries(body));
        return Response.json({ data: [{ b64_json: png }] });
    });
    const request = { prompt: 'Ajusta la silueta del vestido', adultMode: true };
    await render({ ...request, images: [image] });
    await render(request);
    await render({ ...sheet, adultMode: true });
    await render({ prompt: 'modo +18', images: [image] });
    await render({ prompt: 'Una flor', adultMode: 'true' });
    assert.deepEqual(requests.map(r => r.moderation), ['low', 'low', undefined, undefined, undefined]);
    for (const { prompt } of requests.slice(0, 2)) {
        assert.match(prompt, /adultos.*con ropa/);
        assert.ok(prompt.endsWith(request.prompt));
    }
    assert.equal(requests[2].prompt, sheet.prompt);
    assert.doesNotMatch(requests[3].prompt, /Solo adultos/);
});

test('el modo +18 respeta un bloqueo de cada proveedor sin reintentos ni cambio de proveedor', async () => {
    const blocked = openai(async () => {
        calls++;
        return Response.json({ error: { code: 'content_policy_violation' } }, { status: 400 });
    });
    let calls = 0, geminiRequest;
    const other = gemini(async input => {
        calls++;
        geminiRequest = input;
        return { promptFeedback: { blockReason: 'SAFETY' } };
    });
    for (const render of [blocked, other]) {
        await assert.rejects(render({ prompt: 'Cambio', images: [image], adultMode: true }), /proveedor bloqueó/);
    }
    assert.equal(calls, 2);
    assert.equal(geminiRequest.config.safetySettings, undefined);
    assert.match(geminiRequest.contents[0].parts.at(-1).text, /adultos.*con ropa/);
});

test('las hojas de GIF se editan una sola vez con Sunburst a máxima calidad y tamaño exacto', async t => {
    t.mock.property(process, 'env', { ...process.env, OPENAI_GIF_MODEL: '', OPENAI_IMAGE_MODEL: '' });
    const requests = [];
    const render = openai(async (url, { body }) => {
        requests.push({ url, body });
        return Response.json({ data: [{ b64_json: png }] });
    });
    assert.deepEqual(await render(sheet), expected);
    assert.equal(requests.length, 1);
    const [{ url, body }] = requests;
    assert.equal(url, 'https://api.openai.com/v1/images/edits');
    assert.equal(body.get('model'), 'gpt-image-2.6-sunburst');
    assert.equal(body.get('quality'), 'max');
    assert.equal(body.get('output_format'), 'png');
    assert.equal(body.get('size'), '2048x2048');
    assert.equal(body.get('prompt'), sheet.prompt);
    assert.equal(body.getAll('image[]').length, 1);
    await render({ prompt: 'Pelo rojo', images: [image] });
    assert.equal(requests[1].body.get('model'), 'gpt-image-2.6-flare');
    assert.equal(requests[1].body.get('quality'), null);
});

test('la edición GIF respeta el modelo configurado y omite opciones incompatibles', async t => {
    t.mock.property(process, 'env', { ...process.env, OPENAI_GIF_MODEL: '', OPENAI_IMAGE_MODEL: 'gpt-image-1.5' });
    let body;
    const render = openai(async (_, options) => {
        body = options.body;
        return Response.json({ data: [{ b64_json: png }] });
    });
    await render(sheet);
    assert.equal(body.get('model'), 'gpt-image-1.5');
    assert.equal(body.get('size'), 'auto');
    assert.equal(body.get('quality'), 'high');
    process.env.OPENAI_GIF_MODEL = 'gpt-image-2.5-sunburst-2026-09-08';
    await render({ ...sheet, gifSheet: { width: 1649, height: 1024 } });
    assert.equal(body.get('model'), process.env.OPENAI_GIF_MODEL);
    assert.equal(body.get('quality'), 'max');
    assert.equal(body.get('size'), 'auto');
    process.env.OPENAI_GIF_MODEL = 'custom';
    await render(sheet);
    assert.equal(body.get('quality'), null);
    assert.equal(body.get('output_format'), null);
});

test('Gemini usa 2K y la proporción de la hoja sin cambiar las imágenes normales ni forzar 2K en Flash 2.5', async t => {
    t.mock.property(process, 'env', { ...process.env, GEMINI_GIF_MODEL: '', GEMINI_IMAGE_MODEL: '' });
    const requests = [];
    const render = gemini(async options => {
        requests.push(options);
        return { candidates: [{ content: { parts: [image] } }] };
    });
    await render({ ...sheet, gifSheet: { width: 2048, height: 1152 } });
    process.env.GEMINI_GIF_MODEL = 'gemini-2.5-flash-image';
    await render(sheet);
    await render({ prompt: 'Pelo rojo', images: [image] });
    const [wide, legacy, still] = requests;
    assert.equal(wide.model, 'gemini-nano-banana-3');
    assert.deepEqual(wide.config.imageConfig, { aspectRatio: '16:9', imageSize: '2K' });
    assert.deepEqual(wide.config.httpOptions, { timeout: 240000, retryOptions: { attempts: 1 } });
    assert.deepEqual(legacy.config.imageConfig, { aspectRatio: '1:1' });
    assert.equal(still.model, 'gemini-2.5-flash-image');
    assert.equal(still.config.imageConfig, undefined);
});

test('solo las hojas de GIF admiten una respuesta de más de 10 MiB, con máximo de 16 MiB', async () => {
    const bytes = Buffer.alloc(10 * 1024 ** 2 + 1);
    expected.bytes.copy(bytes);
    let data = bytes.toString('base64');
    const render = openai(async () => ({ ok: true, json: async () => ({ data: [{ b64_json: data }] }) }));
    await assert.rejects(render({ prompt: 'Pelo rojo', images: [image] }), /10 MiB/);
    assert.equal((await render(sheet)).bytes.length, bytes.length);
    data = 'A'.repeat(4 * Math.ceil(16 * 1024 ** 2 / 3));
    await assert.rejects(render(sheet), /16 MiB/);
});
