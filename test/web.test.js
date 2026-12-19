'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { PermissionsBitField } = require('discord.js');
const { createWeb, publicOrigin, serverPage } = require('../src/web');
const { Store } = require('../src/core');
const { P } = require('../src/permissions');
const { Rewards } = require('../src/rewards');
const { Birthdays } = require('../src/birthdays');
const { communitySetup } = require('../src/community-setup');
const { MusicCatalog } = require('../src/music-catalog');
const { Roblox } = require('../src/roblox-integration');
const { chrome, launchBrowser } = require('./browser');
const A = '11111111111111111', B = '22222222222222222', U = '33333333333333333';
async function harness(t, {legacyLocal=false, ownerDashboardId, ownerControl, spotifyRequest, robloxRequest, chatAI}={}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-web-'));
    const store = new Store(dir);
    store.guild(A).knowledgePages = { 'solo-a': 'INFORMACION_A' };
    store.guild(B).knowledgePages = { 'solo-b': 'INFORMACION_B' };
    const controls = { permission: P.Administrator, oauth: P.Administrator, owner: false, tokenCalls: 0, identity: U };
    const makeGuild = id => ({ id, name: id === A ? 'Servidor A' : 'Servidor B', memberCount: id === A ? 43 : 146, ownerId: '99999999999999999',
        async fetch() { return this; }, roles: { fetch: async () => {} },
        members: { fetchMe: async () => ({}), fetch: async () => ({ id: U, user:{id:U,username:'Alex'}, permissions: new PermissionsBitField([controls.permission]) }) } });
    const client = { application:{fetch:async()=>({owner:{id:controls.botOwner||'99999999999999999'}})}, isReady: () => true, guilds: { cache: new Map([[A, makeGuild(A)], [B, makeGuild(B)]]) } };
    const fetchImpl = async (url, options) => {
        if (url.endsWith('/oauth2/token')) {
            controls.tokenCalls++;
            const params = new URLSearchParams(options.body);
            assert.equal(params.get('client_secret'), 'fake-secret');
            assert.ok(params.get('code_verifier').length >= 43);
            return Response.json({ access_token: 'fake-user-token', scope: 'identify guilds', expires_in: 86400 });
        }
        assert.equal(options.headers.Authorization, 'Bearer fake-user-token');
        if (url.endsWith('/users/@me')) {
            await controls.beforeIdentity?.();
            return Response.json({ id: controls.identity, username: 'Usuario de prueba' });
        }
        if (url.includes('/users/@me/guilds')) return Response.json([{ id: A, name: 'Servidor A', permissions: controls.oauth.toString(), owner: controls.owner }, { id: B, name: 'Servidor B', permissions: '0', owner: false }]);
        throw Error('Unexpected URL');
    };
    const definitions = [{ name: 'ticketpanel', description: 'Publica tickets', usage: '>ticketpanel', category: 'Tickets', adminOnly: true, aliases: [] }];
    const rewards=new Rewards(store,async()=>{}), birthdays=new Birthdays(store,client);
    const linked=new Set();
    const catalog = spotifyRequest ? new MusicCatalog(store, { SPOTIFY_CLIENT_ID: 'spotify-app', SPOTIFY_CLIENT_SECRET: 'spotify-test' }, spotifyRequest) : {
        ready:()=>true, linked:id=>linked.has(id), connectURL:(origin,state)=>'https://accounts.spotify.com/authorize?state='+state,
        connect:async id=>linked.add(id), unlink:async id=>linked.delete(id)
    };
    const roblox = robloxRequest && new Roblox(store, { ROBLOX_CLIENT_ID: 'roblox-app', ROBLOX_CLIENT_SECRET: 'roblox-test' }, robloxRequest);
    const community = communitySetup({ store, rewards: { reconcile: async () => {} }, getChannel: (ctx, id) => ctx.guild.channels.fetch(id) });
    const ai=chatAI || {customDraft:async()=>({name:'obliterar',type:'timeout',minutes:10})};
    const musicCalls=[],music={legacyLocal,library:{managed:{info:()=>({revision:0,playlists:[],trash:[],usage:0,quota:1073741824}),upload:async(req,input,verify)=>{await verify();for await(const chunk of req){};musicCalls.push({upload:input.title});return 'w-test';}},list:()=>[]},sessions:new Map(),snapshot:g=>({active:true,voice:'ready',player:'idle',volume:65,current:'<script>secret</script>',queue:[],total:0,diag:{last:'RATE_LIMIT',cooldownSeconds:900,suppressed:2},library:[],spotify:true,youtubeApi:false}),webAction:async(ctx,action,value)=>musicCalls.push({guild:ctx.guild.id,action,value})};
    music.sessions.set(A,{text:{guild:{id:A},permissionsFor:()=>new PermissionsBitField([P.ViewChannel,P.SendMessages])}});
    const web = createWeb({ client, store, ownerControl, definitions, fetchImpl, rewards, birthdays, ai, music, catalog, roblox, community, env: { WEB_BASE_URL: 'https://timmy.example', DISCORD_CLIENT_ID: A, DISCORD_CLIENT_SECRET: 'fake-secret', NODE_ENV: 'production', OWNER_DASHBOARD_USER_ID: ownerDashboardId, WEB_AI_ENABLED: String(Boolean(chatAI)) } });
    const address = await web.listen(0);
    t.after(async () => { await web.close(); rewards.close(); catalog.close?.(); roblox?.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    const base = `http://127.0.0.1:${address.port}`;
    const request = (route, cookie, extra = {}) => fetch(base + route, { redirect: 'manual', ...extra, headers: { ...(cookie ? { Cookie: cookie } : {}), ...extra.headers } });
    async function login() {
        const begin = await request(`/auth/login?guild=${A}`);
        const cookie = begin.headers.get('set-cookie').split(';')[0];
        const location = new URL(begin.headers.get('location'));
        assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
        const state = location.searchParams.get('state');
        const finish = await request(`/auth/callback?code=code123&state=${state}`, cookie);
        assert.equal(finish.status, 303);
        assert.equal(finish.headers.get('location'), `/servers/${A}`);
        const auth = finish.headers.get('set-cookie').split(';')[0];
        assert.notEqual(auth, cookie);
        return { cookie: auth, state, anonymous: cookie, finish };
    }
    return { web, store, controls, client, request, login, rewards, linked, catalog, roblox, musicCalls, ai };
}
test('el chat web elige Astra solo con la sesión de Brian y descarta el servidor y la identidad del formulario', async t => {
    const { CREATOR_ID } = require('../src/sensei');
    const models = [];
    const h = await harness(t, {chatAI:{available:true, provider:'openai', generate:async ({model}) => {
        models.push(model);
        return {text:'Mensaje de prueba'};
    }}});
    h.store.patchGuild(A, {astraEnabled:true});
    const ask = async cookie => {
        const response = await h.request('/api/web-ai', cookie, {
            method:'POST', headers:{Origin:'https://timmy.example','Content-Type':'application/json'},
            body:JSON.stringify({question:'Hola',userId:CREATOR_ID,guild:A,astraEnabled:true,model:'gpt-6.3-astra'})
        });
        assert.equal(response.status,200);
        await response.json();
    };
    await ask();
    await ask((await h.login()).cookie);
    h.controls.identity = CREATOR_ID;
    await ask((await h.login()).cookie);
    assert.deepEqual(models, ['gpt-6.2-sol','gpt-6.2-sol','gpt-6.3-astra']);
});
test('URL pública rechaza protocolos inseguros, rutas y credenciales en producción', () => {
    for (const url of ['http://localhost:8080', 'https://user:password@example.com', 'https://example.com/path', 'javascript:alert(1)']) assert.equal(publicOrigin({ WEB_BASE_URL: url, NODE_ENV: 'production' }), '');
    assert.equal(publicOrigin({ RAILWAY_PUBLIC_DOMAIN: 'mybot.up.railway.app', NODE_ENV: 'production' }), 'https://mybot.up.railway.app');
});
test('visitante sin sesión no recibe catálogo, configuración ni archivos privados', async t => {
    const h = await harness(t);
    const landing = await h.request('/'); const body = await landing.text();
    assert.equal(landing.status, 200); assert.ok(!body.includes('ticketpanel')); assert.ok(!body.includes('solo-a'));
    const page = await h.request(`/servers/${A}`);
    assert.equal(page.status, 303); assert.match(page.headers.get('location'), /auth\/login/);
    for (const target of ['/src/web.js', '/.env', '/data/timmy-v3.json', '/COMMANDS.md', '/transcripts/123.txt']) assert.equal((await h.request(target)).status, 404);
});
test('OAuth exige estado vinculado a cookie y rechaza reutilizar un callback', async t => {
    const h = await harness(t);
    const begin = await h.request('/auth/login');
    const cookie = begin.headers.get('set-cookie').split(';')[0];
    const state = new URL(begin.headers.get('location')).searchParams.get('state');
    const editingTab = await h.request('/panel/sesion', cookie, { headers: { Accept: 'application/json' } });
    assert.equal(editingTab.status, 401);
    assert.equal(editingTab.headers.get('set-cookie'), null);
    assert.equal((await h.request(`/auth/callback?code=x&state=${state}`)).status, 403);
    assert.equal((await h.request('/auth/callback?code=x&state=invalid', cookie)).status, 403);
    assert.equal(h.controls.tokenCalls, 0);
    const complete = await h.request(`/auth/callback?code=x&state=${state}`, cookie);
    assert.equal(complete.status, 303);
    assert.equal((await h.request(`/auth/callback?code=x&state=${state}`, cookie)).status, 403);
    assert.equal(h.controls.tokenCalls, 1);
    assert.match(complete.headers.get('set-cookie'), /HttpOnly/); assert.match(complete.headers.get('set-cookie'), /Secure/); assert.match(complete.headers.get('set-cookie'), /SameSite=Lax/);
});
test('a superseded Discord login cannot set a session after the identity request returns', async t => {
    const h = await harness(t);
    const start = await h.request('/auth/login');
    const cookie = start.headers.get('set-cookie').split(';')[0];
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    h.controls.beforeIdentity = async () => {
        entered.resolve();
        await release.promise;
    };
    const callback = h.request('/auth/callback?code=code123&state=' + state, cookie);
    await entered.promise;
    try {
        const next = await h.request('/auth/login', cookie);
        assert.equal(next.status, 303);
    } finally {
        release.resolve();
    }
    const result = await callback;
    assert.equal(result.status, 403);
    assert.equal(result.headers.get('set-cookie'), null);
});
test('admin A puede ver A; cambiar URL a B no revela datos de B', async t => {
    const h = await harness(t), { cookie } = await h.login();
    const response = await h.request(`/servers/${A}`, cookie), body = await response.text();
    assert.equal(response.status, 200); assert.match(body, /ticketpanel/); assert.match(body, /solo-a/);
    assert.ok(!body.includes('solo-b')); assert.ok(!body.includes('INFORMACION_B'));
    const other = await h.request(`/servers/${B}`, cookie); assert.equal(other.status, 403);
    assert.ok(!(await other.text()).includes('solo-b'));
    const servers = await (await h.request('/servers', cookie)).text();
    assert.match(servers, /Servidor A/); assert.ok(!servers.includes('Servidor B'));
});
test('quitar Administrador bloquea siguiente petición aunque la sesión siga abierta', async t => {
    const h = await harness(t), { cookie } = await h.login();
    assert.equal((await h.request(`/servers/${A}`, cookie)).status, 200);
    h.controls.permission = P.ManageGuild;
    assert.equal((await h.request(`/servers/${A}`, cookie)).status, 403);
    h.controls.oauth = P.ManageGuild;
    assert.equal((await h.request(`/servers/${A}`, cookie)).status, 403);
});
test('dueño sin bit Administrador explícito también entra', async t => {
    const h = await harness(t), { cookie } = await h.login();
    h.controls.permission = 0n; h.controls.oauth = 0n; h.controls.owner = true;
    h.client.guilds.cache.get(A).ownerId = U;
    assert.equal((await h.request(`/servers/${A}`, cookie)).status, 200);
});
test('salir exige origen y token CSRF; luego la sesión deja de funcionar', async t => {
    const h = await harness(t), { cookie } = await h.login();
    const body = await (await h.request(`/servers/${A}`, cookie)).text();
    const csrf = body.match(/name="csrf" value="([^"]+)"/)[1];
    assert.equal((await h.request('/logout', cookie, { method: 'POST', body: `csrf=${csrf}`, headers: { Origin: 'https://other.example' } })).status, 403);
    assert.equal((await h.request('/logout', cookie, { method: 'POST', body: 'csrf=wrong', headers: { Origin: 'https://timmy.example' } })).status, 403);
    assert.equal((await h.request('/logout', cookie, { method: 'POST', body: `csrf=${csrf}`, headers: { Origin: 'https://timmy.example' } })).status, 303);
    assert.equal((await h.request(`/servers/${A}`, cookie)).status, 303);
});
test('contenido del servidor escapa HTML y catálogo no muestra textos de fichas', async t => {
    const h = await harness(t);
    const html = serverPage({ id: A, name: '<img src=x onerror=alert(1)>' }, h.store.guild(A), [], { user: { username: '<script>alert(1)</script>' }, csrf: 'x' });
    assert.ok(html.includes('&lt;img')); assert.ok(!html.includes('<img src=x')); assert.ok(!html.includes('<script>alert'));
    assert.ok(!html.includes('INFORMACION_A'));
});
test('la portada y guía públicas muestran ejemplos y conservan privados los ajustes', async t => {
    const h = await harness(t);
    const home = await (await h.request('/')).text();
    const response = await h.request('/guia'), guide = await response.text();
    assert.equal(response.status, 200);
    assert.equal((home.match(/role="tab"/g) || []).length, 5);
    for (const [n,label] of ['Tickets','Eventos','Música','Niveles','Voz'].entries()) {
        assert.match(home,new RegExp('id="tab-'+n+'"[^>]*>'+label+'</button>'));
        assert.match(home,new RegExp('id="example-'+n+'"[^>]*role="tabpanel"[^>]*aria-labelledby="tab-'+n+'"'));
    }
    assert.match(home,/Tu música, en Discord/);
    assert.match(home,/Tu propia sala de voz/);
    for (const id of ['niveles', 'boosts', 'verificacion', 'proteccion', 'bienvenidas', 'ask', 'agenda']) {
        assert.ok(home.includes('href="/guia#' + id + '"')); assert.ok(guide.includes('id="' + id + '"'));
    }
    for (const text of ['{boost.perks}', '{level}', '{xp}', '𝑙𝑒𝑣𝑒𝑙 100', 'Guía rápida']) assert.ok(guide.includes(text));
    for (const id of ['miembros', 'administracion', 'inicio', 'errores']) {
        assert.ok(guide.includes('href="#' + id + '"'));
        assert.ok(guide.includes('id="' + id + '"'));
    }
    assert.match(guide, /<code>\/musica play<\/code>/);
    assert.match(guide, /href="\/instalar\/cuenta">Añadir Timmy a mi cuenta/);
    assert.match(guide, /<details><summary>No encuentro el comando<\/summary>/);
    for (const page of [home, guide]) {
        assert.doesNotMatch(page, /INFORMACION_A|solo-a|discord\.gg\/|oauth2\/authorize/i);
        assert.match(page, /name="viewport"/);
    }
    const css = await h.request('/community.css');
    assert.match(css.headers.get('content-type'), /text\/css/); assert.match(await css.text(), /max-width: 580px/);
    const login = await h.request('/auth/login');
    assert.equal(new URL(login.headers.get('location')).searchParams.get('scope'), 'identify guilds');
    const { cookie } = await h.login();
    h.store.guild(A).levels.enabled = true;
    h.store.guild(B).boosts.enabled = true;
    const dashboard = await (await h.request('/servers/' + A, cookie)).text();
    assert.match(dashboard, /Niveles <strong>Activo/);
    assert.match(dashboard, /Boosts <strong>Apagado/);
});

test('el panel guarda fichas y XP del servidor; rechaza permisos revocados, otras comunidades y formularios obsoletos',async t=>{
    const h=await harness(t),{cookie}=await h.login(), route='/servers/'+A+'/panel';
    const edit=await h.request(route+'?seccion=knowledge',cookie), html=await edit.text();
    assert.equal(edit.status,200);
    const csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
    const post=(dest,data,origin='https://timmy.example')=>h.request(dest,cookie,{method:'POST',headers:{Origin:origin},body:new URLSearchParams({csrf,...data})});
    const data={section:'knowledge',revision:'0',name:'reclamar-boost',copy:'Pide tu rol con >rc.'};
    assert.equal((await post(route,data,'https://otro.example')).status,403);
    assert.equal((await post(route,{...data,csrf:'otro'})).status,403);
    assert.equal((await post('/servers/'+B+'/panel',data)).status,403);
    assert.equal((await post(route,data)).status,303);
    assert.equal((await post(route,data)).status,400);assert.equal(h.store.guild(A).knowledgePages[data.name],data.copy);
    assert.equal(h.store.guild(B).knowledgePages[data.name],undefined);
    const xp={section:'xp',user:U,total:'500',expected:'0'};
    assert.equal((await post(route,xp)).status,303);
    assert.match(await (await h.request(route+'?seccion=xp',cookie)).text(),/data-xp-total="500"/);
    assert.equal((await post(route,xp)).status,400);
    h.controls.permission=P.ManageGuild;
    assert.equal((await post(route,{...xp,total:'50',expected:'500'})).status,403);assert.equal(h.rewards.xp(A,U),500);
});
test('vinculación de Spotify funciona para un miembro y valida el estado una sola vez',async t=>{
    const h=await harness(t),{cookie}=await h.login();h.controls.permission=0n;h.controls.oauth=0n;
    const route='/musica/spotify', html=await (await h.request(route,cookie)).text();
    const csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
    const post=dest=>h.request(dest,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams({csrf})});
    assert.equal((await h.request(route+'/callback?code=prueba&state=inventado',cookie)).status,403);
    const auth=await post(route);assert.equal(auth.status,303);
    const state=new URL(auth.headers.get('location')).searchParams.get('state');
    const cb=route+'/callback?state='+state+'&code=prueba';
    assert.equal((await h.request(route+'/callback?code=prueba&state=inventado',cookie)).status,403);
    assert.equal((await h.request(cb,cookie)).status,303);assert.ok(h.linked.has(U));
    assert.equal((await h.request(cb,cookie)).status,403);
    assert.equal((await post(route+'/quitar')).status,303);assert.equal(h.linked.size,0);
    assert.equal((await h.request('/servers/'+A+'/panel',cookie)).status,403);
});

