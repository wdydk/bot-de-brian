'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setImmediate: tick } = require('node:timers/promises');
const { ChannelType, PermissionsBitField } = require('discord.js');
const { createAudioPlayer, NoSubscriberBehavior } = require('@discordjs/voice');
const { createChannelReader, spokenText, play } = require('../src/channel-reader');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');
const { P } = require('../src/permissions');

const chat = '100000000000000001', room = '100000000000000002';
function setup(t, overrides = {}) {
    const client = new EventEmitter();
    const guild = { id: 'server', voiceStates: { cache: new Map() }, channels: { cache: new Map() } };
    const me = { id: 'bot', user: { bot: true }, voice: {} };
    client.user = { id: me.id };
    const person = { id: 'alice', user: { bot: false }, voice: { channelId: room } };
    guild.members = { me, cache: new Map([[me.id, me], [person.id, person]]) };
    guild.voiceStates.cache.set(person.id, { guild, id: person.id, channelId: room });
    const permissionsFor = m => new PermissionsBitField(m.blocked ? [P.ViewChannel] : [P.Administrator]);
    const log = [], spoken = [], played = [];
    const notice = { id: 'notice', createdTimestamp: 10, edit: async data => log.push(data.content), delete: async () => {} };
    const text = { guild, id: chat, type: ChannelType.GuildText, permissionsFor,
        async send(data) { log.push(data.content); return notice; } };
    guild.channels.cache.set(chat, text);
    guild.channels.cache.set(room, { id: room, type: ChannelType.GuildVoice, permissionsFor });
    const music = { sessions: new Map(), voiceOwnership: createVoiceOwnership(),
        openReader(g, id) {
            assert.equal(g, guild);
            assert.equal(id, room);
            me.voice.channelId = id;
            return { player: {}, ready: Promise.resolve(), close() { me.voice.channelId = null; log.push('closed'); } };
        } };
    const ctx = { guild, member: person, channel: text, reply: async msg => log.push(msg) };
    const reader = createChannelReader({ client, music, allowed: () => true,
        speak: async str => { spoken.push(str); return str; },
        playback: async (_, str) => { played.push(str); return 48; }, ...overrides });
    t.after(() => reader.shutdown());
    const command = (...args) => reader.command(ctx, args);
    const msg = (id, content, extra) => ({ id, channel: text, channelId: chat, guild, author: person.user,
        content, type: 0, createdTimestamp: 20, ...extra });
    function send(...args) { reader.reserve(msg(...args))?.approve(); }
    return { client, guild, reader, music, log, spoken, played, command, msg, send, person, text };
}

test('only new human messages in the selected channel are read after a visible notice', async t => {
    const { send, command, log, played } = setup(t);
    send(0, 'before');
    await command('on', '<#' + chat + '>');
    assert.match(log[0], /Lectura en vivo/);
    send(1, 'old', { createdTimestamp: 1 });
    send(2, 'other', { channel: { id: 'elsewhere' } });
    send(3, 'bot', { author: { bot: true } });
    send(4, 'system', { type: 6 });
    send(5, 'hook', { webhookId: 'abc' });
    send(6, '||secret||');
    send(7, '>stop');
    send(8, 'https://example.org/test');
    send(9, 'hola <@123> https://example.com/x', { type: 19 });
    send(10, 'segundo');
    await tick();
    assert.deepEqual(played, ['Hola, soy Timmy. Lectura activada.', 'hola', 'segundo']);
    assert.equal(spokenText({ author: {}, content: 'Hola '.repeat(80), type: 0 }).length, 240);
    await command('off');
    send(11, 'after');
    await tick();
    assert.equal(played.length, 3);
    assert.equal(log.filter(x => x === 'closed').length, 1);
});

test('moderation order survives asynchronous checks, edits, deletes and rejections', async t => {
    const { client, reader, command, msg, send, played } = setup(t);
    await command('on');
    await tick();
    played.length = 0;
    const first = reader.reserve(msg(1, 'first'));
    send(2, 'second');
    const deleted = reader.reserve(msg(3, 'deleted'));
    const rejected = reader.reserve(msg(4, 'rejected'));
    send(5, 'edit');
    client.emit('messageDelete', msg(3, 'deleted'));
    client.emit('messageUpdate', msg(5, 'edit'), msg(5, 'different'));
    deleted.approve();
    rejected.discardPending();
    await tick();
    assert.deepEqual(played, []);
    first.approve();
    await tick();
    assert.deepEqual(played, ['first', 'second']);
});

test('never takes over music, radio or conversational AI, and requires an accessible chat', async t => {
    const { music, command, person } = setup(t);
    music.sessions.set('server', {});
    await assert.rejects(command('on'), /ocupada/);
    music.sessions.clear();
    for (const mode of ['voice-ai', 'radio', 'music', 'lavalink']) {
        music.voiceOwnership.acquire({ guildId: 'server', mode });
        await assert.rejects(command('on'), /ocupada/);
        music.voiceOwnership.forgetGuild('server');
    }
    person.blocked = true;
    await assert.rejects(command('on'), /historial/);
    person.blocked = false;
    person.voice.channelId = null;
    await assert.rejects(command('on'), /Primero/);
    await assert.rejects(setup(t, { allowed: () => false }).command('on'), /tickets/);
});

