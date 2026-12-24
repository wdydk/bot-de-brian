'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Assistant } = require('../src/ai');
const { UserError } = require('../src/core');

const key = 'guild:channel:user';
const prompt = '¿Podrías darle un aire de acuarela?\nConserva el texto "Málaga".';

function classifier(generate) {
    return new Assistant({ key: '', openaiKey: '', model: 'test-model', generate });
}

test('la clasificación solo envía la petición actual, sin fotos, herramientas ni historial', async () => {
    const requests = [];
    const ai = classifier(async request => {
        requests.push(request);
        return { text: '{"format":"avatar","action":"edit"}' };
    });
    ai.prepareLocalTurn(key, 'https://cdn.discordapp.com/attachments/private.png')('Respuesta privada');
    const history = ai.history.get(key);
    assert.deepEqual(await ai.classifyImageEdit(key, 'user', prompt), { action: 'edit', format: 'avatar' });
    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.equal(request.model, ai.model);
    assert.deepEqual(JSON.parse(request.contents), { request: prompt });
    assert.equal(request.config.responseMimeType, 'application/json');
    assert.equal(request.config.tools, undefined);
    assert.doesNotMatch(JSON.stringify(request), /inlineData|image_url|private\.png|Respuesta privada/);
    assert.ok(!request.config.systemInstruction.includes(prompt));
    assert.deepEqual(ai.history.get(key), history);
});

test('acepta las acciones y formatos del clasificador cuando el JSON es válido', async () => {
    for (const action of ['edit', 'confirm', 'chat']) {
        for (const format of ['image', 'avatar', 'banner']) {
            const ai = classifier(async () => ({ text: JSON.stringify({ action, format }) }));
            assert.deepEqual(await ai.classifyImageEdit(key, 'user', prompt), { action, format });
        }
    }
});

test('si la salida es ambigua, inválida o el proveedor falla, pide confirmación sin ejecutar la edición', async () => {
    const failures = [
        '{"action":"edit","format":"avatar","prompt":"Cambia el pedido"}',
        '{"action":"edit","format":"video"}',
        '{"action":"create","format":"image"}',
        '{"action":"edit"}',
        '{"action":["edit"],"format":"image"}',
        '[{"action":"edit","format":"banner"}]',
        'null',
        'Respuesta: {"action":"edit","format":"image"}',
        'no es JSON',
        new Error('proveedor no disponible')
    ];
    for (const failure of failures) {
        const ai = classifier(async () => {
            if (failure instanceof Error) throw failure;
            return { text: failure };
        });
        const result = await ai.classifyImageEdit(key, 'user', prompt);
        assert.deepEqual(result, { action: 'confirm', format: 'image' }, String(failure));
        assert.equal(ai.active, 0);
        assert.equal(ai.busy.has(key), false);
    }
});

test('dos clasificaciones simultáneas en el mismo chat comparten el límite y lo liberan al terminar', async () => {
    const { promise, resolve } = Promise.withResolvers();
    let calls = 0;
    const ai = classifier(() => ++calls === 1 ? promise : { text: '{}' });
    const pending = ai.classifyImageEdit(key, 'user', prompt);
    assert.equal(ai.active, 1);
    assert.equal(ai.busy.has(key), true);
    await assert.rejects(ai.classifyImageEdit(key, 'other', 'Otra consulta'), UserError);
    assert.equal(calls, 1);
    resolve({ text: '{"action":"chat","format":"image"}' });
    assert.deepEqual(await pending, { action: 'chat', format: 'image' });
    assert.equal(ai.active, 0);
    assert.equal(ai.busy.has(key), false);
});
