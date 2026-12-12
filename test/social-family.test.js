'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { Store } = require('../src/core');
const { createSocialFamily } = require('../src/social-family');

const guild = { id: '110000000000000001', name: 'Comunidad' };
const isolated = { id: '110000000000000002', name: 'Otro servidor' };
const userId = n => (210000000000000000n + BigInt(n)).toString();

function fixture(t) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-family-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const store = new Store(directory);
    return { directory, store, family: createSocialFamily(store) };
}

test('adopción virtual guarda el vínculo solo al confirmar y ambos miembros pueden retirarlo', t => {
    const { family, store, directory } = fixture(t);
    const [a, b, c] = [1, 2, 3].map(userId);
    family.validateAdoption(guild.id, a, c);
    assert.deepEqual(store.guild(guild.id).socialParents || {}, {});
    family.adopt(guild.id, a, c);
    family.adopt(guild.id, b, c);
    assert.deepEqual(new Store(directory).guild(guild.id).socialParents, { [c]: [a, b] });
    assert.throws(() => family.remove(isolated.id, a, c), /No tienes un vínculo/);
    assert.deepEqual(family.remove(guild.id, c, a), { parentId: a, childId: c });
    assert.deepEqual(store.guild(guild.id).socialParents, { [c]: [b] });
    assert.deepEqual(family.remove(guild.id, b, c), { parentId: b, childId: c });
    assert.deepEqual(store.guild(guild.id).socialParents, {});
});

test('adopción vuelve a comprobar ciclos, duplicados y cupos al guardar', t => {
    const { family, store } = fixture(t);
    const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(userId);
    assert.throws(() => family.adopt(guild.id, a, a), /otra persona/);
    assert.throws(() => family.adopt(guild.id, a, '@everyone'), /dos miembros/);
    family.validateAdoption(guild.id, c, a);
    family.adopt(guild.id, a, b);
    family.adopt(guild.id, b, c);
    assert.throws(() => family.adopt(guild.id, c, a), /formaría un ciclo/);
    assert.throws(() => family.adopt(guild.id, a, b), /ya existe/);
    family.adopt(guild.id, d, b);
    assert.throws(() => family.adopt(guild.id, e, b), /ya tiene 2/);
    for (let n = 10; n < 19; n++) family.adopt(guild.id, a, userId(n));
    assert.throws(() => family.adopt(guild.id, a, userId(19)), /hasta 10/);
    t.mock.method(store, 'save', () => { throw Error('fallo de disco'); });
    assert.throws(() => family.remove(guild.id, a, b), /fallo de disco/);
    assert.deepEqual(store.guild(guild.id).socialParents[b], [a, d]);
});

test('perfil muestra vínculos del servidor y matrimonios recíprocos sin notificaciones', t => {
    const { family, store } = fixture(t);
    const [parent, profileId, spouse, child] = [1, 2, 3, 4].map(userId);
    const member = { id: profileId, displayName: 'Nox', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' };
    store.patchGuild(guild.id, { socialMarriages: { [profileId]: spouse, [spouse]: profileId } });
    store.patchGuild(isolated.id, { socialMarriages: { [profileId]: spouse } });
    family.adopt(guild.id, parent, profileId);
    family.adopt(guild.id, profileId, child);
    const payload = family.profile(guild, member);
    const card = payload.embeds[0].toJSON();
    assert.equal(card.title, 'Familia de Nox');
    assert.equal(card.thumbnail.url, member.displayAvatarURL());
    assert.deepEqual(card.fields.map(field => field.value), [spouse, parent, child].map(id => `<@${id}>`));
    assert.deepEqual(payload.allowedMentions, { parse: [], repliedUser: false });
    assert.deepEqual(family.profile(isolated, member).embeds[0].toJSON().fields.map(field => field.value), ['—', '—', '—']);
    assert.deepEqual(store.guild(guild.id).socialMarriages, { [profileId]: spouse, [spouse]: profileId });
});