test('if an unknown listener arrives, stop immediately and discard late results', async t => {
    const job = Promise.withResolvers();
    let signal;
    const { command, send, client, guild, log, played } = setup(t, {
        speak: (text, cancel) => {
            if (text.startsWith('Hola, soy Timmy')) return text;
            signal = cancel;
            return job.promise;
        }
    });
    await command('on');
    await tick();
    played.length = 0;
    send(1, 'private');
    send(2, 'queued');
    await tick();
    const state = { id: 'unknown', guild, channelId: room };
    guild.voiceStates.cache.set(state.id, state);
    client.emit('voiceStateUpdate', { channelId: null }, state);
    assert.equal(signal.aborted, true);
    job.resolve('late');
    await tick();
    assert.deepEqual(played, []);
    assert.ok(log.includes('closed'));
});

test('stops on permission loss, empty voice, notice deletion, disconnect or guild loss', async t => {
    for (const what of ['permission', 'empty', 'notice', 'disconnect', 'guild']) {
        const { command, client, guild, person, text, log } = setup(t);
        await command('on');
        if (what === 'permission') { person.blocked = true; client.emit('channelUpdate', text, text); }
        if (what === 'empty') {
            guild.voiceStates.cache.clear();
            client.emit('voiceStateUpdate', { channelId: room }, { guild, id: person.id, channelId: null });
        }
        if (what === 'notice') client.emit('messageDeleteBulk', new Map([['notice', { guild, id: 'notice' }]]));
        if (what === 'disconnect') client.emit('voiceStateUpdate', { channelId: room }, { guild, id: 'bot', channelId: 'other' });
        if (what === 'guild') client.emit('guildUnavailable', guild);
        assert.ok(log.includes('closed'), what);
    }
});

test('bounded backlog, interrupted playback and no leaked pending items after off', async t => {
    let signal;
    const { command, send, log, spoken } = setup(t, {
        playback: (_, pcm, cancel) => pcm.startsWith('Hola, soy Timmy') ? 48 : new Promise(resolve => {
            signal = cancel;
            cancel.addEventListener('abort', resolve, { once: true });
        })
    });
    await command('on');
    await tick();
    spoken.length = 0;
    for (let i = 0; i < 30; i++) send(i, 'hello ' + i);
    await tick();
    await command('estado');
    assert.match(log.at(-1), /En espera: 15/);
    await command('off');
    await tick();
    assert.ok(signal.aborted);
    assert.deepEqual(spoken, ['hello 0']);
});

test('the current voice mention selects this text chat and reactivation tests the same session', async t => {
    const { command, log, send, played } = setup(t);
    await command('on', '<#' + room + '>');
    await tick();
    await command('on', '<#' + chat + '>');
    await tick();
    await command('prueba');
    await tick();
    send(5, 'Ehh', { attachments: new Map([['a', {}]]) });
    await tick();
    assert.equal(played.length, 4);
    assert.match(played[0], /Lectura activada/);
    assert.match(played[1], /Uno, dos, tres/);
    assert.equal(played[1], played[2]);
    assert.equal(played[3], 'Ehh');
    await command('estado');
    assert.match(log.at(-1), /Mensajes leídos: 1/);
    assert.match(log.at(-1), /Paquetes de audio enviados: 192/);
    assert.ok(!log.includes('closed'));
});

test('pace changes apply to new messages in the same call and reset when it ends', async t => {
    const speeds = [];
    const { command, send } = setup(t, { speak: async (line, signal, pace) => { speeds.push(pace); return line; } });
    await command('on');
    await tick();
    await command('lento');
    await tick();
    send(1, 'Buenos días');
    await tick();
    await command('normal');
    await tick();
    await command('lento');
    await tick();
    await command('off');
    await command('on');
    await tick();
    assert.deepEqual(speeds, ['normal', 'lento', 'lento', 'normal', 'lento', 'normal']);
});

test('reports an audio failure instead of silently leaving the session active', async t => {
    const { command, log } = setup(t, { playback: async () => { throw Error('READER_SHORT_SEND'); } });
    await command('on');
    await tick();
    assert.ok(log.includes('closed'));
    assert.match(log.at(-1), /No pude enviar el audio/);
    await assert.rejects(command('prueba'), /Activa primero/);
});

function output(drop = false) {
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    const net = { connectionData: { packetsPlayed: 0 }, dave: { protocolVersion: 1, session: { ready: true } } };
    let pending = false;
    const connection = {
        state: { status: 'ready', networking: { state: net } },
        setSpeaking() {},
        prepareAudioPacket() { pending = true; },
        dispatchAudio() {
            if (pending && !drop) net.connectionData.packetsPlayed++;
            pending = false;
        }
    };
    connection.state.subscription = player.subscribe(connection);
    return { player, connection, net };
}

test('waits for the voice session and sends even a short partial Opus frame with padding', async () => {
    const { player, connection, net } = output();
    net.dave.session.ready = false;
    const pending = play(player, Buffer.alloc(512, 3), new AbortController().signal, connection);
    await tick();
    assert.equal(player.state.status, 'idle');
    net.dave.session.ready = true;
    const sent = await pending;
    assert.ok(sent >= 17);
    assert.equal(sent, net.connectionData.packetsPlayed);
});

test('zero packets and a missing subscription are never counted as successful playback', async () => {
    const { player, connection } = output(true);
    const run = () => play(player, Buffer.alloc(3840, 9), new AbortController().signal, connection);
    await assert.rejects(run(), /READER_SHORT_SEND/);
    connection.state.subscription = null;
    await assert.rejects(run(), /READER_NO_SUBSCRIPTION/);
});

test('uses the Discord raw audio pipeline and removes listeners on abort', async () => {
    const { player, connection } = output();
    const controller = new AbortController();
    const pending = play(player, Buffer.alloc(3840 * 5), controller.signal, connection);
    await tick();
    controller.abort();
    await pending;
    assert.equal(player.listenerCount('idle'), 0);
});
