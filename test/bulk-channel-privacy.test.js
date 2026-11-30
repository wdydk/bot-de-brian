'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,PermissionsBitField,ChannelType,OverwriteType}=require('discord.js');
const {P}=require('../src/permissions');
const {request,inspect,execute,BulkPrivacy}=require('../src/bulk-channel-privacy');
const G='110000000000000001', OWNER='210000000000000001', BOT='210000000000000002', R='410000000000000001', OTHER='410000000000000002';
const id=n=>String(310000000000000000n+BigInt(n));
function fixture(){
 const bits=x=>new PermissionsBitField(x),calls=[],messages=[];
 const everyone={id:G,name:'@everyone',permissions:bits([P.ViewChannel,P.SendMessages])},role={id:R,name:'Member',permissions:bits([]),editable:true,position:2},me={id:BOT,permissions:bits([P.Administrator]),roles:{highest:{comparePositionTo:r=>20-r.position}}},actor={id:OWNER,permissions:bits([P.Administrator])};
 const channels=new Collection(),g={id:G,ownerId:OWNER,roles:{everyone,fetch:async i=>i===R?role:null},members:{fetch:async()=>actor,fetchMe:async()=>me},channels:{fetch:async i=>i?channels.get(i):channels}};
 function channel(n,name,publicView=true,overwrites=[],type=ChannelType.GuildText,parentId=null){
  const cache=new Collection(overwrites.map(o=>[o.id,{...o,allow:bits(o.allow),deny:bits(o.deny)}]));
  const ch={id:id(n),name,type,parentId,permissionsFor:m=>m.id===G?bits(publicView?[P.ViewChannel]:[]):m.permissions,permissionOverwrites:{cache,set:async o=>{calls.push({id:id(n),o});}}};
  channels.set(ch.id,ch);return ch;
 }
 const normal=channel(1,'general',true,[{id:G,type:OverwriteType.Role,allow:0n,deny:P.SendMessages},{id:OTHER,type:OverwriteType.Role,allow:P.ViewChannel,deny:P.AttachFiles}]);
 channel(2,'staff-chat',false);
 channel(3,'moderation-logs',true);
 channel(4,'arena',true,[],ChannelType.GuildVoice);
 channel(5,'verification',true);
 channel(6,'private-room',false);
 channel(7,'secret-deny',true,[{id:R,type:OverwriteType.Role,allow:0n,deny:P.ViewChannel}]);
 channel(8,'staff',true,[],ChannelType.GuildCategory);
 channel(9,'notes',true,[],ChannelType.GuildText,id(8));
 const ctx={guild:g,user:{id:OWNER},channel:{id:normal.id},reply:async payload=>{messages.push(payload);return{id:'preview'};}};
 return {ctx,cfg:{staffPolicy:{},verification:{channelId:id(5)}},calls,messages,normal,role,channels};
}
test('routes the exact screenshot request and rejects ambiguity or instructions to remove access',()=>{
 const text='<@'+BOT+'> pon todos los canales existentes sean privados role a <@&'+R+'>';
 assert.deepEqual(request(text,{botId:BOT,requireAddress:true}),{roleId:R});
 assert.equal(request('Timmy, cómo hago todos los canales privados'),null);
 assert.ok(request('Timmy, haz todos los canales privados para <@&'+R+'> excepto general').problem);
 assert.ok(request('Timmy, pon todos los canales privados para <@&'+R+'> y <@&'+OTHER+'>').problem);
});
test('only eligible public channels change and all existing non-view permissions survive',async()=>{
 const {ctx,cfg,calls}=fixture(),plan=await inspect(ctx,cfg,R);
 assert.deepEqual(plan.targets.map(t=>t.id),[id(1),id(4)]);
 assert.equal(calls.length,0);
 const result=await execute(ctx,cfg,plan);assert.equal(result.error,null);assert.deepEqual(result.done,[id(1),id(4)]);
 const o=calls[0].o;
 assert.equal(o.find(x=>x.id===G).deny,P.ViewChannel|P.SendMessages);
 assert.equal(o.find(x=>x.id===R).allow,P.ViewChannel);
 assert.equal(o.find(x=>x.id===OTHER).allow,P.ViewChannel);
 assert.equal(o.find(x=>x.id===OTHER).deny,P.AttachFiles);
});
test('stale preview is rejected before mutation',async()=>{
 const {ctx,cfg,calls,normal}=fixture(),plan=await inspect(ctx,cfg,R);
 normal.permissionOverwrites.cache.get(G).deny.add(P.AddReactions);
 await assert.rejects(execute(ctx,cfg,plan),/cambiaron/);assert.equal(calls.length,0);
});
test('confirmation is bound to owner, guild, channel and exact preview reply; cancel and replay cannot apply',async()=>{
 const {ctx,cfg,calls,messages}=fixture(),service=new BulkPrivacy();
 await service.start(ctx,cfg,R);
 const token=messages[0].components[0].components[0].data.custom_id.split(':')[2];
 assert.equal(calls.length,0);
 assert.equal(service.replyToken({...ctx,source:{reference:{messageId:'wrong'}}},'confirmar'),null);
 const confirm=service.replyToken({...ctx,source:{reference:{messageId:'preview'}}},'confirmar');
 assert.deepEqual(confirm,{token,cancel:false});
 await assert.rejects(service.finish({...ctx,user:{id:OTHER}},cfg,token,false),/pertenece/);
 await service.finish(ctx,cfg,token,true);assert.equal(calls.length,0);
 await assert.rejects(service.finish(ctx,cfg,token,false),/caducó/);
 await service.start(ctx,cfg,R);
 const next=service.replyToken({...ctx,source:{reference:{messageId:'preview'}}},'confirmar');
 const result=await service.finish(ctx,cfg,next.token,false);assert.equal(result.done.length,2);
 await assert.rejects(service.finish(ctx,cfg,next.token,false),/caducó/);
});
