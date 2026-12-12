'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, Collection, MessageFlags, PermissionsBitField } = require('discord.js');
const { ScheduledEvents } = require('../src/scheduled-events');

const GUILD = '110000000000000001';
const ORGANIZER = '210000000000000001';
const OTHER = '210000000000000002';
const TEXT = '310000000000000001';
const VOICE = '310000000000000002';
const EVENT = '410000000000000001';
const EVENT_URL = 'https://discord.com/events/' + GUILD + '/' + EVENT;
const START = '2096-02-29T18:00-06:00';
const END = '2096-02-29T19:30-06:00';
const args = ['Torneo TSB', START, END, 'Roblox', TEXT, 'Rondas en la arena de práctica'];
const permissions = (...names) => new PermissionsBitField(names);

function fixture() {
    const requests = [], notices = [], replies = [];
    const organizer = { id: ORGANIZER, permissions: permissions('Administrator') };
    const bot = { permissions: permissions('ViewChannel', 'SendMessages', 'Connect', 'CreateEvents') };
    const everyone = { permissions: permissions('ViewChannel', 'Connect') };
    const cfg = {};
    const members = { fetchMe: async () => bot, fetch: async () => organizer };
    const guild = { id: GUILD, ownerId: OTHER, roles: { everyone }, members };
    const text = {
        id: TEXT, guildId: GUILD, type: ChannelType.GuildText,
        permissionsFor: member => member.permissions,
        send: async payload => notices.push(payload)
    };
    const voice = {
        id: VOICE, guildId: GUILD, type: ChannelType.GuildVoice,
        permissionsFor: member => member.permissions,
        permissionOverwrites: { cache: new Collection() }
    };
    guild.channels = { fetch: async id => ({ [TEXT]: text, [VOICE]: voice })[id] };
    const ctx = {
        guild, member: organizer, user: { id: ORGANIZER }, channel: text, isSlash: true,
        reply: async payload => replies.push(payload)
    };
    let delivery = () => Response.json({ id: EVENT });
    const botClient = {
        token: 'fixture',
        rest: { options: { makeRequest: async (url, init) => {
            requests.push({ route: new URL(url).pathname, method: init.method, body: JSON.parse(init.body),
                reason: decodeURIComponent(init.headers['X-Audit-Log-Reason']) });
            return delivery();
        } } }
    };
    const service = new ScheduledEvents({ guild: () => cfg }, botClient);
    async function draft(values = args, source = ctx) {
        await service.prepare(source, values);
        return replies.at(-1);
    }
    async function click(customId, fields = {}) {
        return service.handle({
            guild, guildId: GUILD, channelId: TEXT, user: ctx.user,
            isButton: () => true, customId, deferUpdate: async () => {},
            editReply: async payload => replies.push(payload), ...fields
        });
    }
    const setDelivery = value => { delivery = value; };
    return { draft, click, requests, notices, replies, organizer, bot, ctx, text, voice, setDelivery, cfg };
}

const control = (preview, index = 0) => preview.components[0].components[index].custom_id;

test('native event previews local timestamps and posts once even on simultaneous confirmation', async () => {
    const { draft, click, requests, notices, replies } = fixture();
    const preview = await draft();
    assert.deepEqual(requests, []);
    assert.deepEqual(notices, []);
    assert.equal(preview.embeds[0].fields[0].value, '<t:' + Date.parse(START) / 1000 + ':F>');
    assert.equal(preview.embeds[0].fields[1].value, '<t:' + Date.parse(END) / 1000 + ':F>');
    const id = control(preview);
    await assert.rejects(click(id, { user: { id: OTHER } }), /pertenece/);
    await assert.rejects(click(id, { guildId: OTHER }), /pertenece/);
    await assert.rejects(click(id, { channelId: VOICE }), /pertenece/);
    const attempts = await Promise.allSettled([click(id), click(id)]);
    assert.deepEqual(attempts.map(attempt => attempt.status), ['fulfilled', 'rejected']);
    assert.deepEqual(requests, [{
        route: '/api/v10/guilds/' + GUILD + '/scheduled-events',
        method: 'POST',
        reason: 'Evento programado con Timmy por ' + ORGANIZER,
        body: {
            name: 'Torneo TSB',
            description: args[5],
            privacy_level: 2,
            scheduled_start_time: '2096-03-01T00:00:00.000Z',
            scheduled_end_time: '2096-03-01T01:30:00.000Z',
            entity_type: 3,
            channel_id: null,
            entity_metadata: { location: 'Roblox' }
        }
    }]);
    assert.equal(notices.length, 1);
    assert.deepEqual(notices[0].allowedMentions, { parse: [], repliedUser: false });
    assert.equal(notices[0].enforceNonce, true);
    assert.equal(notices[0].components[0].components[0].url, EVENT_URL);
    assert.equal(replies.at(-1).components[0].components[0].url, EVENT_URL);
});

test('validates explicit time zone, real dates, future start and end order before creating a draft', async () => {
    const { draft, requests, replies } = fixture();
    for (const time of ['2096-02-30T18:00-06:00', '2096-02-29T18:00', '2096-02-29T24:00Z', '2096-02-29T18:00+15:99']) {
        await assert.rejects(draft(args.with(1, time)), /fecha válida con zona/);
    }
    await assert.rejects(draft(args.with(1, '2000-01-01T00:00Z')), /futuro/);
    await assert.rejects(draft(args.with(2, START)), /posterior/);
    assert.deepEqual(requests, []);
    assert.deepEqual(replies, []);
});

