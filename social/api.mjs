import {bot,check,day,words} from './db.mjs'
import {parseLink,trackInfo,cleanTracks} from './music.mjs'

const int = n => Number.isSafeInteger(Number(n)) && Number(n)>0 ? Number(n) : 0
export function routes(db,env,login,timmy,request,clock) {
  const {get,run,all,tx,read,set}=db
  const owner=env.SOCIAL_OWNER
  function account(id) {
    const u=get('SELECT * FROM users WHERE id=?',id)
    check(u,'No se encontró el perfil.',404)
    return {...u,owner:u.id===owner,...(id===bot?{appearance:['Cíborg','Ninja','Hechicero','Espadachín','Explorador','Caballero','Piloto'][Math.floor(clock()/day)%7]}:{})}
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
    p.photos=[p.image,...all('SELECT image FROM albums WHERE post=? ORDER BY position',p.id).map(x=>x.image)].filter(Boolean)
    p.reel=!!get('SELECT 1 FROM reels WHERE post=?',p.id)
    if(p.reel&&read('educationReel')===p.id){p.poster='/education.png';p.category='Educación'}
    if(p.story) return p
    p.author.followed=!!get('SELECT 1 FROM follows WHERE user=? AND target=?',user,row.user)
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
    if(mode==='reels'){clauses.push('id IN(SELECT post FROM reels)');if(q.get('following')==='1'){clauses.push('user IN(SELECT target FROM follows WHERE user=?)');args.push(user)}}
    if(mode==='photos') clauses.push('id NOT IN(SELECT post FROM reels)')
    if (target) {clauses.push('user=?');args.push(target)}
    if (query) {clauses.push('instr(lower(text),lower(?))>0');args.push(query)}
    if (mode==='saved') {clauses.push(`id IN(SELECT post FROM marks WHERE user=? AND kind='save')`);args.push(user)}
    if (mode==='following') {clauses.push('user IN(SELECT target FROM follows WHERE user=?)');args.push(user)}
    const anchor=int(q.get('anchor'))
    if(mode==='reels'&&anchor&&!q.has('before')){clauses.push('id<=?');args.push(anchor)}
    const before=int(q.get('before'))
    if(before) {clauses.push('id<? AND id<>1');args.push(before)}
    const rows=all('SELECT * FROM posts WHERE '+clauses.join(' AND ')+' ORDER BY (id=1) DESC,id DESC LIMIT 16',...args)
    const users=query && !before ? all('SELECT id FROM users WHERE instr(lower(name || username),lower(?))>0 LIMIT 8',query.replace(/^@/, '')).map(u=>account(u.id)) : []
    return {users, posts:rows.slice(0,15).map(p=>hydrate(p,user)),next:rows.length===16?rows[14].id:null}
  }
  function thread(q,viewer) {
    const id=lookup(q.get('post')).id
    const before=int(q.get('before'))||Number.MAX_SAFE_INTEGER
    const rows=all(`SELECT c.*,j.answer,j.completed FROM comments c
      LEFT JOIN jobs j ON j.comment=c.id WHERE c.post=? AND c.id<? ORDER BY c.id DESC LIMIT 51`,id,before)
    return {comments:rows.slice(0,50).reverse().map(c=>({...c,author:account(c.user),parent:get('SELECT parent FROM comment_replies WHERE comment=?',c.id)?.parent||null,likes:get('SELECT count(*) n FROM comment_likes WHERE comment=?',c.id).n,liked:!!get('SELECT 1 FROM comment_likes WHERE comment=? AND user=?',c.id,viewer)})),next:rows.length===51?rows[49].id:null}
  }
  const recentTracks=()=>cleanTracks(all("SELECT track FROM posts WHERE user=? AND track!='null' ORDER BY (id=1) DESC,id DESC LIMIT 100",bot)
    .map(p=>JSON.parse(p.track)))
  function apiGet(route,q,user) {
    const id=user.id
    switch(route) {
      case '/api/start': {
        const jobs=timmy.inbox(id)
        return {me:account(id),timmy:profile(bot,id),tracks:recentTracks(),theme:get('SELECT theme FROM preferences WHERE user=?',id)?.theme||'#ffc45a',
          reels:all('SELECT p.* FROM posts p JOIN reels r ON r.post=p.id ORDER BY p.id DESC LIMIT 8').map(p=>hydrate(p,id)),
          stories:all('SELECT * FROM posts WHERE story=1 AND time>? ORDER BY id DESC LIMIT 40',clock()-day).map(p=>hydrate(p,id)),
          waiting:jobs.find(j=>j.completed===null) || null, latest:jobs.find(j=>j.completed)?.id || 0,
          ai:!!env.SOCIAL_OPENAI_KEY && timmy.config().calls>0}
      }
      case '/api/profile': return profile(q.get('id')||id,id)
      case '/api/feed': return timeline(q,id)
      case '/api/thread': return thread(q,id)
      case '/api/jobs': return timmy.inbox(id)
      case '/api/studio':
        check(id===owner,'Acceso privado.',403)
        return {pool:read('pool',[]),settings:timmy.config(),openai:!!env.SOCIAL_OPENAI_KEY,spotify:!!env.SPOTIFY_CLIENT_ID,
          calls:timmy.budget('text'),images:timmy.budget('image'),last:read('lastPost'),drafts:all('SELECT * FROM drafts ORDER BY id DESC LIMIT 40'),ideas:all('SELECT * FROM video_ideas ORDER BY id DESC LIMIT 30'),dm:!!env.SOCIAL_DISCORD_BOT_TOKEN,storyFrequency:read('storyFrequency',1),videoFrequency:read('videoFrequency',env.SOCIAL_DISCORD_BOT_TOKEN?7:0)}
      default: check(false,'Ruta desconocida.',404)
    }
  }
  async function apiPost(route,b,user,req,res) {
    const id=user.id
    if (route.startsWith('/api/studio/')) check(id===owner,'Acceso privado.',403)
    const mine=(who)=>check(id===who||id===owner,'Acceso privado.',403)
    switch(route) {
      case '/api/logout': login.logout(req,res); break
      case '/api/theme':
        check(typeof b.theme==='string' && /^#[0-9a-f]{6}$/i.test(b.theme),'Color inválido.')
        run('INSERT OR REPLACE INTO preferences VALUES(?,?)',id,b.theme);break
      case '/api/studio/post':
      case '/api/post': {
        const author=route==='/api/studio/post'?bot:id
        const story=b.story===true ? 1 : 0
        const photos=b.photos??(b.photo?[b.photo]:[])
        check(Array.isArray(photos)&&photos.length<=(story?1:5),'Máximo cinco fotos, una por historia.')
        const text=words(b.text,story?220:1500,!!(photos.length||b.video))
        check(!b.video||(!story&&!photos.length),'El reel debe ser un video sin fotos adicionales.')
        check(get('SELECT count(*) n FROM posts WHERE user=? AND time>?',author,clock()-day).n<24,'Límite de 24 publicaciones e historias por día.',429)
        const newId=tx(()=>{
          const images=photos.map(photo=>{
            check(typeof photo==='string' && photo.startsWith('data:image/jpeg;base64,'),'Imagen no válida.')
            return db.attach(Buffer.from(photo.slice(23),'base64'))
          })
          const pid=db.addPost(author,text,images[0]||'',null,clock(),story)
          images.slice(1).forEach((image,i)=>run('INSERT INTO albums VALUES(?,?,?)',pid,i,image))
          if(b.video){
            check(typeof b.video==='string'&&b.video.startsWith('data:video/mp4;base64,'),'Se necesita un MP4.')
            const bytes=Buffer.from(b.video.slice(22),'base64')
            check(bytes.length>32&&bytes.length<=12000000&&bytes.subarray(4,8).toString()==='ftyp','MP4 no válido o mayor de 12 MB.')
            check(get('SELECT coalesce(sum(length(bytes)),0) n FROM reels').n+bytes.length<=60000000,'Almacenamiento de reels lleno.',507)
            run('INSERT INTO reels VALUES(?,?)',pid,bytes)
          }
          return pid
        })
        return {id:newId}
      }
      case '/api/comment-like': {
        const c=get('SELECT id FROM comments WHERE id=?',int(b.id))
        check(c&&typeof b.active==='boolean','Comentario no válido.')
        run(b.active?'INSERT OR IGNORE INTO comment_likes VALUES(?,?)':'DELETE FROM comment_likes WHERE comment=? AND user=?',c.id,id);break
      }
      case '/api/studio/draft': return {id:await timmy.draft(b.kind,b.topic)}
      case '/api/studio/draft-action': {
        const d=get('SELECT * FROM drafts WHERE id=?',int(b.id))
        check(d,'Borrador no encontrado.',404)
        if(b.action==='delete')run('DELETE FROM drafts WHERE id=?',d.id)
        else {
          const text=words(b.text,d.kind==='story'?220:1500)
          if(b.action==='schedule'){
            check(Number.isSafeInteger(b.due)&&b.due>clock()&&b.due<clock()+30*day,'Fecha inválida.')
            run('UPDATE drafts SET text=?,due=? WHERE id=?',text,b.due,d.id)
          }else if(b.action==='publish')tx(()=>{db.addPost(bot,text,d.scene,null,clock(),Number(d.kind==='story'));run('DELETE FROM drafts WHERE id=?',d.id)})
          else check(false,'Acción inválida.')
        }break
      }
      case '/api/studio/idea': return {id:await timmy.videoIdea()}
      case '/api/studio/send-idea': await timmy.sendIdea(int(b.id));break
      case '/api/studio/frequencies':
        check([0,1,3,7].includes(b.story)&&[0,3,7].includes(b.video),'Frecuencia no válida.')
        set('storyFrequency',b.story);set('videoFrequency',b.video);break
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
          if(b.parent){
            check(get('SELECT id FROM comments WHERE id=? AND post=?',int(b.parent),p.id),'Respuesta no válida.')
            run('INSERT INTO comment_replies VALUES(?,?)',cid,int(b.parent))
          }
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

