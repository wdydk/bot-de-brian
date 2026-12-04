'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {questions,request,panelPayload,form,reasons,ExtraTickets}=require('../src/extra-tickets');
const {Tickets}=require('../src/tickets');
const {canShow}=require('../src/access');
const {P}=require('../src/permissions');
const id='11111111-1111-4111-8111-111111111111';
const d={title:'Reportes',purpose:'Reporta una infracción',questions:['¿Qué pasó?','¿Quién?']};
test('extra ticket intent is addressed and does not capture normal tickets',()=>{
 assert.equal(request('Timmy crea un ticket extra','123'),true);
 assert.equal(request('Timmy configura tickets personalizados','123'),true);
 assert.equal(request('crea un ticket extra','123'),false);
 assert.equal(request('Timmy crea un ticket','123'),false);
 assert.equal(request('<@999> crea un ticket extra','123'),false);
});
test('questions validate before building a Discord modal',()=>{
 assert.deepEqual(questions(' ¿Qué pasó? \n\n¿Quién? '),d.questions);
 assert.throws(()=>questions(''));
 assert.throws(()=>questions('1\n2\n3\n4'));
 assert.throws(()=>questions('x'.repeat(46)));
 const modal=form(id,d).toJSON();
 assert.equal(modal.components.length,2);
 assert.equal(modal.components[0].components[0].custom_id,'q0');
});
test('preview cannot open tickets; publication carries the isolated panel ID',()=>{
 assert.equal(panelPayload(id,d,true).components[0].toJSON().components[0].disabled,true);
 assert.equal(panelPayload(id,d).components[0].toJSON().components[0].disabled,false);
 assert.equal(panelPayload(id,d).components[0].toJSON().components[0].custom_id,'tm:extra:open:'+id);
});
test('extra ticket staff cannot inherit the normal support role or ManageChannels',()=>{
 const guild={id:'guild',ownerId:'owner'};
 const cfg={supportRole:'normal'};
 const ticket={guildId:guild.id,ownerId:'author',extraPanelId:id,supportRole:'extra'};
 const member=(uid,roles,permissions=[])=>({id:uid,guild,roles:{cache:new Set(roles)},permissions:{has:p=>permissions.includes(p)}});
 for(const m of [member('other',['normal']),member('other',['normal'],[P.ManageChannels]),member('other',['different'])]){
  assert.equal(Tickets.prototype.staff(m,cfg,ticket),false);
  assert.equal(canShow({name:'transcript'},{guild,member:m,user:{id:m.id},supportRole:'normal'},ticket),false);
 }
 for(const m of [member('staff',['extra']),member('owner',[]),member('admin',[],[P.Administrator])]){
  assert.equal(Tickets.prototype.staff(m,cfg,ticket),true);
  assert.equal(canShow({name:'transcript'},{guild,member:m,user:{id:m.id}},ticket),true);
 }
 assert.equal(Tickets.prototype.staff(member('normal',['normal']),cfg,{}),true);
});

test('ticket select menu includes custom reasons and selected color',()=>{
 const p=panelPayload(id,{...d,reasons:['Reporte','Soporte'],style:'elegant',color:'green'});
 const menu=p.components[0].toJSON().components[0];
 assert.equal(menu.type,3);
 assert.equal(menu.placeholder,'Selecciona el motivo');
 assert.deepEqual(menu.options.map(o=>o.label),['Reporte','Soporte']);
 assert.equal(p.embeds[0].color,0x57f287);
 assert.equal(form(id,{...d,reasons:['Reporte','Soporte']},1).toJSON().custom_id,'tm:extra:form:'+id+':1');
 assert.deepEqual(reasons('','Reportes'),['Reportes']);
 assert.throws(()=>reasons('Soporte\nsoporte','X'));
 const studio=new ExtraTickets({},{}),draft={...d,reasons:['Soporte'],color:'green',style:'elegant'};
 assert.ok(studio.view(id,draft).components.length<=5);
 assert.equal(studio.designView(id,draft).components[0].toJSON().components[0].disabled,true);
});
