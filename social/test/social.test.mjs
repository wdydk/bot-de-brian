import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {site,syncTimmyAvatar} from '../server.mjs'
import {connect,day,hour,intro,second,hash} from '../db.mjs'
import {disciple} from '../timmy.mjs'
import {parseLink,playlistItems} from '../music.mjs'

const a='100000000000000001',b='100000000000000002'
const env={APP_URL:'https://social.example.org',DISCORD_CLIENT_ID:'100000000000000000',DISCORD_CLIENT_SECRET:'test-only',SOCIAL_OWNER:a,SPOTIFY_CLIENT_ID:'test'}
const sid='Z'.repeat(22),other='z'.repeat(22)
const pool=[{id:sid,title:'One',artist:'A'},{id:other,title:'Two',artist:'B'}]
const noNetwork=()=>assert.fail('Unexpected external request')
function user(db,id) {
  db.run('INSERT INTO users VALUES(?,?,?,?)',id,'test','Test','/timmy.webp')
  db.run('INSERT INTO sessions VALUES(?,?,?)',hash(id),id,Date.now()+7*day)
}
async function setup(t,request=noNetwork) {
  let now=Date.now()
  const db=connect(':memory:',pool)
  db.set('storyFrequency',0)
  const {server,timmy}=site(db,env,request,()=>now)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close();db.close()})
  const base='http://127.0.0.1:'+server.address().port
  const call=(path,cookie='',obj,origin=env.APP_URL)=>fetch(base+path,{
    redirect:'manual',method:obj?'POST':'GET',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},
    body:obj?JSON.stringify(obj):undefined
  })
  const api=(id,path,obj)=>call('/api/'+path,'__Host-social_sid='+id,obj)
  return {db,call,api,timmy,advance:n=>now+=n}
}
const cookie=res=>res.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')

