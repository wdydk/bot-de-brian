'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/core');
const { buildBot } = require('../index');
const { P } = require('../src/permissions');
const { PermissionsBitField, Collection } = require('discord.js');
test('play offers Spotify to the listener when no voice recording exists and never starts their device automatically', async t => {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-play-link-'));
    const app=buildBot({store:new Store(dir)});
    const oldEnabled=process.env.WEB_ENABLED,oldOrigin=process.env.WEB_BASE_URL;
    process.env.WEB_ENABLED='true';process.env.WEB_BASE_URL='https://timmy.example';
    t.after(async()=>{
        if(oldEnabled===undefined)delete process.env.WEB_ENABLED;else process.env.WEB_ENABLED=oldEnabled;
        if(oldOrigin===undefined)delete process.env.WEB_BASE_URL;else process.env.WEB_BASE_URL=oldOrigin;
        await app.shutdown();fs.rmSync(dir,{recursive:true,force:true});
    });
    const replies=[],deviceCalls=[],id='5DdWTn9Snp801vg4bm0EXP';
    const ctx={guild:{id:'123456789012345678',ownerId:'owner'},member:{id:'owner',permissions:new PermissionsBitField()},
        user:{id:'owner'},channel:{id:'c'},reply:async payload=>replies.push(payload)};
    app.music.access=async()=>{};
    app.music.online.lookup=async()=>null;
    app.music._connect=async()=>assert.fail('Unexpected voice connection');
    app.music.catalog.ready=()=>true;
    app.music.catalog.playOnDevice=async(user,uri)=>deviceCalls.push([user,uri]);
    await app.execute(ctx,'play',['https://open.spotify.com/intl-es/track/'+id+'?si=sharing']);
    const buttons=replies[0].components[0].toJSON().components;
    assert.equal(buttons.find(b=>b.label==='Abrir en Spotify').url,'https://open.spotify.com/track/'+id);
    assert.equal(buttons.some(b=>b.label==='Music Center'),false);
    const button=buttons.find(b=>b.label==='Reproducir en mi Spotify');
    assert.ok(button);assert.deepEqual(deviceCalls,[]);
    assert.doesNotMatch(replies[0].content,/iniciada|añadid[ao] a la cola/i);
    const interaction={isButton:()=>true,customId:button.custom_id,user:{id:'listener'},deferReply:async()=>{},editReply:async()=>{}};
    for(const listener of app.client.listeners('interactionCreate'))await listener.call(app.client,interaction);
    assert.deepEqual(deviceCalls,[['listener','spotify:track:'+id]]);
    app.music.catalog.ready=()=>false;
    const member={...ctx,member:{id:'someone',permissions:new PermissionsBitField()},user:{id:'someone'}};
    await app.execute(member,'p',['amor','como','estas?','yeyo']);
    assert.match(replies[1].content,/grabación única/);
    const links=replies[1].components[0].toJSON().components;
    assert.equal(links.length,1);
    assert.equal(links[0].url,'https://open.spotify.com/search/amor%20como%20estas%3F%20yeyo');
});
test('menú slash completo con permisos por acción y nombres válidos', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-commands-'));
    const app = buildBot({ store: new Store(dir) });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    const defs = app.slashDefinitions();
    assert.ok(defs.length > 40 && defs.length <= 100);
    assert.ok(defs.some(d => d.name === 'musicdiag'));
    const music=defs.find(d=>d.name==='musica');
    assert.equal(music.options.find(o=>o.name==='dj').options[0].type,8);
    const tournament=defs.find(d=>d.name==='tsb').options;
    assert.deepEqual(tournament.map(o=>o.name),['accion','operacion']);
    assert.deepEqual(tournament[0].choices.map(c=>c.value),['torneo','score']);
    assert.equal(tournament[1].choices.length,10);
    assert.ok(tournament[1].choices.some(c=>c.value==='trasladar'));
    assert.equal(defs.find(d=>d.name==='ticketsetup').options[0].type,7);
    // Discovery metadata changes must preserve command routing and all option values.
    const media=defs.find(d=>d.name==='media');
    assert.equal(media.description,'Edita imágenes y videos, crea GIF y stickers, y ajusta fondos');
    assert.deepEqual(media.options.map(o=>o.name),['accion','archivo','efecto','segundos','fondo']);
    assert.deepEqual(media.options[0].choices.map(c=>c.value),['gif','mp4','sticker','compress','background','speechbubble']);
    assert.equal(media.options[1].type,11);
    assert.deepEqual(media.options[2].choices.map(c=>c.value),['normal','shake','zoom','rotate','bounce','flash','reverse']);
    assert.deepEqual(media.options[4].choices.map(c=>c.value),['auto','white','black','green','blue']);
    assert.equal(media.options[4].choices.find(c=>c.value==='black').name,'Oscuro (#000000)');
    assert.deepEqual(media.contexts,[0,1]);
    const ticket=defs.find(d=>d.name==='ticket');
    assert.equal(ticket.description,'Consulta el panel de soporte');
    assert.deepEqual(ticket.options,[]);
    assert.deepEqual(ticket.contexts,[0]);
    assert.ok(app.definitions.find(d=>d.name==='ticket').aliases.includes('tickets'));
    assert.equal(ticket.default_member_permissions,null);
    assert.ok(!defs.some(d=>d.name==='play'||d.name==='djrole'));
    assert.equal(defs.some(d => d.name === 'lavalinkdiag'), false);
    assert.ok(app.definitions.find(d => d.name === 'musicdiag').aliases.includes('lavalinkdiag'));
    assert.equal(new Set(defs.map(d => d.name)).size, defs.length);
    for (const d of defs) {
        assert.match(d.name, /^[a-z0-9_-]{1,32}$/);
        assert.ok(d.description.length <= 100);
        let optional = false;
        for (const option of d.options) {
            if (!option.required) optional = true;
            if (optional) assert.ok(!option.required);
        }
    }
    function validateOptions(options,path){
        assert.ok(options.length<=25,path);
        assert.equal(new Set(options.map(o=>o.name)).size,options.length,path);
        let optional=false;
        for(const o of options){
            const label=path+' '+o.name;
            assert.notEqual(o.name,'opciones',label);
            assert.match(o.name,/^[a-z0-9_-]{1,32}$/);
            assert.ok(o.description.length>0&&o.description.length<=100,label);
            if(o.type===1||o.type===2){validateOptions(o.options||[],label);continue;}
            if(!o.required)optional=true;
            if(optional)assert.equal(Boolean(o.required),false,label);
            if(o.choices){assert.ok([3,4,10].includes(o.type)&&o.choices.length<=25,label);}
            if(o.channel_types)assert.equal(o.type,7,label);
        }
    }
    for(const d of defs)validateOptions(d.options,'/'+d.name);
    for(const [name,field,type] of [['autorole','rol',8],['autoreact','frase',3],['automod','estado',3],['welcome','canal',7],['color','usuario',6],['color','rol',8]]){
        assert.equal(defs.find(d=>d.name===name).options.find(o=>o.name===field).type,type,name);
    }
    assert.equal(defs.find(d => d.name === 'ban').default_member_permissions, P.Administrator.toString());
    assert.equal(defs.find(d => d.name === 'snipe').default_member_permissions, null);
    assert.ok(defs.find(d => d.name === 'ask').contexts.includes(1));
});
test('modal de ticket genera JSON válido sin exceder etiquetas', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-ticket-'));
    const app = buildBot({ store: new Store(dir) });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    let data;
    app.store.patchGuild('g',{ticketPanelChannel:'c',ticketPanelMessage:'m'});
    await app.tickets.handle({ customId: 'tm:ticket:open', guild: { id: 'g' }, guildId:'g',channelId:'c',message:{id:'m'},isStringSelectMenu: () => true,
        values: ['soporte'], showModal: async modal => { data = modal.toJSON(); } });
    assert.ok(data.components[0].components[0].label.length <= 45);
});
test('el despachador impide banear a quien solo gestiona mensajes', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-dispatch-'));
    const app = buildBot({ store: new Store(dir) });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    let called = false;
    const ctx = { guild: { id: 'g', members: { fetch: async () => { called = true; } } },
        member: { permissions: new PermissionsBitField([P.ManageMessages]) }, user: { id: 'u' },
        channel: { id: 'c', isThread: () => false }, reply: async () => {} };
    await assert.rejects(app.execute(ctx, 'ban', ['12345678901234567', 'test']));
    assert.equal(called, false);
});
test('un miembro ajeno no puede cerrar el ticket ni por prefijo ni por botón', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timmy-close-'));
    const app = buildBot({ store: new Store(dir) });
    t.after(async () => { await app.shutdown(); fs.rmSync(dir, { recursive: true, force: true }); });
    app.store.data.tickets.c = { guildId: 'g', ownerId: 'owner' };
    const member = { id: 'other', roles: { cache: new Collection() }, permissions: new PermissionsBitField() };
    const guild = { id: 'g', members: { fetch: async () => member } };
    const ctx = { guild, member, user: { id: 'other' }, channel: { id: 'c' }, reply: async () => { throw Error('Should not reply'); } };
    await assert.rejects(app.execute(ctx, 'close', []), /Solo el autor/);
    await assert.rejects(app.tickets.handle({ customId: 'tm:ticket:close', guild, guildId: 'g', channelId: 'c', user: { id: 'other' },
        isStringSelectMenu: () => false, isModalSubmit: () => false, isButton: () => true }), /Solo el autor/);
});

