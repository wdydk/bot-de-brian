'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseAdminBuild}=require('../src/admin-build');
const {Competitive,state,standings}=require('../src/competitive');
const {P}=require('../src/permissions');
test('compound staff instructions and voice-specific permissions are recognized',()=>{
    const opts={botId:'123',requireAddress:true};
    assert.deepEqual(parseAdminBuild('<@123> créame un canal privado llamado staff y créame un role llamado staff y que tenga permisos de staff • Gestionar mensajes (borrar mensajes inapropiados o spam). • Acceso a canales de staff y reportes. • Evitar expulsiones o baneos directos al inicio.',opts),{kind:'staff',channel:'staff',role:'staff'});
    assert.deepEqual(parseAdminBuild('Timmy creame un role llamado vc perm que tenga permisos de mutear o expulsar a gente de un vc',opts),{kind:'voice',role:'vc perm'});
    assert.equal(parseAdminBuild('Timmy creame un role llamado vc perm que tenga permisos de mutear o expulsar a gente de un vc y banear',opts),null);
    assert.equal(parseAdminBuild('creame un role llamado vc perm que tenga permisos de mutear o expulsar a gente de un vc',opts),null);
});
test('competition: profile registration is separate from referee-controlled positions and rank history',async()=>{
    const a='210000000000000001',b='210000000000000002',ref='210000000000000003';
    const cfg={tsb:{enabled:true,refereeRole:'ref'}};
    const store={guild:()=>cfg,patchGuild:(id,changes)=>Object.assign(cfg,changes)};
    const ids={[a]:'1001',[b]:'1002'};
    const roblox={linked:uid=>ids[uid]?{roblox:ids[uid]}:null,profile:async id=>({name:'Player'+id}),avatars:async()=>new Map([['1001','https://tr.rbxcdn.com/test.png']])};
    const guild={id:'110000000000000001',name:'Test',ownerId:'owner',members:{fetch:async({user})=>({id:user,roles:{cache:new Set(user===ref?['ref']:[])},permissions:{has:()=>user==='owner'}})}};
    const c=new Competitive(store,roblox);
    const ctx=uid=>({guild,user:{id:uid},reply:async()=>{}});
    const details={displayName:'Player',host:'Miami, Florida',country:'CO'};
    await assert.rejects(c.saveProfile(ctx(ref),details),/verifica/);
    await c.run(ctx(a),['join']);
    assert.equal(Object.keys(state(cfg).players).length,0);
    await c.saveProfile(ctx(a),details);await c.saveProfile(ctx(b),details);
    assert.equal(standings(state(cfg)).length,0);
    await assert.rejects(c.run(ctx(a),['add','1',a]),/árbitro/);
    await assert.rejects(c.run(ctx('owner'),['add','1',a]),/árbitro/);
    await c.run(ctx(ref),['add','2','Player1001']);
    await c.run(ctx(ref),['add','1',b]);
    await assert.rejects(c.run(ctx(ref),['add','1',a]),/ocupado/);
    assert.equal(standings(state(cfg))[0][0],b);
    await assert.rejects(c.run(ctx(a),['phase','2','mid','weak',a]),/árbitro/);
    await c.run(ctx(ref),['phase','2','mid','weak',a]);
    await c.run(ctx(ref),['phase','1','low','strong',a]);
    assert.equal(cfg.tsb.players[a].rankHistory.length,2);
    assert.equal(cfg.tsb.players[a].rankHistory[1].referee,ref);
    await c.saveProfile(ctx(a),{...details,displayName:'Updated'});
    assert.equal(cfg.tsb.players[a].phase,1);
    assert.equal(cfg.tsb.players[a].position,2);
    assert.equal(cfg.tsb.players[a].rankHistory.length,2);
    const embeds=await c.renderBoard(state(cfg),'Test');
    assert.equal(embeds.length,10);
    assert.match(embeds[1].data.description,/Miami, Florida/);
    assert.equal(embeds[1].data.thumbnail.url,'https://tr.rbxcdn.com/test.png');
    assert.match((await c.profileCard(ctx(a),a)).data.fields.find(f=>f.name==='Historial de rango').value,/weak/i);
    await assert.rejects(c.run(ctx(a),['score',a,b,'10-7']),/árbitro/);
    await c.run(ctx(ref),['score',a,b,'10-7']);
    assert.equal(cfg.tsb.players[a].wins,1);
    assert.equal(cfg.tsb.players[b].losses,1);
    assert.equal(cfg.tsb.matches.length,1);
    await assert.rejects(c.run(ctx(ref),['score',a,b,'5-5']),/empate/);
    await c.run(ctx(ref),['remove',b]);
    assert.equal(cfg.tsb.players[b].position,null);
    assert.equal(cfg.tsb.players[b].losses,1);
    ids[a]='2001';
    await assert.rejects(c.run(ctx(ref),['score',a,b,'10-7']),/vinculada/);
    assert.equal(standings(c.verified(state(cfg))).length,0);
    await c.run(ctx(a),['leave']);
    assert.equal(cfg.tsb.players[a],undefined);
    assert.equal(cfg.tsb.matches.length,0);
});
test('profile form accepts optional country and availability, not ranks',()=>{
    const {details,regions}=require('../src/competitive-profile');
    assert.deepEqual(details('Test','co','no disponible'),{displayName:'Test',country:'CO',status:'No disponible'});
    assert.throws(()=>details('Test','ZZ'),/país/);
    assert.throws(()=>details('Test','US','Phase 0'),/Estado/);
    assert.ok(regions.every(x=>x.length<=25));
});

