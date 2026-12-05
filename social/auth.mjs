import {token,hash,check,day} from './db.mjs'
import {readJson,playlistItems} from './music.mjs'

export const discordId = value => typeof value === 'string' && /^\d{15,21}$/.test(value)
export function discordUser(u) {
  check(discordId(u.id) && !u.bot && u.username,'Cuenta de Discord no válida.')
  const fallback=Number(u.discriminator)>0 ? Number(u.discriminator)%5 : Number((BigInt(u.id)>>22n)%6n)
  const path=/^(a_)?[0-9a-f]{32}$/i.test(u.avatar)
    ? `avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_')?'gif':'webp'}?size=128`
    : 'embed/avatars/'+fallback+'.png'
  return {id:u.id, name:u.global_name || u.username, username:u.username, avatar:'https://cdn.discordapp.com/'+path}
}

export function auth(db,env,request,clock) {
  const base=env.APP_URL
  const secure=base.startsWith('https://')
  const name=k=>secure?'__Host-social_'+k:'social_'+k
  function cookie(req,k) {
    return (req.headers.cookie || '').split(/;\s*/).find(v=>v.startsWith(name(k)+'='))?.split('=')[1]||''
  }
  function put(res,k,v,sec) {
    res.appendHeader('set-cookie',name(k)+'='+v+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+sec+(secure?'; Secure':''))
  }
  function current(req) {
    const sid=cookie(req,'sid')
    return sid && db.get('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user WHERE hash=? AND expires>?',hash(sid),clock())
  }
  function logout(req,res) {
    db.run('DELETE FROM sessions WHERE hash=?',hash(cookie(req,'sid')))
    put(res,'sid','',0)
  }
  const redirect=p=>base+'/auth/'+p+'/callback'
  function begin(provider,extra,res) {
    const isSpotify=provider==='spotify'
    const state=token()
    const params=new URLSearchParams({
      client_id:isSpotify?env.SPOTIFY_CLIENT_ID:env.DISCORD_CLIENT_ID,
      response_type:'code',redirect_uri:redirect(provider),state,
      scope:isSpotify?'playlist-read-private playlist-read-collaborative':'identify'
    })
    if (isSpotify) {
      extra.verifier=token()
      params.set('code_challenge',hash(extra.verifier))
      params.set('code_challenge_method','S256')
    }
    db.run('INSERT INTO flows VALUES(?,?,?,?)',hash(state),provider,JSON.stringify(extra),clock()+600000)
    put(res,provider,state,600)
    return (isSpotify?'https://accounts.spotify.com/authorize?':'https://discord.com/oauth2/authorize?')+params
  }
  async function finish(provider,params,req,res) {
    const code=params.get('code'),state=params.get('state')
    check(state && state===cookie(req,provider),'Sesión caducada.')
    const row=db.get('DELETE FROM flows WHERE hash=? AND provider=? AND expires>? RETURNING extra',hash(state),provider,clock())
    put(res,provider,'',0)
    check(row && code,'No se autorizó el inicio de sesión.')
    const extra=JSON.parse(row.extra)
    const body=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:redirect(provider)})
    if (provider==='spotify') {
      check(current(req)?.id===env.SOCIAL_OWNER && hash(cookie(req,'sid'))===extra.session,'Solo el creador puede importar.',403)
      body.set('client_id',env.SPOTIFY_CLIENT_ID)
      body.set('code_verifier',extra.verifier)
      const {access_token}=await readJson('https://accounts.spotify.com/api/token',{method:'POST',body},request)
      check(access_token,'Sin acceso a Spotify.')
      const tracks=await playlistItems(extra.id,access_token,request)
      // No source playlist name, access token or refresh token is persisted.
      db.tx(()=>{db.set('pool',tracks);db.set('musicCursor',0)})
      return '/?notice=imported#studio'
    }
    body.set('client_id',env.DISCORD_CLIENT_ID)
    body.set('client_secret',env.DISCORD_CLIENT_SECRET)
    const {access_token}=await readJson('https://discord.com/api/oauth2/token',{method:'POST',body},request)
    check(access_token,'Sin acceso a Discord.')
    const user=discordUser(await readJson('https://discord.com/api/v10/users/@me',{
      headers:{Authorization:'Bearer '+access_token}
    },request))
    const sid=token()
    db.tx(()=>{
      db.run(`INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE
        SET username=excluded.username, name=excluded.name, avatar=excluded.avatar`,user.id,user.username,user.name,user.avatar)
      if(user.id===env.SOCIAL_OWNER) db.ensureSenseiFollow(env.SOCIAL_OWNER)
      db.run('DELETE FROM sessions WHERE hash=?',hash(cookie(req,'sid')))
      db.run('INSERT INTO sessions VALUES(?,?,?)',hash(sid),user.id,clock()+7*day)
    })
    put(res,'sid',sid,7*86400)
    return extra.post ? '/#post/'+extra.post : '/'
  }
  return {begin,finish,current,logout,sessionHash:req=>hash(cookie(req,'sid'))}
}

