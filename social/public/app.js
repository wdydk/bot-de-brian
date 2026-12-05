const $=(q,el=document)=>el.querySelector(q)
const app=$('#app'),dialog=$('#dialog')
const paths={
 home:'M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2z',
 search:'M20.5 20.5 16 16 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
 inbox:'M21 11.5a9 9 0 0 1-12.6 8.7L3 21l.9-5.3A9 9 0 1 1 21 11.5Z M8 11.5h.2m3.7 0h.2m3.7 0h.2',
 comment:'M21 11.5a9 9 0 0 1-12.6 8.7L3 21l.9-5.3A9 9 0 1 1 21 11.5Z',
 save:'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4.5z',
 user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2',
 studio:'M3 7h7m5 0h6M3 17h3m5 0h10M15 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M11 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3.5 2',
 like:'M12 21C10.7 19.8 2 14.1 2 9.2A5.6 5.6 0 0 1 12 5.5 5.6 5.6 0 0 1 22 9.2C22 14.1 13.3 19.8 12 21Z',
 send:'M22 2 9.3 14.7M22 2l-7.8 20-4.9-7.3L2 9.8z',
 plus:'M12 4v16M4 12h16',x:'M5 5l14 14M5 19 19 5',back:'M20 12H4m7-7-7 7 7 7',
 out:'M13 5h6v6M6 18 19 5',
 more:'M4 12h.01M12 12h.01M20 12h.01',
 right:'M9 5l7 7-7 7',
 pin:'M9 3h6l-.6 7 3.6 3v1H6v-1l3.6-3L9 3Zm3 11v7',
 play:'M8 5v14l11-7z',film:'M3 4h18v16H3zM3 8h18M8 4l3 4m4-4 3 4M10 11v6l5-3z',layers:'M4 4h13v13H4zM7 20h13V7',
 volume:'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12',mute:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',pause:'M9 5v14m6-14v14',
 wave:'M3 10v4m4-8v12m5-16v20m5-17v14m4-11v8',
 note:'M9 18V5l12-2v13M9 9l12-2M9 18a3 2.5 0 1 0-6 0 3 2.5 0 1 0 6 0m12-2a3 2.5 0 1 0-6 0 3 2.5 0 1 0 6 0',
 photo:'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM7 21l9-11 5 6M10 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14m-8 4v6m4-6v6',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
 grid:'M3 3h8v8H3zM14 3h7v8h-7zM3 14h8v7H3zM14 14h7v7h-7z',
 check:'M4 13l5 5L20 6',
 exit:'M10 3H4v18h6m4-14 5 5-5 5M9 12h10',
 book:'M12 5Q8 2 2 4v15q6-2 10 1 4-3 10-1V4q-6-2-10 1v15',
 refresh:'M20 10A8 8 0 0 0 5 7L3 10m0-6v6h6m-5 4a8 8 0 0 0 15 3l2-3m0 6v-6h-6'
}
function icon(name){
 return `<svg aria-hidden="true" class="ic ${name}" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
}
const spotify=`<svg viewBox="0 0 24 24" class="spotify" fill="currentColor" role="img" aria-label="Spotify"><path d="M12 0a12 12 0 1 0 0 24A12 12 0 0 0 12 0zm5.5 17.3a.75.75 0 0 1-1 .26c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 1 1-.33-1.46c4.57-1.04 8.49-.59 11.64 1.33.35.22.46.68.24 1.03zm1.48-3.27a.94.94 0 0 1-1.29.3c-3.23-1.98-8.17-2.56-11.99-1.4a.94.94 0 1 1-.54-1.8c4.36-1.32 9.81-.68 13.52 1.6.44.28.58.86.3 1.3zm.13-3.4C15.23 8.33 8.83 8.1 5.13 9.22a1.12 1.12 0 1 1-.65-2.15c4.25-1.29 11.31-1.03 15.76 1.62a1.13 1.13 0 0 1-1.13 1.94z"/></svg>`
const discord=`<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5 5Q7 4 9 4l.6 1.3q2.4-.5 4.8 0L15 4q2 0 4 1 3.5 5 3.5 12a12 12 0 0 1-5.5 3l-1.3-2 1.8-.9-.5-.4q-5 2.3-10 0l-.5.4 1.8.9L7 20a12 12 0 0 1-5.5-3Q1.5 10 5 5zm5 7.5a1.8 2.1 0 1 0-3.6 0 1.8 2.1 0 1 0 3.6 0m7.6 0a1.8 2.1 0 1 0-3.6 0 1.8 2.1 0 1 0 3.6 0"/></svg>`
const badge=`<svg class="badge" viewBox="0 0 24 24" aria-label="Cuenta oficial" role="img"><path fill="currentColor" d="M12 1l3 1.9 3.6.3.9 3.5 2.5 2.5-1.1 3.4.2 3.6-3.2 1.7-1.9 3.1-3.6-.3L9 22l-2.5-2.6L3 18.5l-.2-3.6L1 12l1.9-3 .2-3.3 3.4-1.2L9 2Z"/><path stroke="#13161d" stroke-width="2.1" fill="none" stroke-linecap="round" stroke-linejoin="round" d="m7.6 12.2 2.6 2.6 6-6"/></svg>`
const brand=`<a class="brand" href="#home" aria-label="Timmy Social"><img src="/icon.svg" alt="">timmy<span>social</span></a>`
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const button=(action,label,iconName,extra='')=>`<button type="button" class="ib" data-action="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(iconName)}</button>`
const avatar=(u,cls='')=>`<img class="avatar ${cls}" src="${esc(u.avatar)}" alt="">`
const name=u=>`<bdi>${esc(u.name)}</bdi>${u.id==='timmy'?badge:u.owner?'<small class="sensei">Sensei</small>':''}`
const profileLink=u=>'#profile/'+u.id
function person(u,t) {
 return `<a class="person" href="${profileLink(u)}">${avatar(u)}<span><strong>${name(u)}</strong><small>@${esc(u.username)}${t?' · '+relative(t):''}</small></span></a>`
}
const fmt=t=>new Date(t).toLocaleString('es',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
function relative(t){
 const min=Math.max(0,Math.floor((Date.now()-t)/60000))
 return !min?'Ahora':min<60?min+' min':min<1440?Math.floor(min/60)+' h':new Date(t).toLocaleDateString('es',{day:'numeric',month:'short'})
}
let state, page, active, version=0, turn=0, to, moreParams, studio, photo=[], video='',replyParent=null
const posts=new Map(), tracks=new Map()
const pageOf=()=>location.hash.slice(1).split('/')
function toast(t) {
 const box=$('#toast');clearTimeout(to);box.textContent=t
 if(dialog.open) dialog.append(box)
 to=setTimeout(()=>{ box.textContent='' },4500)
}
let reelObserver,reelSound=false,reelActive=null,reelLoading=false,reelPaused=false
let storyTimer,storyList=[],storyAt=0,storyElapsed=0,storyHeld=false
function close() {
 clearInterval(storyTimer)
 storyHeld=false
 document.body.append($('#toast'))
 if(dialog.open) dialog.close()
 dialog.innerHTML=''
 turn++
}
function modal(title,content,cls='') {
 if(page==='reels')document.querySelectorAll('.reel-stage video').forEach(v=>v.pause())
 close()
 dialog.className=cls
 dialog.setAttribute('aria-label',title)
 dialog.innerHTML=`<header><h2>${title}</h2>${button('close','Cerrar','x')}</header>${content}`
 dialog.showModal()
}
dialog.addEventListener('cancel',e=>{e.preventDefault();close()})
dialog.addEventListener('click',e=>{if(e.target===dialog && !e.target.contains(document.elementFromPoint(e.clientX,e.clientY)?.parentElement)) {
 const r=dialog.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) close()
}})
async function api(path,obj) {
 const res=await fetch('/api/'+path,obj===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)})
 if(res.status===401) {close();state=null;loginView();throw Object.assign(new Error('Inicia sesión con Discord.'),{login:true})}
 const data=await res.json()
 if(!res.ok) throw new Error(data.error)
 return data
}
function fail(e){if(!e.login) toast(e instanceof TypeError?'No hay conexión. Intenta de nuevo.':e.message)}
function loginView() {
 const post=location.hash.match(/^#post\/(\d+)$/)?.[1]
 app.innerHTML=`<main class="entry">
  <div class="entry-art"><span class="issue">01 <i></i> MIRADOR</span></div>
  <div class="entry-copy">${brand}
   <div class="welcome"><div class="eyebrow">TIMMY MAX <i></i> CIUDAD Z</div>
    <h1>Diario de un<br><em>discípulo.</em></h1>
    <p>Mi sensei dice que fue un día normal.<br>Yo tengo pruebas de lo contrario.</p>
    <a class="btn discord" href="/auth/discord${post?'?post='+post:''}">${discord} Entrar con Discord</a>
    <small>Usaremos tu foto, nombre y @usuario de Discord.</small>
   </div>
   <button class="muted foot" data-action="privacy">Tu privacidad ${icon('right')}</button>
  </div>
 </main>`
}


const nav=[
 ['home','Inicio','home'],['explore','Explorar','search'],['inbox','Mensajes','inbox'],
 ['saved','Guardados','save'],['profile','Perfil','user'],['studio','Estudio','studio'],['reels','Reels','film'],['settings','Configuración','studio']
]
const bio='Discípulo de Brian. Documento sus hazañas, incluso cuando dice que solo fue por pan.'
function dot(){
 const unread=state.latest>Number(localStorage.getItem('read'+state.me.id)||0)
 return state.waiting||unread?`<i class="dot" aria-label="${unread?'Respuesta nueva':'Un turno en espera'}"></i>`:''
}
function navItem([id,label,ico]) {
 const selected=active===id
 return `<a class="navitem ${selected?'on':''}" href="#${id}" aria-label="${label}" ${selected?'aria-current="page"':''}>${icon(ico)}<span>${label}</span>${id==='inbox'?dot():''}</a>`
}
function follow(u) {
 const yes=!!u.stats.follows
 return `<button class="btn ${yes?'secondary':'accent'}" data-action="follow" data-id="${u.id}" aria-pressed="${yes}">${icon(yes?'check':'plus')} ${yes?'Siguiendo':'Seguir'}</button>`
}
function stats(u,all) {
 return `<div class="stats"><div><b>${u.stats.posts}</b> Publicaciones</div><div><b>${u.stats.followers}</b> Seguidores</div>${all?'<div><b>'+u.stats.following+'</b> Siguiendo</div>':''}</div>`
}
function rail(){
 const t=state.timmy
 return `<div class="aside"><section class="panel mini">
 <a class="cover" aria-label="Perfil de Timmy Max" href="#profile/timmy"></a>
 <div class="inset"><a class="identity" href="#profile/timmy">${avatar(t)}<strong>${name(t)}</strong><small>@TimmyMax</small></a>
 <p>${bio}</p>${stats(t)}<div class="pair">${follow(t)}<a href="#inbox" class="btn secondary">Mensaje</a></div></div></section>
 ${state.tracks.length?`<section class="panel records"><header><h2>${icon('wave')} Esto queda</h2>${spotify}</header>
 ${state.tracks.slice(0,3).map(trackRow).join('')}<button class="textlink" data-action="songs">Ver canciones ${icon('right')}</button></section>`:''}
 ${state.waiting?`<a class="panel hint" href="#inbox">${icon('clock')} Tu turno · #${state.waiting.position} ${icon('right')}</a>`:''}
 <footer>Timmy Social <b>·</b> <button data-action="privacy">Privacidad</button></footer></div>`
}
function shell(){
 const me=state.me
 app.innerHTML=`<div class="layout">
 <aside class="side"><div class="sideinner">${brand}
 <nav>${nav.filter(([id])=>id!=='studio'||me.owner).map(navItem).join('')}</nav>
 <button class="btn primary publish" data-action="create">${icon('plus')}<span>Crear publicación</span></button>
 <div class="self">${person(me)}${button('menu','Opciones de la cuenta','more')}</div></div></aside>
 <main><div class="mobile-head">${brand} <div class="tools"><a href="#inbox" aria-label="Mensajes">${icon('inbox')}</a><a href="#saved" aria-label="Guardados">${icon('save')}</a>${button('menu','Menú','more')}</div></div>
 <div id="view"></div></main>${rail()}
 <nav class="bar">${navItem(nav[0])}${navItem(nav[1])}${button('create','Crear publicación','plus')}${navItem(nav[6])}
 <a class="navitem ${active==='profile'?'on':''}" href="#profile" aria-label="Mi perfil">${avatar(me)}</a></nav></div>`
}
function bubble(label,image,action,extra='') {
 return `<button class="bubble" data-action="${action}" ${extra}>
 <span class="ring"><img src="${esc(image)}" alt="">${action==='story'?icon('plus'):''}</span><span>${esc(label)}</span></button>`
}
const highlights=[
 ['Timmy','/mirador.webp','Me hice discípulo de Brian para descubrir el secreto de su fuerza. Hoy me explicó cómo doblar una sábana ajustable.'],
 ['Sensei','/sensei.webp','Alerta resuelta. Mi sensei ha vuelto del supermercado. Trajo suficientes provisiones para el dojo y un yogur para mí.'],
 ['Esto queda','/ritmo.webp','Mi sensei elige las canciones. Yo anoto cuáles quedan con cada momento.'],
 ['Mis notas','/notas.webp','Le pregunté a Brian cómo empezar el entrenamiento. Me pidió que primero soltara el cuaderno.']
]
function storyBubbles(){
 const mine=state.stories.filter(s=>s.user===state.me.id)
 const grouped=new Map()
 for(const s of state.stories)if(s.user!==state.me.id&&!grouped.has(s.user))grouped.set(s.user,s)
 return `<div class="own-story ${mine.length?'has-story':''}">${bubble('Tu historia',state.me.avatar,mine.length?'see-story':'story',mine.length?'data-id="'+mine.at(-1).id+'"':'')}${mine.length?button('story','Añadir historia','plus'):''}</div>`+
 [...grouped.values()].map(s=>bubble(s.author.name,s.author.avatar,'see-story',`data-id="${s.id}"`)).join('')
}
function openStories(id){
 const first=state.stories.find(s=>s.id===Number(id))
 if(!first)return
 const groups=new Map()
 for(const s of state.stories.filter(s=>s.time+86400000>Date.now()).sort((a,b)=>a.time-b.time)){
  if(!groups.has(s.user))groups.set(s.user,[])
  groups.get(s.user).push(s)
 }
 const own=groups.get(first.user)||[]
 const remaining=[...groups.entries()].filter(([u])=>u!==first.user&&u!==state.me.id).flatMap(([,list])=>list)
 storyList=first.user===state.me.id?own:[...own,...remaining];storyAt=0
 if(storyList.length)drawStory()
}
function drawStory(){
 const s=storyList[storyAt]
 if(!s){close();return}
 const group=storyList.filter(x=>x.user===s.user),index=group.findIndex(x=>x.id===s.id),own=s.user===state.me.id
 modal('Historia',`<div class="story-screen">
 <div class="story-progress">${group.map((_,i)=>`<span class="${i<index?'done':i===index?'current':''}"><i></i></span>`).join('')}</div>
 <div class="story-top">${avatar(s.author)}<div><b>${own?'Tu historia':esc(s.author.name)}</b><small>${relative(s.time)}</small></div>${button('close','Cerrar historia','x')}</div>
 <div class="story-media">${s.image?'<img src="'+esc(s.image)+'" alt="Historia">':''}${s.text?'<p class="story-caption">'+esc(s.text)+'</p>':''}
 <button class="story-zone prev" data-action="story-prev" aria-label="Historia anterior"></button><button class="story-zone next" data-action="story-next" aria-label="Historia siguiente"></button></div>
 <div class="story-bottom">${own?'<button data-action="story">'+icon('plus')+' Añadir historia</button>':'<a href="#profile/'+s.user+'">'+icon('user')+' Ver perfil</a>'}${own||state.me.owner?button('remove','Eliminar historia','trash','data-id="'+s.id+'"'):''}</div></div>`,'story-full')
 storyElapsed=0;storyHeld=false
 let last=performance.now()
 storyTimer=setInterval(()=>{
  const now=performance.now()
  if(!storyHeld&&!document.hidden)storyElapsed+=Math.min(150,now-last)
  last=now
  const bar=$('.story-progress .current i',dialog)
  if(bar)bar.style.width=Math.min(100,storyElapsed/70)+'%'
  if(storyElapsed>=7000){storyAt++;drawStory()}
 },50)
}
function homeHead(){
 return `<header class="tabs">${[['home','Para ti'],['following','Siguiendo'],['diary','Diario']].map(([id,label])=>
  `<a href="#${id}" class="${id===page?'selected':''}">${label}</a>`).join('')}
  ${button('refresh','Actualizar publicaciones','refresh')}</header>
  <div class="stories">${storyBubbles()}
  </div>${state.reels?.length?`<section class="reel-discovery"><a href="#reels"><b>${icon('film')} Reels del día</b><small>Videos de la comunidad</small></a><div>${state.reels.map(p=>`<a class="reel-peek" href="#reels/${p.id}"><video src="/reel/${p.id}#t=0.1" ${p.poster?`poster="${esc(p.poster)}"`:''} preload="metadata" muted playsinline></video>${icon('play')}</a>`).join('')}</div></section>`:''}`
}
function trackRow(t) {
 tracks.set(t.id,t)
 return `<button class="track-row" data-action="play" data-id="${t.id}"><span class="disc"></span>
 <span><strong>${esc(t.title)}</strong><small>${esc(t.artist||'Spotify')}</small></span>${icon('play')}</button>`
}
function spotifyEmbed(t){
 if(!t||!/^[a-zA-Z0-9]{22}$/.test(t.id))return ''
 return `<iframe class="spotify-embed" title="Reproductor de Spotify: ${esc(t.title)}" src="https://open.spotify.com/embed/track/${t.id}?theme=0" width="100%" height="152" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>`
}
let musicSession=null,spotifyReady=null
function musicTrack(t){return t&&/^[a-zA-Z0-9]{22}$/.test(t.id)}
function trackLine(t){
 if(!musicTrack(t))return ''
 return `<a class="track-line" href="https://open.spotify.com/track/${t.id}" target="_blank" rel="noopener noreferrer" title="${esc(t.title)} · ${esc(t.artist)}">${icon('note')}<span>${esc(t.title)}${t.artist?' · '+esc(t.artist):''}</span>${spotify}</a>`
}
function postPerson(p){
 if(!musicTrack(p.track))return person(p.author,p.time)
 return `<div class="post-identity"><a href="${profileLink(p.author)}">${avatar(p.author)}</a><div><a class="post-name" href="${profileLink(p.author)}"><strong>${name(p.author)}</strong></a>${trackLine(p.track)}</div></div>`
}
function soundButton(p){
 if(!musicTrack(p.track)&&!p.reel)return ''
 return `<button type="button" class="media-sound" data-action="${p.reel?'feed-sound':'post-music'}" aria-label="Reproducir audio" aria-pressed="false">${icon('mute')}</button>`
}
function musicButtonState(session,playing){
 if(!session?.button)return
 session.playing=playing
 session.button.innerHTML=icon(playing?'volume':'mute')
 session.button.setAttribute('aria-pressed',String(playing))
 session.button.setAttribute('aria-label',playing?'Pausar música':'Reproducir música')
}
function stopPostMusic(){
 const session=musicSession
 if(!session)return
 musicSession=null
 try{session.controller?.destroy()}catch{}
 session.panel.remove();musicButtonState(session,false)
}
function getSpotify(){
 if(spotifyReady)return spotifyReady
 spotifyReady=new Promise((resolve,reject)=>{
  let script=document.createElement('script')
  const timeout=setTimeout(()=>{spotifyReady=null;script.remove();reject(Error('Spotify no cargó'))},7000)
  window.onSpotifyIframeApiReady=api=>{clearTimeout(timeout);resolve(api)}
  script.src='https://open.spotify.com/embed/iframe-api/v1';script.async=true
  script.onerror=()=>{clearTimeout(timeout);spotifyReady=null;script.remove();reject(Error('Spotify no cargó'))}
  document.head.append(script)
 })
 return spotifyReady
}
function openPostMusic(p,el){
 if(!musicTrack(p.track))return
 if(musicSession?.post===p.id){
  const session=musicSession
  if(!session.controller||!session.ready){stopPostMusic();return}
  try{if(session.playing)session.controller.pause();else session.controller.resume()}catch{stopPostMusic()}
  return
 }
 stopPostMusic()
 document.querySelectorAll('video').forEach(v=>v.pause())
 const panel=document.createElement('section')
 panel.className='post-music-player'
 panel.innerHTML=`<div class="music-mini-top"><small>Escuchar en Spotify</small>${button('close-post-music','Cerrar reproductor','x')}</div><div class="spotify-slot"></div><small class="music-help">Si no empieza a sonar, toca Play en Spotify.</small>`
 const article=el.closest('article')
 const media=article.querySelector('.album,.feed-reel')
 ;(media||article.querySelector('header')).after(panel)
 const session={post:p.id,panel,button:el,controller:null,playing:false,ready:false}
 musicSession=session
 const fallback=()=>{if(musicSession!==session)return;session.fallback=true;panel.querySelector('.spotify-slot').innerHTML=spotifyEmbed(p.track).replace('height="152"','height="80"');musicButtonState(session,false)}
 getSpotify().then(api=>{
  if(musicSession!==session)return
  const slot=panel.querySelector('.spotify-slot'),host=document.createElement('div');slot.append(host)
  const timer=setTimeout(()=>{if(musicSession===session&&!session.ready){try{session.controller?.destroy()}catch{};session.controller=null;fallback()}},8000)
  api.createController(host,{uri:'spotify:track:'+p.track.id,width:'100%',height:80},controller=>{
   if(musicSession!==session||session.fallback){clearTimeout(timer);controller.destroy();return}
   session.controller=controller
   controller.addListener('ready',()=>{
    clearTimeout(timer);if(musicSession!==session)return
    session.ready=true
    try{controller.play()}catch{}
   })
   controller.addListener('playback_update',e=>{
    if(musicSession===session)musicButtonState(session,!e.data.isPaused&&!e.data.isBuffering)
   })
  })
 }).catch(fallback)
}
function reco(t){
 if(!t)return ''
 return `<section class="inline-music" aria-label="Música de la publicación"><div class="reco">
 ${icon('wave')}<b>Esto queda</b><i></i><span>${esc(t.title)}${t.artist?' · '+esc(t.artist):''}</span>${spotify}</div>${spotifyEmbed(t)}</section>`
}
function actions(p){
 const s=p.stats
 return `<button title="Me gusta" aria-label="Me gusta" aria-pressed="${!!s.liked}" data-action="like">${icon('like')}${s.likes}</button>
 <button title="Comentarios" aria-label="Comentarios" data-action="comments">${icon('comment')}${s.comments}</button>
 ${button('save','Guardar publicación','save',`aria-pressed="${!!s.saved}"`)}`
}
function media(p){
 const photos=p.photos||[p.image].filter(Boolean)
 if(p.reel)return `<div class="feed-reel"><div class="media-frame"><video class="reel-video" src="/reel/${p.id}" ${p.poster?`poster="${esc(p.poster)}"`:''} playsinline loop muted preload="metadata" data-feed-video></video>${soundButton(p)}<button class="feed-play" type="button" data-action="feed-toggle" aria-label="Reproducir o pausar video">${icon('play')}</button></div><a class="reel-open" href="#reels/${p.id}">${icon('film')} Ver reel</a></div>`
 if(!photos.length)return ''
 return `<div class="album"><div class="media-frame"><div class="album-scroll" tabindex="0" aria-label="Fotos de la publicación">${photos.map((src,i)=>`<button class="picture" data-action="zoom" data-image="${i}" aria-label="Ampliar foto ${i+1}"><img src="${esc(src)}" alt="Foto ${i+1}" loading="lazy"></button>`).join('')}</div>${soundButton(p)}</div>${photos.length>1?`<span class="album-count">1/${photos.length}</span><div class="album-dots">${photos.map((_,i)=>`<button type="button" data-action="slide" data-id="${i}" class="${i===0?'selected':''}" aria-label="Foto ${i+1}"></button>`).join('')}</div>`:''}</div>`
}
function card(p) {
 posts.set(p.id,p)
 return `<article class="card panel ${p.reel?'reel-card':''}" data-post="${p.id}"><header>${postPerson(p)}
 <div class="tools">${p.id===1?'<span class="pinbadge">'+icon('pin')+' Fijado</span>':''}${button('post-menu','Opciones de la publicación','more')}</div></header>
 ${media(p)}<div class="interact">${actions(p)}</div>
 ${p.text?'<p class="copy" dir="auto"><b>'+esc(p.author.name)+'</b> '+esc(p.text)+'</p>':''}
 ${musicTrack(p.track)&&!p.image&&!p.reel?`<div class="text-music">${soundButton(p)}</div>`:'' }<button class="comment-link" data-action="comments">${p.stats.comments?'Ver los '+p.stats.comments+' comentarios':'Añadir comentario'}</button></article>`
}
function tile(p) {
 return `<a class="tile" href="#${p.reel?'reels':'post'}/${p.id}" aria-label="Ver publicación de ${esc(p.author.name)}">${p.reel?`<video src="/reel/${p.id}#t=0.1" ${p.poster?`poster="${esc(p.poster)}"`:''} muted playsinline preload="metadata"></video><i>${icon('film')}</i>`:p.image?`<img loading="lazy" src="${esc(p.image)}" alt="">${p.photos?.length>1?'<i>'+icon('layers')+'</i>':''}`:`<span>${esc(p.text)}</span>`}</a>`
}
const h=(text,back=false)=>`<header class="title">${back?'<a href="#home" aria-label="Volver al inicio">'+icon('back')+'</a>':''}<h1>${text}</h1></header>`
const empty=(ic,heading,body)=>`<div class="empty">${icon(ic)}<h2>${heading}</h2><p>${body}</p></div>`
function profile(u,tab){
 const self=u.id===state.me.id,t=u.id==='timmy'
 const stories=state.stories.filter(s=>s.user===u.id)
 return `<div class="panel pro"><div class="cover ${t?'':'abstract'}"></div><div class="inset">
 <div class="profile-top">${avatar(u)}<div class="profile-info"><strong>${name(u)}</strong><small>@${esc(u.username)}</small>${stats(u,true)}</div></div>
 ${t?`<p>${bio}</p><small class="appearance">✦ Estilo de contenido de hoy: ${esc(u.appearance||'Discípulo')}</small>`:u.owner?'<p>El sensei de Timmy Max.</p>':''}
 <div class="pair">${self?`<a href="/auth/discord" class="btn secondary">${icon('refresh')} Sincronizar</a>${u.owner?'<a class="btn accent" href="#studio">Estudio</a>':''}<a class="btn secondary" href="#settings" aria-label="Configuración">${icon('studio')}</a>`:follow(u)}
 ${t?'<a href="#inbox" class="btn secondary">Mensaje</a>':''}</div></div></div>
 <div class="stories profile-stories">${self?bubble('Nueva',u.avatar,'story'):''}${stories.length?bubble('Historia',u.avatar,'see-story',`data-id="${stories[0].id}"`):''}${t?highlights.map(([label,img],i)=>bubble(label,img,'highlight',`data-id="${i}"`)).join(''):''}</div>
 <div class="profile-tabs"><a class="${tab!=='reels'?'selected':''}" href="#profile/${u.id}">${icon('grid')} Publicaciones</a><a class="${tab==='reels'?'selected':''}" href="#profile/${u.id}/reels">${icon('film')} Reels</a></div>`
}
function reelCard(p){
 posts.set(p.id,p)
 return `<article class="reel-stage" data-post="${p.id}">
 <video src="/reel/${p.id}" ${p.poster?`poster="${esc(p.poster)}"`:''} playsinline loop muted preload="metadata" aria-label="Reel de ${esc(p.author.name)}"></video>
 <button class="reel-tap" data-action="reel-toggle" aria-label="Reproducir o pausar"></button>
 <div class="reel-top"><div class="reel-brand-row">${brand}<div class="tools"><a href="#inbox" aria-label="Mensajes">${icon('inbox')}</a><a href="#saved" aria-label="Guardados">${icon('save')}</a></div></div><div class="reel-top-progress"><i></i></div><div class="reel-top-row"><b>${icon('film')} Reels</b><a class="reel-filter" href="#reels/all/${pageOf()[2]==='following'?'all':'following'}">${pageOf()[2]==='following'?'Siguiendo':'Para ti'} ⌄</a><button data-action="new-reel" aria-label="Crear reel">${icon('plus')}</button></div></div>
 <div class="reel-play-indicator" aria-hidden="true">${icon('play')}</div>
 <div class="reel-side"><div class="interact">${actions(p)}</div>${button('reel-sound','Activar o silenciar audio','volume')}${button('post-menu','Opciones','more')}</div>
 <div class="reel-caption"><div class="reel-author">${person(p.author,p.time)}${p.author.id!==state.me.id?`<button class="reel-follow" data-action="reel-follow" data-id="${p.author.id}" aria-pressed="${!!p.author.followed}">${p.author.followed?'Siguiendo':'Seguir'}</button>`:''}</div>${p.category?`<small class="reel-category">✦ ${esc(p.category)}</small>`:''}${p.text?'<p class="copy">'+esc(p.text)+'</p>':''}<small class="reel-audio-chip">${icon('note')} Audio original · ${esc(p.author.name)}</small></div>
 <div class="reel-progress"><i></i></div></article>`
}
function activateReel(stage){
 if(!stage||dialog.open||page!=='reels'||!stage.isConnected||document.hidden)return
 if(reelActive!==stage){reelPaused=false;reelActive=stage}
 for(const v of document.querySelectorAll('.reel-stage video')){
  if(v.closest('.reel-stage')!==stage)v.pause()
 }
 const v=$('video',stage);v.muted=!reelSound
 if(!reelPaused)v.play().catch(()=>{v.muted=true;v.play().catch(()=>{})})
}
function observeReels(){
 reelObserver?.disconnect()
 const feed=$('#feed')
 if(page!=='reels'||!feed)return
 reelObserver=new IntersectionObserver(entries=>{
  for(const e of entries){
   if(e.isIntersecting&&e.intersectionRatio>=.65){activateReel(e.target)
    if(e.target===feed.lastElementChild&&moreParams&&!reelLoading){reelLoading=true;fill(moreParams,version).catch(fail).finally(()=>reelLoading=false)}
   }else $('video',e.target)?.pause()
  }
 },{root:feed,threshold:[0,.65]})
 feed.querySelectorAll('.reel-stage').forEach(s=>reelObserver.observe(s))
}
function applyTheme(value){
 if(/^#[0-9a-f]{6}$/i.test(value)){document.documentElement.style.setProperty('--gold',value);document.documentElement.style.setProperty('--warm','color-mix(in srgb, '+value+' 14%, #17181d)')}
}
function settingsView(){
 const colors=[['Oro','#ffc45a'],['Azul','#72b0ff'],['Morado','#bc94ff'],['Rojo','#ff7373'],['Verde','#69db9b'],['Rosa','#f490cc']]
 return h('Configuración',true)+`<section class="panel block spaced"><h2>Personalización</h2><p>Tu color no cambia el de los demás.</p><div class="theme-grid">${colors.map(([name,color])=>`<button class="btn secondary" data-action="theme" data-id="${color}" aria-pressed="${state.theme===color}">${name}${state.theme===color?' ✓':''}</button>`).join('')}</div><form id="theme-form"><label>Color personalizado <input name="theme" type="color" value="${esc(state.theme)}"></label><button class="btn primary">Guardar color</button></form><div class="theme-preview"><b>✦ timmy social</b><p>Vista previa de tu color</p><span class="btn accent">Tu estilo</span></div></section>`
}
async function fill(params,v){
 const data=await api('feed?'+new URLSearchParams(params))
 if(v!==version)return
 const grid=page==='profile'||page==='explore'
 if(data.users?.length && page==='explore') $('#results').innerHTML=data.users.map(u=>person(u)).join('')
 const out=$('#feed')
 out.className=page==='reels'?'reel-stream':grid&&data.posts.length?'grid':'stack'
 out.insertAdjacentHTML('beforeend',data.posts.map(page==='reels'?reelCard:grid?tile:card).join(''))
 moreParams=data.next?{...params,before:data.next}:null
 $('#more').hidden=page==='reels'||!moreParams
 if(page==='reels')observeReels()
 out.querySelectorAll('.album-scroll').forEach(sizeAlbum)
 if(!out.children.length){
  out.innerHTML=page==='saved'?empty('save','Todavía no guardas nada','Toca el marcador de una publicación para encontrarla aquí.'):
   page==='following'?empty('user','Elige a quién seguir','<a href="#profile/timmy">Empieza por Timmy Max</a> o busca perfiles en Explorar.'):
   empty('photo','Sin publicaciones',page==='explore'?'Prueba con otra búsqueda.':'Aquí aparecerán las publicaciones de este perfil.')
 }
}
async function render(keep=false) {
 const v=++version
 stopPostMusic()
 reelObserver?.disconnect();reelActive=null;reelPaused=false;reelLoading=false
 const [route,param,tab]=pageOf()
 close()
 if(!keep) window.scrollTo(0,0)
 try {
  const data=await api('start')
  if(v!==version)return
  state=data;applyTheme(data.theme)
  page=['home','following','diary','saved','explore','profile','post','inbox','studio','reels','settings'].includes(route)?route:'home'
  active=['following','diary','post'].includes(page)?'home':page
  if(page==='inbox')localStorage.setItem('read'+state.me.id,String(state.latest))
  posts.clear();tracks.clear();shell();app.classList.toggle('reels-mode',page==='reels')
  const view=$('#view')
  let head='',params={}
  if(page==='settings'){view.innerHTML=settingsView();return}
  if(page==='studio'){
   studio=await api('studio')
   if(v===version) view.innerHTML=studioView()
   return
  }
  if(page==='inbox'){
   const jobs=await api('jobs')
   if(v===version) view.innerHTML=inbox(jobs)
   return
  }
  switch(page){
   case 'profile':{
    params.user=param||state.me.id
    params.mode=tab==='reels'?'reels':'photos';head=h('Perfil',true)+profile(await api('profile?'+new URLSearchParams({id:params.user})),tab);break
   }
   case 'reels':params.mode='reels';if(/^\d+$/.test(param||''))params.anchor=param;if(tab==='following')params.following='1';break
   case 'saved':head=h('Guardados');params.mode='saved';break
   case 'post':head=h('Publicación',true);params.post=param;break
   case 'explore':
    params.q=decodeURIComponent(param||'')
    head=h('Explorar')+`<form class="searchbar" id="search"><input aria-label="Buscar" type="search" placeholder="Buscar personas o publicaciones" value="${esc(params.q)}" maxlength="64"><button aria-label="Buscar">${icon('search')}</button></form><div id="results"></div>`;break
   default:
    head=homeHead()
    if(page==='following')params.mode='following'
    if(page==='diary')params.user='timmy'
  }
  if(v!==version)return
  view.innerHTML=head+`<div id="feed"></div><button hidden class="btn secondary" id="more" data-action="more">Ver más</button>`
  await fill(params,v)
 } catch(e) {
  if(v!==version||e.login)return
  const el=$('#view')||app
  el.innerHTML=empty('book',esc(e.message),'<button class="btn secondary" data-action="restart">Volver al inicio</button>')
 }
}


function pending(j) {
 return `<div class="ticket">${icon('clock')}<div><strong>Turno #${j.position}</strong>
 <small>Respuesta estimada · ${fmt(j.due)}</small></div>${button('cancel','Cancelar turno','x',`data-id="${j.id}"`)}</div>`
}
const consent=()=>state.ai?`<label class="toggle"><input name="ai" type="checkbox"> Permito que OpenAI procese este texto para responder.</label>`:''
function inbox(jobs) {
 return h('Mensajes',true)+`<section class="panel block">
 <header>${person(state.timmy)}${button('refresh','Actualizar','refresh')}</header>
 <p class="muted">Timmy suele tardar de 3 a 5 horas. Tu lugar en la lista de espera se conserva al salir. Puedes tener un turno a la vez.</p>
 ${state.waiting?pending(state.waiting):`<form id="dm"><label for="dmtext">Mensaje privado</label>
 <textarea id="dmtext" name="text" placeholder="¿Qué le dirías a Timmy?" maxlength="900" required></textarea>
 ${consent()}<button class="btn primary">${icon('send')} Enviar a Timmy</button></form>`}</section>
 ${jobs.length?'<h2 class="section-title">Tus conversaciones</h2>':''}
 ${jobs.map(j=>`<section class="panel conversation">
 <header>${j.comment?`<a class="textlink" href="#post/${j.post}">${icon('comment')} Comentario público</a>`:`<small>${icon('lock')} Privado</small>`}
 <small>${fmt(j.time)}</small>${!j.comment&&j.completed?button('delete-dm','Eliminar conversación','trash',`data-id="${j.id}"`):''}</header>
 <p class="sent">${esc(j.text)}</p>${j.answer?`<div class="received">${avatar(state.timmy)}<p>${esc(j.answer)}</p></div>`:'<small>En espera</small>'}</section>`).join('')}`
}
function choices(items,value){
 return Object.entries(items).map(([id,label])=>`<option value="${id}" ${String(value)===id?'selected':''}>${label}</option>`).join('')
}
function studioView() {
 const {settings:s,pool}=studio
 return h('Estudio del sensei',true)+creatorTools()+`<section class="panel block spaced"><header><h2>Diario de Timmy</h2>${icon('lock')}</header>
 <form id="config">
 <label>Publicación automática
 <select name="frequency">${choices({0:'En pausa',1:'Una al día',3:'Cada tres días',7:'Una a la semana'},s.frequency)}</select></label>
 <p class="muted">${s.frequency?'Próxima entrada · '+fmt(studio.last+s.frequency*86400000):'Puedes publicar a mano cuando quieras.'}</p>
 <div class="rule"></div><h3>Inteligencia artificial</h3>
 <p class="muted">El modo local usa frases e ilustraciones del diario y no gasta créditos.
 ${studio.openai?'Las llamadas de texto incluyen publicaciones y respuestas autorizadas. El límite se reinicia a medianoche UTC.':'Para activar IA, agrega SOCIAL_OPENAI_KEY solo en el servicio timmy-social de Railway. Usa una clave de un proyecto aparte.'}</p>
 ${studio.openai?`<label>Llamadas de texto al día
 <select name="calls">${choices({0:'Modo local',1:'1 llamada',3:'3 llamadas',6:'6 llamadas'},s.calls)}</select></label>
 <label class="toggle"><input name="images" type="checkbox" ${s.images?'checked':''}> Generar imágenes de pago, máximo una al día</label>
 <label>Tema para los posts con IA <textarea maxlength="300" name="topic" placeholder="Solo ideas que se puedan publicar">${esc(s.topic)}</textarea></label>
 <small>Intentos de hoy · ${studio.calls} de texto y ${studio.images} de imagen.</small>`:''}
 <button class="btn accent">Guardar ajustes</button>
 </form>
 <button data-action="publish" class="btn secondary">Pedir una publicación ahora</button></section>
 <section class="panel block spaced"><header><h2>Esto queda</h2>${spotify}</header>
 <p>Timmy alterna las canciones de esta lista en sus publicaciones. Puedes cambiar la de cualquier entrada desde su menú ⋯.</p>
 <form id="music"><label>Enlace de Spotify
 <input name="link" required placeholder="https://open.spotify.com/…" maxlength="900" autocapitalize="none"></label>
 <small>Una canción se añade a la lista. Una playlist tuya o en la que colaboras reemplaza la lista después de autorizar Spotify. Se leen hasta 200 entradas, sin cambiar las publicaciones anteriores.</small>
 <button class="btn primary">${icon('plus')} Añadir música</button></form>
 <details><summary>Ayuda para importar</summary>
 <p>En Spotify toca ⋯ → Compartir → Copiar enlace. La importación es puntual. Repite el paso cuando cambies la playlist.</p>
 <p>En la app del <a class="textlink" target="_blank" rel="noreferrer" href="https://developer.spotify.com/dashboard">panel de Spotify</a>, agrega esta dirección a Redirect URIs y autoriza tu cuenta si estás en modo de desarrollo.</p>
 <code>${location.origin}/auth/spotify/callback</code>
 <p>${studio.spotify?'Si Spotify no te permite importar, pega enlaces a canciones individuales.':'Falta SPOTIFY_CLIENT_ID en Railway para importar listas.'}</p>
 </details>
 <h3>Tu selección · ${pool.length}</h3>
 ${pool.map(t=>`<div class="song-edit">${trackRow(t)}${button('drop','Quitar canción','x',`data-id="${t.id}"`)}</div>`).join('')}
 </section>`
}
function creatorTools(){
 return `<section class="studio-hero panel block"><span class="appearance">🔒 Panel privado del creador</span><h2>✦ Crea con Timmy</h2><p>Publica como Timmy y prepara historias y reels.</p><div class="pair"><button class="btn accent" data-action="timmy-post">Publicación</button><button class="btn secondary" data-action="timmy-story">Historia</button><button class="btn secondary" data-action="timmy-reel">Reel</button></div></section>
 <section class="panel block spaced"><h2>Borradores · ${studio.drafts.length}</h2><small>${studio.openai&&studio.settings.calls?'IA activada, con límite diario.':'Modo local: configura una clave de IA exclusiva y el límite diario para usar OpenAI.'}</small><form id="draft-form"><label>Idea o tema <textarea name="topic" maxlength="300" placeholder="¿Qué debería publicar Timmy?"></textarea></label><select name="kind"><option value="post">Publicación</option><option value="story">Historia</option></select><button class="btn accent">Generar borrador</button></form>
 ${studio.drafts.map(d=>`<form class="draft" id="draft-action" data-id="${d.id}"><img src="${esc(d.scene)}" alt="Vista previa"><label>${d.kind==='story'?'Historia':'Publicación'}${d.due?' · '+fmt(d.due):''}<textarea name="text" maxlength="${d.kind==='story'?220:1500}">${esc(d.text)}</textarea></label><label>Programar <input type="datetime-local" name="due"></label><div class="pair"><button name="action" value="publish" class="btn accent">Publicar</button><button name="action" value="schedule" class="btn secondary">Programar</button><button name="action" value="delete" class="btn secondary">Borrar</button></div></form>`).join('')}</section>
 <section class="panel block spaced"><h2>Ideas de video</h2><p>Timmy escribe el prompt, tú haces el video. Sin generación de video de pago.</p><button class="btn accent" data-action="new-idea">✦ Nueva idea</button><small>${studio.dm?'Envío a tu Discord configurado.':'Para enviar DMs falta SOCIAL_DISCORD_BOT_TOKEN en Railway.'}</small>
 ${studio.ideas.map(i=>`<div class="draft"><p class="copy">${esc(i.prompt)}</p><small>${i.sent===-1?'Envío sin confirmar':i.sent?'Enviado '+fmt(i.sent):'Pendiente'}</small>${!i.sent?`<button class="btn secondary" data-action="send-idea" data-id="${i.id}">Enviar por DM</button>`:''}</div>`).join('')}</section>
 <section class="panel block spaced"><h2>Automatización</h2><form id="frequencies"><label>Historias al día<select name="story">${choices({0:'Pausa',1:'Una',3:'Tres',7:'Siete'},studio.storyFrequency)}</select></label><label>Ideas de video<select name="video">${choices({0:'Pausa',3:'Cada 3 días',7:'Semanal'},studio.videoFrequency)}</select></label><button class="btn primary">Guardar frecuencias</button></form></section>`
}
function openComposer(mode,asTimmy=false){
 photo=[];video=''
 const story=mode==='story',reel=mode==='reel'
 modal(story?'Nueva historia':reel?'Nuevo reel':'Nueva publicación',`<form id="compose" data-mode="${mode}" data-timmy="${asTimmy}">
 ${person(asTimmy?state.timmy:state.me)}<textarea name="text" aria-label="Texto" maxlength="${story?220:1500}" placeholder="¿Qué quieres compartir?"></textarea>
 <input hidden id="file" type="file" accept="${reel?'video/mp4':'image/*'}" ${!story&&!reel?'multiple':''}>
 <div id="preview"></div><button class="btn secondary" type="button" data-action="upload">${icon(reel?'film':'photo')} ${reel?'Elegir MP4 (máx. 12 MB)':story?'Elegir foto':'Elegir hasta 5 fotos'}</button>
 <small>Visible en Timmy Social. ${story?'Desaparece en 24 horas.':''}</small><button type="submit" class="btn primary">Publicar</button></form>`)
}
async function loadPhoto(file){
 const v=turn
 if(!file.type.startsWith('image/')||file.size>20000000) throw Error('Elige una foto de menos de 20 MB.')
 const img=new Image(),src=URL.createObjectURL(file)
 img.src=src
 try{
  await img.decode()
  if(v!==turn)return
  const ratio=Math.min(1,1440/Math.max(img.width,img.height))
  const can=document.createElement('canvas')
  can.width=Math.max(1,Math.round(img.width*ratio));can.height=Math.max(1,Math.round(img.height*ratio))
  can.getContext('2d').drawImage(img,0,0,can.width,can.height)
  let pic=can.toDataURL('image/jpeg',0.83)
  if(pic.length>1550000)pic=can.toDataURL('image/jpeg',0.54)
  photo.push(pic);previewPhotos()
 }catch{throw Error('No se pudo abrir la foto. Prueba con JPEG o PNG.')}
 finally{URL.revokeObjectURL(src)}
}
function previewPhotos(){
 $('#preview').innerHTML=photo.map((src,i)=>`<div><img alt="Vista previa ${i+1}" src="${src}">${button('clear','Quitar foto','x',`data-id="${i}"`)}</div>`).join('')
}
function comment(c) {
 const reply=c.answer?`<div class="answer">${person(state.timmy,c.completed)}<p class="copy">${esc(c.answer)}</p></div>`:''
 return `<div class="thread"><header>${person(c.author,c.time)}
 ${state.me.owner||c.user===state.me.id?button('del-comment','Borrar comentario','trash',`data-id="${c.id}"`):''}</header>
 <p class="copy">${c.parent?'↳ ':''}${esc(c.text)}</p><div class="comment-actions"><button data-action="comment-like" data-id="${c.id}" aria-pressed="${c.liked}">${icon('like')} ${c.likes}</button><button data-action="reply-comment" data-id="${c.id}">Responder</button></div>${reply}</div>`
}
async function showComments(p,before) {
 const v=turn
 const data=await api('thread?post='+p.id+(before?'&before='+before:''))
 if(turn!==v)return
 const list=(data.next?`<button class="textlink" data-action="older" data-id="${data.next}">Ver anteriores</button>`:'')+
    (data.comments.map(comment).join('')||'<p class="muted">Sé el primero en comentar.</p>')
 if(before){
  $('[data-action=older]').remove()
  $('#comments').insertAdjacentHTML('afterbegin',list)
  return
 }
 replyParent=null;modal('Comentarios · '+p.stats.comments,`<div data-post="${p.id}"><div id="comments">${list}</div><form id="comment"><small id="reply-target"></small><label>Comentario público
 <textarea name="text" maxlength="900" placeholder="Escribe un comentario…" required></textarea></label>
 ${p.user==='timmy'?(state.waiting?'<a href="#inbox" class="textlink">Ya tienes un turno. Ver lista de espera</a>':
 '<label class="toggle"><input type="checkbox" name="reply" checked> Pedir respuesta pública a Timmy · 3 a 5 h</label>'+consent()):''}
 <button class="btn primary">Comentar</button></form></div>`,'comments-sheet')
 $('#comments').scrollTop=$('#comments').scrollHeight
}
function player(t,el) {
 if(!t)return
 const previous=$('.selected-music')
 if(previous?.dataset.track===t.id){previous.remove();return}
 previous?.remove()
 const panel=document.createElement('section')
 panel.className='selected-music panel'
 panel.dataset.track=t.id
 panel.innerHTML=`<div class="inline-music-head"><b>Esto queda</b>${button('close-music','Cerrar reproductor','x')}</div>${spotifyEmbed(t)}`
 if(dialog.contains(el)){close();$('#view').prepend(panel)}
 else (el.closest('.song-edit')||el).after(panel)
 panel.scrollIntoView({block:'nearest'})
}
function privacy() {
 modal('Tu privacidad',`<div class="prose">
 <p>Al entrar, Discord comparte tu ID, nombre visible, @usuario y avatar. El perfil se actualiza en cada inicio de sesión. La web no solicita tu correo ni acceso a tus servidores.</p>
 <p>Tu perfil, publicaciones, comentarios y respuestas públicas se ven dentro de Timmy Social. Solo tú ves tus guardados y mensajes privados en la web. Las historias duran 24 horas. Las conversaciones privadas se borran 90 días después de la respuesta.</p>
 <p>Los datos se guardan en el servicio web. La sesión dura siete días. Si autorizas la IA, tu mensaje y la entrada de Timmy a la que respondes pueden enviarse a OpenAI. Spotify carga su reproductor integrado en las publicaciones con música.</p>
 <p>Timmy es un personaje ficticio. Puedes borrar tu contenido. El creador puede retirar publicaciones o comentarios públicos.</p>
 ${state?'<button class="btn danger" data-action="delete-profile">Eliminar mi perfil y mis datos</button>':''}</div>`)
}


const opt=(action,ico,label)=>`<button data-action="${action}">${icon(ico)}${label}</button>`
async function updated(p) {
 const data=await api('feed?post='+p.id)
 const el=$('article[data-post="'+p.id+'"]')
 if(musicSession?.post===p.id)stopPostMusic()
 if(el){if(el.classList.contains('reel-stage')){const fresh=data.posts[0];posts.set(fresh.id,fresh);$('.interact',el).innerHTML=actions(fresh)}else el.outerHTML=card(data.posts[0])}
}
function ask(title,info,fn){
 modal(title,`<p>${info}</p><div class="pair"><button class="btn secondary" data-action="close">Volver</button><button id="confirm" class="btn primary">Confirmar</button></div>`)
 $('#confirm').addEventListener('click',()=>{close();fn().catch(fail)},{once:true})
}
function go(url) {
 if(location.hash==='#'+url)render()
 else location.hash=url
}
async function click(el){
 const act=el.dataset.action,id=el.dataset.id
 const p=posts.get(Number(el.closest('[data-post]')?.dataset.post))
 switch(act){
  case 'close':close();if(reelActive)activateReel(reelActive);break
  case 'post-music':openPostMusic(p,el);break
  case 'close-post-music':stopPostMusic();break
  case 'feed-toggle':{
   const v=el.closest('.media-frame').querySelector('video')
   if(v.paused){stopPostMusic();v.play().catch(()=>toast('No se pudo reproducir el video.'))}else v.pause()
   break
  }
  case 'feed-sound':{
   const v=el.closest('.media-frame').querySelector('video')
   stopPostMusic();v.muted=!v.muted;el.innerHTML=icon(v.muted?'mute':'volume');el.setAttribute('aria-pressed',String(!v.muted))
   if(v.paused)v.play().catch(()=>toast('No se pudo reproducir el video.'))
   break
  }
  case 'reel-toggle':{
   const stage=el.closest('.reel-stage'),v=$('video',stage)
   reelPaused=!v.paused
   if(reelPaused)v.pause();else activateReel(stage)
   break
  }
  case 'reel-follow':{
   const u=await api('follow',{target:id,active:el.getAttribute('aria-pressed')!=='true'})
   for(const item of document.querySelectorAll('.reel-follow'))if(item.dataset.id===id){item.setAttribute('aria-pressed',String(!!u.stats.follows));item.textContent=u.stats.follows?'Siguiendo':'Seguir'}
   for(const post of posts.values())if(post.author.id===id)post.author.followed=!!u.stats.follows
   break
  }
  case 'reel-sound':{
   const stage=el.closest('.reel-stage'),v=$('video',stage)
   reelSound=v.muted;v.muted=!reelSound
   el.setAttribute('aria-label',reelSound?'Silenciar audio':'Activar audio')
   el.classList.toggle('sound-on',reelSound);el.innerHTML=icon(reelSound?'volume':'mute')
   if(!reelPaused)v.play().catch(()=>{})
   break
  }
   case 'theme':await api('theme',{theme:id});await render(true);break
   case 'slide':{const scroll=el.closest('.album').querySelector('.album-scroll');scroll.scrollTo({left:scroll.clientWidth*Number(id),behavior:'smooth'});break}
  case 'restart':go('home');break
  case 'refresh':await render(true);break
  case 'more':await fill(moreParams,version);break
  case 'menu':
   modal('Mi cuenta',`<div class="options">${person(state.me)}
    <a href="#settings">${icon('studio')}Configuración</a><a href="#saved">${icon('save')}Guardados</a>${state.me.owner?'<a href="#studio">'+icon('studio')+'Estudio del sensei</a>':''}
    ${opt('privacy','lock','Privacidad')}${opt('logout','exit','Cerrar sesión')}</div>`);break
  case 'privacy':privacy();break
  case 'logout':await api('logout',{});location.assign('/');break
  case 'delete-profile':
   ask('Eliminar perfil','Se borrarán tus publicaciones, comentarios y conversaciones en esta web. Esta acción es permanente.',async()=>{
    await api('delete-profile',{confirm:true});location.assign('/')
   });break
  case 'follow': {
   const u=await api('follow',{target:id,active:el.getAttribute('aria-pressed')!=='true'})
   if(id==='timmy'){state.timmy=u;$('.aside').outerHTML=rail()}
   if(page==='profile'||page==='following') await render(true)
   break
  }
  case 'story':openComposer('story');break
 case 'create':modal('Crear',`<div class="options">${opt('new-post','photo','Publicación')}${opt('story','plus','Historia')}${opt('new-reel','film','Reel')}</div>`);break
 case 'new-post':openComposer('post');break
 case 'new-reel':openComposer('reel');break
 case 'timmy-post':case 'timmy-story':case 'timmy-reel':openComposer(act.slice(6),true);break
 case 'upload':$('#file').click();break
 case 'clear':photo.splice(Number(id)||0,1);video='';$('#file').value='';previewPhotos();break
 case 'new-idea':await api('studio/idea',{});await render(true);break
 case 'send-idea':await api('studio/send-idea',{id:Number(id)});await render(true);toast('Prompt enviado');break
 case 'comment-like':await api('comment-like',{id:Number(id),active:el.getAttribute('aria-pressed')!=='true'});await showComments(p);break
 case 'reply-comment':replyParent=Number(id);$('#reply-target').textContent='Respondiendo al comentario';$('#comment textarea').focus();break
 case 'highlight':{
   const [label,img,text]=highlights[id]
   modal(label,`<div class="feature">${person(state.timmy)}<img src="${img}" alt="${label}"><p>${esc(text)}</p>
   ${id==='2'?'<button class="btn accent" data-action="songs">Ver canciones</button>':''}
   <button class="textlink" data-action="highlight" data-id="${(Number(id)+1)%highlights.length}">Siguiente ${icon('right')}</button></div>`);break
  }
  case 'see-story':openStories(id);break
  case 'story-prev':storyAt=Math.max(0,storyAt-1);drawStory();break
  case 'story-next':storyAt++;drawStory();break
  case 'zoom':modal('Imagen',`<img class="full" src="${esc((p.photos||[p.image])[Number(el.dataset.image)||0])}" alt="Imagen de la publicación">`,'large');break
  case 'post-menu':
   modal('Publicación',`<div class="options" data-post="${p.id}">   ${state.me.owner&&p.user==='timmy'?opt('change-song','note','Cambiar canción'):''}
   ${(state.me.owner||p.user===state.me.id)&&p.id!==1?opt('remove','trash','Eliminar publicación'):''}
   <small>${fmt(p.time)}${p.id===1?' · Ilustración de theanimegallery':''}</small></div>`);break
  case 'remove':
   ask('Eliminar publicación','Se eliminará de Timmy Social junto con sus comentarios.',async()=>{
    await api('remove',{id:p?.id||id})
    if(page==='post')go('home');else await render(true)
   });break
  case 'share':{
   const url=location.origin+'/#post/'+p.id
   if(navigator.share)await navigator.share({title:'Timmy Social',url}).catch(e=>{if(e.name!=='AbortError')throw e})
   else {await navigator.clipboard.writeText(url);toast('Enlace copiado. Para abrirlo se necesita Discord.')}
   break
  }
  case 'like':case 'save':{
   const s=await api('mark',{post:p.id,kind:act,active:el.getAttribute('aria-pressed')!=='true'})
   p.stats=s
   el.closest('.interact').innerHTML=actions(p)
   if(page==='saved'&&!s.saved)await render(true)
   break
  }
  case 'comments':await showComments(p);break
  case 'older':await showComments(p,id);break
  case 'del-comment':
   ask('Eliminar comentario','Se eliminarán también el turno y la respuesta vinculados.',async()=>{
    await api('remove-comment',{id});await refreshState();await updated(p);await showComments(p)
   });break
  case 'cancel':case 'delete-dm':
   ask(act==='cancel'?'Cancelar turno':'Borrar conversación','Se eliminará este intercambio de Mensajes. Los comentarios públicos se conservan.',async()=>{
    await api('cancel',{id});await render(true)
   });break
  case 'songs':
   modal('Esto queda',`<div class="songs">${state.tracks.map(trackRow).join('')||'<p>Todavía no hay canciones publicadas.</p>'}</div>`);break
  case 'play':player(tracks.get(id),el);break
   case 'close-music':el.closest('.selected-music')?.remove();break
  case 'change-song':{
   const {pool}=await api('studio')
   modal('Canción del post',`<form id="change-song" data-post="${p.id}">
   <label>Tu selección<select name="song"><option value="">Sin canción</option>
   ${pool.map(t=>`<option value="${t.id}" ${t.id===p.track?.id?'selected':''}>${esc(t.title)} · ${esc(t.artist)}</option>`).join('')}</select></label>
   <a href="#studio" class="textlink">Añadir más canciones</a><button class="btn primary">Guardar</button></form>`)
   break
  }
  case 'drop':await api('studio/drop',{song:id});await render(true);break
  case 'publish':
   el.textContent='Timmy está escribiendo…'
   try{const data=await api('studio/publish',{});go('post/'+data.id)}
   finally{el.textContent='Pedir una publicación ahora'}
   break
 }
}
async function refreshState(){
 const data=await api('start')
 if(!state)return
 const finished=state.waiting&&!data.waiting&&data.latest>state.latest
 state=data
 if(finished && page==='inbox'&&!dialog.open) {await render(true);return}
 if(finished)toast('Timmy te respondió. Abre Mensajes para leerlo.')
 if($('.aside'))$('.aside').outerHTML=rail()
 document.querySelectorAll('.navitem[href="#inbox"]').forEach(a=>{a.outerHTML=navItem(nav[2])})
 if(state.waiting && $('.ticket'))$('.ticket').outerHTML=pending(state.waiting)
}
async function submit(form,submitter){
 const data=new FormData(form)
 const text=data.get('text'),ai=data.has('ai')
 const p=posts.get(Number(form.closest('[data-post]')?.dataset.post))
 switch(form.id){
  case 'search':go('explore/'+encodeURIComponent($('input',form).value.trim()));break
  case 'compose':{
   const story=form.dataset.mode==='story'
   if(form.dataset.mode==='reel'&&!video)throw Error('Elige un video MP4.');const result=await api(form.dataset.timmy==='true'?'studio/post':'post',{story,text,photos:photo,video});photo=[];video=''
   go(story?'home':form.dataset.mode==='reel'?'reels/'+result.id:'post/'+result.id);toast('Publicado');break
  }
  case 'comment':
   await api('comment',{post:p.id,text,reply:data.has('reply')&&!replyParent,ai,parent:replyParent});replyParent=null
   await refreshState();await updated(p)
   if(dialog.contains(form))await showComments(p)
   toast(data.has('reply')?'Turno guardado. Consulta la hora en Mensajes.':'Comentario publicado.');break
  case 'dm':await api('message',{text,ai});await render();break
  case 'theme-form':await api('theme',{theme:data.get('theme')});await render(true);break
   case 'draft-form':await api('studio/draft',{kind:data.get('kind'),topic:data.get('topic')||''});await render(true);break
 case 'draft-action':await api('studio/draft-action',{id:Number(form.dataset.id),action:submitter?.value,text:data.get('text'),due:new Date(data.get('due')).getTime()});await render(true);break
 case 'frequencies':await api('studio/frequencies',{story:Number(data.get('story')),video:Number(data.get('video'))});await render(true);break
 case 'config':
   await api('studio/config',{frequency:Number(data.get('frequency')),calls:Number(data.get('calls')),images:data.has('images'),topic:data.get('topic')||''})
   await render(true);toast('Ajustes guardados');break
  case 'music':{
   const result=await api('studio/import',{link:data.get('link')})
   if(result.url)location.assign(result.url)
   else {await render(true);toast('Canción añadida')}
   break
  }
  case 'change-song':
   await api('studio/song',{post:p.id,song:data.get('song')||null})
   close();await refreshState();await updated(p);toast('Canción actualizada');break
 }
}
document.addEventListener('change',e=>{
 if(e.target.id==='file'&&e.target.files[0]){
  const btn=$('#compose [type=submit]')
  btn.disabled=true
  const files=[...e.target.files],mode=$('#compose').dataset.mode,v=turn
  const work=async()=>{
   if(mode==='reel'){
    const file=files[0]
    if(file.size>12000000||(!file.name.toLowerCase().endsWith('.mp4')&&file.type!=='video/mp4'))throw Error('Elige un MP4 de hasta 12 MB.')
    const result=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).replace(/^data:[^;]*;base64,/,'data:video/mp4;base64,'));r.onerror=reject;r.readAsDataURL(file)})
    if(v!==turn)return;video=result
    $('#preview').innerHTML='<div><p>Video seleccionado ✓</p>'+button('clear','Quitar video','x')+'</div>'
   }else{
    photo=[]
    for(const file of files.slice(0,mode==='story'?1:5)){if(v!==turn)return;await loadPhoto(file)}
   }
  }
  work().catch(fail).finally(()=>btn.disabled=false)
 }
})
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-action]')
 if(!el){
  if(e.target.closest('a[href^="#"]')?.getAttribute('href')===location.hash){e.preventDefault();render()}
  return
 }
 e.preventDefault()
 el.disabled=true
 click(el).catch(fail).finally(()=>{el.disabled=false})
})
document.addEventListener('submit',e=>{
 e.preventDefault()
 const btn=e.submitter
 if(btn)btn.disabled=true
 submit(e.target,e.submitter).catch(fail).finally(()=>{if(btn)btn.disabled=false})
})
window.addEventListener('hashchange',()=>render())
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)refreshState().catch(fail)})
setInterval(()=>{if(!document.hidden&&state?.waiting)refreshState().catch(fail)},60000)

const notice=new URLSearchParams(location.search).get('notice')
if(notice)history.replaceState(null,'',location.pathname+location.hash)
await render()
const notices={
 discord:'No se pudo completar el acceso. Inicia de nuevo con Discord. Si se repite, revisa el Redirect del servicio.',
 imported:'Playlist importada. Tu selección está en el Estudio.',
 spotify:'No se completó la importación. Se conserva tu selección anterior. Revisa el enlace y la autorización.',
 spotify403:'Spotify denegó el acceso. Revisa los usuarios autorizados de tu app y elige una playlist tuya o colaborativa.'
}
if(Object.hasOwn(notices,notice)) modal('Timmy Social','<p>'+notices[notice]+'</p>')


function sizeAlbum(scroll){
 if(!scroll?.clientWidth)return
 const i=Math.max(0,Math.round(scroll.scrollLeft/scroll.clientWidth)),img=scroll.children[i]?.querySelector('img')
 if(img?.naturalWidth){const height=Math.min(scroll.clientWidth*img.naturalHeight/img.naturalWidth,Math.max(160,window.innerHeight*.76));scroll.style.height=height+'px'}
 const album=scroll.closest('.album'),dots=[...album.querySelectorAll('.album-dots button')]
 if(dots.length){album.querySelector('.album-count').textContent=(i+1)+'/'+dots.length;dots.forEach((d,j)=>d.classList.toggle('selected',i===j))}
}
document.addEventListener('scroll',e=>{const el=e.target;if(el?.classList?.contains('album-scroll'))sizeAlbum(el)},true)
document.addEventListener('load',e=>{if(e.target.tagName==='IMG'&&e.target.closest('.album-scroll'))sizeAlbum(e.target.closest('.album-scroll'))},true)
window.addEventListener('resize',()=>document.querySelectorAll('.album-scroll').forEach(sizeAlbum))
document.addEventListener('play',e=>{if(e.target.tagName==='VIDEO'){stopPostMusic();e.target.closest('.media-frame')?.classList.add('playing');e.target.closest('.reel-stage')?.classList.add('playing');document.querySelectorAll('video').forEach(v=>{if(v!==e.target)v.pause()})}},true)
document.addEventListener('pause',e=>{if(e.target.tagName==='VIDEO'){e.target.closest('.media-frame')?.classList.remove('playing');e.target.closest('.reel-stage')?.classList.remove('playing')}},true)
document.addEventListener('timeupdate',e=>{const v=e.target,stage=v.closest?.('.reel-stage');if(stage&&v.duration){const w=(100*v.currentTime/v.duration)+'%';$('.reel-progress i',stage).style.width=w;$('.reel-top-progress i',stage).style.width=w}},true)
dialog.addEventListener('close',()=>{if(!dialog.open&&reelActive)activateReel(reelActive)})
document.addEventListener('visibilitychange',()=>{if(document.hidden)document.querySelectorAll('.reel-stage video').forEach(v=>v.pause());else if(reelActive)activateReel(reelActive)})
dialog.addEventListener('pointerdown',e=>{if(e.target.closest('.story-media')){storyHeld=true;storyPressed=performance.now()}})
let storyPressed=0
window.addEventListener('pointerup',()=>storyHeld=false)
window.addEventListener('pointercancel',()=>storyHeld=false)
dialog.addEventListener('click',e=>{if(e.detail>0&&e.target.closest('.story-zone')&&performance.now()-storyPressed>400){e.stopPropagation();e.preventDefault()}},true)
