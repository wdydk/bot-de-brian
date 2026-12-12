'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { ChannelType } = require('discord.js');
const { createWeb } = require('../src/web');
const { Store } = require('../src/core');
const { CREATOR_ID } = require('../src/sensei');
const { createVoicePolicy } = require('../src/voice-ai/policy');
const { VOICE_CONTROL_PATH: route } = require('../src/voice-ai/web');

const A = '91111111111111111';
const B = '92222222222222222';
const ADMIN = '93333333333333333';
const ROLE_A = '94000000000000001';
const SECOND_A = '94000000000000002';
const ROLE_B = '94000000000000003';
const VOICE_A = '95000000000000001';
const TEXT_A = '95000000000000002';
const VOICE_B = '95000000000000003';
const STAGE_A = '95000000000000004';
const origin = 'https://timmy.example';

async function harness(t, { wakeAvailable = true, voiceEnabled = true } = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-voice-web-'));
    const store = new Store(directory);
    const controls = { identity: CREATOR_ID, botReady: true, getRoles: null, reads: 0, writes: 0, disconnects: [] };
    const voiceChannel = (id, name, type = ChannelType.GuildVoice) => ({ id, name, type });
    const guild = (id, name, roleSpecs, channels) => {
        const roles = new Map([[id, { id, name: '@everyone' }], ...roleSpecs.map(([id, name]) => [id, { id, name }])]);
        const voices = new Map(channels.map(channel => [channel.id, channel]));
        return {
            id, name, available: true, memberCount: 20, ownerId: ADMIN,
            roles: { cache: roles, async fetch() { await controls.getRoles?.(); return roles; } },
            channels: { cache: voices, async fetch() { return voices; } }
        };
    };
    const client = {
        isReady: () => controls.botReady,
        guilds: { cache: new Map([
            [A, guild(A, 'Servidor <script>A</script>', [[ROLE_A, 'Rol <img>'], [SECOND_A, 'Voz B']],
                [voiceChannel(VOICE_A, 'Sala & voz'), voiceChannel(TEXT_A, 'Solo texto', ChannelType.GuildText), voiceChannel(STAGE_A, 'Escenario', ChannelType.GuildStageVoice)])],
            [B, guild(B, 'Servidor dos', [[ROLE_B, 'Rol externo']], [voiceChannel(VOICE_B, 'Sala externa')])]
        ]) }
    };
    const state = createVoicePolicy({ store, client, enabled: true });
    const voiceControl = {
        ...state, enabled: true, wakeAvailable,
        getPolicy(id) { controls.reads++; return state.getPolicy(id); },
        async setPolicy(...args) { controls.writes++; return state.setPolicy(...args); },
        activeSessions: () => [{ guildId: A, channelId: VOICE_A, phase: 'listening', participantCount: 2 }],
        usage: id => id === A ? { month: '2026-12', monthlyLimitUsd: 15, estimatedUsd: 0.25, heldUsd: 0.1,
            availableUsd: 14.65, users: [{ userId: CREATOR_ID, estimatedUsd: 0.25, heldUsd: 0.1 }] } : null,
        summary: () => ({ monthlyLimitUsd: 20, monthly: { availableUsd: 19.65 }, testing: { availableUsd: 0.65 } }),
        async disconnect(...args) { controls.disconnects.push(args); }
    };
    const web = createWeb({ client, store, voiceControl: voiceEnabled ? voiceControl : undefined, env: { WEB_BASE_URL: origin, DISCORD_CLIENT_ID: 'app', DISCORD_CLIENT_SECRET: 'fake',
        OWNER_DASHBOARD_USER_ID: ADMIN }, fetchImpl: async (url, options) => {
        if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'fake-token', scope: 'identify guilds', expires_in: 3600 });
        if (url.endsWith('/users/@me')) {
            assert.equal(options.headers.Authorization, 'Bearer fake-token');
            return Response.json({ id: controls.identity, username: 'Usuario de prueba' });
        }
        if (url.includes('/users/@me/guilds')) return Response.json([{ id: A, name: 'Servidor A', owner: true, permissions: '8' }]);
        throw Error('Unexpected Discord request');
    } });
    t.after(async () => { await web.close(); rmSync(directory, { force: true, recursive: true }); });
    const address = await web.listen(0);
    const request = (path, cookie, options = {}) => fetch(`http://127.0.0.1:${address.port}${path}`, {
        ...options, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...options.headers }
    });
    const login = async (identity = CREATOR_ID) => {
        controls.identity = identity;
        const start = await request('/auth/login?voice=1');
        const state = new URL(start.headers.get('location')).searchParams.get('state');
        const response = await request(`/auth/callback?code=test&state=${state}`, start.headers.get('set-cookie').split(';')[0]);
        assert.equal(response.status, 303);
        assert.equal(response.headers.get('location'), voiceEnabled && identity === CREATOR_ID ? route : '/servers');
        return response.headers.get('set-cookie').split(';')[0];
    };
    const view = async (cookie, guildId = A) => {
        const response = await request(`${route}?guild=${guildId}`, cookie);
        assert.equal(response.status, 200);
        const html = await response.text();
        return { html, csrf: /name="csrf" value="([^"]+)"/.exec(html)[1], headers: response.headers };
    };
    const post = (cookie, csrf, form, extra = {}) => request(route, cookie, {
        method: 'POST', headers: { Origin: origin, ...extra.headers }, body: new URLSearchParams([['csrf', csrf], ...form]), ...extra.options
    });
    return { request, login, view, post, controls, state, store, directory };
}