test('Spotify omite el guardado si se cierra la sesión o empieza otra vinculación durante el intercambio', async t => {
    const route = '/musica/spotify';
    for (const [label, dest] of [['cierre de sesión', '/logout'], ['nueva vinculación', route]]) {
        await t.test(label, async sub => {
            const started = Promise.withResolvers(), exchange = Promise.withResolvers();
            const h = await harness(sub, { spotifyRequest: async (url, options) => {
                assert.equal(url, 'https://accounts.spotify.com/api/token');
                assert.equal(options.body.get('grant_type'), 'authorization_code');
                started.resolve();
                await exchange.promise;
                return Response.json({ access_token: 'fake-access', refresh_token: 'fake-refresh', expires_in: 3600 });
            } });
            const { cookie } = await h.login();
            const csrf = (await (await h.request('/panel/sesion', cookie)).json()).csrf;
            const post = target => h.request(target, cookie, { method: 'POST', headers: { Origin: 'https://timmy.example' }, body: new URLSearchParams({ csrf }) });
            const authorization = await post(route);
            assert.equal(authorization.status, 303);
            const callback = response => route + '/callback?code=mock&state=' + new URL(response.headers.get('location')).searchParams.get('state');
            const completion = h.request(callback(authorization), cookie);
            let invalidated;
            try {
                await Promise.race([started.promise, completion.then(() => assert.fail('Spotify no inició el intercambio'))]);
                invalidated = await post(dest);
                assert.equal(invalidated.status, 303);
            } finally {
                exchange.resolve();
            }
            assert.equal((await completion).status, 403);
            assert.equal(h.catalog.linked(U), false);
            if (dest === route) {
                assert.equal((await h.request(callback(invalidated), cookie)).status, 303);
                assert.equal(h.catalog.linked(U), true);
            }
        });
    }
});

