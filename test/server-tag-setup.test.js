'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ButtonStyle, MessageFlags } = require('discord.js');
const { Store, UserError } = require('../src/core');
const { P } = require('../src/permissions');
const { installSetup } = require('../src/setup');

const roleId = '310000000000000001', other = '410000000000000001';

function find(panel, label) {
    return panel.components.flatMap(row => row.components).find(c => (c.label || c.placeholder) === label);
}

async function harness() {
    const user = { id: '210000000000000001' };
    const member = { id: user.id, permissions: { has: p => p === P.Administrator } };
    const guild = {
        id: '110000000000000001', roles: { cache: new Map([[roleId, {}]]) },
        members: { fetch: async options => {
            assert.deepEqual(options, { user: user.id, force: true });
            return member;
        } }
    };
    const store = { data: { guilds: {} }, guild: Store.prototype.guild };
    const cfg = store.guild(guild.id);
    const writes = [], preview = { matching: 3, missing: 5, unknown: 2, token: 'aabbccddeeff' };
    const serverTags = {
        async preview(ctx, revision) {
            assert.equal(ctx.member, member);
            assert.equal(revision, cfg.serverTag.revision);
            return preview;
        },
        async configure(ctx, patch, revision, token) {
            assert.equal(ctx.member, member);
            assert.equal(revision, cfg.serverTag.revision);
            if (patch.roleId === other) throw new UserError('Rol reservado.');
            writes.push({ patch, token });
            return cfg.serverTag = { ...cfg.serverTag, ...patch, revision: revision + 1 };
        }
    };
    let home;
    const handle = installSetup({ add: (...args) => { home = args.at(-1); }, store, serverTags });
    async function press(control, values = [], overrides = {}) {
        assert.ok(control?.custom_id);
        let result, deferred = false;
        const i = {
            guild, user, customId: control.custom_id, values,
            isButton: () => control.type === 2, isRoleSelectMenu: () => control.type === 6,
            isStringSelectMenu: () => control.type === 3, isModalSubmit: () => Boolean(overrides.fields),
            deferUpdate: async () => { deferred = true; },
            showModal: async data => { assert.ok(!deferred); result = data; },
            reply: async data => { assert.ok(!deferred); result = data; },
            editReply: async data => { assert.ok(deferred); result = data; }, ...overrides
        };
        assert.ok(await handle(i));
        const response = JSON.parse(JSON.stringify(result));
        for (const row of response.components || []) for (const c of row.components) assert.ok(c.custom_id.length <= 100);
        return response;
    }
    const root = JSON.parse(JSON.stringify(await home({ guild, member, user, isSlash: true, reply: data => data })));
    const menu = find(root, 'Elige una función');
    const entry = menu.options.find(c => c.label === 'Etiqueta de servidor');
    const open = () => press(menu, [entry.value]);
    return { cfg, guild, member, writes, preview, press, open };
}

test('la etiqueta tiene su propia sección, otro servidor por ID, rol exclusivo y pausa', async () => {
    const h = await harness();
    let panel = await h.open();
    assert.match(panel.embeds[0].description, new RegExp(h.guild.id));
    assert.ok(find(panel, 'Activar').disabled);
    const modal = await h.press(find(panel, 'Otro servidor'));
    const submit = id => h.press(modal, [], { fields: { getTextInputValue: () => id } });
    assert.match((await submit('TEST')).content, /ID numérico/);
    panel = await submit(other);
    assert.equal(h.cfg.serverTag.guildId, other);
    assert.match((await submit(h.guild.id)).content, /cambió/);
    assert.match((await h.press(find(panel, 'Elegir rol de etiqueta'), [other])).content, /reservado/);
    const selected = await h.press(find(panel, 'Elegir rol de etiqueta'), [roleId]);
    assert.equal(h.cfg.serverTag.roleId, roleId);
    assert.equal(h.cfg.serverTag.enabled, false);
    assert.match(selected.embeds[0].description, /a mano/);
    assert.ok(!find(await h.press(find(selected, 'Vista previa')), 'Confirmar baneos'));
    const active = await h.press(find(selected, 'Activar'));
    assert.equal(h.cfg.serverTag.enabled, true);
    assert.ok(!find(active, 'Otro servidor'));
    assert.match((await h.press(find(selected, 'Quitar rol'))).content, /cambió/);
    const paused = await h.press(find(active, 'Pausar'));
    assert.equal(h.cfg.serverTag.enabled, false);
    assert.equal(h.cfg.serverTag.roleId, roleId);
    panel = await h.press(find(paused, 'Quitar rol'));
    await h.press(find(panel, 'Este servidor'));
    assert.equal(h.cfg.serverTag.roleId, null);
    assert.equal(h.cfg.serverTag.guildId, null);
    assert.ok(h.writes.every(write => !write.token));
});

for (const [action, label] of [['ban', 'Confirmar baneos'], ['kick', 'Confirmar expulsiones']]) {
    test('exige vista previa y confirmación independiente para ' + action, async () => {
        const h = await harness();
        const panel = await h.press(find(await h.open(), 'Si falta la etiqueta'), [action]);
        assert.ok(!find(panel, 'Activar'));
        const before = find(panel, 'Revisar antes de activar');
        await h.press({ ...before, custom_id: before.custom_id.replace(/preview$/, 'on') });
        const impact = await h.press(before);
        assert.equal(h.writes.length, 1);
        assert.equal(h.cfg.serverTag.enabled, false);
        assert.match(impact.embeds[0].fields[0].value, /una hora/);
        assert.match(impact.embeds[0].fields[1].value, /Sin la etiqueta · \*\*5/);
        const confirm = find(impact, label);
        assert.equal(confirm.style, ButtonStyle.Danger);
        await h.press(confirm);
        assert.deepEqual(h.writes.at(-1), { patch: { enabled: true }, token: h.preview.token });
        await h.press(confirm);
        assert.equal(h.writes.length, 2);
    });
}

test('evita confirmar sin coincidencias, con baneos desactivados o sin autorización', async () => {
    const h = await harness();
    const panel = await h.press(find(await h.open(), 'Si falta la etiqueta'), ['ban']);
    const check = find(panel, 'Revisar antes de activar');
    h.preview.matching = 0;
    assert.ok(!find(await h.press(check), 'Confirmar baneos'));
    h.preview.matching = 1;
    h.cfg.bansEnabled = false;
    const blocked = await h.press(check);
    assert.ok(!find(blocked, 'Confirmar baneos'));
    assert.match(blocked.embeds[0].fields[0].value, /Baneos en pausa/);
    h.cfg.bansEnabled = true;
    const confirm = find(await h.press(check), 'Confirmar baneos');
    assert.equal((await h.press(confirm, [], { user: { id: other } })).flags, MessageFlags.Ephemeral);
    assert.equal((await h.press(confirm, [], { guild: { id: other } })).flags, MessageFlags.Ephemeral);
    const modal = await h.press(find(panel, 'Otro servidor'));
    h.member.permissions.has = () => false;
    assert.equal((await h.press(find(panel, 'Otro servidor'))).flags, MessageFlags.Ephemeral);
    assert.match((await h.press(modal, [], { fields: { getTextInputValue: () => other } })).content, /Administrador/);
    assert.match((await h.press(confirm)).content, /Administrador/);
    assert.equal(h.writes.length, 1);
});
