'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Collection, PermissionsBitField, Routes } = require('discord.js');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { P } = require('../src/permissions');
const { tagState } = require('../src/server-tags');

const guildId = '110000000000000001', otherId = '110000000000000002', roleId = '310000000000000001';
const identity = (id = guildId, enabled = true) => ({ identity_guild_id: id, identity_enabled: enabled, tag: 'MAX' });
const hour = 3600_000;

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-tags-'));
    const store = new Store(dir), cfg = store.guild(guildId);
    const guild = { id: guildId, ownerId: '210000000000000001', available: true };
    const members = new Collection(), actions = [], reads = [];
    const role = { id: roleId, guild, position: 2, editable: true, permissions: new PermissionsBitField() };
    guild.roles = { cache: new Collection([[roleId, role]]), fetch: async id => guild.roles.cache.get(id) };
    function person(id, position = 1, bits = []) {
        const user = { id, bot: false, primary_guild: null };
        const cache = new Collection();
        const m = {
            guild, id, user, permissions: new PermissionsBitField(bits), kickable: true, bannable: true,
            roles: { cache, highest: { position, comparePositionTo: r => position - r.position },
                add: async r => { cache.set(r.id, r); actions.push(['add', id]); },
                remove: async r => { cache.delete(r.id); actions.push(['remove', id]); } },
            ban: async () => actions.push(['ban', id]), kick: async () => actions.push(['kick', id])
        };
        members.set(id, m);
        return m;
    }
    const owner = person(guild.ownerId, 20);
    const bot = person('210000000000000002', 10, [P.ManageRoles, P.BanMembers, P.KickMembers]);
    bot.user.bot = true;
    const member = person('210000000000000003');
    guild.members = { cache: members, me: bot, fetchMe: async () => bot, fetch: async input => members.get(input.user || input) };
    const ctx = { guild, member: owner, user: owner.user };
    const client = Object.assign(new EventEmitter(), { user: bot.user, destroy: async () => {},
        guilds: { cache: new Collection([[guildId, guild]]) }, rest: {
            async get(route, options) {
                reads.push(route);
                if (route === Routes.guildMembers(guildId)) {
                    assert.equal(options.query.get('limit'), '1000');
                    return members.map(m => ({ user: m.user, pending: m.pending, roles: [...m.roles.cache.keys()] }));
                }
                return members.find(m => Routes.user(m.id) === route)?.user;
            }
        } });
    const app = buildBot({ store, client }), tags = app.serverTags;
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    let now = 1_900_000_000_000;
    tags.now = () => now;
    const patch = (change, token) => tags.configure(ctx, change, cfg.serverTag.revision, token);
    const preview = () => tags.preview(ctx, cfg.serverTag.revision);
    const scan = () => tags.reconcile(guild);
    async function activate(action = 'none') {
        if (action === 'none') await patch({ roleId });
        else {
            owner.user.primary_guild = identity();
            await patch({ action });
        }
        const token = action === 'none' ? undefined : (await preview()).token;
        await patch({ enabled: true }, token);
        await scan();
    }
    return { app, tags, cfg, guild, owner, bot, role, member, ctx, person, client, store, actions, reads,
        patch, preview, activate, scan, advance: ms => now += ms };
}

test('la etiqueta debe ser visible y del servidor exacto, y un perfil parcial no equivale a ausencia', () => {
    const state = primary_guild => tagState({ primary_guild }, guildId);
    assert.equal(state(identity()), 'matching');
    assert.equal(state(identity(otherId)), 'missing');
    assert.equal(state(identity(guildId, false)), 'missing');
    assert.equal(state(null), 'missing');
    for (const data of [undefined, {}, identity(guildId, null), identity(''), { ...identity(), tag: null }]) {
        assert.equal(state(data), 'unknown');
    }
});