test('un aviso con diseño usa el mismo embed de la vista previa y comprueba permisos', async () => {
    const { draft, click, requests, notices, bot, cfg } = fixture();
    cfg.eventEmbedStyle = 'ficha';
    await assert.rejects(draft(), /Insertar enlaces/);
    bot.permissions.add('EmbedLinks');
    for (const design of ['ficha', 'compacto']) {
        cfg.eventEmbedStyle = design;
        const preview = await draft();
        cfg.eventEmbedStyle = 'clasico';
        await click(control(preview));
        const actual = notices.at(-1).embeds[0];
        assert.deepEqual(actual, preview.embeds[1]);
        assert.equal(actual.title, args[0]);
        if (design === 'ficha') {
            assert.equal(actual.fields[2].value, 'Roblox');
        } else {
            assert.match(actual.description, /Lugar\*\* · Roblox/);
        }
    }
    assert.equal(requests.length, 2);
});

test('revalidates organizer, bot and timing on confirmation and handles cancellation cleanly', async t => {
    const { draft, click, requests, replies, organizer, bot } = fixture();
    const preview = await draft();
    organizer.permissions.remove('Administrator');
    await click(control(preview));
    assert.match(replies.at(-1).content, /ya no tiene permiso/);
    organizer.permissions.add('Administrator');
    const next = await draft();
    bot.permissions.remove('CreateEvents');
    await click(control(next));
    assert.match(replies.at(-1).content, /Crear eventos/);
    bot.permissions.add('CreateEvents');
    const cancelled = await draft();
    await click(control(cancelled, 1));
    assert.equal(replies.at(-1).content, 'Borrador cancelado.');
    await assert.rejects(click(control(cancelled)), /ya se usó/);
    const now = Date.parse(START) - 60_000;
    const clock = t.mock.method(Date, 'now', () => now);
    const timeSensitive = await draft();
    clock.mock.mockImplementation(() => now + 120_000);
    await click(control(timeSensitive));
    assert.match(replies.at(-1).content, /futuro/);
    assert.deepEqual(requests, []);
});

test('restricted voice is private and re-evaluated just before an announcement', async () => {
    const { draft, click, voice, ctx, requests, notices, replies } = fixture();
    const voiceArgs = args.with(3, '<#' + VOICE + '>');
    const publicVoice = await draft(voiceArgs);
    voice.permissionOverwrites.cache.set(OTHER, { deny: permissions('ViewChannel') });
    await click(control(publicVoice));
    assert.match(replies.at(-1).content, /voz restringida/);
    await assert.rejects(draft(voiceArgs.with(4, ''), { ...ctx, isSlash: false }), /voz restringida/);
    assert.equal(requests.length, 0);
    const privateVoice = await draft(voiceArgs.with(4, ''));
    await click(control(privateVoice));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.channel_id, VOICE);
    assert.equal(requests[0].body.entity_type, 2);
    assert.equal(Object.hasOwn(requests[0].body, 'entity_metadata'), false);
    assert.match(replies.at(-1).content, /Inícialo desde Eventos/);
    assert.deepEqual(notices, []);
});

test('an uncertain event response is not retried and an uncertain notice preserves the event link', async t => {
    t.mock.method(console, 'warn', () => {});
    const { draft, click, requests, notices, replies, text, setDelivery } = fixture();
    setDelivery(() => new Response('Unavailable', { status: 503 }));
    const uncertain = await draft();
    await click(control(uncertain));
    assert.match(replies.at(-1).content, /no confirmó la creación.*Revisa la pestaña Eventos/);
    assert.equal(requests.length, 1);
    await assert.rejects(click(control(uncertain)), /ya se usó/);
    assert.deepEqual(notices, []);
    setDelivery(() => Response.json({ id: EVENT }));
    text.send = async () => { throw new Error('Unavailable'); };
    await click(control(await draft()));
    const result = replies.at(-1);
    assert.match(result.content, /Evento programado.*no pudo confirmar el aviso/);
    assert.equal(result.components[0].components[0].url, EVENT_URL);
    assert.equal(requests.length, 2);
});

test('a voice channel that becomes restricted during Discord creation receives no wider notice', async () => {
    const { draft, click, voice, requests, notices, replies, setDelivery } = fixture();
    const preview = await draft(args.with(3, '<#' + VOICE + '>'));
    setDelivery(() => {
        voice.permissionOverwrites.cache.set(OTHER, { deny: permissions('ViewChannel') });
        return Response.json({ id: EVENT });
    });
    await click(control(preview));
    assert.equal(requests.length, 1);
    assert.deepEqual(notices, []);
    assert.match(replies.at(-1).content, /Evento programado.*no pudo confirmar el aviso/);
    assert.equal(replies.at(-1).components[0].components[0].url, EVENT_URL);
});

test('the link to an existing event is sent privately if the preview cannot be edited', async () => {
    const { draft, click, requests } = fixture();
    const fallback = [];
    await click(control(await draft(args.with(4, ''))), {
        editReply: async () => { throw new Error('Unknown Message'); },
        followUp: async payload => fallback.push(payload)
    });
    assert.equal(requests.length, 1);
    assert.equal(fallback[0].flags, MessageFlags.Ephemeral);
    assert.equal(fallback[0].components[0].components[0].url, EVENT_URL);
});
