import {bot,check,day,words} from './db.mjs'
import {parseLink,trackInfo,cleanTracks} from './music.mjs'

const int = n => Number.isSafeInteger(Number(n)) && Number(n)>0 ? Number(n) : 0
export function routes(db,env,login,timmy,request,clock) {
  const {get,run,all,tx,read,set}=db
  const owner=env.SOCIAL_OWNER
  function account(id) {
    const u=get('SELECT * FROM users WHERE id=?',id)
    check(u,'No se encontró el perfil.',404)
    return {...u,owner:u.id===owner}
  }
  function profile(id,viewer) {
    return {...account(id),stats:get(`SELECT
      (SELECT count(*) FROM posts WHERE user=? AND story=0) posts,
      (SELECT count(*) FROM follows WHERE target=?) followers,
      (SELECT count(*) FROM follows WHERE user=?) following,
      EXISTS(SELECT 1 FROM follows WHERE user=? AND target=?) follows`,id,id,id,viewer,id)}
  }
  function lookup(id,stories=false) {
    const p=get('SELECT * FROM posts WHERE id=?',int(id))
    check(p && (!p.story || (stories && p.time+day>clock())),'La publicación ya no está disponible.',404)
    return p
  }
  function hydrate(row,user) {
    const p={...row,track:JSON.parse(row.track),author:account(row.user)}
    if(p.story) return p
    p.stats=get(`SELECT
      (SELECT count(*) FROM comments WHERE post=?) +
      (SELECT count(*) FROM jobs j JOIN comments c ON c.id=j.comment WHERE c.post=? AND completed IS NOT NULL) comments,
      count(CASE WHEN kind='like' THEN 1 END) likes,
      coalesce(max(user=? AND kind='like'),0) liked,
      coalesce(max(user=? AND kind='save'),0) saved
      FROM marks WHERE post=?`,p.id,p.id,user,user,p.id)
    return p
  }
  function timeline(q,user) {
    if(q.has('post')) return {posts:[hydrate(lookup(q.get('post')),user)]}
    const target=q.get('user'),mode=q.get('mode'),query=q.get('q')?.trim().slice(0,64)
    const args=[], clauses=['story=0']
    if (target) {clauses.push('user=?');args.push(target)}
    if (query) {clauses.push('instr(lower(text),lower(?))>0');args.push(query)}
    if (mode==='saved') {clauses.push(`id IN(SELECT post FROM marks WHERE user=? AND kind='save')`);args.push(user)}
    if (mode==='following') {clauses.push('user IN(SELECT target FROM follows WHERE user=?)');args.push(user)}
    const before=int(q.get('before'))
    if(before) {clauses.push('id<? AND id<>1');args.push(before)}
    const rows=all('SELECT * FROM posts WHERE '+clauses.join(' AND ')+' ORDER BY (id=1) DESC,id DESC LIMIT 16',...args)
    const users=query && !before ? all('SELECT id FROM users WHERE instr(lower(name || username),lower(?))>0 LIMIT 8',query.replace(/^@/, '')).map(u=>account(u.id)) : []
    return {users, posts:rows.slice(0,15).map(p=>hydrate(p,user)),next:rows.length===16?rows[14].id:null}
  }
  function thread(q) {
    const id=lookup(q.get('post')).id
    const before=int(q.get('before'))||Number.MAX_SAFE_INTEGER
    const rows=all(`SELECT c.*,j.answer,j.completed FROM comments c
      LEFT JOIN jobs j ON j.comment=c.id WHERE c.post=? AND c.id<? ORDER BY c.id DESC LIMIT 51`,id,before)
    return {comments:rows.slice(0,50).reverse().map(c=>({...c,author:account(c.user)})),next:rows.length===51?rows[49].id:null}
  }
  const recentTracks=()=>cleanTracks(all("SELECT track FROM posts WHERE user=? AND track!='null' ORDER BY (id=1) DESC,id DESC LIMIT 100",bot)
    .map(p=>JSON.parse(p.track)))
  function apiGet(route,q,user) {
    const id=user.id
    switch(route) {
      case '/api/start': {
        const jobs=timmy.inbox(id)
        return {me:account(id),timmy:profile(bot,id),tracks:recentTracks(),
          stories:all('SELECT * FROM posts WHERE story=1 AND time>? ORDER BY id DESC LIMIT 40',clock()-day).map(p=>hydrate(p,id)),
          waiting:jobs.find(j=>j.completed===null) || null, latest:jobs.find(j=>j.completed)?.id || 0,
          ai:!!env.SOCIAL_OPENAI_KEY && timmy.config().calls>0}
      }
      case '/api/profile': return profile(q.get('id')||id,id)
      case '/api/feed': return timeline(q,id)
      case '/api/thread': return thread(q)
      case '/api/jobs': return timmy.inbox(id)
      case '/api/studio':
        check(id===owner,'Acceso privado.',403)
        return {pool:read('pool',[]),settings:timmy.config(),openai:!!env.SOCIAL_OPENAI_KEY,spotify:!!env.SPOTIFY_CLIENT_ID,
          calls:timmy.budget('text'),images:timmy.budget('image'),last:read('lastPost')}
      default: check(false,'Ruta desconocida.',404)
    }
  }
  async function apiPost(route,b,user,req,res) {
    const id=user.id
    if (route.startsWith('/api/studio/')) check(id===owner,'Acceso privado.',403)
    const mine=(who)=>check(id===who||id===owner,'Acceso privado.',403)
    switch(route) {
      case '/api/logout': login.logout(req,res); break
      case '/api/post': {
        const story=b.story===true ? 1 : 0
        const text=words(b.text,story?220:1500,!!b.photo)
        check(get('SELECT count(*) n FROM posts WHERE user=? AND time>?',id,clock()-day).n<24,'Límite de 24 publicaciones e historias por día.',429)
        const newId=tx(()=>{
          let image=''
          if(b.photo) {
            check(typeof b.photo==='string' && b.photo.startsWith('data:image/jpeg;base64,'),'Imagen no válida.')
            image=db.attach(Buffer.from(b.photo.slice(23),'base64'))
          }
          return db.addPost(id,text,image,null,clock(),story)
        })
        return {id:newId}
      }
      case '/api/remove': {
        const p=lookup(b.id,true)
        mine(p.user)
        check(p.id!==1,'La primera publicación está fijada.')
        tx(()=>db.removePost(p.id));break
      }
      case '/api/mark': {
        const p=lookup(b.post)
        check(['like','save'].includes(b.kind) && typeof b.active==='boolean','Acción no válida.')
        run(b.active?'INSERT OR IGNORE INTO marks VALUES (?,?,?)':'DELETE FROM marks WHERE post=? AND user=? AND kind=?',
          p.id,id,b.kind)
        return hydrate(p,id).stats
      }
      case '/api/follow': {
        const u=account(words(b.target,32))
        check(u.id!==id && typeof b.active==='boolean','Acción no válida.')
        run(b.active?'INSERT OR IGNORE INTO follows VALUES(?,?)':'DELETE FROM follows WHERE user=? AND target=?',id,u.id)
        return profile(u.id,id)
      }
      case '/api/comment': {
        const p=lookup(b.post)
        const text=words(b.text,900)
        tx(()=>{
          const cid=run('INSERT INTO comments(post,user,text,time) VALUES(?,?,?,?)',p.id,id,text,clock()).lastInsertRowid
          if (b.reply===true) {
            check(p.user===bot,'Timmy responde en su propio diario y en Mensajes.')
            timmy.enqueue(id,text,cid,b.ai===true)
          }
        });break
      }
      case '/api/remove-comment': {
        const c=get('SELECT * FROM comments WHERE id=?',int(b.id))
        check(c,'No se encontró el comentario.',404)
        mine(c.user)
        run('DELETE FROM comments WHERE id=?',c.id);break
      }
      case '/api/message':
        timmy.enqueue(id,words(b.text,900),null,b.ai===true);break
      case '/api/cancel': {
        check(run('DELETE FROM jobs WHERE user=? AND id=? AND (completed IS NULL OR comment IS NULL)',id,int(b.id)).changes,'Ese turno ya terminó o no existe.',404)
        break
      }
      case '/api/studio/config': {
        check([0,1,3,7].includes(b.frequency) && [0,1,3,6].includes(b.calls) && typeof b.images==='boolean','Configuración no válida.')
        check(env.SOCIAL_OPENAI_KEY || (!b.calls&&!b.images),'Falta una clave de IA exclusiva para la web.')
        set('config',{frequency:b.frequency,calls:b.calls,images:b.images,topic:words(b.topic,300,true)})
        break
      }
      case '/api/studio/publish': return {id:await timmy.publish(true)}
      case '/api/studio/import': {
        const link=parseLink(b.link)
        if (link.kind==='playlist') {
          check(env.SPOTIFY_CLIENT_ID,'Falta configurar Spotify. Puedes pegar enlaces de canciones.')
          const url=login.begin('spotify',{id:link.id,session:login.sessionHash(req)},res)
          return {url}
        }
        let track
        try {track=await trackInfo(link.id,request)}
        catch {check(false,'Spotify no pudo abrir la canción. Revisa el enlace o inténtalo más tarde.',502)}
        const pool=read('pool',[])
        check(pool.length<200,'Quita una canción antes de añadir otra.')
        tx(()=>{set('pool',cleanTracks([track,...pool]));set('musicCursor',0)})
        break
      }
      case '/api/studio/song': {
        const p=lookup(b.post),song=read('pool',[]).find(t=>t.id===b.song)
        check(p.user===bot && (song || b.song===null),'Canción no disponible.')
        run('UPDATE posts SET track=? WHERE id=?',JSON.stringify(song||null),p.id);break
      }
      case '/api/studio/drop':
        set('pool',read('pool',[]).filter(t=>t.id!==b.song));break
      case '/api/delete-profile':
        check(b.confirm===true,'Confirma la eliminación.')
        tx(()=>{
          for (const p of all('SELECT id FROM posts WHERE user=?',id)) db.removePost(p.id)
          for (const table of ['marks','jobs','comments','sessions']) run('DELETE FROM '+table+' WHERE user=?',id)
          run('DELETE FROM follows WHERE user=? OR target=?',id,id)
          run('DELETE FROM users WHERE id=?',id)
        })
        login.logout(req,res)
        break
      default: check(false,'Ruta desconocida.',404)
    }
    return {ok:true}
  }
  return {apiGet,apiPost}
}

