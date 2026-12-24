'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { UserError } = require('../src/core');
const { ClipLibrary } = require('../src/clip-library');

const first = '310000000000000004', second = '310000000000000005';
const wav = require('./fixtures/clip-silence')(1000);

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-test-clip-library-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const root = path.join(dir, 'clip-library');
    return { dir, root, file: path.join(root, 'tracks.sqlite'), library: new ClipLibrary(dir) };
}

test('clip uploads survive restart, remain private to the guild and can be revoked by ID', async t => {
    const { library, dir, root } = setup(t);
    assert.equal(fs.existsSync(root), false);
    const track = await library.add(first, 'Canción', 'Artista', 'wav', wav);
    const restarted = new ClipLibrary(dir);
    assert.match(track.id, /^[a-f0-9]{16}$/);
    assert.deepEqual(track, { id: track.id, title: 'Canción', artist: 'Artista', format: 'wav', duration: 1, bytes: wav.length });
    assert.deepEqual(restarted.list(first), [track]);
    assert.deepEqual(restarted.list(second), []);
    await assert.rejects(restarted.audio(second, track.id), /disponible/);
    await assert.rejects(restarted.remove(second, track.id), /disponible/);
    const other = await restarted.add(second, 'Canción', 'Artista', 'wav', wav);
    assert.deepEqual(await library.audio(first, track.id), { format: 'wav', buffer: wav });
    await restarted.remove(first, track.id);
    assert.deepEqual(library.list(first), []);
    await assert.rejects(library.audio(first, track.id), /disponible/);
    await assert.rejects(library.remove(first, track.id), /disponible/);
    assert.deepEqual(library.list(second), [other]);
});

test('simultaneous uploads reject duplicate folded names while allowing other artists', async t => {
    const { library, dir } = setup(t);
    const results = await Promise.allSettled([
        library.add(first, 'Mi Canción', 'Artista', 'wav', wav),
        new ClipLibrary(dir).add(first, 'mi  cancion', 'ARTISTA', 'wav', wav)
    ]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.match(results.find(r => r.status === 'rejected').reason.message, /ya está/);
    await library.add(first, 'Mi Canción', 'Otra artista', 'wav', wav);
    assert.equal(library.list(first).length, 2);
});

test('clips reject arbitrary paths, control characters, unsupported formats, large files and invalid audio', async t => {
    const { library } = setup(t);
    assert.throws(() => library.list('../'), UserError);
    await assert.rejects(library.audio(first, '../anything'), UserError);
    await assert.rejects(library.remove(first, ''), UserError);
    for (const title of ['', ' ', 'a'.repeat(151), 'hola\n', 'ABC\u202e', '../voz', 'https://example.org/']) {
        await assert.rejects(library.add(first, title, '', 'wav', wav), UserError);
    }
    await assert.rejects(library.add(first, 'A', 'B\0', 'wav', wav), UserError);
    await assert.rejects(library.add(first, 'A', '', 'mp4', wav), UserError);
    await assert.rejects(library.add(first, 'A', '', 'wav', Buffer.alloc(25 * 1024 * 1024 + 1)), UserError);
    await assert.rejects(library.add(first, 'A', '', 'wav', Buffer.alloc(20)), /inválido/);
    assert.deepEqual(library.list(first), []);
});

test('rechecks private directory, database and journal before every read', async t => {
    const { library, dir, root, file } = setup(t);
    const { id } = await library.add(first, 'A', '', 'wav', wav);
    const outside = path.join(dir, 'outside');
    fs.renameSync(root, outside);
    fs.symlinkSync(outside, root);
    await assert.rejects(library.audio(first, id), UserError);
    fs.unlinkSync(root);
    fs.renameSync(outside, root);
    fs.chmodSync(root, 0o755);
    await assert.rejects(library.audio(first, id), UserError);
    fs.chmodSync(root, 0o700);
    fs.chmodSync(file, 0o644);
    await assert.rejects(library.audio(first, id), UserError);
    fs.chmodSync(file, 0o600);
    fs.symlinkSync(outside, file + '-journal');
    assert.throws(() => library.list(first), UserError);
    fs.unlinkSync(file + '-journal');
    fs.renameSync(file, outside);
    fs.symlinkSync(outside, file);
    await assert.rejects(library.audio(first, id), UserError);
    await assert.rejects(library.remove(first, id), UserError);
});

test('per-guild quota is released on deletion, while other guilds remain available', async t => {
    const { library, file } = setup(t);
    const track = await library.add(first, 'A', '', 'wav', wav);
    const db = new DatabaseSync(file);
    try {
        // Fill the remaining slots with copies of the same validated silence.
        db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<99)
            INSERT INTO tracks SELECT guild, printf('%016x',i), 'B'||i, artist, format, duration, audio FROM tracks, n`);
    } finally { db.close(); }
    assert.equal(library.list(first).length, 100);
    await assert.rejects(library.add(first, 'C', '', 'wav', wav), /100/);
    await library.add(second, 'C', '', 'wav', wav);
    const bytes = fs.statSync(file).size;
    await library.remove(first, track.id);
    assert.ok(fs.statSync(file).size < bytes);
    await library.add(first, 'C', '', 'wav', wav);
    assert.equal(library.list(first).length, 100);
});

test('database quota is shared, rejects a whole upload and allows reuse after deletion', async t => {
    const { library } = setup(t);
    const exec = DatabaseSync.prototype.exec;
    t.mock.method(DatabaseSync.prototype, 'exec', function (sql) {
        const result = exec.call(this, sql);
        if (sql.includes('PRAGMA max_page_count')) {
            const { max_page_count } = this.prepare('PRAGMA max_page_count').get();
            const { page_size } = this.prepare('PRAGMA page_size').get();
            assert.equal(max_page_count * page_size, 1024 ** 3);
            // Exercise SQLITE_FULL with room for just one WAV instead of allocating a GiB.
            exec.call(this, 'PRAGMA max_page_count=9');
        }
        return result;
    });
    const { id } = await library.add(first, 'A', '', 'wav', wav);
    await assert.rejects(library.add(second, 'B', '', 'wav', wav), /1 GiB/);
    assert.deepEqual(library.list(second), []);
    assert.deepEqual(await library.audio(first, id), { format: 'wav', buffer: wav });
    await library.remove(first, id);
    await library.add(second, 'B', '', 'wav', wav);
});
