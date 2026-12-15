'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { ChannelType, PermissionsBitField } = require('discord.js');
const { Store } = require('../src/core');
const { P } = require('../src/permissions');
const { Tickets } = require('../src/tickets');

const guildId = '100000000000000001';
const channelId = '200000000000000001';
const categoryId = '200000000000000002';
const supportId = '300000000000000001';
const userId = '400000000000000001';
const staffId = '400000000000000002';
const botId = '400000000000000003';

function fixture(t) {
    const directory = mkdtempSync(join(tmpdir(),'ticket-design-'));
    t.after(()=>rmSync(directory,{recursive:true,force:true}));
    const store = new Store(directory);
    const tickets = new Tickets({user:{id:botId}},store,async()=>{});
    const guild = {id:guildId,name:'Comunidad',iconURL:()=>null};
    const member = {id:userId,user:{id:userId,username:'Miembro'},guild};
    return {directory,store,tickets,guild,member};
}

test('la vista previa del panel respeta variantes, botones y el diseño personalizado guardado', async t => {
    const {directory,store,tickets,guild,member} = fixture(t);
    const template = '{message: @everyone}$v{embed}$v{title: Centro personalizado}';
    store.patchGuild(guildId,{ticketTemplate:template,ticketStyle:'buttons'});
    const cfg = store.guild(guildId);
    const originalTheme = cfg.ticketPanelTheme;
    const custom = tickets.preview(member,cfg);
    assert.equal(custom.embeds[0].title,'Centro personalizado');
    assert.equal(custom.content,'@everyone');
    assert.deepEqual(custom.allowedMentions,{parse:[]});
    assert.ok(custom.components[0].components.every(control=>control.disabled));

    const selected = tickets.preview(member,cfg,{panelTheme:'guiado'});
    assert.equal(selected.embeds[0].title,'Centro de ayuda de Comunidad');
    assert.equal(selected.embeds[0].fields.length,2);
    assert.equal(cfg.ticketPanelTheme,originalTheme);
    assert.equal(cfg.ticketTemplate,template);
    store.patchGuild(guildId,{ticketPanelTheme:'guiado'});
    let posted;
    const channel = {id:channelId,guild,send:async payload=>{posted=payload;return {id:'500000000000000001'};}};
    await tickets.panel(channel,member);
    assert.deepEqual(posted.embeds,selected.embeds);
    assert.ok(posted.components[0].components.every(control=>!control.disabled));
    const saved = new Store(directory).guild(guildId);
    assert.equal(saved.ticketPanelTheme,'guiado');
    assert.equal(saved.ticketTemplate,template);
    assert.equal(tickets.preview(member,saved,{panelTheme:'personalizado'}).embeds[0].title,'Centro personalizado');
});

test('el ticket usa el diseño elegido al abrir y actualiza su estado al asignar', async t => {
    const {directory,store,tickets,guild,member} = fixture(t);
    store.patchGuild(guildId,{ticketCategory:categoryId,supportRole:supportId,ticketOpeningTheme:'guiado'});
    const sample = tickets.preview(member,store.guild(guildId),{target:'opening'});
    const edits = [], sent = [];
    const first = {id:'500000000000000001',edit:async payload=>edits.push(payload)};
    const channel = {id:channelId,send:async payload=>{sent.push(payload);return first;},messages:{fetch:async()=>first}};
    guild.channels = {
        fetch:async id=>id===categoryId ? {id,type:ChannelType.GuildCategory} : null,
        create:async()=>channel
    };
    guild.roles = {fetch:async id=>({id})};
    guild.members = {
        fetchMe:async()=>({id:botId,permissions:new PermissionsBitField(P.ManageChannels)}),
        fetch:async()=>({id:staffId,guild,permissions:new PermissionsBitField(P.ManageChannels)})
    };
    const summary = 'Necesito que el equipo revise mi solicitud.';
    await tickets.open({guild,user:member.user,fields:{getTextInputValue:()=>summary},editReply:async()=>{}},'soporte');
    const persisted = new Store(directory).data.tickets[channelId];
    assert.equal(persisted.openingTheme,'guiado');
    const preview = sample.embeds[0].toJSON();
    const opening = sent[0].embeds[0].toJSON();
    assert.equal(opening.color,preview.color);
    assert.equal(opening.title,preview.title);
    assert.equal(opening.fields.find(field=>field.name==='Solicitud').value,summary);
    assert.deepEqual(sent[0].allowedMentions,{users:[userId],roles:[supportId]});
    store.patchGuild(guildId,{ticketOpeningTheme:'compacto'});
    await tickets.handle({guild,guildId,channel,channelId,user:{id:staffId},customId:'tm:ticket:claim',
        isStringSelectMenu:()=>false,isButton:()=>true,isModalSubmit:()=>false,deferReply:async()=>{},editReply:async()=>{}});
    const updated = edits[0].embeds[0].toJSON();
    assert.equal(updated.color,opening.color);
    assert.equal(updated.fields.find(field=>field.name==='Estado').value,'IA pausada');
    assert.equal(updated.fields.find(field=>field.name==='Solicitud').value,summary);
});

