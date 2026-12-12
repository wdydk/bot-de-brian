'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGlobalCommands, userInstallURL } = require('../src/discord-user-install');

const status = { name: 'ping', contexts: [0, 1], integration_types: [0] };
const hug = { name: 'hug', contexts: [0, 1, 2], integration_types: [0, 1] };
const marry = { name: 'marry', contexts: [0, 2], integration_types: [0, 1] };
const personal = { oauth2_install_params: { scopes: ['applications.commands'], permissions: '0' } };
const guild = { oauth2_install_params: { scopes: ['bot', 'applications.commands'], permissions: '2048' } };

function fixture(application = {}) {
    const calls = [], warnings = [], registered = new Map();
    const client = {
        rest: {
            async get(route) { calls.push(['get', route]); return application; },
            async patch(route, options) { calls.push(['patch', route, options]); }
        },
        application: { commands: { async set(input) { calls.push(['set', input]); return registered; } } }
    };
    const logger = { warn: (...args) => warnings.push(args) };
    return { client, logger, calls, warnings, registered };
}

test('registra instalación personal y conserva los parámetros de servidor antes de publicar comandos', async () => {
    const { client, logger, calls, warnings, registered } = fixture({ integration_types_config: { 0: guild } });
    const definitions = [status, hug, marry];
    assert.equal(await registerGlobalCommands(client, definitions, logger), registered);
    assert.deepEqual(calls, [
        ['get', '/applications/@me'],
        ['patch', '/applications/@me', { body: { integration_types_config: { 0: guild, 1: personal } } }],
        ['set', definitions]
    ]);
    assert.deepEqual(warnings, []);
});

test('conserva los permisos de servidor de una aplicación antigua sin ajustes por tipo', async () => {
    const { client, logger, calls } = fixture({ install_params: guild.oauth2_install_params });
    await registerGlobalCommands(client, [marry], logger);
    assert.deepEqual(calls[1], ['patch', '/applications/@me', {
        body: { integration_types_config: { 0: guild, 1: personal } }
    }]);
});

test('evita cambios si ya está configurada la instalación personal y evita consultas para comandos solo de servidor', async () => {
    const { client, logger, calls } = fixture({ integration_types_config: { 0: guild, 1: personal } });
    await registerGlobalCommands(client, [status, hug], logger);
    await registerGlobalCommands(client, [status], logger);
    assert.deepEqual(calls, [['get', '/applications/@me'], ['set', [status, hug]], ['set', [status]]]);
});

test('un error de configuración admite el registro existente y solo registra contextos admitidos', async () => {
    const { client, logger, calls, warnings, registered } = fixture();
    client.rest.patch = async () => { throw Object.assign(new Error('mensaje confidencial del proveedor'), { code: 50001 }); };
    const definitions = [status, hug, marry];
    assert.equal(await registerGlobalCommands(client, definitions, logger), registered);
    assert.deepEqual(calls, [
        ['get', '/applications/@me'],
        ['set', [status, { ...hug, contexts: [0, 1], integration_types: [0] }, { ...marry, contexts: [0], integration_types: [0] }]]
    ]);
    assert.deepEqual(warnings.map(([, code]) => code), ['50001']);
    assert.equal(warnings.flat().some(part => part.includes('confidencial')), false);
    assert.deepEqual(hug.contexts, [0, 1, 2]);
});

test('el enlace de instalación personal pide únicamente el acceso a comandos', () => {
    const url = new URL(userInstallURL('1422829801995243520'));
    assert.equal(url.origin + url.pathname, 'https://discord.com/oauth2/authorize');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
        client_id: '1422829801995243520', integration_type: '1', scope: 'applications.commands'
    });
});
