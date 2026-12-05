import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
export const hour = 3600000
export const day = 24 * hour
export const bot = 'timmy'
export const intro = 'Hoy mi sensei se despertó. Afortunadamente, la humanidad está a salvo otro día.'
export const second = 'He utilizado el 99% de mi capacidad de procesamiento para descubrir cómo mi sensei es tan poderoso.\n\nConclusión: necesito entrenar más.'
export const token = () => randomBytes(32).toString('base64url')
export const hash = s => createHash('sha256').update(s).digest('base64url')
export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {status})
}
export function words(value, length, empty = false) {
  check(typeof value === 'string' && (empty || value.trim()) && value.length <= length, 'Revisa el texto y su longitud.')
  return value.trim()
}
export function seedEducationReel(db,bytes,now=Date.now()){
 if(!Buffer.isBuffer(bytes)||bytes.length<=32||bytes.length>12000000||bytes.subarray(4,8).toString()!=='ftyp')return null
 return db.tx(()=>{
  if(db.read('educationReel'))return null
  if(db.get('SELECT coalesce(sum(length(bytes)),0) n FROM reels').n+bytes.length>60000000)return null
  const id=db.addPost(bot,'¿Por qué importa la cimentación? 🧱\nHoy lo explico en un mundo de bloques: las zapatas distribuyen las cargas, el cimiento las transmite al terreno y el suelo debe ser adecuado. Es una explicación visual, no una guía de construcción. Sensei, misión educativa cumplida.', '',null,now)
  db.run('INSERT INTO reels VALUES(?,?)',id,bytes)
  db.set('educationReel',Number(id))
  return Number(id)
 })
}
export function connect(file, songs = []) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA max_page_count = 88000;
    CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT, name TEXT, avatar TEXT);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user TEXT REFERENCES users, expires INTEGER);
    CREATE TABLE IF NOT EXISTS flows(hash TEXT PRIMARY KEY, provider TEXT, extra TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS follows(user TEXT REFERENCES users, target TEXT REFERENCES users, PRIMARY KEY(user,target));
    CREATE INDEX IF NOT EXISTS followers ON follows(target);
    CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY AUTOINCREMENT, bytes BLOB);
    CREATE TABLE IF NOT EXISTS posts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT REFERENCES users, text TEXT, image TEXT, track TEXT, time INTEGER, story INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS albums(post INTEGER REFERENCES posts ON DELETE CASCADE, position INTEGER, image TEXT NOT NULL, PRIMARY KEY(post,position));
    CREATE TABLE IF NOT EXISTS reels(post INTEGER PRIMARY KEY REFERENCES posts ON DELETE CASCADE, bytes BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS preferences(user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, theme TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, text TEXT NOT NULL, scene TEXT NOT NULL, due INTEGER);
    CREATE TABLE IF NOT EXISTS video_ideas(id INTEGER PRIMARY KEY AUTOINCREMENT, prompt TEXT NOT NULL, time INTEGER NOT NULL, sent INTEGER);
    CREATE TABLE IF NOT EXISTS comment_likes(comment INTEGER REFERENCES comments ON DELETE CASCADE, user TEXT REFERENCES users ON DELETE CASCADE, PRIMARY KEY(comment,user));
    CREATE TABLE IF NOT EXISTS comment_replies(comment INTEGER PRIMARY KEY REFERENCES comments ON DELETE CASCADE, parent INTEGER REFERENCES comments ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS timeline ON posts(story,id);
    CREATE INDEX IF NOT EXISTS author ON posts(user,id);
    CREATE TABLE IF NOT EXISTS marks(
      post INTEGER REFERENCES posts ON DELETE CASCADE, user TEXT REFERENCES users, kind TEXT, PRIMARY KEY(post,user,kind)
    );
    CREATE INDEX IF NOT EXISTS saved ON marks(user,kind);
    CREATE TABLE IF NOT EXISTS comments(
      id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER REFERENCES posts ON DELETE CASCADE, user TEXT REFERENCES users, text TEXT, time INTEGER
    );
    CREATE INDEX IF NOT EXISTS thread ON comments(post);
    CREATE TABLE IF NOT EXISTS jobs(
      id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT REFERENCES users, comment INTEGER UNIQUE REFERENCES comments ON DELETE CASCADE,
      text TEXT, time INTEGER, due INTEGER, answer TEXT, completed INTEGER, ai INTEGER, attempted INTEGER DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS pending ON jobs(user) WHERE completed IS NULL;
    CREATE INDEX IF NOT EXISTS inbox ON jobs(user,id);
    CREATE INDEX IF NOT EXISTS due ON jobs(due,id) WHERE completed IS NULL;
    CREATE TABLE IF NOT EXISTS budget(date TEXT, type TEXT, n INTEGER, PRIMARY KEY(date,type));
  `)
  const run = (sql,...params) => db.prepare(sql).run(...params)
  const get = (sql,...params) => db.prepare(sql).get(...params)
  const all = (sql,...params) => db.prepare(sql).all(...params)
  const set = (k,v) => run('INSERT OR REPLACE INTO settings VALUES(?,?)',k,JSON.stringify(v))
  const read = (k,dflt) => {
    const row = get('SELECT v FROM settings WHERE k=?',k)
    return row ? JSON.parse(row.v) : dflt
  }
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); db.exec('COMMIT'); return result }
    catch (e) { db.exec('ROLLBACK'); throw e }
  }
  function addPost(user, text, image, track, time, story = 0) {
    return run('INSERT INTO posts(user,text,image,track,time,story) VALUES (?,?,?,?,?,?)',
      user,text,image,JSON.stringify(track || null),time,story).lastInsertRowid
  }
  tx(() => {
    if (read('ready')) return
    const now = Date.now()
    run('INSERT INTO users VALUES(?,?,?,?)',bot,'TimmyMax','Timmy Max','/timmy.webp')
    set('pool', songs)
    addPost(bot,intro,'/amanecer.webp',songs[0],now)
    addPost(bot,second,'',songs[1] || songs[0],now)
    set('lastPost',now)
    set('ready',true)
  })
  // Keep the bot's only outgoing follow tied to the configured Discord owner.
  function ensureSenseiFollow(owner) {
    run('DELETE FROM follows WHERE user=? AND target<>?',bot,owner)
    run('INSERT OR IGNORE INTO follows(user,target) SELECT ?,id FROM users WHERE id=? AND id<>?',bot,owner,bot)
  }
  function attach(image) {
    check(image.length > 40 && image.length <= 1200000 && image.readUInt16BE(0) === 0xffd8 &&
      image.readUInt16BE(image.length-2) === 0xffd9, 'Se necesita una imagen JPEG de hasta 1,2 MB.')
    const used = get('SELECT coalesce(sum(length(bytes)),0) AS bytes FROM media').bytes
    check(used + image.length <= 240000000, 'No queda espacio para imágenes. Puedes publicar texto.',507)
    return '/media/' + run('INSERT INTO media(bytes) VALUES(?)',image).lastInsertRowid
  }
  function removePost(id) {
    const extra=all('SELECT image FROM albums WHERE post=?',id)
    const p = get('DELETE FROM posts WHERE id=? RETURNING image',id)
    for(const image of new Set([p?.image,...extra.map(x=>x.image)])) if(image?.startsWith('/media/')) run('DELETE FROM media WHERE id=?',image.slice(7))
  }
  function cleanup(now) {
    run('DELETE FROM sessions WHERE expires<=?',now)
    run('DELETE FROM flows WHERE expires<=?',now)
    run('DELETE FROM jobs WHERE comment IS NULL AND completed<?',now - 90*day)
    run('DELETE FROM budget WHERE date<?',new Date(now-45*day).toISOString().slice(0,10))
    for (const row of all('SELECT id FROM posts WHERE story=1 AND time<=? LIMIT 100',now-day))
      tx(() => removePost(row.id))
  }
  return {run,get,all,tx,read,set,addPost,attach,removePost,cleanup,ensureSenseiFollow,close:()=>db.close()}
}