test('abrir y enviar una solicitud exige el panel vigente y la misma pregunta', async t => {
    const {tickets,store,guild,member} = fixture(t);
    const panel = {id:'500000000000000001'};
    const settings = {ticketPanelChannel:channelId,ticketPanelMessage:panel.id,ticketCategory:categoryId,supportRole:supportId};
    const base = {guild,guildId,channelId,message:panel,user:member.user,isButton:()=>true,isStringSelectMenu:()=>false,
        isModalSubmit:()=>false,customId:'tm:ticket:open:soporte',showModal:async m=>{modal=m.toJSON();}};
    let modal, created = 0;
    await assert.rejects(tickets.handle(base), /panel actual/);
    store.patchGuild(guildId,settings);
    await assert.rejects(tickets.handle({...base,message:{id:'viejo'}}), /panel actual/);
    await assert.rejects(tickets.handle({...base,channelId:'otro'}), /panel actual/);
    await assert.rejects(tickets.handle({...base,customId:'tm:ticket:open',values:['soporte'],message:{id:'viejo'},isStringSelectMenu:()=>true}), /panel actual/);
    await tickets.handle(base);
    assert.ok(modal.custom_id.length <= 100);
    const submit = {...base,isButton:()=>false,isModalSubmit:()=>true,customId:modal.custom_id,
        fields:{getTextInputValue:()=>'Ayuda con el servidor'},deferReply:async()=>{},editReply:async()=>{}};
    await assert.rejects(tickets.handle({...submit,customId:'tm:ticket:form:soporte'}), /panel actual/);
    await assert.rejects(tickets.handle({...submit,channelId:'otro'}), /panel actual/);
    store.patchGuild(guildId,{ticketPanelMessage:'nuevo'});
    await assert.rejects(tickets.handle({...submit,message:{id:'nuevo'}}), /panel actual/);
    store.patchGuild(guildId,{...settings,ticketOptions:[{key:'soporte',label:'Soporte',question:'Otra pregunta'}]});
    await assert.rejects(tickets.handle(submit), /panel actual/);
    store.patchGuild(guildId,{ticketOptions:null});
    let swap = true;
    guild.channels={fetch:async id=>({id,type:ChannelType.GuildCategory}),create:async()=>{
        created++;
        return {id:'ticket',send:async()=>({id:'inicio'})};
    }};
    guild.roles={fetch:async id=>({id})};
    guild.members={fetchMe:async()=>{
        if(swap) store.patchGuild(guildId,{ticketPanelMessage:'nuevo'});
        return {id:botId,permissions:new PermissionsBitField(P.ManageChannels)};
    }};
    await assert.rejects(tickets.handle(submit), /panel actual/);
    assert.equal(created,0);
    swap=false;
    store.patchGuild(guildId,settings);
    await tickets.handle(submit);
    assert.equal(created,1);
    assert.equal(tickets.get('ticket').summary,'Ayuda con el servidor');
});

test('la tarjeta refleja el estado del servidor sin perder la pausa de soporte', async t=>{
    const {tickets,store,guild,member}=fixture(t);
    store.patchGuild(guildId,{ticketCategory:categoryId,supportRole:supportId,ticketOpeningTheme:'guiado',ai:false});
    const edits=[];
    const first={id:'500000000000000001',edit:async data=>edits.push(data)};
    const channel={id:channelId,send:async data=>{edits.push(data);return first;},messages:{fetch:async()=>first}};
    guild.channels={fetch:async id=>id===categoryId?{id,type:ChannelType.GuildCategory}:channel,create:async()=>channel};
    guild.roles={fetch:async id=>({id})};
    guild.members={fetchMe:async()=>({id:botId,permissions:new PermissionsBitField(P.ManageChannels)}),
        fetch:async()=>({id:staffId,permissions:new PermissionsBitField(P.ManageChannels)})};
    await tickets.open({guild,user:member.user,fields:{getTextInputValue:()=>'Necesito ayuda.'},editReply:async()=>{}},'soporte');
    const verify=(data,label,disabled)=>{
        assert.equal(data.embeds[0].toJSON().fields.find(f=>f.name==='Estado').value,label);
        const row=data.components[0].toJSON?.() || data.components[0];
        const ai=row.components.find(c=>c.custom_id==='tm:ticket:ai');
        assert.equal(ai.label,label);
        assert.equal(ai.disabled,disabled);
    };
    verify(edits.at(-1),'IA desactivada en el servidor',true);
    verify(tickets.preview(member,store.guild(guildId),{target:'opening'}),'IA desactivada en el servidor',true);
    const toggle=()=>tickets.handle({guild,guildId,channel,channelId,user:{id:staffId},customId:'tm:ticket:ai',
        isStringSelectMenu:()=>false,isButton:()=>true,isModalSubmit:()=>false,deferReply:async()=>{},editReply:async()=>{}});
    await assert.rejects(toggle(), /desactivada/);
    const enable=async ai=>{store.patchGuild(guildId,{ai});await tickets.refreshAI(guild);};
    await enable(true);
    verify(edits.at(-1),'IA activa',false);
    await toggle();
    verify(edits.at(-1),'IA pausada',false);
    await enable(false);
    await enable(true);
    verify(edits.at(-1),'IA pausada',false);
});