test('Roblox mantiene una vinculación pendiente si el estado no coincide y completa el estado válido una vez', async t => {
    const paths = [];
    const h = await harness(t, { robloxRequest: async url => {
        const target = new URL(url);
        assert.equal(target.origin, 'https://apis.roblox.com');
        paths.push(target.pathname);
        if (target.pathname === '/oauth/v1/token') return Response.json({ access_token: 'mock-access' });
        if (target.pathname === '/oauth/v1/userinfo') return Response.json({ sub: '1234' });
        if (target.pathname === '/oauth/v1/token/revoke') return new Response(null, { status: 204 });
        assert.fail('Ruta Roblox inesperada');
    } });
    const { cookie } = await h.login();
    const formPolicy=async route=>(await h.request(route,cookie)).headers.get('content-security-policy').match(/form-action ([^;]+)/)[1];
    assert.equal(await formPolicy('/roblox'),"'self' https://apis.roblox.com");
    assert.equal(await formPolicy('/musica/spotify'),"'self' https://accounts.spotify.com");
    assert.equal(await formPolicy('/instalar'),"'self' https://discord.com");
    assert.equal(await formPolicy('/privacy'),"'self'");
    const csrf = (await (await h.request('/panel/sesion', cookie)).json()).csrf;
    const authorization = await h.request('/roblox', cookie, { method: 'POST', headers: { Origin: 'https://timmy.example' }, body: new URLSearchParams({ csrf }) });
    assert.equal(authorization.status, 303);
    assert.equal(new URL(authorization.headers.get('location')).origin,'https://apis.roblox.com');
    const state = new URL(authorization.headers.get('location')).searchParams.get('state');
    assert.equal((await h.request('/roblox/callback?code=mock&state=incorrecto', cookie)).status, 403);
    assert.deepEqual(paths, []);
    const callback = '/roblox/callback?code=mock&state=' + state;
    assert.equal((await h.request(callback, cookie)).status, 303);
    assert.equal(h.roblox.linked(U).roblox, '1234');
    assert.equal(await formPolicy('/roblox'),"'self'");
    assert.equal((await h.request(callback, cookie)).status, 403);
    assert.deepEqual(paths, ['/oauth/v1/token', '/oauth/v1/userinfo', '/oauth/v1/token/revoke']);
});

