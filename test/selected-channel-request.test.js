'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { request, audience } = require('../src/selected-channel-request');

const ids = ['310000000000000001', '310000000000000002', '310000000000000003'];
const [a, b, c] = ids.map(id => '<#' + id + '>');
const options = { botId: '210000000000000001', requireAddress: true };

test('la orden de las capturas conserva los tres canales y deja pendiente quién podrá verlos', () => {
    const text = 'hazme privado el canal ' + a + ' y el canal ' + b + ' y en canal ' + c;
    const expected = { channels: ids.map(id => ({ id })), audience: null };
    assert.deepEqual(request(text), expected);
    assert.deepEqual(request('<@!' + options.botId + '> ' + text, options), expected);
    assert.equal(request(text, options), null);
    assert.equal(request('<@210000000000000002> ' + text, options), null);
});

test('combina menciones y nombres sin perder el orden, la ortografía ni los límites', () => {
    for (const text of ['haz privados #bienvenidas #despedidas y #logs solo para admins y dueños',
        'Quiero que pongas #bienvenidas, #despedidas y #logs en privado para los administradores',
        'Puedes hacerme privados los canales #bienvenidas #despedidas y #logs solo para admins',
        'haz privados los canales #bienvenidas, #despedidas y #logs para que solo los vean los administradores y el dueño']) {
        assert.deepEqual(request('Timmy, ' + text, options), {
            channels: ['bienvenidas', 'despedidas', 'logs'].map(name => ({ name })), audience: 'admins'
        });
    }
    assert.deepEqual(request('Pon los canales #Anúncios-2, ' + a + ' y #sólo_admins en privado, por favor.'), {
        channels: [{ name: 'Anúncios-2' }, { id: ids[0] }, { name: 'sólo_admins' }], audience: null
    });
    assert.deepEqual(request('Privatiza #admins.'), { channels: [{ name: 'admins' }], audience: null });
    assert.equal(request('Pon el canal #privado'), null);
});

test('la audiencia requiere identificar explícitamente a los administradores y no otros roles', () => {
    for (const text of ['Hacerlos privado solo que lo vean admins y dueños', 'Solo los administradores',
        'Que solo los puedan ver los admins y el dueño del servidor', 'El propietario y los administradores',
        'Hazlos privados, que los vean solo los administradores.', 'Únicamente para admin', 'admins']) {
        assert.equal(audience(text), 'admins', text);
    }
    for (const text of ['si', 'Sí confirmar', 'Créalos', 'Privado', 'Solo el dueño', 'No los admins', '¿Admins?',
        'solo admins y staff', '«admins»', 'que lo vean admins salvo Ana', 'admins y borra el canal', '<@&' + ids[0] + '>']) {
        assert.equal(audience(text), null, text);
    }
});

test('no intercepta creaciones, preguntas, citas, negaciones ni solicitudes masivas', () => {
    for (const text of ['crea un canal privado #club', 'haz un canal privado #club', 'hazme el canal privado #club',
        'hazme un nuevo canal privado #club', 'haz un canal privado llamado #club', 'no hagas privado #club',
        'cómo hago privado #club', '¿Haz privado #club?', '«haz privado #club»', 'me dijeron que haga privado #club',
        'Hacerlos privado solo que lo vean admins y dueños', 'Confirmo hacerlos privados',
        'haz todos los canales privados excepto #club', 'haz privado el canal', 'elimina #club', 'pon #club público']) {
        assert.equal(request(text), null, text);
    }
});

test('ninguna selección parcial si hay excepciones, acciones mezcladas o destinos incompletos', () => {
    for (const text of ['haz privados #a y no #b', 'haz privados #a y #b excepto #c',
        'haz privado #a y crea el canal #otro', 'haz privado #a si me dejan', 'haz privado #a para miembros',
        'haz privados #a y #b solo para admins y mods', 'haz privado #a y <#123>', 'haz privado <#123>',
        'haz privado #a para <@&' + ids[0] + '>', 'haz privado #a y el canal', 'haz privado «#a»',
        'haz privados #a o #b', 'haz privado #a y borra #b', 'haz privado #a y todos los demás']) {
        assert.ok(request(text)?.problem, text);
    }
});