const draft = (roles = [ROLE_A], channels = [VOICE_A], mode = 'roles', limit = '7.50') => [
    ['action', 'save'], ['guild', A], ['mode', mode], ['limit', limit], ...roles.map(value => ['role', value]), ...channels.map(value => ['channel', value])
];

test('Voice Control protects anonymous access and renders only escaped, creator-private inventory', async t => {
    const h = await harness(t);
    const anonymous = await h.request(route);
    assert.equal(anonymous.status, 303);
    assert.equal(anonymous.headers.get('location'), '/auth/login?voice=1');
    assert.equal(anonymous.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal(anonymous.headers.get('cache-control'), 'no-store');
    assert.equal((await h.post(null, 'untrusted', [['action', 'emergency']])).status, 401);
    assert.doesNotMatch(await (await h.request('/')).text(), /\/creator\/voice|Timmy Voice Control/);
    const cookie = await h.login();
    const { html, headers } = await h.view(cookie);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal(headers.get('referrer-policy'), 'same-origin');
    assert.match(html, /<a href="\/creator\/voice">Timmy Voice Control<\/a>/);
    assert.match(html, /Servidor &lt;script&gt;A&lt;\/script&gt;/);
    assert.match(html, /Rol &lt;img&gt;/);
    assert.match(html, /Sala &amp; voz/);
    assert.doesNotMatch(html, /<script>A<\/script>|Rol <img>|Solo texto|Escenario|@everyone|Rol externo|Sala externa/);
    assert.match(html, /Roles autorizados/);
    assert.match(html, /Público en este servidor/);
    assert.match(html, /Presupuesto mensual global \$20.00/);
    assert.match(html, /Consumo por ID de usuario de Discord/);
    assert.match(html, /\$0\.25/);
    assert.match(html, /Desconectar sesión/);
});

test('Voice Control is optional and the public site remains available alongside it', async t => {
    for (const voiceEnabled of [true, false]) {
        await t.test(voiceEnabled ? 'enabled' : 'disabled', async t => {
            const h = await harness(t, { voiceEnabled });
            for (const [path, heading] of [['/', /Timmy Max/], ['/guia', /Guía rápida/], ['/commands', /Directorio de comandos/]]) {
                const response = await h.request(path);
                assert.equal(response.status, 200);
                const html = await response.text();
                assert.match(html, heading);
                assert.doesNotMatch(html, /\/creator\/voice|<code>9[0-9]{16,19}<\/code>/);
            }
            const privacy = await h.request('/privacy');
            assert.equal(privacy.status, 200);
            assert.match(await privacy.text(), /Conversaciones de voz[\s\S]*OpenAI Realtime[\s\S]*Voice conversations[\s\S]*OpenAI Realtime/);
            const cookie = await h.login();
            const home = await (await h.request('/', cookie)).text();
            assert.equal(/href="\/creator\/voice"/.test(home), voiceEnabled);
            if (!voiceEnabled) {
                assert.equal((await h.request(route, cookie)).status, 404);
                assert.equal((await h.post(cookie, 'untrusted', [['action', 'emergency']])).status, 404);
                assert.equal(h.controls.reads, 0);
                assert.equal(h.controls.writes, 0);
            }
        });
    }
});

test('Voice Control requests consume the shared website rate limit', async t => {
    const h = await harness(t);
    for (let request = 0; request < 120; request++) {
        const response = await h.request(route, null, { headers: { 'X-Forwarded-For': `10.0.0.${request + 1}` } });
        assert.equal(response.status, 303);
        await response.text();
    }
    const voice = await h.request(route);
    assert.equal(voice.status, 429);
    assert.equal(voice.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal((await h.request('/commands')).status, 429);
});

test('the guild owner and a different Owner Center identity cannot see or mutate Voice Control', async t => {
    const h = await harness(t);
    const cookie = await h.login(ADMIN);
    const home = await (await h.request('/', cookie)).text();
    assert.doesNotMatch(home, /\/creator\/voice|Timmy Voice Control/);
    const panel = await h.request(route, cookie);
    assert.equal(panel.status, 403);
    assert.doesNotMatch(await panel.text(), /Servidor &lt;script|Timmy Voice Control|Desconectar sesión|\$0\.25/);
    assert.equal((await h.post(cookie, 'untrusted', [['action', 'emergency']])).status, 403);
    assert.equal(h.controls.reads, 0);
    assert.equal(h.controls.writes, 0);
});

test('Discord identity is freshly rechecked before both reads and writes', async t => {
    const h = await harness(t);
    const cookie = await h.login();
    const { csrf } = await h.view(cookie);
    const reads = h.controls.reads;
    h.controls.identity = ADMIN;
    assert.equal((await h.request(route, cookie)).status, 403);
    assert.equal((await h.post(cookie, csrf, draft())).status, 403);
    assert.equal(h.controls.reads, reads);
    assert.equal(h.controls.writes, 0);
});

test('Voice Control validates the method, exact origin, content type and singular CSRF token', async t => {
    const h = await harness(t);
    const cookie = await h.login();
    const { csrf } = await h.view(cookie);
    assert.equal((await h.request(route, cookie, { method: 'DELETE' })).status, 405);
    assert.equal((await h.post(cookie, csrf, draft(), { headers: { Origin: 'https://foreign.example' } })).status, 403);
    assert.equal((await h.request(route, cookie, { method: 'POST',
        body: new URLSearchParams([['csrf', csrf], ...draft()]) })).status, 403);
    assert.equal((await h.post(cookie, csrf, draft(), { headers: { 'Content-Type': 'application/json' } })).status, 415);
    assert.equal((await h.post(cookie, 'wrong-token', draft())).status, 403);
    assert.equal((await h.post(cookie, csrf, [['csrf', csrf], ...draft()])).status, 403);
    assert.equal(h.controls.writes, 0);
});

test('mobile form submissions require affirmative same-origin evidence when Origin is omitted or null', async t => {
    const h = await harness(t);
    const cookie = await h.login();
    const { csrf } = await h.view(cookie);
    const fromPanel = origin + route + '?guild=' + A;
    const send = (headers, token = csrf) => h.request(route, cookie, { method: 'POST', headers,
        body: new URLSearchParams([['csrf', token], ...draft()]) });
    for (const headers of [
        { Origin: 'null' },
        { Origin: 'null', 'Sec-Fetch-Site': 'same-site', Referer: fromPanel },
        { Origin: 'null', 'Sec-Fetch-Site': 'same-origin', Referer: 'https://foreign.example/creator/voice' },
        { Origin: 'null', 'Sec-Fetch-Site': 'same-origin', Referer: 'not a URL' },
        { Origin: 'null', Referer: origin + '/other' },
        { Origin: 'https://foreign.example', 'Sec-Fetch-Site': 'same-origin', Referer: fromPanel }
    ]) assert.equal((await send(headers)).status, 403);
    assert.equal((await send({ Origin: 'null', Referer: fromPanel }, 'wrong')).status, 403);
    assert.equal(h.controls.writes, 0);
    assert.equal((await send({ Origin: 'null', Referer: fromPanel })).status, 303);
    assert.equal((await send({ 'Sec-Fetch-Site': 'same-origin' })).status, 303);
    assert.equal((await send({ Origin: 'null', 'Sec-Fetch-Site': 'same-origin' })).status, 303);
    assert.equal(h.controls.writes, 3);
});

test('only valid multiple roles and normal voice channels from the selected guild can be saved', async t => {
    const h = await harness(t, { wakeAvailable: false });
    const cookie = await h.login();
    const { csrf } = await h.view(cookie);
    for (const fields of [draft([ROLE_B]), draft([A]), draft([], [VOICE_A]), draft([ROLE_A], [VOICE_B]), draft([ROLE_A], [TEXT_A]),
        draft([ROLE_A], [STAGE_A]), draft([ROLE_A], [], 'public'), draft([ROLE_A, ROLE_A]), draft([ROLE_A], [VOICE_A], 'public', '20.01')]) {
        assert.equal((await h.post(cookie, csrf, fields)).status, 400);
    }
    assert.equal(h.controls.writes, 0);
    const saved = await h.post(cookie, csrf, [...draft([ROLE_A, SECOND_A]), ['wake', 'yes']]);
    assert.equal(saved.status, 303);
    assert.equal(saved.headers.get('location'), `${route}?guild=${A}`);
    assert.deepEqual(new Store(h.directory).data.guilds[A].voiceAiPolicy, { mode: 'roles', roles: [ROLE_A, SECOND_A],
        channels: [VOICE_A], limitUsd: 7.5, wake: true });
    assert.equal(h.state.getPolicy(B).mode, 'disabled');
    const html = (await h.view(cookie)).html;
    assert.match(html, new RegExp(`type="checkbox" name="role" value="${ROLE_A}" checked`));
    assert.match(html, new RegExp(`type="checkbox" name="channel" value="${VOICE_A}" checked`));
    assert.match(html, /name="wake" value="yes" checked/);
    assert.match(html, /La activación experimental está deshabilitada en esta instancia/);
    assert.match(html, /value="7\.5"/);
});

test('forced disconnect and the emergency switch require verified creator POST actions and persist policy', async t => {
    const h = await harness(t);
    const cookie = await h.login();
    const { csrf } = await h.view(cookie);
    const response = await h.request(`${route}?action=emergency`, cookie);
    assert.equal(response.status, 200);
    assert.equal(h.state.isEmergency(), false);
    assert.equal((await h.post(cookie, csrf, [['action', 'disconnect'], ['guild', A]])).status, 303);
    assert.deepEqual(h.controls.disconnects, [[CREATOR_ID, A]]);
    assert.equal((await h.post(cookie, csrf, [...draft(), ['wake', 'yes']])).status, 303);
    assert.equal((await h.post(cookie, csrf, [['action', 'disable'], ['guild', A]])).status, 303);
    assert.deepEqual(h.state.getPolicy(A), { mode: 'disabled', roles: [ROLE_A], channels: [VOICE_A], limitUsd: 7.5, wake: true });
    h.controls.botReady = false;
    assert.equal((await h.post(cookie, csrf, [['action', 'emergency']])).status, 303);
    assert.equal(new Store(h.directory).data.voiceAiEmergency, true);
    assert.equal((await h.post(cookie, csrf, [['action', 'resume']])).status, 303);
    assert.equal(new Store(h.directory).data.voiceAiEmergency, false);
});

test('logging out while role metadata is checked aborts a pending write', async t => {
    for (const [label, step] of [['selector metadata', 1], ['policy commit validation', 2]]) {
        await t.test(label, async t => {
            const h = await harness(t);
            const cookie = await h.login();
            const { csrf } = await h.view(cookie);
            const entered = Promise.withResolvers(), release = Promise.withResolvers();
            let fetches = 0;
            h.controls.getRoles = async () => {
                if (++fetches !== step) return;
                entered.resolve();
                await release.promise;
            };
            const changes = h.post(cookie, csrf, draft());
            await entered.promise;
            try {
                const loggedOut = await h.request('/logout', cookie, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ csrf }) });
                assert.equal(loggedOut.status, 303);
            } finally { release.resolve(); }
            assert.equal((await changes).status, 403);
            assert.equal(h.controls.writes, step - 1);
            assert.equal(h.state.getPolicy(A).mode, 'disabled');
            assert.equal(new Store(h.directory).data.guilds[A]?.voiceAiPolicy, undefined);
        });
    }
});