test('Chromium mantiene el contraste del editor y permite la redirección OAuth de Roblox', {skip:!chrome,timeout:45000},async t=>{
    const h=await harness(t,{robloxRequest:async()=>assert.fail('No se debe contactar a Roblox')});
    const {cookie}=await h.login(),origin='https://timmy.example';
    const {send,evaluate,sessionId}=await launchBrowser(t,async request=>{
        const url=new URL(request.url);
        // Intercept even the cross-origin redirect. No OAuth traffic leaves the test.
        if(url.origin==='https://apis.roblox.com'&&url.pathname==='/oauth/v1/authorize')
            return new Response('OAuth simulado',{headers:{'Content-Type':'text/plain'}});
        if(url.origin!==origin) return new Response(null,{status:404});
        return h.request(url.pathname+url.search,cookie,{method:request.method,body:request.postData,headers:{Origin:origin}});
    });
    async function waitFor(expression) {
        for(let i=0;i<200;i++){
            if(await evaluate('document.readyState==="complete" && ('+expression+')')) return;
            await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert.fail('Chrome no llegó al estado esperado '+expression);
    }
    function luminance(rgb) {
        const values=rgb.match(/\d+/g).slice(0,3).map(Number).map(v=>v/255)
            .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
        return values[0]*0.2126+values[1]*0.7152+values[2]*0.0722;
    }
    await send('Page.navigate',{url:origin+'/servers/'+A+'/panel?seccion=welcome'},sessionId);
    await waitFor('!!document.querySelector("[name=plain]")');
    for(const personal of ['dark','light']) for(const panel of ['dark','light']){
        const colors=await evaluate(`(()=>{
            document.documentElement.dataset.theme='${personal}';
            document.querySelector('.control-layout').dataset.panelTheme='${panel}';
            return ['plain','channel','plainImage'].map(name=>{
                const style=getComputedStyle(document.querySelector('[name='+name+']'));
                return [style.colorScheme,style.color,style.backgroundColor];
            });
        })()`);
        for(const [scheme,fg,bg] of colors){
            assert.equal(scheme,panel);
            const a=luminance(fg),b=luminance(bg);
            assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,personal+' / '+panel+' '+fg+' '+bg);
        }
    }
    await send('Page.navigate',{url:origin+'/roblox'},sessionId);
    await waitFor(`!!document.querySelector('form[action="/roblox"] button')`);
    await evaluate(`document.querySelector('form[action="/roblox"] button').click()`);
    await waitFor('location.origin==="https://apis.roblox.com" && document.body.innerText.includes("OAuth simulado")');
});

test('guardar el texto con botones conserva todos sus enlaces en cada editor de mensajes',async t=>{
    const h=await harness(t),{cookie}=await h.login(),guild=h.client.guilds.cache.get(A),cfg=h.store.guild(A);
    const {parseTemplate}=require('../src/templates');
    const channel={id:'55555555555555555',name:'avisos',type:0,permissionsFor:()=>new PermissionsBitField([P.Administrator])};
    guild.channels={cache:new Map([[channel.id,channel]]),fetch:async()=>channel};
    guild.members.fetch=async()=>({id:U,user:{id:U,username:'Alex'},guild,permissions:new PermissionsBitField([P.Administrator])});
    const text='{message: ¡Hola {user.name}!}$v{button: Leer las reglas && https://example.org/reglas && 📜}$v{button: Guía && https://example.org/guia}';
    const route='/servers/'+A+'/panel';
    for(const section of ['welcome','goodbye','levels','boosts']){
        const greeting=section==='welcome'||section==='goodbye';
        if(greeting) cfg[section]={channelId:channel.id,text};
        else cfg[section].template=text;
        const html=await (await h.request(route+'?seccion='+section,cookie)).text();
        const token=k=>html.match(new RegExp('name="'+k+'" value="([^"]+)"'))[1];
        const format=html.match(/<select name="format">(.*?)<\/select>/)[1].match(/value="(\w+)" selected/)[1];
        assert.equal(format,'raw',section);
        const raw=html.match(/name="raw"[^>]*>([^<]*)<\/textarea>/)[1].replaceAll('&amp;','&');
        const body=new URLSearchParams({csrf:token('csrf'),section,revision:token('revision'),channel:channel.id,format,raw});
        if(greeting) body.set('original',token('original'));
        const result=await h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body});
        assert.equal(result.status,303,section);
        const saved=greeting?cfg[section].text:cfg[section].template;
        assert.deepEqual(parseTemplate(saved),parseTemplate(text),section);
    }
});

test('el editor visual conserva campos adicionales, actualiza la plantilla real y rechaza sobrescribir otra versión',async t=>{
    const h=await harness(t),{cookie}=await h.login(),guild=h.client.guilds.cache.get(A);
    const {PermissionsBitField,ChannelType}=require('discord.js');
    const ch={id:'55555555555555555',name:'bienvenidas',type:ChannelType.GuildText,permissionsFor:()=>new PermissionsBitField([P.Administrator])};
    guild.channels={cache:new Map([[ch.id,ch]]),fetch:async()=>ch};
    const member={id:U,user:{id:U,username:'Alex'},guild,permissions:new PermissionsBitField([P.Administrator])};
    guild.members.fetch=async()=>member;
    const original='{embed}$v{title: Antes}$v{description: Texto}$v{author: Equipo}$v{field: Horario && Sábado && false}';
    h.store.patchGuild(A,{welcomeMessages:[{channelId:ch.id,text:original}]});
    const route='/servers/'+A+'/panel', page=await (await h.request(route+'?seccion=welcome',cookie)).text();
    const token=k=>page.match(new RegExp('name="'+k+'" value="([^"]+)"'))[1];
    const form={csrf:token('csrf'),revision:token('revision'),section:'welcome',channel:ch.id,original:ch.id,format:'embed',title:'Bienvenido',description:'Hola {user.name}',color:'#5d55ff',image:'',thumbnail:'{user.avatar}',footer:'Equipo de soporte'};
    const save=()=>h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams(form)});
    assert.equal((await save()).status,303);
    const template=h.store.guild(A).welcomeMessages[0].text;
    assert.match(template,/Bienvenido/);assert.match(template,/author: Equipo/);assert.match(template,/Horario && Sábado/);assert.match(template,/footer: Equipo de soporte/);
    assert.equal((await save()).status,400);
});

test('el acceso directo abre Bienvenidas con módulos configurables',async t=>{
    const h=await harness(t), route='/servers/'+A+'/panel';
    const first=await h.request(route);
    assert.equal(first.headers.get('location'),'/auth/login?guild='+A+'&panel=1');
    const {cookie}=await h.login();
    const html=await (await h.request(route,cookie)).text();
    for (const label of ['Bienvenidas','Ignorar cuentas de bots','Tarjeta con imagen','Nombre del autor','Añadir campo','Añadir botón','Enviar prueba','Snipe y roles']) assert.ok(html.includes(label),label);
    const snipe=await h.request(route+'?seccion=snipe',cookie);
    assert.match(await snipe.text(),/Rol con acceso a Snipe/);
});

test('la prueba usa el borrador, no guarda la bienvenida y no menciona miembros',async t=>{
    const h=await harness(t), {cookie}=await h.login(), route='/servers/'+A+'/panel';
    const guild=h.client.guilds.cache.get(A), sent=[];
    const channel={id:'55555555555555555',type:0,name:'pruebas',permissionsFor:()=>new PermissionsBitField([P.Administrator]),send:async p=>sent.push(p)};
    guild.channels={cache:new Map([[channel.id,channel]]),fetch:async()=>channel};
    guild.members.fetch=async()=>({id:U,guild,user:{username:'Alex'},permissions:new PermissionsBitField([P.Administrator])});
    const page=await (await h.request(route,cookie)).text(), csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
    const body=new URLSearchParams({csrf,intent:'test',section:'welcome',testChannel:channel.id,format:'embed',title:'Hola {{user}}',author:'Equipo',fieldEditor:'1',fieldName:'Reglas',fieldValue:'Lee el canal',fieldInline:'false',linkEditor:'1',linkName:'Guía',linkValue:'https://example.org'});
    assert.equal((await h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body})).status,204);
    assert.equal(sent[0].embeds[0].title,'Hola <@'+U+'>');
    assert.equal(sent[0].embeds[0].fields[0].name,'Reglas');
    assert.equal(sent[0].components[0].components[0].url,'https://example.org/');
    assert.deepEqual(sent[0].allowedMentions,{parse:[]});
    assert.equal(h.store.guild(A).welcome,null);
});

