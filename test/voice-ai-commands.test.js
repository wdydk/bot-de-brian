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
const { readPilot } = require('../src/voice-ai');
const { initializeVoiceBudget } = require('../src/voice-ai/budget');
const { openProbeBudget } = require('../spike/voice-ai/realtime-budget');
const { createVoiceOwnership } = require('../src/voice-ai/ownership');

const guildId = '100000000000000001';
const otherGuildId = '100000000000000002';
const channelId = '300000000000000001';
const baseEnv = { VOICE_AI_ENABLED: 'true', VOICE_AI_GUILD_ID: guildId, VOICE_AI_CHANNEL_ID: channelId };

function interaction(action, { user = CREATOR_ID, guild = guildId, options = {} } = {}) {
    const replies = [];
    const request = {
        commandName: 'voice', guildId: guild, guild: guild ? { id: guild } : null, user: { id: user },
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
    assert.equal(readPilot({ ...baseEnv, VOICE_AI_CHANNEL_ID: 'malformed' }, '/data'), null);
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
    assert.equal(app.voiceAi.guildCommands(guildId, global).length, global.length + 1);
    assert.equal(app.music.voiceGuildId, guildId);
    const created = app.client.listeners('interactionCreate');
    const send = async (action, options) => {
        const { request, replies } = interaction(action, options);
        for (const handle of created) await handle(request);
        return replies;
    };
    const denied = await send('usage', { user: 'another-admin' });
    assert.equal(denied[0].flags, MessageFlags.Ephemeral);
    assert.doesNotMatch(denied[0].content, /USD|\$20|Consumo/);
    const other = await send('usage', { guild: otherGuildId });
    assert.doesNotMatch(other[0].content, /USD|\$20|Consumo/);
    const allowed = await send('usage');
    assert.equal(allowed[0].flags, MessageFlags.Ephemeral);
    assert.match(allowed[1].content, /\$20.*\n.*Reservado \$0.10/);
    assert.match(allowed[1].content, /Pruebas acumuladas · \$1.00/);
});

test('settings are persistent and the only authorized join and leave route through the voice session manager', async t => {
    const store = new Store(tmp(t));
    const actions = [];
    const sessions = {
        join: async info => { actions.push(['join', info]); return { phase: 'armed', channelId, voice: info.settings.voice }; },
        leave: async (...args) => { actions.push(['leave', ...args]); return true; },
        status: () => ({ phase: 'armed', channelId, voice: 'echo' })
    };
    const { handle } = createVoiceCommands({ pilot: { guildId, channelId, wakeConfig: { model: 'installed' } }, store, sessions });
    const send = async (name, options) => {
        const { request, replies } = interaction(name, options);
        await handle(request);
        return replies;
    };
    const initial = await send('settings');
    assert.match(initial[1].content, /\*\*Echo\*\*/);
    assert.match(initial[1].content, /«Oye, Timmy» \*\*desactivado\*\*/);
    await send('join', { user: 'staff' });
    assert.deepEqual(actions, []);
    await send('settings', { options: { voz: 'cedar', idioma: 'es', inactividad: 75, activacion_experimental: true } });
    assert.deepEqual(new Store(store.directory).guild(guildId).voiceAi, { voice: 'cedar', locale: 'es', idleSeconds: 75, wake: true });
    const joined = await send('join');
    assert.match(joined[1].content, /Activar Timmy/);
    assert.deepEqual(actions[0], ['join', { guild: { id: guildId }, userId: CREATOR_ID, channelId,
        settings: { voice: 'cedar', locale: 'es', idleSeconds: 75, wake: true } }]);
    assert.match((await send('status'))[1].content, /En espera de activación/);
    await send('leave');
    assert.deepEqual(actions[1], ['leave', guildId, CREATOR_ID]);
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
