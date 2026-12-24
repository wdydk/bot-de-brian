'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { UserError } = require('./core');
const { AUDIO_MAX, probe } = require('./music-library');
const { localTrackMatches } = require('./music-selection');

const formats = new Set(['mp3', 'wav', 'flac', 'ogg']);
const unavailable = () => new UserError('Esa canción ya no está disponible en este servidor.');
const full = () => new UserError('La biblioteca de clips está llena (100 canciones por servidor o 1 GiB en total).');

function checkGuild(id) {
    if (typeof id !== 'string' || !/^\d{17,20}$/.test(id)) throw new UserError('Elige un servidor válido.');
}

function checkTrack(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id)) throw unavailable();
}

function field(value, limit) {
    if (typeof value !== 'string' || value.length > limit || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
        || !/[\p{L}\p{N}]/u.test(value) || !localTrackMatches([{ title: value }], value).length) {
        throw new UserError('Revisa el título y el artista. Usa texto sin enlaces ni saltos de línea.');
    }
    return value.trim();
}

// Only this private database contains uploads approved for clips. Neither the
// voice catalog nor any file path supplied by a user is a source of audio.
function withLibrary(directory, operation) {
    let db;
    try {
        const root = path.join(fs.realpathSync(directory), 'clip-library');
        fs.mkdirSync(root, { recursive: true, mode: 0o700 });
        const dir = fs.lstatSync(root);
        if (!dir.isDirectory() || (dir.mode & 0o077) || dir.uid !== process.getuid()) throw Error();
        const file = path.join(root, 'tracks.sqlite');
        for (const suffix of ['', '-journal', '-wal', '-shm']) {
            const stat = fs.lstatSync(file + suffix, { throwIfNoEntry: false });
            if (!stat && !suffix) fs.closeSync(fs.openSync(file, 'wx', 0o600));
            if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.uid !== dir.uid || (stat.mode & 0o077))) throw Error();
        }
        db = new DatabaseSync(file, { timeout: 250 });
        // Bound the whole database, including indexes, to 1 GiB. Reclaim the
        // pages occupied by a deleted track as part of the same transaction.
        db.exec(`PRAGMA trusted_schema=OFF;
            PRAGMA page_size=4096;
            PRAGMA auto_vacuum=FULL;
            PRAGMA max_page_count=262144;
            CREATE TABLE IF NOT EXISTS tracks (
                guild TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, artist TEXT NOT NULL,
                format TEXT NOT NULL, duration INTEGER NOT NULL, audio BLOB NOT NULL,
                PRIMARY KEY(guild, id)
            ) STRICT`);
        return operation(db);
    } catch (error) {
        if (error instanceof UserError) throw error;
        if (error.errcode === 13) throw full(); // SQLITE_FULL
        throw new UserError('No pude abrir o actualizar la biblioteca de clips.');
    } finally {
        db?.close(); // Also rolls back an incomplete transaction.
    }
}

function tracks(db, guildId) {
    return db.prepare('SELECT id, title, artist, format, duration, length(audio) AS bytes FROM tracks WHERE guild=? ORDER BY rowid')
        .all(guildId).map(row => ({ ...row }));
}

class ClipLibrary {
    constructor(directory) { this.directory = directory; }

    list(guildId) {
        checkGuild(guildId);
        return withLibrary(this.directory, db => tracks(db, guildId));
    }

    async add(guildId, title, artist, format, buffer) {
        checkGuild(guildId);
        title = field(title, 150);
        artist = artist == null || artist === '' ? '' : field(artist, 100);
        if (!formats.has(format) || !Buffer.isBuffer(buffer) || !buffer.length || buffer.length > AUDIO_MAX) {
            throw new UserError('Sube un MP3, WAV, FLAC u OGG de hasta 25 MiB.');
        }
        const audio = Buffer.from(buffer); // Persist exactly the bytes checked by FFprobe.
        const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'timmy-clip-upload-'));
        try {
            const file = path.join(tmp, 'audio');
            await fs.promises.writeFile(file, audio, { flag: 'wx', mode: 0o600 });
            const duration = await probe(file, format);
            return withLibrary(this.directory, db => {
                db.exec('BEGIN IMMEDIATE');
                const current = tracks(db, guildId);
                if (current.length >= 100) throw full();
                if (localTrackMatches(current, artist ? title + ' - ' + artist : title).length) {
                    throw new UserError('Esa canción ya está en la biblioteca de clips de este servidor.');
                }
                const id = randomBytes(8).toString('hex');
                db.prepare('INSERT INTO tracks (guild, id, title, artist, format, duration, audio) VALUES (?, ?, ?, ?, ?, ?, ?)')
                    .run(guildId, id, title, artist, format, duration, audio);
                db.exec('COMMIT');
                return { id, title, artist, format, duration, bytes: audio.length };
            });
        } finally {
            await fs.promises.rm(tmp, { recursive: true, force: true });
        }
    }

    async remove(guildId, id) {
        checkGuild(guildId);
        checkTrack(id);
        withLibrary(this.directory, db => {
            if (!db.prepare('DELETE FROM tracks WHERE guild=? AND id=?').run(guildId, id).changes) throw unavailable();
        });
    }

    async audio(guildId, id) {
        checkGuild(guildId);
        checkTrack(id);
        return withLibrary(this.directory, db => {
            const row = db.prepare('SELECT format, audio FROM tracks WHERE guild=? AND id=? AND length(audio) BETWEEN 1 AND ?')
                .get(guildId, id, AUDIO_MAX);
            if (!row || !formats.has(row.format)) throw unavailable();
            return { format: row.format, buffer: Buffer.from(row.audio.buffer, row.audio.byteOffset, row.audio.byteLength) };
        });
    }
}

module.exports = { ClipLibrary };