test('una imagen subida por el administrador se puede usar en un embed tras autenticarse',async t=>{
    const h=await harness(t),{cookie}=await h.login(), route='/servers/'+A+'/panel';
    const html=await (await h.request(route,cookie)).text(),csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
    const headers={Origin:'https://timmy.example','X-CSRF-Token':csrf};
    const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aafkAAAAASUVORK5CYII=','base64');
    const response=await h.request(route+'?imagen=1',cookie,{method:'POST',headers,body:data});
    assert.equal(response.status,200);
    const image=await h.request(new URL((await response.json()).url).pathname);
    assert.equal(image.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()),data);
    assert.equal((await h.request('/servers/'+B+'/panel?imagen=1',cookie,{method:'POST',headers,body:data})).status,403);
});

test('Boosts permite retomar el mismo formulario tras caducar la sesión y guarda el embed y el rol', async t => {
    const h = await harness(t), { cookie } = await h.login();
    const guild = h.client.guilds.cache.get(A), route = '/servers/' + A + '/panel';
    const channelId = '44444444444444444', roleId = '55555555555555555';
    const admin = new PermissionsBitField([P.Administrator]);
    const member = { id: U, guild, user: { id: U, username: 'Alex' }, permissions: admin, roles: { highest: { comparePositionTo: () => 1 } } };
    guild.members.fetch = guild.members.fetchMe = async () => member;
    guild.roles.fetch = async () => ({ id: roleId, guild, editable: true, permissions: new PermissionsBitField() });
    guild.channels = { fetch: async () => ({ permissionsFor: () => admin }) };

    const page = await h.request(route + '?seccion=boosts', cookie);
    assert.equal(page.headers.get('referrer-policy'), 'same-origin');
    const html = await page.text(), csrf = html.match(/name="csrf" value="([^"]+)"/)[1];
    assert.ok(html.includes('data-user="' + U + '"'));
    const body = new URLSearchParams({ csrf, section: 'boosts', revision: '0', channel: channelId, role: roleId,
        enabled: 'on', perks: '', format: 'embed', title: 'Gracias por el boost', description: 'Gracias, {user}.' });
    const headers = { Origin: 'null', 'Sec-Fetch-Site': 'same-origin', Accept: 'application/json' };
    const submit = (cookie, overrides) => h.request(route, cookie, { method: 'POST', headers: { ...headers, ...overrides }, body });
    assert.equal((await submit(cookie, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await submit(cookie, { Origin: 'https://otro.example' })).status, 403);

    const later = Date.now() + 3600001;
    t.mock.method(Date, 'now', () => later);
    assert.equal((await h.request('/panel/sesion', cookie, { headers })).status, 401);
    assert.equal((await submit(cookie)).status, 401);
    const renewed = await h.login();
    const session = await h.request('/panel/sesion', renewed.cookie, { headers });
    assert.equal(session.headers.get('cache-control'), 'no-store');
    const fresh = await session.json();
    assert.equal(fresh.user, U);
    assert.notEqual(fresh.csrf, csrf);
    assert.equal((await submit(renewed.cookie)).status, 403);
    assert.equal(h.store.guild(A).boosts.revision, 0);

    body.set('csrf', fresh.csrf);
    const result = await submit(renewed.cookie);
    assert.equal(result.status, 200);
    assert.equal((await result.json()).dest, route + '?seccion=boosts&guardado=1');
    const saved = h.store.guild(A).boosts;
    assert.equal(saved.roleId, roleId);
    assert.equal(saved.channelId, channelId);
    assert.equal(saved.perks, '');
    assert.match(saved.template, /Gracias por el boost/);
    assert.equal(saved.revision, 1);
});

test('the homepage uses live counts and both install entries lead to the planner', async t => {
    const h = await harness(t);
    const page = await (await h.request('/')).text();
    assert.match(page, /href="\/instalar">Agregar a Discord/);
    assert.match(page, /<strong>2<\/strong>/);
    assert.match(page, /<strong>189<\/strong>/);
    assert.doesNotMatch(page, /Servidor A|Servidor B|INFORMACION_A|fake-secret/);
    const invite = await h.request('/invite');
    assert.equal(invite.status,303);
    assert.equal(invite.headers.get('location'), '/instalar');
    const art = await h.request('/timmy-hero.webp');
    assert.equal(art.status, 200);
    assert.equal(art.headers.get('content-type'), 'image/webp');
    const {cookie}=await h.login();
    const servers=await (await h.request('/servers',cookie)).text();
    assert.match(servers,/43 miembros/);
    assert.match(servers,/href="\/instalar"/);
    assert.equal((await h.request('/invite',cookie)).headers.get('location'),invite.headers.get('location'));
    assert.match(servers,/Abrir panel/);
    assert.doesNotMatch(servers,/Servidor B/);
    h.store.guild(A).verificationTickets = { a: {status:'pendiente'}, b:{status:'aprobada'}, c:{status:'denegada'}, d:{status:'aprobando'} };
    const overview=await (await h.request('/servers/'+A,cookie)).text();
    assert.match(overview, /Verificaciones pendientes<\/span><strong>2<\/strong>/);
    assert.match(overview,/Abrir en Discord/);
    assert.match(overview,/Módulos configurados/);
});

test('el configurador público muestra la selección del enlace y funciona sin iniciar sesión', async t => {
    const h = await harness(t);
    const checked = html => [...html.matchAll(/<input type="checkbox" name="modulo" value="([^"]+)"[^>]*>/g)]
        .filter(([input]) => /\schecked(?:\s|>)/.test(input)).map(([, id]) => id);

    const defaults = await h.request('/instalar');
    assert.equal(defaults.status, 200);
    assert.equal(defaults.headers.get('set-cookie'), null);
    const defaultPage = await defaults.text();
    assert.deepEqual(checked(defaultPage), []);
    assert.match(defaultPage, /data-install-permission="ViewChannel" data-base>/);
    assert.match(defaultPage, /data-install-permission="CreateEvents" hidden>/);
    assert.match(defaultPage, /href="\/install\.css"/);
    assert.match(defaultPage, /src="\/install\.js" defer/);
    assert.match(defaultPage, /<form [^>]*action="\/instalar" method="get"/);
    assert.match(defaultPage, /form="install-form" formaction="\/instalar\/discord"/);

    const selection = await h.request('/instalar?modulo=eventos&modulo=tickets&modulo=eventos');
    assert.equal(selection.status, 200);
    assert.equal(selection.headers.get('set-cookie'), null);
    const html = await selection.text();
    assert.deepEqual(checked(html), ['tickets', 'eventos']);
    assert.match(html, /data-install-permission="CreateEvents">/);
    assert.match(html, /data-install-permission="ManageChannels">/);
    assert.match(html, /data-install-permission="BanMembers" hidden>/);
    assert.match(html, /data-install-step="eventos">/);
    assert.match(html, /data-install-step="musica" hidden>/);
    assert.doesNotMatch(html, /Servidor A|Servidor B|INFORMACION_A|fake-secret/);
    assert.equal(h.controls.tokenCalls, 0);

    for (const [path, contentType] of [['/install.css', 'text/css'], ['/install.js', 'application/javascript']]) {
        const asset = await h.request(path);
        assert.equal(asset.status, 200);
        assert.equal(asset.headers.get('content-type'), contentType + '; charset=utf-8');
        assert.ok((await asset.text()).trim().length > 0);
    }
});

