'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { P } = require('../src/permissions');
const { readModules, permissionMask, discordInvite, basePermissions, permissions, modules } = require('../src/install-planner');

test('acepta selección vacía y ordena los módulos sin duplicarlos', () => {
    assert.deepEqual(readModules(new URLSearchParams()), []);
    assert.deepEqual(readModules(new URLSearchParams('modulo=eventos&modulo=tickets&modulo=eventos')), ['tickets', 'eventos']);
    assert.throws(() => readModules(new URLSearchParams('modulo=musica&modulo=admin')), RangeError);
    assert.throws(() => readModules(new URLSearchParams('modulo=')), RangeError);
});

test('une solo los permisos seleccionados y conserva los bits altos de eventos', () => {
    assert.deepEqual(basePermissions, ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory']);
    const base = P.ViewChannel | P.SendMessages | P.EmbedLinks | P.ReadMessageHistory;
    assert.equal(permissionMask([]), base);
    assert.equal(permissionMask(['musica']), base | P.Connect | P.Speak);
    assert.equal(permissionMask(['eventos', 'tickets', 'multimedia']),
        base | P.CreateEvents | P.Connect | P.ManageChannels | P.ManageRoles | P.AttachFiles);
    assert.equal(permissionMask(['moderacion']), base | P.ManageMessages | P.ModerateMembers | P.KickMembers | P.BanMembers);
    assert.equal(permissionMask(modules.map(module => module.id)) & P.Administrator, 0n);
    for (const module of modules) {
        for (const key of module.permissions) {
            assert.equal(typeof P[key], 'bigint', key);
            assert.ok(permissions[key], key);
        }
    }
    assert.throws(() => permissionMask(['administrador']), RangeError);
});

test('genera un enlace de autorización con el ID de aplicación oficial y los permisos calculados', () => {
    const base = 'https://discord.com/oauth2/authorize?client_id=1422829801995243520&permissions=8&integration_type=0&scope=bot';
    const invite = new URL(discordInvite(base, ['eventos']));
    assert.equal(invite.origin + invite.pathname, 'https://discord.com/oauth2/authorize');
    assert.equal(invite.searchParams.get('client_id'), '1422829801995243520');
    assert.equal(invite.searchParams.get('integration_type'), '0');
    assert.deepEqual(invite.searchParams.getAll('permissions'), [permissionMask(['eventos']).toString()]);
    assert.equal(invite.searchParams.get('scope'), 'bot applications.commands');
});