test('Discord identify only, state bound to cookie, single use, avatar and nickname from Discord',async t=>{
  let calls=0
  const {call,db}=await setup(t,async(url,opt)=>{
    calls++
    if(url.endsWith('/token')){
      assert.strictEqual(opt.body.get('redirect_uri'),env.APP_URL+'/auth/discord/callback')
      return Response.json({access_token:'unsaved'})
    }
    assert.equal(opt.headers.Authorization,'Bearer unsaved')
    return Response.json({id:b,global_name:'Nickname',username:'user.name',avatar:'a_'+'f'.repeat(32)})
  })
  for(const path of ['/api/start','/api/feed','/api/thread','/api/studio','/media/1','/api/jobs'])
    assert.equal((await call(path)).status,401)
  const auth=await call('/auth/discord?post=1')
  const q=new URL(auth.headers.get('location')).searchParams
  assert.equal(q.get('scope'),'identify')
  assert.match(auth.headers.get('set-cookie'),/HttpOnly; SameSite=Lax;.*Secure/)
  const path='/auth/discord/callback?state='+q.get('state')+'&code=s'
  assert.match((await call(path)).headers.get('location'),/notice=discord/)
  assert.equal(calls,0)
  const logged=await call(path,cookie(auth))
  assert.equal(logged.headers.get('location'),'/#post/1')
  const {me}=await (await call('/api/start',cookie(logged))).json()
  assert.equal(me.username,'user.name')
  assert.equal(me.name,'Nickname')
  assert.match(me.avatar,/\.gif/)
  assert.match((await call(path,cookie(auth))).headers.get('location'),/notice=discord/)
  assert.equal(calls,2)
  assert.equal(db.all('SELECT * FROM flows').length,0)
  assert.equal((await call('/api/post',cookie(logged),{text:'csrf'},'https://evil.example')).status,403)
  await call('/api/logout',cookie(logged),{})
  assert.equal((await call('/api/feed',cookie(logged))).status,401)
})
test('First post pinned, private bookmarks, live counts, follows, profile and owner permissions',async t=>{
  const {db,api}=await setup(t)
  user(db,a);user(db,b)
  const get=async(id,path)=> (await api(id,path)).json()
  let feed=await get(b,'feed')
  assert.deepEqual(feed.posts.map(p=>p.text),[intro,second])
  assert.equal(feed.posts[0].track.id,sid)
  assert.equal(feed.posts[0].stats.likes,0)
  const id=(await (await api(b,'post',{text:'Hola',user:'timmy'})).json()).id
  feed=await get(b,'feed')
  assert.deepEqual(feed.posts.map(p=>p.id),[1,id,2])
  assert.equal(feed.posts[1].user,b)
  for(const kind of ['like','like','save'])await api(b,'mark',{post:1,kind,active:true})
  assert.equal((await get(b,'feed?mode=saved')).posts[0].stats.likes,1)
  assert.equal((await get(a,'feed?mode=saved')).posts.length,0)
  await api(b,'follow',{target:'timmy',active:true})
  assert.equal((await get(b,'feed?mode=following')).posts.length,2)
  assert.equal((await api(b,'studio')).status,403)
  assert.equal((await api(b,'studio/config',{owner:true})).status,403)
  assert.equal((await api(b,'remove',{id:2})).status,403)
  assert.equal((await api(a,'remove',{id:1})).status,400)
  assert.equal((await api(a,'studio/song',{post:1,song:other})).status,200)
  assert.equal((await get(b,'feed')).posts[0].track.id,other)
})
test('Private and public queues do not leak, premature or duplicate work blocked, deletions cascade',async t=>{
  const {db,api,timmy,advance}=await setup(t)
  user(db,a);user(db,b)
  await api(b,'message',{text:'Private TSB',ai:true})
  assert.equal((await api(b,'comment',{post:1,text:'Waiting',reply:true})).status,409)
  await api(a,'comment',{post:1,text:'Hello',reply:true})
  assert.equal(timmy.inbox(a)[0].position,2)
  const job=timmy.inbox(b)[0]
  assert.equal((await api(a,'cancel',{id:job.id})).status,404)
  assert.equal(job.ai,0)
  assert.ok(job.due-job.time>=3*hour && job.due-job.time<=5*hour)
  advance(3*hour);await timmy.tick()
  assert.equal(timmy.inbox(b)[0].answer,null)
  advance(2*hour);await timmy.tick();await timmy.tick()
  const thread=await (await api(b,'thread?post=1')).json()
  assert.equal(thread.comments.length,1)
  assert.ok(thread.comments[0].answer)
  assert.match(timmy.inbox(b)[0].answer,/combo/)
  assert.ok(!JSON.stringify(await (await api(a,'jobs')).json()).includes('Private'))
  assert.equal((await api(b,'remove-comment',{id:thread.comments[0].id})).status,403)
  await api(a,'remove-comment',{id:thread.comments[0].id})
  assert.equal(timmy.inbox(a).length,0)
  assert.equal((await api(b,'delete-profile',{confirm:true})).status,200)
  assert.equal(timmy.inbox(b).length,0)
  assert.equal((await api(b,'start')).status,401)
})
test('Stories expire, media needs a session, invalid uploads rejected',async t=>{
  const {db,api,advance,call,timmy}=await setup(t)
  user(db,b)
  assert.equal((await api(b,'post',{text:'SVG',photo:'data:image/svg+xml;base64,e30='})).status,400)
  const bytes=Buffer.from('ffd8'+'00'.repeat(50)+'ffd9','hex')
  const photo='data:image/jpeg;base64,'+bytes.toString('base64')
  assert.equal((await api(b,'post',{story:true,photo,text:''})).status,200)
  const {stories}=await (await api(b,'start')).json()
  assert.equal(stories.length,1)
  assert.equal((await call(stories[0].image)).status,401)
  assert.equal((await call(stories[0].image,'__Host-social_sid='+b)).status,200)
  advance(day)
  assert.equal((await call(stories[0].image,'__Host-social_sid='+b)).status,404)
  await timmy.tick()
  assert.equal(db.all('SELECT * FROM media').length,0)
  assert.equal(db.get('SELECT count(*) n FROM posts WHERE story=1').n,0)
})


