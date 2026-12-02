'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {PermissionsBitField} = require('discord.js');
const {buildBot} = require('../index');
const {Store} = require('../src/core');
const {publicDefinitions} = require('../src/official-community');
const {catalog, publicCatalog} = require('../src/command-catalog');
const {helpEntries, answerQuestion, rank} = require('../src/command-help');
const {createWeb} = require('../src/web');
const {createWebAI} = require('../src/web-ai');

function bot(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'timmy-help-'));
    const app = buildBot({store:new Store(dir),ai:{available:false}});
    t.after(async () => {await app.shutdown(); fs.rmSync(dir,{recursive:true,force:true});});
    return app;
}

test('every registered prefix command, alias and slash path resolves to its documented entry', t => {
    const app = bot(t);
    const defs = app.definitions, slash = app.slashDefinitions();
    const full = catalog({definitions:defs,slashDefinitions:slash,ctx:{user:{id:'owner'},member:{roles:{cache:new Set(['ref'])}},
        guild:{id:'guild',ownerId:'owner'},channel:{}},cfg:{tsb:{refereeRole:'ref'}},ticket:{competitive:true},
        canShow:()=>true,canConfigure:()=>true,isAdmin:()=>true});
    const all = helpEntries(full);
    for (const d of defs) {
        assert.equal(typeof app.commands.get(d.name)?.handler,'function',d.name);
        for (const key of [d.name,...d.aliases]) {
            assert.equal(full.prefix.get(key).name,d.name,key);
            assert.equal(rank(all,'>'+key).best?.name,d.name,key);
        }
    }
    let paths = 0;
    for (const d of slash) {
        const subs = d.options.filter(o=>o.type===1);
        const groups=d.options.filter(o=>o.type===2);
        const nested=groups.flatMap(g=>g.options.map(o=>d.name+' '+g.name+' '+o.name));
        for (const name of subs.length||groups.length ? [...subs.map(o=>d.name+' '+o.name),...nested] : [d.name]) {
            paths++;
            const match = rank(all,'/'+name).best;
            assert.ok(match?.slash.some(s=>s.name===name),name);
        }
    }
    const publicIndex = publicCatalog(defs,slash), visible = helpEntries(publicIndex);
    for (const d of publicDefinitions(defs)) assert.ok(visible.some(e=>e.name===d.name),d.name);
    for (const name of ['setup','ban','ticketpanel','filtros','tsb swap','tsb score']) assert.ok(!visible.some(e=>e.name===name),name);
    assert.ok(!all.find(e=>e.name==='audiotest').slash.length);
    assert.deepEqual(all.find(e=>e.name==='serverpro').slash.map(s=>s.name),['server serverpro']);
    t.diagnostic(defs.length+' registered definitions, '+defs.reduce((n,d)=>n+d.aliases.length,0)+' aliases, '+slash.length+' slash roots, '+paths+' executable slash paths, '+visible.length+' public directory entries');
});

test('directory understands intent, aliases and TSB without suggesting unsupported paths', t => {
    const app = bot(t), list = helpEntries(publicCatalog(app.definitions,app.slashDefinitions()));
    for (const [q,name] of [['¿Cómo pongo música?','play'],['¿Cómo abro un ticket?','ticket'],['¿Cómo veo el top de TSB?','tsb top'],[',p','play'],['/tsb top','tsb top'],['vol','volume']]) {
        assert.equal(rank(list,q).best?.name,name,q);
    }
    assert.match(answerQuestion(list,'¿Cómo uso /tsb top?'),/>tsb top/);
    assert.doesNotMatch(answerQuestion(list,'¿Cómo uso /tsb top?'),/\/tsb top/);
    assert.equal(rank(list,'¿Cómo cambio posiciones del top?').best,null);
    assert.match(answerQuestion(list,'¿Cómo cambio posiciones del top?'),/árbitro.+prueba/);
    assert.doesNotMatch(answerQuestion(list,'¿Cómo cambio posiciones del top?'),/tsb swap/);
    assert.deepEqual(rank(list,'>inventado').items,[]);
    assert.deepEqual(rank(list,'>play','TSB').items,[]);
    assert.equal(answerQuestion(list,'pon música'),null);
    for (const q of ['¿Cuál era el comando para cambiar posiciones del top?', 'Timmy, dime qué comando uso para cambiar posiciones del top']) {
        assert.match(answerQuestion(list,q),/árbitro.+prueba/,q);
    }
    for (const q of ['¿Me puedes decir el comando para bajar el volumen?', 'Oye Timmy, recuérdame el comando para bajar volumen', '¿Cuál era el comando para bajar volumen?']) {
        assert.match(answerQuestion(list,q),/>volume/,q);
    }
    for (const q of ['Timmy baja el volumen', 'Timmy, puedes bajar el volumen', 'Timmy crea un rol staff']) assert.equal(answerQuestion(list,q),null,q);
});

