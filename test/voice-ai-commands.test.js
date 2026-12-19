'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { MessageFlags } = require('discord.js');
const { Store } = require('../src/core');
const { CREATOR_ID } = require('../src/sensei');
const { buildBot } = require('../index');
const { createVoiceCommands, definition, registerPilotCommand } = require('../src/voice-ai/commands');
const { createVoiceAi, readPilot } = require('../src/voice-ai');
const { initializeVoiceBudget, openVoiceBudget } = require('../src/voice-ai/budget');
const { openProbeBudget } = require('./fixtures/voice-ai-legacy-budget');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');
const { createVoicePolicy } = require('../src/voice-ai/policy');

const guildId = '100000000000000001';
const otherGuildId = '100000000000000002';
const channelId = '300000000000000001';
const baseEnv = { VOICE_AI_ENABLED: 'true' };

function interaction(action, { user = CREATOR_ID, guild = guildId, voiceChannel = channelId, options = {} } = {}) {
    const replies = [];
    const request = {
        commandName: 'voice', guildId: guild, guild: guild ? { id: guild, voiceStates: { cache: new Map([[user, { channelId: voiceChannel }]]) } } : null, user: { id: user },
        options: {
            getSubcommand: () => action, getString: name => options[name] ?? null,
            getInteger: name => options[name] ?? null, getBoolean: name => options[name] ?? null
        },
        isChatInputCommand: () => true,
        reply: async data => replies.push(data),
        deferReply: async data => replies.push(data),
        editReply: async data => replies.push(data)
    };
    return { request, replies };
}

