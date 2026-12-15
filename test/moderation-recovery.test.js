'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { EventEmitter } = require('node:events');
const { AuditLogEvent, ChannelType, Collection, PermissionsBitField } = require('discord.js');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { P } = require('../src/permissions');
const { Protection } = require('../src/protection');
const { SecurityExpansion } = require('../src/security-expansion');
const { nativeArgs, nativeParams } = require('../src/native-slash');
const { activitySummary } = require('../src/server-pro');
const { describe } = require('../src/server-audit');
const { adminDashboardView } = require('../src/admin-dashboard-view');
const { Tickets } = require('../src/tickets');
const { Verification } = require('../src/verification');

const noop = async () => {};
const gid = '110000000000000001', owner = '210000000000000001', user = '210000000000000002';
const cid = '310000000000000001', rid = '410000000000000001';

function fixture(t) {
    const directory = fs.mkdtempSync(join(tmpdir(), 'timmy-moderation-'));
    const store = new Store(directory), cfg = store.guild(gid);
    const guild = { id: gid, ownerId: owner };
    const member = (id, position, flags) => ({
        id, guild, user: { id, username: 'Usuario' }, permissions: new PermissionsBitField(flags),
        roles: { cache: new Collection(), highest: { position, comparePositionTo: r => position - r.position } }
    });
    const admin = member(owner, 20, P.Administrator), bot = member('210000000000000003', 10, P.Administrator);
    const target = Object.assign(member(user, 1, P.ViewChannel), {
        kickable: true, bannable: true, moderatable: true, kick: noop, ban: noop, timeout: noop
    });
    guild.members = { me: bot, fetchMe: async () => bot, fetch: async arg => (arg.user || arg) === owner ? admin : target };
    const channel = { id: cid, name: 'pruebas', guild, type: ChannelType.GuildText, permissionsFor: m => m.permissions };
    guild.channels = { cache: new Collection([[cid, channel]]), fetch: async id => id ? channel : guild.channels.cache };
    const replies = [], dms = [];
    admin.user.send = async data => dms.push(data);
    const ctx = { guild, channel, member: admin, user: admin.user, isSlash: true, reply: async data => replies.push(data) };
    const env = { store, cfg, directory, guild, bot, target, ctx, channel, replies, dms };
    t.after(async () => {
        try { await env.shutdown?.(); }
        finally { fs.rmSync(directory, { force: true, recursive: true }); }
    });
    return env;
}

function lockSetup(t, original = null) {
    const h = fixture(t);
    const lock = new Protection(h.store, noop);
    const state = { value: original, writes: [], readable: true };
    h.guild.channels.fetch = async (id, options) => {
        if (!id) return h.guild.channels.cache;
        assert.equal(options.force, true);
        if (!state.readable) throw new Error('sin respuesta');
        return h.channel;
    };
    h.channel.permissionOverwrites = {
        cache: { get: () => state.value === null ? undefined : {
            allow: new PermissionsBitField(state.value ? P.SendMessages : 0n),
            deny: new PermissionsBitField(state.value ? 0n : P.SendMessages)
        } },
        edit: async (id, change) => {
            assert.equal(id, gid);
            state.writes.push(change.SendMessages);
            if (state.before) await state.before();
            state.value = change.SendMessages;
            if (state.after) await state.after();
        }
    };
    return { ...h, lock, state, set: enabled => lock.lock(h.ctx, h.channel, enabled) };
}

test('al rechazar Discord un bloqueo se puede reintentar, también desde el bloqueo múltiple', async t => {
    const { store, cfg, state, set, ctx, lock } = lockSetup(t);
    const bulk = new SecurityExpansion(store, noop);
    state.before = async () => { throw Object.assign(new Error('faltan permisos'), { code: 50013 }); };
    await assert.rejects(set(true), /no se aplicó/);
    assert.ok(!Object.hasOwn(cfg.locks, cid));
    assert.deepEqual(await bulk.bulk(ctx, lock, [cid], true), ['pruebas: revisar']);
    assert.ok(!Object.hasOwn(cfg.locks, cid));
    state.before = null;
    assert.deepEqual(await bulk.bulk(ctx, lock, [cid], true), ['pruebas: OK']);
    assert.equal(cfg.locks[cid], null);
    assert.deepEqual(await bulk.bulk(ctx, lock, [cid], true), ['pruebas: omitido']);
    await set(false);
    assert.equal(state.value, null);
    assert.deepEqual(cfg.locks, {});
});