test('profile wizard verifies bio before saving and cannot be used by another member',async()=>{
    const {ProfileSetup}=require('../src/competitive-profile');
    const uid='210000000000000001',gid='110000000000000001';
    let linked=null,pending=null,saved=null,verified=false;
    const guild={id:gid,members:{fetch:async({user})=>({id:user})}};
    const competitive={store:{guild:()=>({tsb:{enabled:true}})},profileCard:async()=>null,saveProfile:async(ctx,d)=>{assert.equal(ctx.user.id,uid);assert.ok(verified);saved=d;return d;}};
    const roblox={linked:()=>linked,beginBio:async()=>{pending={code:'TEST-CODE'};return {id:'42',name:'Test',...pending};},bioPending:{get:()=>pending},verifyBio:async()=>{verified=true;linked={roblox:'42'};return {id:'42'};}};
    const setup=new ProfileSetup(competitive,roblox,{guilds:{cache:new Map([[gid,guild]])}});
    let start;await setup.open({guild,user:{id:uid},reply:async p=>{start=p;}});
    const initial=start.components[0].components[0].data.custom_id;
    const base=initial.slice(0,initial.lastIndexOf(':')+1);
    let result,modal;
    const i=(action,kind,user=uid,extra={})=>({customId:base+action,guild,user:{id:user},isButton:()=>kind==='button',isModalSubmit:()=>kind==='modal',isStringSelectMenu:()=>kind==='select',reply:async p=>{result=p;},update:async p=>{result=p;},deferUpdate:async()=>{},editReply:async p=>{result=p;},showModal:async p=>{modal=p;},...extra});
    await setup.handle(i('here','button','210000000000000002'));
    assert.match(result.content,/otra persona/);
    await setup.handle(i('here','button'));
    assert.equal(modal.data.title,'Configurar perfil TSB');
    await setup.handle(i('form','modal',uid,{fields:{getTextInputValue:k=>({display:'Tester',country:'CO',status:'disponible',roblox:'Test'})[k]}}));
    await setup.handle(i('region0','select',uid,{values:['Miami, Florida']}));
    assert.match(result.embeds[0].data.description,/TEST-CODE/);
    assert.equal(saved,null);
    await setup.handle(i('verify','button'));
    assert.deepEqual(saved,{displayName:'Tester',country:'CO',status:'Disponible',host:'Miami, Florida'});
    assert.match(result.content,/Perfil guardado/);
});

test('al desvincular Roblox, un árbitro puede retirar el puesto por ID de Discord sin alterar resultados',async()=>{
    const a='210000000000000001',b='210000000000000002',ref='210000000000000003';
    const first={position:1,roblox:'100',username:'Anterior',wins:4,losses:2,rankHistory:[{phase:1}]};
    const second={position:null,roblox:'101',username:'Nuevo'};
    const cfg={tsb:{enabled:true,refereeRole:'r',players:{[a]:first,[b]:second},matches:[{a,b,winner:a}]}};
    const store={guild:()=>cfg,patchGuild:(_,changes)=>Object.assign(cfg,changes)};
    const c=new Competitive(store,{linked:uid=>uid===a?null:{roblox:'101'},avatars:async()=>new Map()});
    const ctx=user=>({guild:{id:'g',members:{fetch:async()=>({roles:{cache:new Set(user===ref?['r']:[])}})}},user:{id:user},reply:async()=>{}});
    const card=(await c.renderBoard(cfg.tsb,'Servidor'))[0].data.description;
    assert.match(card,/Reservado/);
    assert.doesNotMatch(card,/Anterior|Vacante/);
    await assert.rejects(c.run(ctx(b),['remove',a]),/árbitro/);
    await assert.rejects(c.run(ctx(ref),['add','1',b]),/ocupado/);
    await assert.rejects(c.run(ctx(ref),['add','2',a]),/vinculación/);
    await assert.rejects(c.run(ctx(ref),['remove','Anterior']),/ID de Discord/);
    await c.run(ctx(ref),['remove',a]);
    assert.deepEqual(cfg.tsb.players[a],{...first,position:null});
    assert.deepEqual(cfg.tsb.matches,[{a,b,winner:a}]);
    await c.run(ctx(ref),['add','1',b]);
    assert.equal(cfg.tsb.players[b].position,1);
});