test('apagada por defecto, sincroniza al activar, al entrar y al cambiar de servidor con el mismo texto', async t => {
    const h = fixture(t);
    const user = h.member.user;
    user.primary_guild = identity(otherId);
    await h.scan();
    assert.equal(h.reads.length, 0);
    await h.patch({ guildId: otherId });
    await h.activate();
    assert.deepEqual(h.actions, [['add', user.id]]);
    const saved = new Store(h.store.directory);
    assert.deepEqual(saved.guild(guildId).serverTag, h.cfg.serverTag);
    assert.equal(saved.guild(otherId).serverTag.enabled, false);
    const update = h.client.listeners('userUpdate')[0];
    user.primary_guild = identity();
    await update({ primaryGuild: { identityGuildId: otherId } }, user);
    await h.scan();
    assert.deepEqual(h.actions.at(-1), ['remove', user.id]);
    user.primary_guild = identity(otherId);
    await update({}, { ...user, primaryGuild: { identityGuildId: otherId } });
    assert.deepEqual(h.actions.at(-1), ['add', user.id]);
    const newcomer = h.person('210000000000000004');
    newcomer.user.primary_guild = identity(otherId);
    await h.client.listeners('guildMemberAdd')[0](newcomer);
    await h.tags.joined(newcomer);
    assert.deepEqual(h.actions, [['add', user.id], ['remove', user.id], ['add', user.id], ['add', newcomer.id]]);
    await h.patch({ enabled: false });
    user.primary_guild = null;
    await h.scan();
    assert.equal(h.actions.length, 4);
});

test('respeta roles reservados, permisos actuales, datos omitidos y pausa antirraid', async t => {
    const h = fixture(t);
    await assert.rejects(h.patch({ guildId: 'MAX' }), /ID numérico/);
    await assert.rejects(h.patch({ enabled: true }), /Elige/);
    h.cfg.autorole = roleId;
    await assert.rejects(h.patch({ roleId }), /otro módulo/);
    h.cfg.autorole = null;
    await h.activate();
    await assert.rejects(h.patch({ action: 'ban' }), /Pausa/);
    h.member.user.primary_guild = identity();
    h.role.permissions.add(P.ManageRoles);
    await h.scan();
    h.role.permissions.remove(P.ManageRoles);
    h.cfg.protection = { enabled: true, gate: true };
    h.cfg.gateUntil = h.tags.now() + 60_000;
    await h.scan();
    assert.deepEqual(h.actions, []);
    h.advance(60_001);
    await h.scan();
    delete h.member.user.primary_guild;
    await h.scan();
    await h.tags.joined(h.member);
    assert.deepEqual(h.actions, [['add', h.member.id]]);
    h.member.user.primary_guild = identity(guildId, false);
    await h.scan();
    assert.deepEqual(h.actions.at(-1), ['remove', h.member.id]);
    h.bot.permissions.remove(P.ManageRoles);
    await h.patch({ enabled: false });
    assert.equal(h.cfg.serverTag.enabled, false);
});

test('la confirmación de sanciones exige coincidencias, permiso, mismo administrador y misma revisión', async t => {
    const h = fixture(t);
    await h.patch({ action: 'ban' });
    const enable = { enabled: true };
    await assert.rejects(h.patch(enable, (await h.preview()).token), /Revisa/);
    h.owner.user.primary_guild = identity();
    const first = await h.preview();
    assert.equal(first.missing, 1);
    assert.equal(first.matching, 1);
    const admin = h.person('210000000000000004', 7, [P.Administrator]);
    await assert.rejects(h.tags.configure({ guild: h.guild, member: admin, user: admin.user }, enable, 1, first.token), /Revisa/);
    await h.patch({ action: 'ban' });
    await assert.rejects(h.patch(enable, first.token), /Revisa/);
    await assert.rejects(h.tags.configure(h.ctx, enable, 1, first.token), /cambió/);
    h.cfg.bansEnabled = false;
    await assert.rejects(h.patch(enable, (await h.preview()).token), /desactivados/);
    h.cfg.bansEnabled = true;
    h.bot.permissions.remove(P.BanMembers);
    await assert.rejects(h.patch(enable, (await h.preview()).token), /Banear miembros/);
    assert.equal(h.cfg.serverTag.enabled, false);
    assert.deepEqual(h.actions, []);
});

for (const action of ['kick', 'ban']) {
    test(action + ' espera una hora, descarta perfiles dudosos y genera un caso tras la sanción', async t => {
        const h = fixture(t);
        await h.activate(action);
        h.advance(hour - 1);
        await h.scan();
        assert.deepEqual(h.actions, []);
        h.advance(1);
        const get = h.client.rest.get;
        h.client.rest.get = async (route, options) => route === Routes.user(h.member.id) ? { id: h.member.id } : get(route, options);
        await h.scan();
        assert.deepEqual(h.actions, []);
        h.client.rest.get = get;
        await h.scan();
        h.advance(hour);
        await Promise.all([h.scan(), h.scan()]);
        assert.deepEqual(h.actions, [[action, h.member.id]]);
        assert.equal(h.cfg.moderationCases.length, 1);
        assert.equal(h.cfg.moderationCases[0].actor, h.bot.id);
        assert.equal(h.cfg.moderationCases[0].kind, action);
    });
}

