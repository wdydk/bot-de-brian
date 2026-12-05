import {createServer} from 'node:http'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {connect,check,day,bot,seedEducationReel} from './db.mjs'
import {auth,discordId} from './auth.mjs'
import {cleanTracks,readJson} from './music.mjs'
import {disciple} from './timmy.mjs'
import {animeAvatar} from './anime.mjs'
import {routes} from './api.mjs'

const files = new Map(Object.entries({
  '/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8',
  '/education.png':'image/png','/dm.woff':'font/woff','/OFL.txt':'text/plain','/icon.svg':'image/svg+xml',
  ...Object.fromEntries(['timmy','amanecer','mirador','ritmo','notas','sensei'].map(n=>['/'+n+'.webp','image/webp']))
}))
const csp="default-src 'none'; script-src 'self' https://open.spotify.com; style-src 'self'; img-src 'self' data: blob: https://cdn.discordapp.com; font-src 'self'; connect-src 'self'; media-src 'self'; frame-src https://open.spotify.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
const json=(res,data,status=200)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(data))
const redirect=(res,url)=>res.writeHead(302,{Location:url}).end()
async function body(req,max) {
  check(req.headers['content-type']?.split(';')[0]==='application/json','Formato no admitido.',415)
  check(Number(req.headers['content-length']||0)<=max,'La imagen o el mensaje es demasiado grande.',413)
  const parts=[]
  let size=0
  for await (const buf of req.iterator({destroyOnReturn:false})) {
    size+=buf.length
    check(size<=max,'La imagen o el mensaje es demasiado grande.',413)
    parts.push(buf)
  }
  try {
    const b=JSON.parse(Buffer.concat(parts).toString())
    if (b && typeof b==='object' && !Array.isArray(b)) return b
  } catch {}
  check(false,'Datos no válidos.')
}
export async function syncTimmyAvatar(db,env,request=fetch){
 if(!env.SOCIAL_DISCORD_BOT_TOKEN)return false
 try{
  const u=await readJson('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bot '+env.SOCIAL_DISCORD_BOT_TOKEN},signal:AbortSignal.timeout(8000)},request)
  if(u.id!==env.DISCORD_CLIENT_ID||u.bot!==true)return false
  const h=u.avatar
  const avatar=typeof h==='string'&&/^(?:a_)?[0-9a-f]{32}$/i.test(h)?'https://cdn.discordapp.com/avatars/'+u.id+'/'+h+(h.startsWith('a_')?'.gif':'.png')+'?size=256':h===null?'https://cdn.discordapp.com/embed/avatars/'+Number((BigInt(u.id)>>22n)%6n)+'.png':null
  if(!avatar)return false
  db.run('UPDATE users SET avatar=? WHERE id=?',avatar,bot)
  return true
 }catch{return false}
}
export function site(db,env,request=fetch,clock=Date.now) {
  db.tx(()=>db.ensureSenseiFollow(env.SOCIAL_OWNER))
  const login=auth(db,env,request,clock)
  const timmy=disciple(db,env,request,clock)
  const {apiGet,apiPost}=routes(db,env,login,timmy,request,clock)
  const counts=new Map(),assets=new Map()
  let minute=0,uploads=0
  function limit(key,max) {
    const m=Math.floor(clock()/60000)
    if(m!==minute) { counts.clear(); minute=m }
    const n=(counts.get(key)||0)+1
    check(n<=max,'Demasiadas solicitudes. Espera un minuto.',429)
    counts.set(key,n)
  }
  const server=createServer({requestTimeout:30000,headersTimeout:15000},async(req,res)=>{
    res.setHeader('Content-Security-Policy',csp)
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    try {
      const {pathname:path,searchParams:q}=new URL(req.url,env.APP_URL)
      const get=req.method==='GET'
      if(path==='/health') return json(res,{ok:!!db.get('SELECT 1'),service:'timmy-social'})
      if(get && /^\/anime\/[0-6]\.svg$/.test(path)){
        res.setHeader('Content-Type','image/svg+xml')
        res.setHeader('Cache-Control','public,max-age=86400')
        return res.end(animeAvatar(Number(path[7])))
      }
      if(files.has(path) && (get || req.method==='HEAD')) {
        if(!assets.has(path)) assets.set(path,readFileSync(new URL('./public'+(path==='/'?'/index.html':path),import.meta.url)))
        res.setHeader('Content-Type',files.get(path))
        if(/\.(webp|woff|svg)$/.test(path)) res.setHeader('Cache-Control','public, max-age=86400')
        return res.end(assets.get(path))
      }
      limit('total',4500)
      if (get && path==='/auth/discord') {
        limit('login',100)
        const post=/^\d{1,14}$/.test(q.get('post'))?q.get('post'):''
        return redirect(res,login.begin('discord',{post},res))
      }
      const provider=path.match(/^\/auth\/(spotify|discord)\/callback$/)?.[1]
      if(get && provider) {
        try {
          const url=await login.finish(provider,q,req,res)
          console.info('OAuth '+provider+': OK')
          return redirect(res,url)
        } catch (e) {
          console.warn('OAuth '+provider+': '+(Number(e.upstream)||e.status||502))
          const reason=provider==='spotify' ? 'spotify'+(e.upstream===403?'403':'')+'#studio' : 'discord'
          return redirect(res,'/?notice='+reason)
        }
      }
      const user=login.current(req)
      check(user,'Inicia sesión con Discord para continuar.',401)
      if(get && /^\/media\/\d+$/.test(path)) {
        const row=db.get(`SELECT bytes FROM media WHERE id=? AND EXISTS (
          SELECT 1 FROM posts p WHERE (p.image=? OR EXISTS(SELECT 1 FROM albums a WHERE a.post=p.id AND a.image=?)) AND (p.story=0 OR p.time>?))`,path.slice(7),path,path,clock()-day)
        check(row,'Imagen no disponible.',404)
        res.setHeader('Content-Type','image/jpeg')
        return res.end(row.bytes)
      }
      if(get && /^\/reel\/\d+$/.test(path)){
        const row=db.get('SELECT bytes FROM reels WHERE post=?',path.slice(6))
        check(row,'Video no disponible.',404)
        const bytes=Buffer.from(row.bytes),size=bytes.length
        res.setHeader('Content-Type','video/mp4');res.setHeader('Accept-Ranges','bytes')
        const range=req.headers.range
        if(range){
          const m=/^bytes=(\d+)-(\d*)$/.exec(range)
          const start=m?Number(m[1]):-1,end=m?Math.min(size-1,m[2]?Number(m[2]):size-1):-1
          if(start<0||start>=size||end<start){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
          res.writeHead(206,{'Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':end-start+1})
          return res.end(bytes.subarray(start,end+1))
        }
        res.setHeader('Content-Length',size);return res.end(bytes)
      }
      if(get) return json(res,apiGet(path,q,user))
      check(req.method==='POST','Método no admitido.',405)
      check(req.headers.origin===env.APP_URL,'Origen no permitido.',403)
      limit(user.id,70)
      if(['/api/post','/api/comment','/api/message','/api/studio/import'].includes(path)) limit('write:'+user.id,10)
      const large=path==='/api/post'||path==='/api/studio/post'
      if(large) {check(uploads<6,'La web está ocupada. Intenta de nuevo.',429);uploads++}
      try {
        const b=await body(req,large?16200000:12000)
        json(res,await apiPost(path,b,user,req,res))
      } finally {if(large) uploads--}
    } catch(e) {
      if(!e.status) console.error('Timmy Social: error interno',e.code||e.name)
      if(!res.headersSent) json(res,{error:e.status?e.message:'No se pudo completar la solicitud.'},e.status||500)
    }
  })
  server.maxConnections=300
  return {server,timmy}
}
if(import.meta.main) {
  const env=process.env
  const url=new URL(env.APP_URL)
  if(env.APP_URL!==url.origin || (url.protocol!=='https:' && url.hostname!=='127.0.0.1')) throw Error('Revisa APP_URL')
  if (!discordId(env.DISCORD_CLIENT_ID) || !discordId(env.SOCIAL_OWNER) || !env.DISCORD_CLIENT_SECRET)
    throw Error('Revisa DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET y SOCIAL_OWNER')
  const dir=env.RAILWAY_VOLUME_MOUNT_PATH || './data'
  if(env.RAILWAY_SERVICE_ID && (!env.RAILWAY_VOLUME_MOUNT_PATH || !existsSync(dir))) throw Error('Falta el volumen de Timmy Social')
  mkdirSync(dir,{recursive:true})
  const db=connect(join(dir,'social.db'),cleanTracks(JSON.parse(env.SOCIAL_MUSIC || '[]')))
  const {server,timmy}=site(db,env)
  if(existsSync(new URL('./education.mp4',import.meta.url))){
    const id=seedEducationReel(db,readFileSync(new URL('./education.mp4',import.meta.url)))
    if(id)console.info('Timmy Social: reel educativo publicado como Timmy, id '+id)
  }
  const tick=()=>timmy.tick().catch(()=>console.error('Se revisará la cola en el siguiente ciclo.'))
  const timer=setInterval(tick,30000)
  const avatarTick=()=>syncTimmyAvatar(db,env).then(ok=>{if(ok)console.info('Timmy Social: avatar oficial de Discord sincronizado.')})
  const avatarTimer=setInterval(avatarTick,300000)
  avatarTick()
  tick()
  server.listen(Number(env.PORT)||8080,'0.0.0.0',()=>console.info('Timmy Social activo.'))
  process.once('SIGTERM',()=>{clearInterval(timer);clearInterval(avatarTimer);server.close(()=>process.exit(0))})
}