function recoveryFixture(t) {
    const old={id:'cup',name:'Torneo',channelId:'old',messageId:'old-board',players:['p','q'],rounds:[[{a:'p',b:'q'}]],status:'running'};
    const cfg={tsb:{enabled:true,refereeRole:'ref'},tsbTournament:structuredClone(old),tsbTournamentHistory:[{id:'prior'}]};
    const store={guild:()=>cfg,patchGuild:(_,changes)=>Object.assign(cfg,changes)};
    const competitive=new Competitive(store,{});
    const guild={id:'g',ownerId:'owner',members:{
        fetch:async({user})=>({id:user,roles:{cache:new Set([user])},permissions:{has:()=>user==='admin'}}),
        fetchMe:async()=>({id:'bot'})
    },channels:{cache:new Map([['old',{id:'old'}]]),fetch:async(id,options)=>{
        assert.equal(id,'old');assert.equal(options.force,true);
        throw Object.assign(new Error('canal eliminado'),{code:10003});
    }}};
    t.mock.method(require('../src/tournament-image'),'imagePayload',async (_,tournament)=>({title:tournament.name}));
    const sent=[],deleted=[];
    const channel={id:'new',isTextBased:()=>true,permissionsFor:()=>({has:()=>true}),
        send:async data=>{sent.push(data);return {id:'new-board',url:'https://example.test',delete:async()=>deleted.push('new-board')};}};
    const ctx=(uid='owner')=>({guild,channel,user:{id:uid},reply:async data=>data});
    const run=(uid,sub='trasladar',args=['CONFIRMAR'])=>competitive.run(ctx(uid),['torneo',sub,...args]);
    return {guild,ctx,run,cfg,old,sent,deleted,competitive,store,channel};
}

test('solo el dueño puede recuperar un torneo huérfano y Discord debe confirmar la eliminación',async t=>{
    const {guild,run,cfg,old,sent}=recoveryFixture(t);
    for(const user of ['admin','ref','member']) {
        await assert.rejects(run(user));
        await assert.rejects(run(user,'cancelar'));
        await assert.rejects(run(user,'ver',[]));
    }
    await assert.rejects(run('owner','trasladar',[]),/CONFIRMAR/);
    await assert.rejects(run('owner','cancelar',['CONFIRMAR','extra']),/CONFIRMAR/);
    for(const reply of [{id:'old'},null,new Error('red'),Object.assign(Error('permisos'),{code:50001,status:403}),Object.assign(Error('mensaje borrado'),{code:10008})]){
        guild.channels.fetch=async()=>{if(reply instanceof Error)throw reply;return reply;};
        await assert.rejects(run('owner'));
        await assert.rejects(run('owner','cancelar'));
    }
    assert.deepEqual(cfg.tsbTournament,old);
    assert.equal(sent.length,0);
    delete cfg.tsbTournament.channelId;
    await assert.rejects(run('member','ver',[]),/dueño/);
    assert.equal(sent.length,0);
});

test('el traslado conserva el cuadro y rechaza mensajes y formularios del canal anterior',async t=>{
    const {run,cfg,old,sent,ctx,competitive,channel}=recoveryFixture(t);
    const permissions=channel.permissionsFor;
    channel.permissionsFor=()=>({has:()=>false});
    await assert.rejects(run('owner'),/Adjuntar archivos/);
    channel.permissionsFor=permissions;
    await run('owner');
    assert.equal(sent.length,1);
    assert.deepEqual(cfg.tsbTournament,{...old,channelId:'new',messageId:'new-board'});
    assert.deepEqual(cfg.tsbTournamentHistory,[{id:'prior'}]);
    const stale={...ctx(),source:{isButton:()=>true,message:{id:old.messageId}}};
    await assert.rejects(competitive.run(stale,['torneo','unir',old.id]),/panel anterior/);
    await assert.rejects(competitive.run(ctx(),['torneo','cancelar','CONFIRMAR'],{expectedTournament:{id:'cup',channelId:'old',round:1}}),/cambió/);
    assert.equal(cfg.tsbTournament.status,'running');
});

test('el dueño puede cancelar sin publicar el cuadro y un traslado fallido retira el tablero nuevo',async t=>{
    const {run,cfg,old,sent,deleted,store}=recoveryFixture(t);
    await run('owner','cancelar');
    assert.deepEqual(cfg.tsbTournament,{...old,status:'cancelled'});
    assert.equal(sent.length,0);
    cfg.tsbTournament=old;
    store.patchGuild=()=>{throw Error('fallo al guardar');};
    await assert.rejects(run('owner'),/fallo al guardar/);
    assert.deepEqual(deleted,['new-board']);
    assert.equal(cfg.tsbTournament.channelId,'old');
});
