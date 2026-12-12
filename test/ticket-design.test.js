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