test('el permiso confirmado después de perder la respuesta prevalece al bloquear y desbloquear', async t => {
    const { cfg, state, set } = lockSetup(t, true);
    state.after = async () => { throw new Error('respuesta perdida'); };
    await set(true);
    assert.equal(cfg.locks[cid], true);
    assert.equal(state.value, false);
    await set(false);
    assert.equal(state.value, true);
    assert.deepEqual(cfg.locks, {});
});

test('un resultado incierto conserva el permiso anterior y la reconciliación respeta una edición manual', async t => {
    const { cfg, state, set } = lockSetup(t, true);
    state.before = async () => { state.readable = false; throw new Error('respuesta perdida'); };
    await assert.rejects(set(true), /Conservé el permiso anterior/);
    assert.equal(cfg.locks[cid], true);
    state.readable = true;
    state.before = null;
    await set(true);
    assert.equal(state.value, false);
    state.value = null;
    await assert.rejects(set(false), /manualmente/);
    assert.equal(state.value, null);
    assert.deepEqual(state.writes, [false, false]);
    assert.deepEqual(cfg.locks, {});
    await set(true);
    assert.equal(cfg.locks[cid], null);
});

test('un desbloqueo rechazado no pierde la restauración pendiente anterior', async t => {
    const { cfg, state, set } = lockSetup(t, true);
    await set(true);
    state.before = async () => { throw new Error('sin permisos'); };
    await assert.rejects(set(false), /sigue bloqueado/);
    assert.equal(cfg.locks[cid], true);
    state.before = null;
    await set(false);
    assert.equal(state.value, true);
});

function botFixture(t) {
    const h = fixture(t);
    const client = Object.assign(new EventEmitter(), { user: { id: h.bot.id }, destroy: noop });
    const app = buildBot({ store: h.store, client });
    h.shutdown = () => app.shutdown();
    return { ...h, run: (name, args = []) => app.execute(h.ctx, name, args, { fromAsk: true }) };
}

test('los máximos de staffconfig, customcmd y cases coinciden con sus validadores', async t => {
    const { run, cfg } = botFixture(t);
    const decode = (name, values) => nativeArgs(name, { get: key => key in values ? { value: values[key] } : null });
    for (const [cmd, options] of [['staffconfig',{accion:'minutes'}],['customcmd',{accion:'timeout',nombre:'avisotest'}]]) {
        const minutes = nativeParams(cmd, []).find(p => p.name === 'minutos');
        assert.equal(minutes.max_value, 1440);
        const args = decode(cmd, { ...options, minutos:1440 });
        await run(cmd, args);
        assert.throws(() => decode(cmd, { ...options, minutos:1441 }), /minutos/);
        await assert.rejects(run(cmd, [...args.slice(0,-1), '1441']), /1440/);
    }
    assert.equal(cfg.staffPolicy.minutes, 1440);
    assert.equal(cfg.customActions.avisotest.minutes, 1440);
    const reason = nativeParams('cases', []).find(p => p.name === 'motivo');
    assert.equal(reason.max_length, 1000);
    cfg.moderationCases = [{ id:'uno', target:owner }];
    await assert.rejects(run('cases', ['appeal','uno','a'.repeat(1001)]), /1000/);
    await run('cases', decode('cases',{ accion:'appeal',id:'uno',motivo:'a'.repeat(1000) }));
    assert.equal(cfg.moderationCases[0].appeal.text.length, 1000);
});