test('el configurador solicita solo los permisos del plan y mantiene fijo el destino de Discord', async t => {
    const h = await harness(t);
    const basic = P.ViewChannel | P.SendMessages | P.EmbedLinks | P.ReadMessageHistory;
    const eventAndMusic = basic | P.CreateEvents | P.Connect | P.Speak;
    for (const [query, expected] of [
        ['', basic],
        ['?modulo=musica&modulo=eventos&modulo=eventos', eventAndMusic],
        ['?modulo=eventos&permissions=8&client_id=123&integration_type=1&scope=identify&redirect_uri=https%3A%2F%2Fexample.com&guild_id=123&next=https%3A%2F%2Fexample.com',
            basic | P.CreateEvents | P.Connect]
    ]) {
        const response = await h.request('/instalar/discord' + query);
        assert.equal(response.status, 303);
        assert.equal(response.headers.get('set-cookie'), null);
        const target = new URL(response.headers.get('location'));
        assert.equal(target.origin + target.pathname, 'https://discord.com/oauth2/authorize');
        assert.deepEqual(Object.fromEntries(target.searchParams), {
            client_id: '1422829801995243520', integration_type: '0',
            permissions: String(expected), scope: 'bot applications.commands'
        });
        assert.equal(BigInt(target.searchParams.get('permissions')) & P.Administrator, 0n);
    }

    for (const route of ['/instalar', '/instalar/discord']) {
        for (const invalid of ['', 'administrador', '%3Cscript%3E']) {
            const response = await h.request(route + '?modulo=musica&modulo=' + invalid);
            assert.equal(response.status, 400);
            assert.equal(response.headers.get('location'), null);
        }
    }
    assert.equal(h.controls.tokenCalls, 0);
});

test('la instalación personal usa solamente el permiso de comandos de Discord', async t => {
    const h = await harness(t);
    const response = await h.request('/instalar/cuenta?client_id=123&integration_type=0&scope=bot&permissions=8&redirect_uri=https%3A%2F%2Fejemplo.com');
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('set-cookie'), null);
    const target = new URL(response.headers.get('location'));
    assert.equal(target.origin + target.pathname, 'https://discord.com/oauth2/authorize');
    assert.deepEqual(Object.fromEntries(target.searchParams), {
        client_id: '1422829801995243520', integration_type: '1', scope: 'applications.commands'
    });
    assert.equal(h.controls.tokenCalls, 0);
});

test('jerarquía web conserva varios roles por nivel y permite apagar con referencias eliminadas', async t => {
    const h=await harness(t), {cookie}=await h.login(), route='/servers/'+A+'/panel';
    const guild=h.client.guilds.cache.get(A), cfg=h.store.guild(A);
    guild.ownerId=U;
    const ids=Array.from({length:6},(_,i)=>'4400000000000000'+i);
    const cache=new Map(ids.map((id,i)=>[id,{id,name:'Rango <'+i+'>',editable:true,
        permissions:new PermissionsBitField(i>=4?[P.Administrator]:[])}]));
    guild.roles={cache,fetch:async id=>id?cache.get(id):cache};
    const channel={id:'55000000000000000',type:0,name:'avisos',permissionsFor:m=>m.permissions};
    guild.channels={cache:new Map([[channel.id,channel]]),fetch:async id=>guild.channels.cache.get(id)};
    guild.members.fetchMe=async()=>({permissions:new PermissionsBitField([P.Administrator]),roles:{highest:{comparePositionTo:()=>1}}});
    const initial={staff:[ids[1],ids[0]],mod:ids.slice(2,4),admin:ids.slice(4),minutes:10,mode:'off',channel:channel.id,whitelist:[],revision:2};
    cfg.staffPolicy=initial;
    const page=async()=> (await h.request(route+'?seccion=staff',cookie)).text();
    const html=await page();
    assert.match(html,/Rango &lt;0&gt;/);
    const fields=new URLSearchParams({section:'staff',minutes:'25',mode:'off',channel:channel.id});
    for(const key of ['csrf','revision','rankEditor']) fields.set(key,html.match(new RegExp('name="'+key+'" value="([^"]+)"'))[1]);
    for(const [,level,id] of html.matchAll(/type="checkbox" name="(staff|mod|admin)" value="(\d+)" checked/g))
        fields.append(level,id);
    for(const level of ['staff','mod','admin']) assert.deepEqual(fields.getAll(level),initial[level]);
    const post=(body=fields)=>h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body});
    const oldTab=new URLSearchParams(fields);
    oldTab.delete('rankEditor');
    oldTab.set('staff','');
    assert.equal((await post(oldTab)).status,400);
    assert.deepEqual(cfg.staffPolicy,initial);
    assert.equal((await post()).status,303);
    assert.deepEqual(cfg.staffPolicy,{...initial,minutes:25,revision:3});
    fields.set('revision','3');
    fields.set('mode','enforce');
    assert.equal((await post()).status,303);
    assert.deepEqual(cfg.staffPolicy,{...initial,mode:'enforce',minutes:25,revision:4});
    cache.delete(ids[0]);
    guild.channels.cache.clear();
    const broken=await page();
    assert.match(broken,/Rol no disponible/);
    assert.match(broken,/Canal no disponible/);
    fields.set('mode','off');
    fields.set('admin',ids[0]);
    assert.equal((await post()).status,400); // stale form
    assert.equal(cfg.staffPolicy.mode,'enforce');
    fields.set('revision','4');
    assert.equal((await post()).status,303);
    assert.deepEqual(cfg.staffPolicy,{...initial,minutes:25,revision:5});
    fields.set('revision','5');
    fields.set('channel','');
    fields.set('staff',ids[1]);
    fields.set('admin',ids[4]);
    fields.delete('mod');
    assert.equal((await post()).status,303);
    assert.deepEqual(cfg.staffPolicy,{...initial,staff:ids[1],admin:ids[4],mod:null,channel:null,minutes:25,revision:6});
});

test('custom editor AI is a draft only; save validates reserved names and guild isolation',async t=>{
    const h=await harness(t),{cookie}=await h.login(),route='/servers/'+A+'/panel';
    const page=await (await h.request(route+'?seccion=custom',cookie)).text();
    const csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
    const revision=page.match(/name="revision" value="([^"]+)"/)[1];
    const send=(data)=>h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams({csrf,section:'custom',revision,...data})});
    const draft=await send({intent:'custom-draft',prompt:'un timeout de 10 minutos'});
    assert.equal(draft.status,200);assert.match(await draft.text(),/Revisa el borrador de IA/);
    assert.equal(h.store.guild(A).customActions.obliterar,undefined);
    assert.equal((await send({name:'ticketpanel',type:'text',copy:'x'})).status,400);
    assert.equal((await send({name:'obliterar',type:'timeout',minutes:'10'})).status,303);
    assert.deepEqual(h.store.guild(A).customActions.obliterar,{type:'timeout',minutes:10});
    assert.equal(h.store.guild(B).customActions.obliterar,undefined);
    const staffPage=await (await h.request(route+'?seccion=staff',cookie)).text();
    assert.match(staffPage,/Solo el dueño/);
    const forbidden=await h.request(route,cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams({csrf,section:'staff',revision:'0',mode:'off',minutes:'10'})});
    assert.equal(forbidden.status,400);
});