function tmp(t) {
    const dir = mkdtempSync(join(tmpdir(), 'timmy-voice-commands-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test('pilot config uses the persistent Railway mount and keeps the lab on the trial cap', () => {
    assert.equal(readPilot({}, '/data'), null);
    assert.equal(readPilot({ VOICE_AI_ENABLED: 'false' }, '/data'), null);
    assert.equal(readPilot(baseEnv, '/data').testing, true);
    assert.equal(readPilot({ ...baseEnv, RAILWAY_ENVIRONMENT_ID: 'other' }, '/tmp').ledgerDirectory, null);
    const lab = readPilot({ ...baseEnv, RAILWAY_PROJECT_ID: 'ef724dec-f708-42cd-bfb2-e130b9057705',
        RAILWAY_VOLUME_MOUNT_PATH: '/data', VOICE_AI_LEDGER_DIR: '/tmp', VOICE_AI_TESTING: 'false' }, '/tmp');
    assert.equal(lab.testing, true);
    assert.equal(lab.ledgerDirectory, '/data');
});

test('pilot guild registers exactly five subcommands without replacing other guild commands', async () => {
    const events = [];
    const client = { guilds: { fetch: async id => {
        events.push(id);
        return { commands: { create: async data => events.push(data.name) } };
    } } };
    assert.deepEqual(definition.options.map(option => option.name), ['join','leave','settings','status','usage']);
    await registerPilotCommand(client, guildId, guildId);
    assert.deepEqual(events, []);
    await registerPilotCommand(client, guildId, otherGuildId);
    assert.deepEqual(events, [guildId, 'voice']);
});

test('production can initialize its persistent ledger explicitly without enabling any guild', async t => {
    const dir = tmp(t);
    const store = new Store(dir);
    const client = { guilds: { cache: new Map() } };
    const env = { ...baseEnv, OPENAI_API_KEY: 'test-key', RAILWAY_ENVIRONMENT_ID: 'production', RAILWAY_VOLUME_MOUNT_PATH: dir };
    const before = createVoiceAi({ store, client, env });
    assert.equal(before.control.enabled, false);
    await before.shutdown();

    const first = createVoiceAi({ store, client, env: { ...env, VOICE_AI_INITIALIZE_LEDGER: 'true' } });
    try {
        assert.equal(first.control.enabled, true);
        assert.equal(first.control.summary().availableUsd, 1);
        assert.equal(first.control.getPolicy(guildId).mode, 'disabled');
        assert.deepEqual(first.guildCommands(guildId, []), []);
    } finally { await first.shutdown(); }

    const restarted = createVoiceAi({ store, client, env });
    try { assert.equal(restarted.control.enabled, true); }
    finally { await restarted.shutdown(); }
});

test('Discord slash routing is private, leaves the global menu intact and reads previous trial consumption', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'timmy-voice-commands-'));
    const before = { ...process.env };
    let app;
    t.after(async () => {
        try { await app?.shutdown(); }
        finally {
            for (const name of [...Object.keys(baseEnv), 'OPENAI_API_KEY', 'VOICE_AI_TESTING', 'VOICE_AI_LEDGER_DIR']) {
                if (before[name] === undefined) delete process.env[name];
                else process.env[name] = before[name];
            }
            rmSync(dir, { recursive: true, force: true });
        }
    });
    Object.assign(process.env, baseEnv, { OPENAI_API_KEY: 'test-key', VOICE_AI_LEDGER_DIR: dir, VOICE_AI_TESTING: 'true' });
    initializeVoiceBudget(dir);
    const previous = openProbeBudget(dir);
    previous.reserve('echo');
    previous.close();
    app = buildBot({ store: new Store(dir) });
    assert.ok(app.voiceAi.sessions);
    const global = app.slashDefinitions();
    assert.ok(!global.some(entry => entry.name === 'voice'));
    assert.strictEqual(app.voiceAi.guildCommands(otherGuildId, global), global);
    assert.strictEqual(app.voiceAi.guildCommands(guildId, global), global);
    app.store.patchGuild(guildId, { voiceAiPolicy: { mode: 'creator', roles: [], channels: [channelId], limitUsd: 20 } });
    assert.equal(app.voiceAi.guildCommands(guildId, global).length, global.length + 1);
    assert.ok(app.music.voiceOwnership);
    assert.equal(app.music.voiceGuildId, undefined);
    const created = app.client.listeners('interactionCreate');
    const send = async (action, options) => {
        const { request, replies } = interaction(action, options);
        for (const handle of created) await handle(request);
        return replies;
    };
    const denied = await send('usage', { user: 'another-admin' });
    assert.equal(denied[0].flags, MessageFlags.Ephemeral);
    assert.match(denied[1].content, /no tiene acceso/);
    assert.doesNotMatch(denied[1].content, /USD|\$20|Consumo/);
    const other = await send('usage', { guild: otherGuildId, user: 'another-owner' });
    assert.doesNotMatch(other[1].content, /USD|\$20|Consumo/);
    const allowed = await send('usage');
    assert.equal(allowed[0].flags, MessageFlags.Ephemeral);
    assert.match(allowed[1].content, /\$20.*\n.*Reservado \$0.10/);
    assert.match(allowed[1].content, /Pruebas acumuladas · \$1.00/);
});

test('join checks the local limit before connecting and only the creator sees budget details', async t => {
    const dir = tmp(t);
    initializeVoiceBudget(dir);
    const budget = openVoiceBudget(dir, { getGuildLimitUsd: id => id === guildId ? 0.10 : 20 });
    t.after(() => budget.close());
    budget.forParticipant(guildId, CREATOR_ID).reserve('echo');
    const events = [];
    const sessions = { status: () => null, join: async () => ({ phase: 'armed', channelId }) };
    const policy = { isEmergency: () => false, getPolicy: () => ({ mode: 'public' }),
        channelAllowed: () => true, canParticipate: () => true };
    const { handle } = createVoiceCommands({ store: new Store(dir), policy, sessions, budget, log: event => events.push(event) });
    const creator = interaction('join');
    await assert.rejects(handle(creator.request), { code: 'VOICE_BUDGET_GUILD', message: /este servidor.*\$0\.10.*\/voice usage/ });
    assert.equal(creator.replies[0].flags, MessageFlags.Ephemeral);
    assert.deepEqual(events, [{ phase: 'JOIN', code: 'VOICE_BUDGET_GUILD' }]);
    await assert.rejects(handle(interaction('join', { user: '200000000000000001' }).request), error => {
        assert.match(error.message, /presupuesto/);
        assert.doesNotMatch(error.message, /servidor|\$|usage/);
        return true;
    });
    const usage = interaction('usage');
    await handle(usage.request);
    assert.match(usage.replies[1].content, /este servidor.*\$0\.10/);
    assert.doesNotMatch(usage.replies[1].content, /\/voice usage/);
    const other = interaction('join', { guild: otherGuildId });
    await handle(other.request);
    assert.match(other.replies[1].content, /Activar Timmy/);
    assert.equal(budget.totals().heldUsd, 0.10);
});

