'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, UserError } = require('../src/core');
const { P } = require('../src/permissions');
const { PREFIX_INPUT, prefixModal, savePrefix, validatePrefix } = require('../src/setup-prefix');

test('el modal de prefijo muestra el valor actual y usa los mismos límites que el comando', () => {
    const modal = prefixModal('tm:setup:prefijo', '!').toJSON();
    const [input] = modal.components[0].components;
    assert.equal(input.custom_id, PREFIX_INPUT);
    assert.equal(input.value, '!');
    assert.equal(input.min_length, 1);
    assert.equal(input.max_length, 3);
    assert.equal(validatePrefix('>'), '>');
    assert.equal(validatePrefix('!!!'), '!!!');
    for (const value of ['', ' !!!!', '!!!!', '/x', '>>', '<', '@', '! !']) {
        assert.throws(() => validatePrefix(value), UserError);
    }
});

test('guardar el prefijo de setup comprueba la autoridad actual y revierte un fallo de disco', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-prefix-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const store = new Store(directory);
    const user = { id: '210000000000000002' };
    const guild = { id: '110000000000000001', ownerId: '210000000000000001' };
    const adminRole = '310000000000000001';
    const cfg = store.guild(guild.id);
    cfg.prefix = '?';
    cfg.staffPolicy.admin = adminRole;
    const member = { id: user.id, permissions: new Set([P.ManageGuild]), roles: { cache: new Set([adminRole]) } };
    guild.members = { async fetch(options) {
        assert.deepEqual(options, { user: user.id, force: true });
        return member;
    } };
    const save = value => savePrefix({ store, guild, user, value });
    await assert.rejects(save('!'), /Administrador/);
    assert.equal(cfg.prefix, '?');
    member.roles.cache.clear();
    member.permissions.add(P.Administrator);
    await assert.rejects(save('@'), /1 a 3 caracteres/);
    assert.equal(await save('!'), '!');
    assert.equal(new Store(directory).guild(guild.id).prefix, '!');
    t.mock.method(store, 'save', () => { throw Error('disco lleno'); });
    await assert.rejects(save('>'), /disco lleno/);
    assert.equal(cfg.prefix, '!');
});
