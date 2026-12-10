'use strict';

const assert = require('node:assert/strict');
const { join } = require('node:path');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const test = require('node:test');
const { Store } = require('../src/core');
const { createWeb } = require('../src/web');
const { readLabConfig, webClientFor } = require('../spike/voice-ai/stage3-live');

const APP = '200000000000000001';
const GUILD = '100000000000000001';
const OTHER = '100000000000000002';
const makeToken = id => Buffer.from(id).toString('base64url') + '.invalid.fake';
const env = { RAILWAY_PROJECT_ID: 'ef724dec-f708-42cd-bfb2-e130b9057705', RAILWAY_ENVIRONMENT_ID: 'df9c91db-3924-4fe5-99a5-730903ee40db',
    RAILWAY_SERVICE_ID: '67846a42-bd73-450e-8805-5ba9d53fab9e', RAILWAY_VOLUME_MOUNT_PATH: '/data', VOICE_SPIKE_ENABLE: 'true',
    VOICE_SPIKE_APP_ID: APP, VOICE_SPIKE_GUILD_ID: GUILD, VOICE_SPIKE_DISCORD_TOKEN: makeToken(APP), OPENAI_API_KEY: 'fake' };

test('live validation is bound to the authorized lab and rejects the wrong Discord token before login', () => {
    assert.equal(readLabConfig(env).appId, APP);
    assert.throws(() => readLabConfig({ ...env, RAILWAY_SERVICE_ID: OTHER }), { code: 'VOICE_LAB_SCOPE_MISMATCH' });
    assert.throws(() => readLabConfig({ ...env, RAILWAY_VOLUME_MOUNT_PATH: '/tmp' }), { code: 'VOICE_LAB_SCOPE_MISMATCH' });
    assert.throws(() => readLabConfig({ ...env, DISCORD_TOKEN: 'fake-primary-token' }), { code: 'VOICE_LAB_START_FORBIDDEN' });
    assert.throws(() => readLabConfig({ ...env, VOICE_SPIKE_DISCORD_TOKEN: makeToken('1422829801995243520') }), { code: 'VOICE_LAB_APP_MISMATCH' });
});

test('the live lab defaults to manual activation even with the voice experiment configured for stage one', () => {
    const wakeModel = '/opt/vosk-model-small-es-0.42';
    const configured = { ...env, VOICE_SPIKE_WAKE_ENABLED: 'true', VOICE_SPIKE_WAKE_MODEL: wakeModel };
    assert.equal(readLabConfig(configured).wakeModel, undefined);
    assert.equal(readLabConfig({ ...configured, VOICE_SPIKE_LAB_WAKE_ENABLED: 'true' }).wakeModel, wakeModel);
});

test('lab HTTP uses the real Creator Center and exposes no other Timmy panels or guilds', async t => {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-voice-stage3-lab-'));
    const client = { isReady: () => true, guilds: { cache: new Map([[GUILD, { id: GUILD }], [OTHER, { id: OTHER }]]) } };
    const scoped = webClientFor(client, GUILD);
    assert.deepEqual([...scoped.guilds.cache.keys()], [GUILD]);
    const web = createWeb({ client: scoped, store: new Store(directory), voiceControl: {}, voiceControlOnly: true,
        env: { WEB_BASE_URL: 'https://lab.example', DISCORD_CLIENT_ID: APP, DISCORD_CLIENT_SECRET: 'fake' } });
    t.after(async () => { await web.close(); rmSync(directory, { recursive: true, force: true }); });
    const address = await web.listen(0);
    const request = route => fetch(`http://127.0.0.1:${address.port}${route}`, { redirect: 'manual' });
    const health = await request('/healthz');
    assert.equal(health.status, 200);
    await health.json();
    const panel = await request('/creator/voice');
    assert.equal(panel.headers.get('location'), '/auth/login?voice=1');
    await panel.text();
    for (const route of ['/owner', '/servers', '/api/web-ai', '/commands']) {
        const response = await request(route);
        assert.equal(response.status, 404);
        await response.text();
    }
});