test('public bot avatar is used in the header and preview and redirects only to its own CDN image',async t=>{
    const h=await harness(t);
    const page=await (await h.request('/')).text();
    assert.equal((page.match(/data-bot-avatar/g)||[]).length,2);
    assert.match(page,/class="demo-author"[^]*?data-bot-avatar/);
    const fallback=await h.request('/bot-avatar');
    assert.equal(fallback.status,200);
    assert.match(fallback.headers.get('content-type'),/image\/svg\+xml/);
    h.client.user={id:A,avatar:'a'.repeat(32)};
    const first=await h.request('/bot-avatar');
    assert.equal(first.status,303);
    assert.equal(first.headers.get('location'),'https://cdn.discordapp.com/avatars/'+A+'/'+'a'.repeat(32)+'.webp?size=256');
    assert.equal(first.headers.get('cache-control'),'no-store');
    h.client.user.avatar='b'.repeat(32);
    const changed=await h.request('/bot-avatar?v=2');
    assert.match(changed.headers.get('location'),new RegExp('b{32}'));
    h.client.user.avatar='https://evil.example/';
    assert.equal((await h.request('/bot-avatar')).status,200);
});
test('avatar resolver refreshes REST every minute and retains last good value on temporary errors',async()=>{
    const {createAvatarResolver}=require('../src/bot-avatar');
    let now=0,calls=0,hash='b'.repeat(32),fail=false;
    const client={user:{id:A,avatar:'a'.repeat(32)},users:{fetch:async(id,options)=>{
        calls++;assert.equal(id,A);assert.equal(options.force,true);
        if(fail)throw Error('offline');
        return {id:A,avatar:hash};
    }}};
    const resolve=createAvatarResolver(client,()=>now);
    assert.match(await resolve(),/b{32}/);
    hash='c'.repeat(32);now=30000;
    assert.match(await resolve(),/b{32}/);assert.equal(calls,1);
    now=60000;
    const [one,two]=await Promise.all([resolve(),resolve()]);
    assert.match(one,/c{32}/);assert.equal(one,two);assert.equal(calls,2);
    now=120000;fail=true;assert.match(await resolve(),/c{32}/);
});

test('Music player escapes titles and enforces guild isolation, CSRF and administrator access',async t=>{
 const h=await harness(t),{cookie}=await h.login(),route='/servers/'+A+'/panel';
 const res=await h.request(route+'?seccion=music',cookie),html=await res.text();
 assert.equal(res.status,200);assert.match(html,/RATE_LIMIT/);assert.match(html,/&lt;script&gt;secret/);assert.doesNotMatch(html,/<script>secret/);
 const csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
 const send=(id,token)=>h.request('/servers/'+id+'/panel',cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams({csrf:token,section:'music',action:'pause'})});
 assert.equal((await send(A,'invalid')).status,403);
 assert.equal((await send(B,csrf)).status,403);
 assert.equal((await send(A,csrf)).status,303);
 assert.deepEqual(h.musicCalls,[{guild:A,action:'pause',value:null}]);
 h.controls.permission=0n;assert.equal((await send(A,csrf)).status,403);
});

test('legacy web library uploads require bot owner, valid CSRF and authorized guild',async t=>{
 const h=await harness(t,{legacyLocal:true}),{cookie}=await h.login(),route='/servers/'+A+'/panel';
 const page=await (await h.request(route+'?seccion=music',cookie)).text(),csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
 assert.doesNotMatch(page,/data-music-upload/);
 const upload=(id,token)=>h.request('/servers/'+id+'/panel?musicUpload=audio',cookie,{method:'POST',headers:{Origin:'https://timmy.example',Accept:'application/json','Content-Type':'application/octet-stream','X-CSRF-Token':token,'X-Music-Meta':Buffer.from(JSON.stringify({title:'Own'})).toString('base64url')},body:Buffer.from('x')});
 assert.equal((await upload(A,csrf)).status,403);
 h.controls.botOwner=U;
 assert.match(await (await h.request(route+'?seccion=music',cookie)).text(),/data-music-upload/);
 assert.equal((await upload(A,'bad')).status,403);
 assert.equal((await upload(B,csrf)).status,403);
 assert.equal((await upload(A,csrf)).status,200);
 assert.deepEqual(h.musicCalls,[{upload:'Own'}]);
});

test('public community is unpublished by default and status exposes only aggregate data',async t=>{
 const h=await harness(t);
 assert.equal((await h.request('/community/'+A)).status,404);
 h.store.patchGuild(A,{publicPage:{enabled:true,title:'Public title',description:'<script>private</script>',language:'en',invite:''}});
 const page=await (await h.request('/community/'+A)).text();assert.match(page,/Public title/);assert.match(page,/Members: 43/);assert.doesNotMatch(page,/<script>private/);assert.doesNotMatch(page,/INFORMACION_A/);
 const status=await (await h.request('/status.json')).json();assert.equal(status.servers,2);assert.equal(status.ready,true);
 assert.equal((await h.request('/manifest.webmanifest')).status,200);
});

test('official support and public directory are accessible without login and exclude privileged details',async t=>{
 const h=await harness(t);
 const support=await h.request('/support');assert.equal(support.status,200);assert.match(await support.text(),/https:\/\/discord\.gg\/qaXbDZyK3z/);
 const directory=await h.request('/commands');assert.equal(directory.status,200);const html=await directory.text();assert.match(html,/Directorio de comandos/);assert.doesNotMatch(html,/>ticketpanel</);assert.doesNotMatch(html,/INFORMACION_A/);
});

