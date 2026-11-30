'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Collection,ChannelType,PermissionsBitField}=require('discord.js');
const {P}=require('../src/permissions');
const {ChannelDialogue,parse,styled}=require('../src/channel-dialogue');
const admin=require('../src/admin-intent');
const G='110000000000000001',U='210000000000000001',B='210000000000000002',R='410000000000000001',C='310000000000000001';
function fixture(){
 const perms=new PermissionsBitField(P.Administrator),roles=new Collection(),channels=new Collection(),calls=[],messages=[],plans=[];
 const actor={id:U,permissions:perms},me={id:B,permissions:perms};
 const ch={id:C,name:'miembros',type:ChannelType.GuildText,permissionsFor:()=>perms,setName:async n=>{calls.push(n);ch.name=n;}};
 channels.set(C,ch);
 const guild={id:G,ownerId:U,members:{fetch:async()=>actor,fetchMe:async()=>me},roles:{fetch:async()=>roles,everyone:{permissions:new PermissionsBitField()}},channels:{fetch:async id=>id?channels.get(id):channels}};
 const ctx={guild,user:{id:U},channel:{id:C},source:{},reply:async p=>{messages.push(p);return{id:'msg'+messages.length};}};
 const service=new ChannelDialogue(),cfg={};
 const route=(text,replyId,who=U)=>service.route({...ctx,user:{id:who},source:replyId?{reference:{messageId:replyId}}:{}},cfg,text,{},async(_,raw)=>plans.push(admin.validate(raw)));
 return {route,ctx,cfg,calls,messages,plans,roles,ch};
}
test('exact screenshot sequence retains welcome name, resolves missing typed role and does not write before plan confirmation',async()=>{
 const {route,messages,plans,roles}=fixture();
 assert.equal(await route('hazme un canal de bienvenida'),true);
 assert.match(messages[0],/bienvenida/);
 assert.equal(await route('privado','wrong'),false);
 assert.equal(await route('privado','msg1'),true);
 assert.match(messages[1],/#bienvenida será privado/);
 assert.equal(await route('Timmy, crea un canal privado para @Miembros'),true);
 assert.match(messages[2],/todavía no existe/);
 assert.equal(plans.length,0);
 assert.equal(await route('creame un rol llamado miembros sin permisos','msg3'),true);
 assert.deepEqual(plans[0].actions,[{type:'create_role',name:'miembros',permissions:[]}]);
 roles.set(R,{id:R,name:'miembros',permissions:new PermissionsBitField(),managed:false});
 assert.equal(await route('Timmy, crea un canal privado para <@&'+R+'>'),true);
 assert.equal(plans[1].actions[0].name,'bienvenida');
 assert.deepEqual(plans[1].actions[0].access,[{role:R,permissions:['ViewChannel','ReadMessageHistory','SendMessages']}]);
});
test('rename recognizes typo astetic, changes only name on execution and detects stale preview',async()=>{
 const {route,ctx,cfg,calls,plans,ch}=fixture();
 assert.equal(await route('timmy modifica el canal <#'+C+'> por bienvenida con estilo de texto astetic'),true);
 const plan=plans[0];
 await admin.inspect(ctx,plan,cfg);
 assert.equal(calls.length,0);assert.match(admin.description(plan),/miembros.*✦・bienvenida/);
 const result=await admin.execute(ctx,plan,cfg);
 assert.equal(result.error,null);assert.deepEqual(calls,['✦・bienvenida']);
 const next=admin.validate({kind:'plan',actions:[{type:'rename_channel',channel:C,name:'reglas'}]});
 await admin.inspect(ctx,next,cfg);ch.name='changed';
 await assert.rejects(admin.execute(ctx,next,cfg),/nombre cambió/);
 assert.equal(calls.length,1);
});
test('questions, ambiguous edits, unsolicited followups and custom styles are bounded',async()=>{
 const {route}=fixture();
 assert.equal(parse('Timmy, cómo cambio el canal general por bienvenida'),null);
 assert.equal(parse('Timmy, cambia el canal general por bienvenida y elimina permisos'),null);
 assert.equal(parse('Timmy, cambia el canal general por bienvenida con estilo desconocido'),null);
 assert.equal(await route('privado','unknown'),false);
 assert.equal(styled('Reglas','gamer'),'⚔・reglas');
 assert.equal(styled('Reglas','minimalista'),'reglas');
});