test('Persistent queue and daily cap across restarts, including failed model requests',async t=>{
  const tmp=mkdtempSync(tmpdir()+'/social-')
  const file=tmp+'/social.db'
  let calls=0,now=Date.now(),db=connect(file,pool)
  t.after(()=>{db.close();rmSync(tmp,{recursive:true})})
  const init=()=>disciple(db,{...env,SOCIAL_OPENAI_KEY:'for-test-only'},async()=>{
    calls++
    return new Response(null,{status:429})
  },()=>now)
  user(db,a);user(db,b)
  db.set('storyFrequency',0)
  db.set('config',{calls:1,frequency:0,images:false,topic:''})
  let t1=init()
  t1.enqueue(a,'hola',null,true)
  t1.enqueue(b,'hola',null,true)
  db.close();db=connect(file,[]);t1=init()
  assert.equal(t1.inbox(b)[0].position,2)
  await t1.tick()
  assert.equal(calls,0)
  now+=5*hour
  await Promise.all([t1.tick(),t1.tick()])
  assert.equal(calls,1)
  assert.equal(t1.budget('text'),1)
  assert.ok(t1.inbox(a)[0].answer)
  assert.ok(t1.inbox(b)[0].answer)
  db.close();db=connect(file,[]);t1=init()
  await t1.tick()
  assert.equal(t1.budget('text'),1)
  assert.equal(calls,1)
  assert.equal(db.all('SELECT * FROM posts').length,2)
})
test('Daily publication is idempotent, rotates songs, respects pause, never charges by default',async t=>{
  const {db,timmy,advance}=await setup(t)
  advance(day+60000)
  await timmy.tick()
  await timmy.tick()
  assert.equal(db.all('SELECT * FROM posts').length,3)
  assert.equal(JSON.parse(db.get('SELECT track FROM posts WHERE id=3').track).id,sid)
  advance(day);await timmy.tick()
  assert.equal(JSON.parse(db.get('SELECT track FROM posts WHERE id=4').track).id,other)
  db.set('config',{frequency:0,calls:0,images:false})
  advance(7*day);await timmy.tick()
  assert.equal(db.all('SELECT * FROM posts').length,4)
  assert.equal(timmy.budget('text'),0)
})
test('Spotify host restrictions, unavailable tracks, paging, deduplication',async()=>{
  for(const s of ['https://open.spotify.com.evil/track/'+sid,'https://127.0.0.1/track/'+sid,'spotify:track:bad'])
    assert.throws(()=>parseLink(s))
  assert.equal(parseLink('https://open.spotify.com/intl-es/track/'+sid+'?si=test').id,sid)
  const item={type:'track',name:'Track',id:sid}
  let n=0
  const result=await playlistItems(sid,'token',async url=>{
    assert.equal(new URL(url).host,'api.spotify.com')
    n++
    return Response.json({items:[null,{track:item},{item},{item:{...item,id:other,is_playable:false}}],next:n===1?'https://bad.example':null})
  })
  assert.equal(result.length,1)
  assert.equal(n,2)
})
test('Playlist authorization uses owner-only PKCE, keeps published tracks and discards credentials',async t=>{
  let challenge,failed=false
  const {db,api,call}=await setup(t,async(url,opt)=>{
    if(url.endsWith('/token')){
      assert.equal(hash(opt.body.get('code_verifier')),challenge)
      return Response.json({access_token:'private-token'})
    }
    return failed ? new Response(null,{status:403}) : Response.json({items:[{item:{id:other,type:'track',name:'Imported'}}]})
  })
  user(db,a);user(db,b)
  const payload={link:'https://open.spotify.com/playlist/'+sid}
  assert.equal((await api(b,'studio/import',payload)).status,403)
  async function apply(){
    const res=await api(a,'studio/import',payload)
    const {searchParams:q}=new URL((await res.json()).url)
    challenge=q.get('code_challenge')
    assert.equal(q.get('code_challenge_method'),'S256')
    const after=await call('/auth/spotify/callback?code=test&state='+q.get('state'),'__Host-social_sid='+a+'; '+cookie(res))
    return after.headers.get('location')
  }
  assert.match(await apply(),/imported/)
  assert.equal(db.read('pool')[0].title,'Imported')
  assert.equal(JSON.parse(db.get('SELECT track FROM posts WHERE id=1').track).id,sid)
  assert.equal(db.all('SELECT * FROM flows').length,0)
  failed=true
  assert.match(await apply(),/spotify403/)
  assert.equal(db.read('pool')[0].title,'Imported')
})