test('settings are persistent and the only authorized join and leave route through the voice session manager', async t => {
    const store = new Store(tmp(t));
    const actions = [];
    const sessions = {
        join: async info => { actions.push(['join', info]); return { phase: 'armed', channelId, voice: info.settings.voice }; },
        leave: async (...args) => { actions.push(['leave', ...args]); return true; },
        status: () => ({ phase: 'armed', channelId, voice: 'echo' })
    };
    const policy = { channelAllowed: () => true, canParticipate: (_guild, id) => id === CREATOR_ID,
        getPolicy: () => ({ wake: false }), isEmergency: () => false };
    const { handle } = createVoiceCommands({ policy, wakeAvailable: true, store, sessions });
    const send = async (name, options) => {
        const { request, replies } = interaction(name, options);
        await handle(request);
        return replies;
    };
    const initial = await send('settings');
    assert.match(initial[1].content, /\*\*Echo\*\*/);
    assert.match(initial[1].content, /«Oye, Timmy» \*\*desactivado\*\*/);
    await assert.rejects(send('join', { user: 'staff' }), /no tiene acceso/);
    assert.deepEqual(actions, []);
    await send('settings', { options: { idioma: 'es', inactividad: 75 } });
    assert.deepEqual(new Store(store.directory).guild(guildId).voiceAi, { voice: 'echo', locale: 'es', idleSeconds: 75 });
    const joined = await send('join');
    assert.match(joined[1].content, /Activar Timmy\*\* una vez/);
    assert.match(joined[1].content, /confirmación privada/);
    assert.equal(actions[0][0], 'join');
    assert.equal(actions[0][1].guild.id, guildId);
    assert.equal(actions[0][1].userId, CREATOR_ID);
    assert.equal(actions[0][1].channelId, channelId);
    assert.deepEqual(actions[0][1].settings, { voice: 'echo', locale: 'es', idleSeconds: 75, wake: false });
    assert.match((await send('status'))[1].content, /En espera de activación/);
    await send('leave');
    assert.deepEqual(actions[1], ['leave', guildId, CREATOR_ID]);
});

test('join identifies configuration and Discord voice-state failures without starting a session', async t => {
    const store = new Store(tmp(t));
    const guilds = new Map();
    const policy = createVoicePolicy({ store, client: { guilds: { cache: guilds } }, enabled: true });
    const sessions = { join: () => assert.fail('Join must stop before opening a connection') };
    const { handle } = createVoiceCommands({ policy, store, sessions });
    const send = async options => {
        const { request, replies } = interaction('join', options);
        request.guild.channels = { cache: new Map() };
        guilds.set(guildId, request.guild);
        await assert.rejects(handle(request), options.expected);
        assert.deepEqual(replies, [{ flags: MessageFlags.Ephemeral }]);
    };

    await send({ expected: { code: 'VOICE_JOIN_DISABLED', message: /Habilítalo en Timmy Voice Control/ } });
    store.patchGuild(guildId, { voiceAiPolicy: { mode: 'creator', channels: [channelId], roles: [] } });
    policy.setEmergency(CREATOR_ID, true);
    await send({ expected: { code: 'VOICE_JOIN_PAUSED', message: /pausa global/ } });
    policy.setEmergency(CREATOR_ID, false);
    await send({ voiceChannel: null, expected: { code: 'VOICE_JOIN_NOT_IN_CHANNEL', message: /no te muestra conectado/ } });
    const wrongChannel = '300000000000000002';
    await send({ voiceChannel: wrongChannel, expected: { code: 'VOICE_JOIN_CHANNEL_DENIED', message: new RegExp(`<#${wrongChannel}>`) } });
    await send({ voiceChannel: wrongChannel, user: '500000000000000001', expected: { code: 'VOICE_JOIN_CHANNEL_DENIED', message: 'Tu canal actual no está habilitado para Timmy Voice AI.' } });
});