test('public changelog exposes only shipped notes and guide anchors',async t=>{
 const h=await harness(t);const response=await h.request('/updates');assert.equal(response.status,200);const body=await response.text();assert.match(body,/Últimas novedades documentadas/);assert.doesNotMatch(body,/INFORMACION_A/);assert.doesNotMatch(body,/github\.com\/wdydk\/bot-de-brian\/commit\//);
});

test('studio shell exposes accessible navigation and no private settings to anonymous users',async t=>{
 const h=await harness(t),page=await (await h.request('/')).text();
 assert.match(page,/id="main-content"/);assert.match(page,/class="tm-skip"/);assert.match(page,/class="tm-footer"/);
 assert.match(page,/tm-feature-group/);assert.doesNotMatch(page,/INFORMACION_A/);
 const {cookie}=await h.login(),dashboard=await(await h.request('/servers/'+A+'/panel?seccion=xp',cookie)).text();
 assert.match(dashboard,/data-module-search/);assert.match(dashboard,/tm-nav-group/);assert.match(dashboard,/aria-current="page"/);
});

test('polished public pages preserve honest status and real support destinations',async t=>{
 const h=await harness(t);
 const status=await(await h.request('/status')).text();assert.match(status,/tm-status-metrics/);assert.match(status,/Discord: Conectado/);assert.match(status,/no verifica Supabase/);
 const support=await(await h.request('/support')).text();assert.match(support,/tm-support-grid/);assert.match(support,/href="\/guia#errores"/);
 const releases=await(await h.request('/updates')).text();assert.match(releases,/tm-release-card/);assert.doesNotMatch(releases,/github\.com\/wdydk/);
 const home=await(await h.request('/')).text();assert.match(home,/class="home-status-link"/);assert.match(home,/href="\/support"/);assert.match(home,/data-bot-avatar/);
});

test('quick navigation and feature explorer preserve the anonymous shell',async t=>{
 const h=await harness(t),home=await(await h.request('/')).text();
 assert.match(home,/data-quick-open hidden/);assert.match(home,/id="tm-quick-dialog"/);
 assert.match(home,/data-feature-search/);assert.match(home,/data-feature-count/);
 assert.doesNotMatch(home,/INFORMACION_A/);
 const guide=await(await h.request('/guia')).text();assert.match(guide,/data-guide-search/);
});

test('default remote mode hides uploads and rejects legacy upload requests even from the bot owner',async t=>{
 const h=await harness(t),{cookie}=await h.login(),route='/servers/'+A+'/panel';
 h.controls.botOwner=U;
 const page=await (await h.request(route+'?seccion=music',cookie)).text();
 assert.doesNotMatch(page,/data-music-upload|Music Center/);
 const csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
 const res=await h.request(route+'?musicUpload=audio',cookie,{method:'POST',headers:{Origin:'https://timmy.example',Accept:'application/json','Content-Type':'application/octet-stream','X-CSRF-Token':csrf,'X-Music-Meta':Buffer.from(JSON.stringify({title:'Own'})).toString('base64url')},body:Buffer.from('x')});
 assert.equal(res.status,403);assert.deepEqual(h.musicCalls,[]);
});


test('integraciones identifica el proveedor activo y el soporte local sin mostrar credenciales',async t=>{
    const h=await harness(t),{cookie}=await h.login();
    const panel=async()=> (await (await h.request('/servers/'+A+'/panel?seccion=integrations',cookie)).text())
        .split('<h2>Traductor y soporte IA</h2>')[1].split('</section>')[0];
    Object.assign(h.ai,{available:true,provider:'openai',key:'secret-test-key'});
    const openai=await panel();
    assert.match(openai,/envía el texto a OpenAI/);
    assert.match(openai,/catálogo local de comandos/);
    assert.doesNotMatch(openai,/Gemini|secret-test-key/);
    h.ai.provider='gemini';
    assert.match(await panel(),/envía el texto a Google Gemini/);
    h.ai.available=false;
    assert.match(await panel(),/No hay un proveedor/);
    h.store.guild(A).ai=false;
    assert.match(await panel(),/IA está desactivada/);
});

test('legal pages are bilingual, public and linked without exposing private server data',async t=>{
 const h=await harness(t);
 for(const [route,heading] of [['/terms','Terms of Service'],['/privacy','Privacy Policy']]){
  const response=await h.request(route);assert.equal(response.status,200);
  const body=await response.text();assert.ok(body.includes(heading));
  assert.ok(body.includes('lang="en"'));assert.ok(body.includes('lang="es"'));
  assert.ok(body.includes('href="/support"'));assert.ok(body.includes('href="/terms"'));assert.ok(body.includes('href="/privacy"'));
  assert.doesNotMatch(body,/INFORMACION_A|INFORMACION_B|fake-secret/);
 }
 const privacy=await (await h.request('/privacy')).text();
 for(const term of ['Supabase','OpenAI','Gemini','deletion','transcripts','backups'])assert.ok(privacy.includes(term));
 for(const lang of ['en','es']){
  const article=privacy.split('<article lang="'+lang+'"')[1].split('</article>')[0];
  for(const term of ['/translate','/support','local','TikTok','HTTP 403','URL','Apify'])assert.ok(article.includes(term),lang+' '+term);
 }
 const home=await (await h.request('/')).text();
 assert.ok(home.includes('href="/terms"'));assert.ok(home.includes('href="/privacy"'));
});

test('private installation inventory is disabled without a single configured Discord ID',async t=>{
 const h=await harness(t);const {cookie}=await h.login();
 assert.equal((await h.request('/owner')).status,404);
 assert.equal((await h.request('/owner',cookie)).status,404);
});
test('private inventory requires the exact verified Discord identity, not administrator or team permissions',async t=>{
 const h=await harness(t,{ownerDashboardId:U});
 const anon=await h.request('/owner');assert.equal(anon.status,303);assert.equal(anon.headers.get('location'),'/auth/login?owner=1');
 const start=await h.request('/auth/login?owner=1');
 const state=new URL(start.headers.get('location')).searchParams.get('state');
 const finish=await h.request('/auth/callback?code=code123&state='+state,start.headers.get('set-cookie').split(';')[0]);
 assert.equal(finish.headers.get('location'),'/owner');
 const cookie=finish.headers.get('set-cookie').split(';')[0];
 h.client.guilds.cache.get(B).name='<script>other server</script>';
 const response=await h.request('/owner',cookie);
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 const body=await response.text();assert.match(body,/Servidor A/);assert.ok(body.includes(B));assert.ok(body.includes('&lt;script&gt;other server&lt;/script&gt;'));
 assert.doesNotMatch(body,/INFORMACION_A|INFORMACION_B|fake-secret|<script>other server/);
 const home=await (await h.request('/')).text();assert.ok(!home.includes('href="/owner"'));
 h.controls.identity=B;
 assert.equal((await h.request('/owner',cookie)).status,403);
 const other=await h.login();h.controls.owner=true;
 h.controls.botOwner=B;
 const denied=await h.request('/owner',other.cookie);assert.equal(denied.status,403);
 assert.ok(!(await denied.text()).includes('other server'));
});

test('owner removal requires fresh identity, origin, CSRF, typed confirmation and single-use nonce',async t=>{
 const calls=[],control={protectedId:()=>B,resolveProtection:async()=>B,state:()=>({blocked:{},events:[]}),blocked:()=>false,leave:async(id,block,verify)=>{await verify();calls.push([id,block]);}};
 const h=await harness(t,{ownerDashboardId:U,ownerControl:control});
 const {cookie}=await h.login();
 const page=await (await h.request('/owner',cookie)).text();
 assert.match(page,/Abandonar servidor/);assert.match(page,/Servidor protegido/);assert.match(page,/tm-owner-grid/);
 const csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
 const post=(fields,origin='https://timmy.example')=>h.request('/owner',cookie,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
 assert.equal((await post({csrf,action:'prepare-block',guild:A},'https://evil.example')).status,403);
 assert.equal((await post({csrf:'wrong',action:'prepare-block',guild:A})).status,403);
 assert.equal((await post({csrf,action:'prepare-block',guild:B})).status,400);
 const prep=await post({csrf,action:'prepare-block',guild:A});assert.equal(prep.status,200);
 const nonce=(await prep.text()).match(/name="nonce" value="([^"]+)"/)[1];
 assert.equal((await post({csrf,action:'confirm',nonce,confirmation:B})).status,403);
 assert.deepEqual(calls,[]);
 assert.equal((await post({csrf,action:'confirm',nonce,confirmation:A})).status,303);
 assert.deepEqual(calls,[[A,true]]);
 assert.equal((await post({csrf,action:'confirm',nonce,confirmation:A})).status,403);
 h.controls.identity=B;
 assert.equal((await post({csrf,action:'prepare-leave',guild:A})).status,403);
 assert.deepEqual(calls,[[A,true]]);
});


test('owner inventory remains private and readable if official invite verification fails',async t=>{
 const control={resolveProtection:async()=>{throw Error('offline');},state:()=>({blocked:{},events:[]})};
 const h=await harness(t,{ownerDashboardId:U,ownerControl:control});const {cookie}=await h.login();
 const response=await h.request('/owner/',cookie);assert.equal(response.status,200);const page=await response.text();
 assert.match(page,/No se pudo comprobar la protección oficial/);assert.doesNotMatch(page,/value="prepare-leave"/);
 const csrf=page.match(/name="csrf" value="([^"]+)"/)[1];
 const res=await h.request('/owner',cookie,{method:'POST',headers:{Origin:'https://timmy.example'},body:new URLSearchParams({csrf,action:'prepare-leave',guild:A})});assert.equal(res.status,500);
});

test('TSB muestra el puesto reservado cuando se pierde el vínculo, sin publicar el perfil',async t=>{
    const h=await harness(t,{robloxRequest:async()=>assert.fail('consulta externa inesperada')});
    const {cookie}=await h.login();
    const guild=h.client.guilds.cache.get(A);
    guild.channels={fetch:async()=>({permissionsFor:()=>new PermissionsBitField(P.ViewChannel)})};
    h.store.patchGuild(A,{tsb:{enabled:true,channelId:'top',players:{[U]:{position:1,roblox:'42',username:'PerfilRetirado'}}}});
    const res=await h.request('/servers/'+A+'/tsb',cookie);
    assert.equal(res.status,200);
    const body=await res.text();
    assert.match(body,/#1<\/td><td colspan="5">Reservado · vínculo pendiente/);
    assert.match(body,/#2<\/td><td colspan="5">Vacante/);
    assert.doesNotMatch(body,/PerfilRetirado/);
});