test('no sanciona si se pierde la etiqueta en todo el servidor, si se recupera o si se apagan los baneos', async t => {
    const h = fixture(t);
    await h.activate('ban');
    h.advance(hour);
    h.owner.user.primary_guild = null;
    await h.scan();
    h.owner.user.primary_guild = identity();
    await h.scan();
    h.advance(hour);
    h.member.user.primary_guild = identity();
    await h.scan();
    h.member.user.primary_guild = null;
    await h.scan();
    h.advance(hour);
    h.cfg.bansEnabled = false;
    await h.scan();
    h.cfg.bansEnabled = true;
    await h.scan();
    assert.deepEqual(h.actions, []);
});

test('respeta jerarquía, administradores, staff, exenciones tardías y la pausa durante una consulta', async t => {
    const h = fixture(t);
    h.person('210000000000000004', 1, [P.Administrator]);
    h.person('210000000000000005', 12);
    h.person('210000000000000006').roles.cache.set(roleId, h.role);
    h.cfg.staffPolicy.staff = [roleId];
    h.person('210000000000000007').pending = true;
    await h.activate('ban');
    h.advance(hour);
    const get = h.client.rest.get;
    h.client.rest.get = async (route, options) => {
        if (route === Routes.user(h.member.id)) h.cfg.staffPolicy.whitelist.push(h.member.id);
        return get(route, options);
    };
    await h.scan();
    h.cfg.staffPolicy.whitelist = [];
    await h.scan();
    h.advance(hour);
    h.client.rest.get = async (route, options) => {
        if (route === Routes.user(h.member.id)) await h.patch({ enabled: false });
        return get(route, options);
    };
    await h.scan();
    assert.deepEqual(h.actions, []);
    assert.equal(h.cfg.serverTag.enabled, false);
});

test('procesa páginas completas y limita a cinco los intentos de sanción por revisión', async t => {
    const h = fixture(t);
    const get = h.client.rest.get;
    const offsets = [];
    h.client.rest.get = async (route, options) => {
        if (route !== Routes.guildMembers(guildId)) return get(route, options);
        offsets.push(options.query.get('after'));
        if (offsets.length === 1) return Array.from({ length: 1000 }, (_, i) => ({ user: { id: String(100000000000000000n + BigInt(i)) } }));
        return get(route, options);
    };
    assert.equal((await h.preview()).unknown, 1000);
    assert.deepEqual(offsets, ['0', '100000000000000999']);
    for (let n = 4; n <= 10; n++) h.person(String(210000000000000000n + BigInt(n)));
    await h.activate('kick');
    h.advance(hour);
    await h.scan();
    assert.equal(h.actions.length, 5);
    await h.scan();
    assert.equal(h.actions.length, 8);
});

test('userinfo muestra el origen de la etiqueta pública y nunca revela una etiqueta oculta', async t => {
    const h = fixture(t);
    Object.assign(h.member.user, { username: 'Luna', createdTimestamp: 1800000000000,
        displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' });
    async function info() {
        let description;
        const reply = out => { description = out.embeds[0].data.description; };
        await h.app.commands.get('userinfo').handler({ ...h.ctx, reply }, [h.member.id]);
        return description;
    }
    h.member.user.primary_guild = identity(otherId);
    assert.match(await info(), new RegExp('MAX · servidor ' + otherId));
    h.member.user.primary_guild = identity(otherId, false);
    assert.doesNotMatch(await info(), new RegExp('MAX|' + otherId));
    h.client.rest.get = async () => { throw new Error('Discord no responde'); };
    assert.match(await info(), /No disponible/);
});

test('el apagado cancela una asignación en curso y la revisión periódica', async t => {
    const h = fixture(t);
    await h.activate();
    h.tags.start();
    await h.scan();
    h.member.user.primary_guild = identity();
    const get = h.client.rest.get;
    h.client.rest.get = async (route, options) => {
        if (route === Routes.user(h.member.id)) h.tags.close();
        return get(route, options);
    };
    await h.scan();
    assert.equal(h.tags.closed, true);
    await h.scan();
    assert.deepEqual(h.actions, []);
});