test('Staff Analytics cuenta ban, kick, timeout y warn, pero no revocaciones ni avisos informativos', async t => {
    const { run, cfg, replies } = botFixture(t);
    for (const command of ['ban','kick','warn']) await run(command, [user, 'motivo']);
    await run('timeout', [user,'2m','motivo']);
    await run('untimeout', [user]);
    await run('clearwarn', [user,cfg.warnings[user][0].id]);
    assert.deepEqual(cfg.serverActivity.map(e => e.operation), ['ban','kick','warn','timeout','untimeout','clearwarn']);
    const summary = activitySummary(cfg.serverActivity,7)[0];
    assert.equal(summary.moderation,4);
    assert.equal(summary.total,6);
    assert.match(adminDashboardView(cfg, String), /4 sanciones/);
    await run('serverpro',['staff']);
    assert.match(replies.at(-1).embeds[0].toJSON().description,/4 sanciones/);
    const legacy = ['ban','kick','Advertencia','Timeout','Timeout retirado','Advertencia eliminada','Miembro desbaneado',
        'Miembro expulsado','Miembro baneado','Timeout modificado','Se rechazó una advertencia'];
    const events = legacy.map(title => ({ actor:owner, title, at:Date.now() }));
    assert.equal(activitySummary(events,7)[0].moderation,6);
});

test('los eventos de auditoría nativos distinguen una sanción de su retirada aunque se cambie el título', () => {
    const now = Date.now();
    const records = [AuditLogEvent.MemberKick, AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberBanRemove,
        AuditLogEvent.MemberUpdate, AuditLogEvent.MemberUpdate].map((action, index) => {
        const { data } = describe({ action, createdTimestamp: now, executorId: owner, targetId:user,
            changes:[{ key:'communication_disabled_until', new:index===3 ? new Date(now+60000).toISOString() : null }] });
        return { ...data, title: 'Timeout', at: now };
    });
    assert.deepEqual(records.map(e => e.operation), ['kick','ban','unban','timeout','untimeout']);
    assert.equal(activitySummary(records, 7, now)[0].moderation, 3);
});

test('si Discord no entrega la respuesta, la sanción aplicada sigue contando', async t => {
    const { run, cfg, ctx } = botFixture(t);
    ctx.reply = async () => { throw new Error('respuesta caducada'); };
    await assert.rejects(run('kick', [user, 'motivo']), /caducada/);
    assert.equal(activitySummary(cfg.serverActivity,7)[0].moderation,1);
});

test('los casos y advertencias conservan IDs recientes y adjuntan todos los motivos en privado', async t => {
    const { run, cfg, replies, dms, ctx } = botFixture(t);
    const records = Array.from({length:11}, (_,n) => ({
        target:owner, id:'caso-' + n, kind:'warn', reason:String(n).padStart(500,'x'),
        appeal:n===10?{status:'pending'}:null, moderator:owner
    }));
    cfg.moderationCases = [...records, {target:user,id:'otro'}, {target:owner,id:'interno',kind:'audit-alert'}];
    cfg.warnings[user] = records;
    await run('cases');
    const personal = replies.pop();
    assert.ok(personal.content.length <= 1800);
    assert.match(personal.content, /caso-10 · warn · apelación pendiente[\s\S]*caso-1 ·/);
    assert.doesNotMatch(personal.content, /caso-0 ·/);
    assert.ok(personal.files[0].attachment.toString().includes(records[0].reason));
    assert.doesNotMatch(personal.files[0].attachment.toString(), /otro|interno/);
    cfg.moderationCases = records.slice(1);
    await run('cases');
    const ten = replies.pop();
    assert.match(ten.content, /caso-10 · warn · apelación pendiente/);
    for (const row of cfg.moderationCases) assert.ok(ten.files[0].attachment.toString().includes(row.reason));
    ctx.isSlash = false;
    await run('warnings',[user]);
    assert.deepEqual(replies,['Te envié la información por DM.']);
    const warning = dms[0];
    const summary = warning.embeds[0].toJSON().description;
    assert.ok(summary.length <= 4000);
    assert.match(summary, /caso-10 ·[\s\S]*caso-1 ·/);
    for (const row of records) assert.ok(warning.files[0].attachment.toString().includes(row.reason));
    assert.equal(cfg.warnings[user][0].id,'caso-0');
});

