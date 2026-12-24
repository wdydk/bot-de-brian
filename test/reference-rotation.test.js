'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MseRotation, searchMse } = require('../src/reference-mse');
const { ReferenceSearch } = require('../src/reference-search');
const inspector = require('../src/mse-inspect');

function catalogue(count) {
    const styles = [];
    let calls = 0;
    async function fetchImpl(href) {
        const url = new URL(href);
        if (url.pathname.startsWith('/images/')) {
            return new Response(Buffer.from('89504e470d0a1a0a00000000', 'hex'), { headers: { 'content-type': 'image/png' } });
        }
        const tags = url.searchParams.get('tags').replace(' rating:general', '');
        styles.push(tags);
        // Reproduce the same ranked results even when the chosen tags change.
        if (calls++ % 3) return Response.json([]);
        return Response.json(Array.from({ length: count }, (_, i) => ({
            id: i + 1, tags: tags + ' 1boy', rating: 'general', status: 'active', width: 1200, height: 1600,
            file_url: 'https://safebooru.org/images/1/' + String(i + 1).padStart(40, '0') + '.jpg'
        })));
    }
    return { fetchImpl, styles };
}

test('MSE rota las consultas por estilo y busca otra tanda antes del límite de diez', async t => {
    t.mock.method(Math, 'random', () => 0);
    const { fetchImpl, styles } = catalogue(30);
    const rotation = new MseRotation();
    const pages = new Set();
    for (let i = 0; i < 3; i++) {
        const batch = await searchMse({ fetchImpl, rotation });
        assert.equal(batch.length, 10);
        for (const item of batch) pages.add(item.page);
        rotation.remember(batch[0], batch);
    }
    assert.equal(pages.size, 30);
    assert.equal(new Set(styles).size, 9);
    const again = await searchMse({ fetchImpl, rotation });
    assert.equal(styles[9], styles[0]);
    assert.match(again[0].page, /id=2$/);
});

function fixture(t) {
    let now = 0, sequence = 0;
    t.mock.method(Date, 'now', () => now);
    t.mock.method(Math, 'random', () => 0);
    t.mock.method(globalThis, 'fetch', catalogue(4).fetchImpl);
    t.mock.method(inspector, 'cleanPortrait', async () => true);
    const search = new ReferenceSearch();
    const events = [];
    search.onResult = (source, message) => events.push([source.user.id, message.id, visible(message)]);
    const visible = message => Number(message.data.components[0].toJSON().components.at(-1).url.split('=').at(-1));
    const advance = ms => { now += ms; };
    async function run(user = 'me') {
        advance(5000);
        const message = { id: String(++sequence) };
        await search.run({ working: true, user: { id: user }, channel: { id: 'room' },
            reply: async data => Object.assign(message, { data })
        }, { kind: 'mse', query: 'MSE' });
        return message;
    }
    async function click(message, label, fail = false) {
        advance(2000);
        const button = message.data.components[0].toJSON().components.find(b => b.label === label);
        const interaction = {
            user: { id: 'me' }, channelId: 'room', message, customId: button.custom_id,
            deferUpdate: async () => { interaction.deferred = true; },
            editReply: async data => {
                if (fail) throw Error('Discord error');
                return Object.assign(message, { data });
            },
            followUp: async () => {}
        };
        await search.navigate(interaction, true);
    }
    return { search, advance, run, click, events, visible };
}

test('cuenta los botones vistos, conserva Anterior y recicla la vista más antigua al agotarse', async t => {
    const { run, click, events, visible } = fixture(t);
    const first = await run();
    await click(first, 'Siguiente');
    await click(first, 'Anterior');
    assert.deepEqual(events, [['me', '1', 1], ['me', '1', 2], ['me', '1', 1]]);
    const second = await run();
    assert.equal(visible(second), 3);
    await click(second, 'Siguiente');
    assert.equal(visible(second), 4);
    assert.equal(visible(await run()), 2);
    assert.equal(visible(await run()), 1);
});

test('la rotación se aísla por persona, expira, se puede olvidar y solo registra entregas correctas', async t => {
    const { search, advance, run, click, events, visible } = fixture(t);
    const first = await run();
    await click(first, 'Siguiente', true);
    assert.deepEqual(events, [['me', '1', 1]]);
    assert.equal(visible(await run()), 2);
    assert.equal(visible(await run('other')), 1);
    search.forget('me');
    assert.equal(visible(await run()), 1);
    assert.equal(visible(await run('other')), 2);
    advance(30 * 60000);
    assert.equal(visible(await run()), 1);
    inspector.cleanPortrait.mock.mockImplementation(async () => false);
    const before = events.length;
    assert.equal((await run()).data.files, undefined);
    assert.equal(events.length, before);
});
