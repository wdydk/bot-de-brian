'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { ChannelType, MessageFlags, MessageFlagsBitField } = require('discord.js');
const { Store } = require('../src/core');
const { CREATOR_ID, BRI_ID } = require('../src/sensei');
const { createCreatorSetup } = require('../src/creator-setup');

const first = '111111111111111111', second = '222222222222222222';
const controls = view => view.components.flatMap(row => row.toJSON().components);
const button = (view, label) => controls(view).find(item => item.label === label).custom_id;

function harness(t, enabled = true) {
    const dir = mkdtempSync(join(tmpdir(), 'timmy-creator-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const store = new Store(dir);
    const blocked = new Set();
    const cache = new Map([first, second].map(id => [id, { id, name: 'Servidor ' + id, ownerId: BRI_ID }]));
    const setup = createCreatorSetup({ client: { guilds: { cache } }, store, enabled, guildAllowed: id => !blocked.has(id) });
    async function interact(customId, values, extra = {}) {
        let payload;
        const send = async data => { payload = data; };
        const handled = await setup.handle({
            customId, values, user: { id: CREATOR_ID }, channel: { type: ChannelType.DM },
            isButton: () => !values, isStringSelectMenu: () => Boolean(values),
            reply: send, update: send, editReply: send, deferUpdate: async () => {}, ...extra
        });
        assert.ok(handled);
        return payload;
    }
    return { store, setup, interact, blocked, cache };
}

test('el panel y cada botón exigen la cuenta del creador y un mensaje privado', async t => {
    const { setup, interact, store } = harness(t);
    assert.equal(await setup.handle({ customId: 'tm:setup:otro' }), false);
    assert.throws(() => setup.panel(BRI_ID), /Solo el creador/);
    const guild = { guildId: first, message: { flags: new MessageFlagsBitField(MessageFlags.Ephemeral) } };
    const menu = await interact('tm:creator:open', null, guild);
    assert.equal(menu.flags, MessageFlags.Ephemeral);
    const select = controls(menu)[0].custom_id;
    const change = button(await interact(select, [first], guild), 'Activar Astra');
    for (const id of ['tm:creator:open', select, change, 'tm:creator:page:0', 'tm:creator:close']) {
        await assert.rejects(interact(id, null, { ...guild, user: { id: BRI_ID, username: 'Brian' } }), /Solo el creador/);
        await assert.rejects(interact(id, null, { guildId: first }), /privado/);
    }
    await assert.rejects(interact(change, null, { channel: { type: ChannelType.GroupDM } }), /privado/);
    assert.deepEqual(store.data.guilds, {});
});

test('el creador elige por ID y los cambios son persistentes, independientes e idempotentes', async t => {
    const { setup, store, interact } = harness(t);
    const menu = setup.panel(CREATOR_ID);
    assert.equal(menu.flags, undefined);
    const selected = await interact(controls(menu)[0].custom_id, [first]);
    assert.match(selected.embeds[0].toJSON().description, /GPT-6\.2 Sol/);
    assert.deepEqual(store.data.guilds, {});
    const enable = button(selected, 'Activar Astra');
    const after = await interact(enable);
    assert.match(after.embeds[0].toJSON().description, /GPT-6\.3 Astra/);
    await interact(enable);
    const reloaded = new Store(store.directory);
    assert.equal(reloaded.guild(first).astraEnabled, true);
    assert.equal(reloaded.data.guilds[second], undefined);
    await interact(button(after, 'Volver a Sol'));
    assert.equal(new Store(store.directory).guild(first).astraEnabled, false);
    const closed = await interact(button(after, 'Cerrar'));
    assert.deepEqual(closed.components, []);
    assert.deepEqual(closed.embeds, []);
});

test('divide la lista en páginas sin servidores bloqueados, no disponibles ni identificadores inválidos', async t => {
    const { setup, cache, blocked, interact } = harness(t);
    blocked.add(first);
    cache.get(second).available = false;
    cache.set('x', { id: 'x', name: 'Falso' });
    assert.equal(controls(setup.panel(CREATOR_ID)).length, 1);
    for (let n = 0; n < 26; n++) {
        const id = '3000000000000000' + String(n).padStart(2, '0');
        cache.set(id, { id, name: 'Club' });
    }
    const view = setup.panel(CREATOR_ID);
    const next = await interact(button(view, 'Siguiente'));
    assert.equal(controls(view)[0].options.length, 25);
    assert.equal(controls(next)[0].options.length, 1);
    const values = [view, next].flatMap(page => controls(page)[0].options.map(item => item.value));
    assert.deepEqual(values, [...cache.keys()].slice(3));
    assert.deepEqual(controls(await interact(button(next, 'Anterior'))), controls(view));
});

test('rechaza controles inválidos y revierte un cambio si falla el guardado', async t => {
    const { interact, store } = harness(t);
    await assert.rejects(interact('tm:creator:select:0', [first, second]), /abrir/);
    await assert.rejects(interact('tm:creator:select:0', ['desconocido']), /disponible/);
    await assert.rejects(interact('tm:creator:on:0:' + first + ':extra'), /abrir/);
    store.patchGuild(first, { astraEnabled: false });
    t.mock.method(store, 'save', () => { throw Error('Fallo de guardado'); });
    await assert.rejects(interact('tm:creator:on:0:' + first), /Fallo de guardado/);
    assert.equal(store.guild(first).astraEnabled, false);
});

test('revalida el servidor al guardar y nunca activa la IA ni cambia el proveedor', async t => {
    const { interact, cache, blocked, store } = harness(t);
    const change = 'tm:creator:on:0:' + first;
    await assert.rejects(interact(change, null, { deferUpdate: async () => blocked.add(first) }), /disponible/);
    blocked.clear();
    cache.get(first).available = false;
    await assert.rejects(interact(change), /disponible/);
    cache.get(first).available = true;
    store.patchGuild(first, { ai: false });
    await assert.rejects(interact(change), /apagada/);
    assert.equal(store.guild(first).ai, false);
    assert.notEqual(store.guild(first).astraEnabled, true);
    const disabled = harness(t, false);
    const view = await disabled.interact(change);
    assert.match(view.embeds[0].toJSON().description, /OpenAI/);
    assert.deepEqual(disabled.store.data.guilds, {});
});