test('asking about a command uses scoped help before music actions or a paid provider', async t => {
    const app=bot(t), cfg=app.store.guild('guild'); cfg.ai=true; cfg.prefix='!';
    const replies=[];
    app.music.control=async()=>assert.fail('help must not change the player');
    const ctx={guild:{id:'guild',ownerId:'other'},user:{id:'member'},member:{id:'member',roles:{cache:new Set()},permissions:new PermissionsBitField()},
        channel:{id:'text',isThread:()=>false},reply:async p=>{replies.push(typeof p==='string'?p:p.content);}};
    await app.execute(ctx,'ask',['¿Cómo','bajo','el','volumen?']);
    assert.match(replies.pop(),/!volume <0-100>/);
    const second = {...ctx,user:{id:'other-member'},member:{...ctx.member,id:'other-member'}};
    await app.execute(second,'ask',['¿Cómo','uso','!ban?']);
    assert.match(replies.pop(),/disponibles aquí/);
});

test('public HTTP directory answers without a session, JavaScript, or an AI provider', async t => {
    const app=bot(t);
    const web=createWeb({client:app.client,store:app.store,definitions:app.definitions,slashDefinitions:app.slashDefinitions(),
        env:{WEB_BASE_URL:'https://timmy.example'}});
    const {port}=await web.listen(0); t.after(()=>web.close());
    const base='http://127.0.0.1:'+port;
    const html=await (await fetch(base+'/commands?q='+encodeURIComponent('¿Cómo abro un ticket?'))).text();
    assert.match(html,/<section class="tm-dir-answer" aria-label="Respuesta de la guía"><h2>Cómo se usa<\/h2><p>[^<]+<\/p><code>&gt;ticket<\/code>/);
    assert.doesNotMatch(html,/id="cmd-(ban|ticketpanel|tsb-swap)"/);
    const empty=await (await fetch(base+'/commands?q=%3Cscript%3Edesconocido%3C%2Fscript%3E')).text();
    assert.match(empty,/0 resultados/); assert.doesNotMatch(empty,/<script>desconocido/);
    assert.equal((await fetch(base+'/command-search.js')).status,200);
});

test('web chat answers documented questions locally and checks generated command paths', async t => {
    const app=bot(t); let calls=0, reply='';
    const web=createWebAI({ai:{model:'test',provider:'openai',available:true,generate:async()=>{calls++;return {text:reply};}},
        directory:app.store.directory,env:{WEB_AI_ENABLED:'true'},definitions:app.definitions,slashDefinitions:app.slashDefinitions()});
    assert.match(await web.ask('a','¿Cómo pongo música?'),/>play/); assert.equal(calls,0);
    reply='Prueba /supermusica';
    assert.match(await web.ask('b','Hola'),/No puedo confirmar/);
    reply='Consulta /guia o usa /ask';
    assert.equal(await web.ask('c','Hola'),reply); assert.equal(calls,2);
});

test('flat TSB root resolves to the right help entry without inventing subcommands',t=>{
 const app=bot(t),list=helpEntries(publicCatalog(app.definitions,app.slashDefinitions()));
 assert.equal(rank(list,'/tsb accion:torneo').best?.name,'tsb torneo');
 assert.equal(rank(list,'/tsb accion:score').best,null);
 assert.equal(rank(list,'/tsb top').best?.name,'tsb top');
});