test('Timmy follows only the existing configured sensei at startup, without touching human follows',()=>{
  const db=connect(':memory:',pool)
  try {
    user(db,a);user(db,b)
    db.run('INSERT INTO follows VALUES(?,?)','timmy',b)
    db.run('INSERT INTO follows VALUES(?,?)',b,'timmy')
    site(db,env,noNetwork)
    site(db,env,noNetwork)
    assert.deepEqual(db.all('SELECT target FROM follows WHERE user=?','timmy').map(x=>x.target),[a])
    assert.equal(db.get('SELECT count(*) n FROM follows WHERE user=? AND target=?',b,'timmy').n,1)
  }finally{db.close()}
})
test('Timmy follows the configured Discord account on first login, never other accounts',async t=>{
  let account=b
  const {call,db}=await setup(t,async url=>url.endsWith('/token')?Response.json({access_token:'test'}):Response.json({id:account,username:'test',global_name:'Test',avatar:null}))
  async function signIn(){
    const res=await call('/auth/discord')
    const state=new URL(res.headers.get('location')).searchParams.get('state')
    const logged=await call('/auth/discord/callback?code=test&state='+state,cookie(res))
    assert.equal(logged.headers.get('location'),'/')
    return cookie(logged)
  }
  await signIn()
  assert.equal(db.get('SELECT count(*) n FROM follows WHERE user=?','timmy').n,0)
  account=a
  const session=await signIn()
  await signIn()
  const profile=await (await call('/api/profile',session)).json()
  assert.equal(profile.stats.followers,1)
  assert.deepEqual(db.all('SELECT target FROM follows WHERE user=?','timmy').map(x=>x.target),[a])
})

test('V2 albums, theme per account, creator-only reels and drafts',async t=>{
 const {db,api,call,timmy,advance}=await setup(t)
 user(db,a);user(db,b)
 const photo='data:image/jpeg;base64,'+Buffer.from('ffd8'+'00'.repeat(50)+'ffd9','hex').toString('base64')
 const post=await (await api(b,'post',{photos:[photo,photo],text:'album'})).json()
 const feed=await (await api(b,'feed?post='+post.id)).json()
 assert.equal(feed.posts[0].photos.length,2)
 assert.equal((await call(feed.posts[0].photos[1],'__Host-social_sid='+a)).status,200)
 assert.equal((await api(b,'theme',{theme:'#72b0ff'})).status,200)
 assert.equal((await (await api(b,'start')).json()).theme,'#72b0ff')
 assert.equal((await (await api(a,'start')).json()).theme,'#ffc45a')
 assert.equal((await api(b,'studio/post',{text:'fake'})).status,403)
 const video='data:video/mp4;base64,'+Buffer.concat([Buffer.from('0000001866747970','hex'),Buffer.alloc(64)]).toString('base64')
 const reel=await (await api(a,'studio/post',{text:'reel',video})).json()
 const data=await (await api(b,'feed?mode=reels')).json()
 assert.equal(data.posts[0].id,reel.id);assert.equal(data.posts[0].author.id,'timmy')
 assert.equal((await call('/reel/'+reel.id)).status,401)
 assert.equal((await call('/reel/'+reel.id,'__Host-social_sid='+a)).status,200)
 const d=await (await api(a,'studio/draft',{kind:'story',topic:'test'})).json()
 assert.ok(d.id)
 assert.equal((await api(b,'studio/draft',{kind:'story',topic:''})).status,403)
 assert.equal((await api(a,'studio/draft-action',{id:d.id,action:'publish',text:'Hola sensei'})).status,200)
 assert.equal((await (await api(b,'start')).json()).stories.length,1)
 await api(b,'remove',{id:post.id})
 assert.equal(db.get('SELECT count(*) n FROM media').n,0)
 assert.equal((await api(a,'studio/frequencies',{story:1,video:0})).status,200)
 await timmy.tick();const n=db.get('SELECT count(*) n FROM posts WHERE story=1').n
 await timmy.tick();assert.equal(db.get('SELECT count(*) n FROM posts WHERE story=1').n,n)
 advance(day);await timmy.tick()
 assert.equal(db.get('SELECT count(*) n FROM posts WHERE story=1').n,1)
})