function verificationSetup(t) {
    const h = fixture(t);
    const { guild, channel, target, cfg, store } = h;
    const state = { attempts:0, grants:0, archives:0, replies:[], logs:[], fail:true };
    const role = { id:rid, editable:true, permissions:new PermissionsBitField(), guild };
    guild.roles = { fetch:async () => role };
    target.roles.add = async r => { state.grants++; target.roles.cache.set(r.id,r); };
    cfg.verification = { enabled:true, autoClose:true, roleId:rid, removeRoleId:null };
    cfg.verificationTickets[cid] = { userId:user, firstId:'1', roleId:rid, removeRoleId:null, status:'pendiente' };
    const original = { id:'1', createdTimestamp:Date.now(), author:{ id:owner, tag:'Prueba' },
        content:'Solicitud original', embeds:[], attachments:new Collection() };
    channel.messages = { fetch:async arg => typeof arg === 'string' ? null :
        arg.before ? new Collection() : new Collection([['1',original]]) };
    channel.send = async data => {
        state.firstDecision ??= structuredClone(cfg.verificationTickets[cid]);
        state.lastNonce = data.nonce;
        state.attempts++;
        if (state.fail) throw new Error('aviso interrumpido');
    };
    channel.delete = async () => { state.archives++; };
    const create = db => new Verification(db,new Tickets({},db,noop),async (_,title) => state.logs.push(title));
    const service = create(store);
    const interaction = { guild, user:{ id:owner }, channel, channelId:cid, customId:'tm:verify:approve',
        deferReply:noop, editReply:async data => state.replies.push(data.content) };
    return { ...h, state, create, service, interaction };
}

test('verificación guarda decisión y cierre antes del aviso y lo reintenta tras reiniciar sin repetir el rol', async t => {
    const { service, interaction, state, directory, create, guild } = verificationSetup(t);
    await service.handle(interaction);
    assert.equal(state.grants, 1);
    assert.equal(state.firstDecision.status, 'aprobada');
    assert.equal(state.firstDecision.closeAt - state.firstDecision.notifyAt, 30000);
    assert.equal(state.lastNonce, 'v' + cid);
    assert.match(state.replies[0],/Decisión guardada.*intentar/);
    assert.deepEqual(state.logs,['Verificación aprobada']);
    const db = new Store(directory), restarted = create(db);
    const cfg = db.guild(gid), saved = cfg.verificationTickets[cid];
    assert.equal(saved.status,'aprobada');
    assert.equal(saved.reviewedBy,owner);
    assert.equal(saved.closeAt - saved.notifyAt,20000);
    await assert.rejects(restarted.handle(interaction), /ya tiene/);
    state.fail = false;
    await restarted.sweep(guild, saved.notifyAt);
    assert.equal(state.attempts,2);
    assert.equal(cfg.verificationTickets[cid].notifyAt,undefined);
    assert.equal(cfg.verificationTickets[cid].closeAt,saved.closeAt);
    assert.equal(state.archives,0);
    await restarted.sweep(guild,saved.closeAt);
    assert.equal(state.archives,1);
    assert.equal(state.grants,1);
    assert.equal(cfg.verificationTickets[cid],undefined);
});

test('aunque el aviso falle siempre, el cierre archiva la decisión y conserva la solicitud', async t => {
    const { service, interaction, state, cfg, directory, guild } = verificationSetup(t);
    await service.handle(interaction);
    const deadline = cfg.verificationTickets[cid].closeAt;
    await service.sweep(guild,deadline);
    assert.equal(state.attempts,2);
    assert.equal(state.archives,1);
    assert.ok(!cfg.verificationTickets[cid]);
    const body = fs.readFileSync(join(directory, 'transcripts', cid+'.txt'),'utf8');
    assert.match(body,/Verificación aprobada/);
    assert.ok(body.includes(owner));
    assert.match(body,/Solicitud original/);
});

test('los avisos de rechazo también se reintentan sin cierre automático ni cambios de rol', async t => {
    const { service, interaction, state, cfg, guild } = verificationSetup(t);
    cfg.verification.autoClose = false;
    interaction.customId = 'tm:verify:deny';
    await service.handle(interaction);
    assert.equal(cfg.verificationTickets[cid].status, 'denegada');
    assert.equal(cfg.verificationTickets[cid].closeAt, undefined);
    state.fail = false;
    await service.sweep(guild,cfg.verificationTickets[cid].notifyAt);
    assert.equal(state.attempts,2);
    assert.equal(state.archives,0);
    assert.equal(state.grants,0);
    assert.equal(cfg.verificationTickets[cid].notifyAt,undefined);
});