test('natural volume requests execute the real music action, including >ask, and never report a false success',async t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-ai-volume-'));
    const app=buildBot({store:new Store(dir),ai:{available:false}});
    t.after(async()=>{await app.shutdown();fs.rmSync(dir,{recursive:true,force:true});});
    app.store.guild('g').ai=true;
    let applied=.55;const replies=[];
    const session={volume:.55,current:{resource:{volume:{setVolume(v){applied=v;}}}},queue:[]};
    app.music.control=async()=>session;
    const ctx=user=>({guild:{id:'g'},member:{id:user,permissions:new PermissionsBitField()},user:{id:user},
        channel:{id:'c',isThread:()=>false},reply:async value=>{replies.push(value);return{id:'response'};}});
    assert.equal(await app.tryMusicRequest(ctx('one'),'volume 19'),true);
    assert.equal(applied,.19);assert.equal(session.volume,.19);assert.equal(replies.at(-1),'Volumen: 19%.');
    assert.equal(await app.tryMusicRequest(ctx('two'),'ponme volume 10'),true);
    assert.equal(applied,.1);assert.equal(replies.at(-1),'Volumen: 10%.');
    await app.execute(ctx('three'),'ask',['volume','30']);
    assert.equal(applied,.3);assert.equal(replies.at(-1),'Volumen: 30%.');
    await app.tryMusicRequest(ctx('four'),'volume 101');
    assert.equal(applied,.3);assert.match(replies.at(-1),/0 al 100/);
    app.music.control=async()=>{throw Error('DJ denied');};
    const before=replies.length;
    await assert.rejects(app.tryMusicRequest(ctx('five'),'volume 20'),/DJ denied/);
    assert.equal(applied,.3);assert.equal(replies.length,before);
    app.music.control=async()=>session;
    session.current.resource.volume.setVolume=()=>{throw Error('decoder unavailable');};
    await assert.rejects(app.tryMusicRequest(ctx('six'),'volume 25'),/decoder unavailable/);
    assert.equal(session.volume,.3);assert.equal(replies.length,before);
});
test('named track proposals preserve exact title and follow-up is scoped to author and reply',async t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-ai-context-'));
    const app=buildBot({store:new Store(dir),ai:{available:false}});
    t.after(async()=>{await app.shutdown();fs.rmSync(dir,{recursive:true,force:true});});
    app.store.guild('g').ai=true;const replies=[],played=[];
    app.music.play=async(ctx,query)=>{played.push(query);return {title:query,requestStatus:'started'};};
    const ctx=(user,reference)=>({guild:{id:'g'},member:{id:user,permissions:new PermissionsBitField()},user:{id:user},
        channel:{id:'c',isThread:()=>false},source:reference?{reference:{messageId:reference}}:undefined,
        reply:async value=>{replies.push(value);return{id:'track-proposal'};}});
    assert.equal(await app.tryMusicRequest(ctx('one'),'ponme KUCHUBURANKO\nPlastic Tree'),true);
    assert.match(replies.at(-1).content,/KUCHUBURANKO Plastic Tree/);
    assert.equal(played.length,0);
    await app.tryMusicRequest(ctx('other','track-proposal'),'ponla para escucharla');
    assert.match(replies.at(-1),/No tengo una canción identificada/);
    assert.equal(played.length,0);
    await app.tryMusicRequest(ctx('one','track-proposal'),'ponla para escucharla');
    assert.deepEqual(played,['KUCHUBURANKO Plastic Tree']);
    assert.match(replies.at(-1),/Reproducción iniciada/);
});