test('Video idea sends only to configured sensei and does not repeat automatically',async()=>{
 const db=connect(':memory:',pool)
 const calls=[]
 try{
  db.set('storyFrequency',0);db.set('config',{frequency:0,calls:0,images:false,topic:''})
  const t=disciple(db,{...env,SOCIAL_DISCORD_BOT_TOKEN:'test-token'},async(url,opt)=>{
   calls.push({url,body:JSON.parse(opt.body)})
   return Response.json({id:'100000000000000099'})
  },Date.now)
  await t.tick();await t.tick()
  assert.equal(calls.length,2)
  assert.equal(calls[0].body.recipient_id,a)
  assert.match(calls[1].body.content,/Sensei/)
  assert.deepEqual(calls[1].body.allowed_mentions,{parse:[]})
  assert.ok(db.get('SELECT sent FROM video_ideas').sent>0)
 }finally{db.close()}
})

test('Official Discord avatar persists independently of daily anime theme',async t=>{
 const {db,api,advance}=await setup(t)
 user(db,a)
 const h='a_'+'f'.repeat(32),cfg={...env,SOCIAL_DISCORD_BOT_TOKEN:'test-token'}
 assert.equal(await syncTimmyAvatar(db,cfg,async(url,opt)=>{
  assert.equal(url,'https://discord.com/api/v10/users/@me')
  assert.equal(opt.headers.Authorization,'Bot test-token')
  return Response.json({id:env.DISCORD_CLIENT_ID,bot:true,avatar:h})
 }),true)
 const first=(await (await api(a,'start')).json()).timmy
 assert.match(first.avatar,/cdn\.discordapp\.com\/avatars\/.*\.gif/)
 advance(day)
 const second=(await (await api(a,'start')).json()).timmy
 assert.equal(first.avatar,second.avatar)
 assert.notEqual(first.appearance,second.appearance)
 assert.equal(await syncTimmyAvatar(db,cfg,async()=>Response.json({id:b,bot:true,avatar:null})),false)
 assert.equal(db.get('SELECT avatar FROM users WHERE id=?','timmy').avatar,first.avatar)
})

import {seedEducationReel} from '../db.mjs'
test('Educational reel is authored by Timmy and seeded once; deletion does not resurrect it',()=>{
 const db=connect(':memory:',pool)
 try{
 const bytes=Buffer.concat([Buffer.from('0000001866747970','hex'),Buffer.alloc(64)])
 assert.equal(seedEducationReel(db,Buffer.alloc(64)),null)
 const id=seedEducationReel(db,bytes,Date.now());assert.ok(id)
 assert.equal(db.get('SELECT user FROM posts WHERE id=?',id).user,'timmy')
 assert.equal(db.get('SELECT length(bytes) n FROM reels WHERE post=?',id).n,bytes.length)
 assert.equal(seedEducationReel(db,bytes),null)
 db.tx(()=>db.removePost(id));assert.equal(seedEducationReel(db,bytes),null)
 }finally{db.close()}
})
