'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {renderPNG}=require('../src/score-image');
const {publishBoard}=require('../src/tournament-image');
const {transition,canManage}=require('../src/tournaments');
test('actual PNG: empty 15-slot registration, full bracket, champion',async()=>{
 const verified=()=>true,referee=true,uid='ref';
 let t=transition(null,'crear',{uid,verified,referee,args:['Copa HD','15','1000 Robux']});
 for(const stage of ['empty','full','running','finished']){
  if(stage==='full')for(let i=0;i<15;i++)t=transition(t,'unir',{uid:String(i),verified,referee:false});
  if(stage==='running')t=transition(t,'iniciar',{uid,verified,referee});
  if(stage==='finished')while(t.status==='running'){const i=t.rounds.at(-1).findIndex(m=>!m.winner);t=transition(t,'resultado',{uid,verified,referee,args:[String(i+1),'10-0']});}
  const png=await renderPNG({...t,identities:Object.fromEntries(t.players.map(p=>[p,{name:'Jugador '+p,avatar:null}]))},'tournament');
  assert.equal(png.readUInt32BE(16),stage==='empty'||stage==='full'?1100:1460);
  assert.ok(png.length>1000&&png.length<3*1024*1024);
 }
});
test('panel edits same message, removes old attachment and only recreates on unknown message',async()=>{
 let edits=0,sends=0;
 const old={id:'msg',author:{id:'bot'},edit:async p=>{edits++;assert.deepEqual(p.attachments,[]);}};
 const ctx={guild:{client:{user:{id:'bot'}}},channel:{messages:{fetch:async()=>old},send:async()=>{sends++;return {id:'new'};}}};
 assert.equal((await publishBoard(ctx,{messageId:'msg'},{files:[]})).id,'msg');assert.equal(edits,1);assert.equal(sends,0);
 ctx.channel.messages.fetch=async()=>{throw Object.assign(Error('missing'),{code:10008});};
 assert.equal((await publishBoard(ctx,{messageId:'msg'},{})).id,'new');assert.equal(sends,1);
 ctx.channel.messages.fetch=async()=>{throw Error('network');};await assert.rejects(publishBoard(ctx,{messageId:'msg'},{}));assert.equal(sends,1);
});
test('tournament authority accepts configured staff, mod, admin and referee but not ordinary members',()=>{
 const guild={id:'g',ownerId:'owner'},cfg={tsb:{refereeRole:'ref'},staffPolicy:{mode:'audit',staff:['staff'],mod:'mod',admin:'admin'}};
 const member=role=>({id:'u',roles:{cache:new Set([role])},permissions:{has:()=>false}});
 for(const r of ['staff','mod','admin','ref'])assert.equal(canManage(member(r),guild,cfg),true);
 assert.equal(canManage(member('member'),guild,cfg),false);
 assert.equal(canManage({...member('member'),id:'owner'},guild,cfg),true);
});
