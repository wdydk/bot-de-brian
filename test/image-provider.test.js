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