test('policy is off by default, isolates guilds and uses roles without owner or administrator bypass', async t => {
    const store = new Store(tmp(t));
    const roleId = '400000000000000001';
    const creators = [CREATOR_ID, '200000000000000001', '200000000000000002'];
    const [creator, administrator, permitted] = creators;
    const room = { id: channelId, type: 2 };
    const roleMap = new Map([[roleId, { id: roleId }], [guildId, { id: guildId }]]);
    const channelMap = new Map([[channelId, room]]);
    const members = new Map(creators.map(id => [id, {
        id, user: { id }, roles: { cache: new Map(id === permitted ? [[roleId, true]] : []) },
        permissions: { has: () => id === administrator }
    }]));
    const guild = { id: guildId, ownerId: administrator, channels: { cache: channelMap, fetch: async () => channelMap },
        members: { cache: members }, roles: { cache: roleMap, fetch: async () => roleMap },
        voiceStates: { cache: new Map(creators.map(id => [id, { channelId }])) } };
    const secondary = { ...guild, id: otherGuildId };
    const client = { guilds: { cache: new Map([[guildId, guild], [otherGuildId, secondary]]) } };
    const create = storage => createVoicePolicy({ store: storage, client, enabled: true });
    const control = create(store);
    const config = { mode: 'roles', roles: [roleId], channels: [channelId], limitUsd: 7.25 };
    assert.equal(control.getPolicy(guildId).mode, 'disabled');
    assert.throws(() => control.setPolicy(administrator, guildId, config), /creador global/);
    assert.throws(() => control.setEmergency(administrator, true), /creador global/);
    await assert.rejects(control.setPolicy(creator, guildId, { ...config, roles: [guildId] }), /Revisa el modo/);
    await control.setPolicy(creator, guildId, config);
    assert.equal(control.canParticipate(guild, permitted, channelId), true);
    assert.equal(control.canParticipate(guild, administrator, channelId), false);
    assert.equal(control.canParticipate(guild, creator, channelId), false);
    assert.equal(control.canParticipate(secondary, permitted, channelId), false);
    members.get(permitted).roles.cache.delete(roleId);
    assert.equal(control.canParticipate(guild, permitted, channelId), false);
    await assert.rejects(control.setPolicy(creator, guildId, { mode: 'public' }, () => { throw new Error('expired web session'); }), /expired web session/);
    assert.equal(control.getPolicy(guildId).mode, 'roles');
    await control.setPolicy(creator, guildId, { mode: 'public' });
    assert.equal(control.canParticipate(guild, administrator, channelId), true);
    assert.equal(control.canParticipate(guild, administrator, 'another-channel'), false);
    const reopened = create(new Store(store.directory));
    assert.equal(reopened.getPolicy(guildId).mode, 'public');
    assert.equal(reopened.getPolicy(guildId).limitUsd, 7.25);
    reopened.setEmergency(creator, true);
    const stopped = create(new Store(store.directory));
    assert.equal(stopped.isEmergency(), true);
    assert.equal(stopped.canParticipate(guild, administrator, channelId), false);
    assert.equal(stopped.getPolicy(otherGuildId).mode, 'disabled');
});

test('shared ownership only releases after the exact bot exit and backend acknowledgement', async () => {
    const ownership = createVoiceOwnership();
    const voice = ownership.acquire({ guildId, channelId, botId: 'bot', mode: 'voice-ai' });
    ownership.beginClose(voice);
    ownership.confirmBackendClosed(voice);
    assert.equal(ownership.observeBotVoiceState({ channelId }, { guild: { id: guildId }, channelId: null, id: 'human' }), false);
    assert.equal(await ownership.waitForRelease(voice, 1), false);
    assert.equal(ownership.observeBotVoiceState({ channelId }, { guild: { id: guildId }, channelId: null, id: 'bot' }), true);
    assert.equal(await ownership.waitForRelease(voice, 1), true);
});
