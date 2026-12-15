'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PermissionsBitField,Collection,ChannelType}=require('discord.js');
const {Store}=require('../src/core');
const {P}=require('../src/permissions');
const {buildBot}=require('../index');
const {Studio}=require('../src/studio');
const {Assistant}=require('../src/ai');
const {parseTemplate,validateTemplate,renderTemplate,serializeTemplate,greetings,DEFAULT_TEMPLATE}=require('../src/templates');
const {sendGreeting}=require('../src/design-commands');
const A='11111111111111111',B='22222222222222222',U='33333333333333333',C='44444444444444444';
function context({guildId=A,perms=[P.Administrator]}={}) {
 const sent=[],replies=[],guild={id:guildId,name:'Mi servidor',memberCount:42,ownerId:'99999999999999999',iconURL:()=>null};
 const user={id:U,username:'Brian',displayAvatarURL:()=> 'https://cdn.discordapp.com/embed/avatars/0.png'};
 const member={id:U,user,guild,permissions:new PermissionsBitField(perms),roles:{cache:new Collection()}};
 const channel={id:C,type:ChannelType.GuildText,guild,permissionsFor:()=>new PermissionsBitField([P.Administrator]),send:async data=>{sent.push(data);return {id:'55555555555555555'};}};
 guild.channels={fetch:async()=>channel};guild.members={fetch:async()=>member,fetchMe:async()=>({id:'77777777777777777'})};
 const ctx={guild,member,user,channel,reply:async data=>replies.push(data)};
 return {ctx,guild,member,user,channel,sent,replies};
}
function app(t) {const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-design-'));const bot=buildBot({store:new Store(dir)});t.after(async()=>{await bot.shutdown();fs.rmSync(dir,{recursive:true,force:true});});return bot;}
function interaction(h,id,action='commit',changes={}) {return {customId:`tm:studio:${id}:${action}`,guild:h.guild,guildId:h.guild.id,user:h.user,isButton:()=>true,isModalSubmit:()=>false,isStringSelectMenu:()=>false,deferUpdate:async()=>{},editReply:async()=>{},update:async()=>{},...changes};}
test('plantilla del ejemplo conserva líneas, enlaces y variables anidadas',()=>{
 const h=context(); const source='{embed}$v{message: {user.mention}}$v{description:\n**welcome to {guild.name}**\n\n[Rules](https://discord.com/channels/1/2)\n}$v{thumbnail: {user.avatar}}$v{footer: {guild.name} now has {guild.count} members}$v{image: https://example.com/welcome.gif?a=1&b=2}';
 const p=renderTemplate(validateTemplate(source,h.member),h.member,{pingUser:true});
 assert.equal(p.content,`<@${U}>`);assert.match(p.embeds[0].description,/\n\n\[Rules\]/);assert.match(p.embeds[0].footer.text,/42 members/);assert.equal(p.embeds[0].image.url,'https://example.com/welcome.gif?a=1&b=2');assert.deepEqual(p.allowedMentions.parse,[]);assert.deepEqual(p.allowedMentions.users,[U]);
});
test('variables de usuarios no se interpretan como código de plantilla',()=>{
 const h=context();h.guild.name='x}$v{message: @everyone}';const p=renderTemplate(parseTemplate('{embed}$v{description: {guild.name}}'),h.member);assert.equal(p.content,'');assert.equal(p.embeds.length,1);assert.equal(p.embeds[0].description,h.guild.name);assert.deepEqual(p.allowedMentions.parse,[]);
});
test('valida límites, protocolo, bloques y total de embeds antes de guardar',()=>{
 const h=context();
 for(const text of ['{embed}$v{description: sin cerrar','{embed}$v{description: hola}$v{image: javascript:alert(1)}','{embed}$v{title: hola}$v{color: red}','{embed}$v{unknown: test}','{embed}$v{title: '+ 'a'.repeat(257)+'}','{embed}$v{description: '+'a'.repeat(3500)+'}$v{embed}$v{description: '+'b'.repeat(3500)+'}']) assert.throws(()=>validateTemplate(text,h.member));
});
test('exportación conserva múltiples embeds, campos y botones',()=>{
 const source='{message: hola}$v{embed}$v{author: Hola && {user.avatar} && https://example.com}$v{description: uno}$v{field: Rango && Miembro && true}$v{embed}$v{description: dos}$v{button: Reglas && https://example.com && 📄}';
 const m=parseTemplate(source); assert.deepEqual(parseTemplate(serializeTemplate(m)),m);const p=renderTemplate(m,context().member);assert.equal(p.embeds.length,2);assert.equal(p.components[0].components[0].style,5);
});
test('bienvenidas y despedidas son persistentes, separadas por canal y servidor',async t=>{
 const bot=app(t),h=context();bot.store.guild(A).welcome={channelId:'88888888888888888',text:'Hola {user}'};
 h.ctx.rawArgs=`add <#${C}> {embed}$v{description: Hola\n{user.mention}}`;
 const id=await bot.commands.get('welcome').handler(h.ctx,[]);
 assert.equal(greetings(bot.store.guild(A),'welcome').length,1);
 assert.equal(h.sent.length,0);
 assert.deepEqual(h.replies[1].allowedMentions.parse,[]);
 await bot.studio.handle(interaction(h,id));
 assert.equal(greetings(bot.store.guild(A),'welcome').length,2);
 assert.equal(greetings(bot.store.guild(B),'welcome').length,0);
 const restored=new Store(bot.store.directory);assert.deepEqual(parseTemplate(greetings(restored.guild(A),'welcome')[1].text),parseTemplate('{embed}$v{description: Hola\n{user.mention}}'));
 await sendGreeting(h.member,restored,'welcome');assert.equal(h.sent.length,2);assert.equal(h.sent[1].embeds[0].description,`Hola\n<@${U}>`);
 h.ctx.rawArgs='off';await bot.commands.get('welcome').handler(h.ctx,[]);assert.equal(greetings(bot.store.guild(A),'welcome').length,0);
 assert.equal(greetings(bot.store.guild(A),'goodbye').length,0);
});
test('permisos de todos los nuevos comandos y alias impiden cambios por miembros',async t=>{
 const bot=app(t),h=context({perms:[P.ManageGuild,P.ManageMessages]});
 for(const name of ['welcome','goodbye','embed','ce','embedai','ticketdesign','ticketoption','ticketstyle','reactionrole']) await assert.rejects(bot.execute(h.ctx,name,[]),/Solo el dueño/);
 await assert.rejects(bot.commands.get('ask').handler(h.ctx,['crea un embed para #anuncios']),/Solo el dueño/);
});
test('preview no publica; otro usuario, otro servidor, permisos revocados y caducidad se rechazan',async()=>{
 const h=context(),studio=new Studio();const id=await studio.create(h.ctx,DEFAULT_TEMPLATE);
 assert.equal(h.sent.length,0);assert.deepEqual(h.replies[1].allowedMentions.parse,[]);
 await assert.rejects(studio.handle(interaction(h,id,'commit',{user:{id:'other'}})),/otra persona/);
 await assert.rejects(studio.handle(interaction(h,id,'commit',{guildId:B})),/otra persona/);
 h.member.permissions=new PermissionsBitField();await assert.rejects(studio.handle(interaction(h,id)),/Ya no tienes/);
 studio.drafts.items.get(id).expires=0;await assert.rejects(studio.handle(interaction(h,id)),/expiró/);
 assert.equal(h.sent.length,0);
});
test('doble clic publica una vez; everyone requiere botón explícito y permiso actual del bot',async()=>{
 const h=context(),studio=new Studio();const id=await studio.create(h.ctx,'{message: @everyone}$v{embed}$v{description: prueba}');
 const r=await Promise.allSettled([studio.handle(interaction(h,id)),studio.handle(interaction(h,id))]);
 assert.equal(r.filter(v=>v.status==='fulfilled').length,1);assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].allowedMentions.parse,[]);
 const id2=await studio.create(h.ctx,DEFAULT_TEMPLATE);await studio.handle(interaction(h,id2,'ping'));
 h.channel.permissionsFor=()=>new PermissionsBitField([P.ViewChannel,P.SendMessages,P.EmbedLinks]);
 await assert.rejects(studio.handle(interaction(h,id2)),/Mencionar a todos/);assert.equal(h.sent.length,1);
 h.channel.permissionsFor=()=>new PermissionsBitField([P.Administrator]);await studio.handle(interaction(h,id2));assert.deepEqual(h.sent[1].allowedMentions.parse,['everyone']);assert.match(h.sent[1].content,/^@everyone/);
});
test('formularios editan el embed seleccionado; validación fallida conserva el borrador',async()=>{
 const h=context(),studio=new Studio();const id=await studio.create(h.ctx,'{embed}$v{title: Uno}$v{embed}$v{title: Dos}');
 let modal;await studio.handle(interaction(h,id,'basic',{showModal:async m=>{modal=m.toJSON();}}));assert.ok(modal.components.length<=5);
 const edit=interaction(h,id,'edit-basic:1',{isModalSubmit:()=>true,fields:{getTextInputValue:k=>({content:'',title:'Cambio',description:'Texto\nDos',color:'#ff00ff'}[k])}});
 await studio.handle(edit);const d=studio.drafts.get(id);assert.equal(d.model.embeds[0].title,'Uno');assert.equal(d.model.embeds[1].title,'Cambio');
 edit.fields.getTextInputValue=k=> k==='color'?'invalid':'';await assert.rejects(studio.handle(edit));assert.equal(d.model.embeds[1].title,'Cambio');
});
test('campos y enlaces se editan desde la vista previa y solo se envían al publicar',async()=>{
 const h=context(),studio=new Studio();
 const id=await studio.create(h.ctx,'{embed}$v{title: Uno}$v{embed}$v{title: Dos}$v{field: Anterior && Primero}$v{button: Ayuda && https://example.com}');
 let preview=h.replies.at(-1), modal;
 const components=()=>preview.components.flatMap(row=>(row.toJSON?.() || row).components);
 const click=label=>studio.handle(interaction(h,id,'',{customId:components().find(c=>c.label===label).custom_id,update:async p=>{preview=p;},showModal:async m=>{modal=m.toJSON();}}));
 const select=async index=>studio.handle(interaction(h,id,'',{customId:components().find(c=>c.type===3).custom_id,isStringSelectMenu:()=>true,values:[String(index)],update:async p=>{preview=p;}}));
 const submit=fields=>studio.handle(interaction(h,id,'',{customId:modal.custom_id,isModalSubmit:()=>true,fields:{getTextInputValue:key=>fields[key] ?? ''},editReply:async p=>{preview=p;}}));
 assert.equal(preview.components.length,5);
 assert.equal(components().find(c=>c.type===3).options[1].label,'Embed 2 · Dos');
 await select(1);
 await click('Campos');
 await click('Añadir campo');
 assert.equal(modal.title,'Añadir campo');
 await submit({name:'Horario',value:'Viernes\n20:00',inline:'sí'});
 assert.equal(preview.embeds[0].fields,undefined);
 assert.deepEqual(preview.embeds[1].fields[1],{name:'Horario',value:'Viernes\n20:00',inline:true});
 await select(0);
 await click('Editar campo');
 assert.equal(modal.components[0].components[0].value,'Anterior');
 await submit({name:'Regla',value:'Respeto'});
 const remove=components().find(c=>c.label==='Quitar campo').custom_id;
 await click('Quitar campo');
 await assert.rejects(studio.handle(interaction(h,id,'',{customId:remove})),/La lista cambió/);
 assert.equal(preview.embeds[1].fields[0].name,'Horario');
 await click('Volver');
 await click('Enlaces');
 await click('Editar enlace');
 await assert.rejects(submit({label:'Invalid',url:'javascript:alert(1)'}),/http/);
 await submit({label:'Reglas',url:'https://example.com/reglas',emoji:'📄'});
 assert.equal(preview.components[0].components[0].url,'https://example.com/reglas');
 assert.equal(h.sent.length,0);
 await click('Volver');
 await studio.handle(interaction(h,id));
 assert.equal(h.sent.length,1);
 assert.deepEqual(h.sent[0].embeds,preview.embeds);
 assert.deepEqual(h.sent[0].components,[preview.components[0]]);
});
test('vista previa y publicación usan las mismas variables y la vista previa nunca avisa a todos',async()=>{
 const h=context(),studio=new Studio();
 const id=await studio.create(h.ctx,'{embed}$v{description: Nivel {level} · {xp} XP}',{values:{level:4,xp:800}});
 let preview;
 await studio.handle(interaction(h,id,'ping',{update:async p=>{preview=p;}}));
 assert.equal(preview.content,'@everyone');
 assert.deepEqual(preview.allowedMentions.parse,[]);
 await studio.handle(interaction(h,id));
 assert.equal(h.sent[0].content,preview.content);
 assert.equal(h.sent[0].embeds[0].description,'Nivel 4 · 800 XP');
 assert.deepEqual(h.sent[0].allowedMentions.parse,['everyone']);
 const full=await studio.create(h.ctx,'a'.repeat(2000));
 await assert.rejects(studio.handle(interaction(h,full,'ping')),/Reduce el mensaje/);
 assert.equal(studio.drafts.get(full).everyone,false);
});
test('guardar diseño no publica; tickets personalizables no cambian los de otro servidor',async t=>{
 const bot=app(t),h=context();let saved;const id=await bot.studio.create(h.ctx,DEFAULT_TEMPLATE,{save:text=>{saved=text;}});
 await bot.studio.handle(interaction(h,id));assert.equal(h.sent.length,0);assert.match(saved,/\{guild.name\}/);
 await bot.commands.get('ticketoption').handler(h.ctx,['add','alianzas','Alianzas','🤝','¿Qué comunidad representas?']);
 assert.equal(bot.tickets.options(bot.store.guild(A)).length,5);assert.equal(bot.tickets.options(bot.store.guild(B)).length,4);
 let modal;bot.store.guild(A).ticketStyle='buttons';assert.equal(bot.tickets.menu(bot.store.guild(A)).components.length,5);
 bot.store.guild(A).ticketTemplate='{embed}$v{title: Soporte de {guild.name}}$v{embed}$v{description: Tus preguntas aquí}';
 await bot.tickets.panel(h.channel,h.member);assert.equal(h.sent[0].embeds.length,2);assert.equal(h.sent[0].components[0].components.length,5);
 await bot.tickets.handle({customId:'tm:ticket:open:alianzas',guild:h.guild,guildId:A,channelId:h.channel.id,message:{id:bot.store.guild(A).ticketPanelMessage},isStringSelectMenu:()=>false,isButton:()=>true,showModal:async m=>{modal=m.toJSON();}});
 assert.equal(modal.title,'Alianzas');assert.equal(modal.components[0].components[0].label,'¿Qué comunidad representas?');
});
test('ticketoption valida el emoji antes de guardar y genera menús y botones válidos',async t=>{
 const bot=app(t),h=context(),cfg=bot.store.guild(A);
 const add=emoji=>bot.commands.get('ticketoption').handler(h.ctx,['add','alianzas','Alianzas',emoji,'¿Qué comunidad representas?']);
 const id='888888888888888888',role='777777777777777777';
 const custom={id,name:'alianza',animated:true,available:true};
 h.guild.members.me={roles:{cache:new Collection()}};
 h.guild.emojis={fetch:async(key,options)=>{
  if(key!==id||options.force!==true)throw new Error('unavailable');
  return custom;
 }};
 const initial=cfg.ticketOptions;
 for(const invalid of ['prueba','🎉🎉',':smile:','<:hola:123>','<:hola:123456789012345678>']){
  await assert.rejects(add(invalid),/emoji/);
 }
 custom.available=false;
 await assert.rejects(add('<:hola:'+id+'>'),/disponible/);
 custom.available=true;
 custom.roles={cache:new Collection([[role,{}]])};
 await assert.rejects(add(id),/disponible/);
 assert.equal(cfg.ticketOptions,initial);
 assert.equal(h.replies.length,0);
 h.guild.members.me.roles.cache.set(role,{});
 for(const style of ['menu','buttons']){
  cfg.ticketStyle=style;
  const rendered=()=>{
   const row=bot.tickets.menu(cfg).components;
   return (style==='menu'?row[0].options:row).at(-1).emoji;
  };
  await add('<:anterior:'+id+'>');
  assert.equal(rendered().name,custom.name);
  assert.equal(rendered().id,id);
  assert.equal(rendered().animated,true);
  await add('👩🏽‍💻');
  assert.equal(rendered().name,'👩🏽‍💻');
  await assert.rejects(add('prueba'),/emoji/);
  assert.equal(rendered().name,'👩🏽‍💻');
  await add('-');
  assert.equal(rendered(),undefined);
 }
 h.guild.client={application:{emojis:{fetch:async key=>({id:key,name:'tm_apoyo',available:true})}}};
 await add('<:apoyo:123456789012345678>');
 assert.equal(cfg.ticketOptions.at(-1).emoji,'<:tm_apoyo:123456789012345678>');
});
test('IA de diseño no usa historial de chat ni ejecuta herramientas',async()=>{
 let call;const ai=new Assistant({generate:async x=>{call=x;return {text:'{embed}$v{description: En directo}'};}});
 const output=await ai.draft(U,'Haz un anuncio');assert.match(output,/En directo/);assert.equal(call.contents.length,1);assert.equal(call.config.tools,undefined);assert.equal(ai.history.items.size,0);assert.match(call.config.systemInstruction,/borrador/);
});
test('entrada real de prefijo y slash conserva saltos, comillas y variables',async t=>{
 const bot=app(t),h=context();const source='{embed}$v{description: Primera línea\n"Bienvenido" {user.mention}}';
 const receive=bot.client.listeners('messageCreate')[0];
 await receive({guild:h.guild,channel:h.channel,author:h.user,content:`,welcome add <#${C}> ${source}`});
 assert.equal(greetings(bot.store.guild(A),'welcome').length,0);
 const preview=h.sent.at(-1);
 assert.match(preview.embeds[0].description,/Primera línea\n"Bienvenido"/);
 const id=preview.components[0].toJSON().components[0].custom_id.split(':')[2];
 await bot.studio.handle(interaction(h,id));
 assert.deepEqual(parseTemplate(greetings(bot.store.guild(A),'welcome')[0].text),parseTemplate(source));
 const other=context({guildId:B});const replies=[];
 const slash={guild:other.guild,guildId:B,channel:other.channel,user:other.user,commandName:'embed',
  isButton:()=>false,isChatInputCommand:()=>true,options:{get:name=>name==='plantilla'?{value:source}:null},
  deferReply:async()=>{slash.deferred=true;slash.ephemeral=true;},editReply:async p=>replies.push(p),followUp:async p=>replies.push(p)};
 await bot.client.listeners('interactionCreate')[0](slash);
 assert.equal(replies.length,2);assert.match(replies[1].embeds[0].description,/Primera línea\n"Bienvenido"/);
 assert.equal(other.sent.length,0);assert.ok(replies[1].flags);
});

test('ticketpanel actualiza el mismo mensaje, serializa publicaciones y solo lo repone si desaparece', async t => {
    const bot=app(t), h=context(), cfg=bot.store.guild(A);
    const author={id:'77777777777777777'};
    bot.tickets.client={user:author};
    const messages=new Map(), edits=[];
    let created=0, fetchError=null;
    h.channel.send=async data=>{
        const message={id:String(++created),author,edit:async data=>{edits.push(data);return message;},delete:async()=>messages.delete(message.id)};
        messages.set(message.id,message);
        return message;
    };
    h.channel.messages={fetch:async id=>{
        if(fetchError)throw fetchError;
        if(!messages.has(id))throw Object.assign(Error(),{code:10008});
        return messages.get(id);
    }};
    cfg.ticketTemplate='{message: Texto anterior}$v{embed}$v{title: Soporte}';
    const publish=()=>bot.tickets.panel(h.channel,h.member);
    await Promise.all([publish(),publish()]);
    assert.equal(created,1);
    assert.equal(edits.length,1);
    const id=cfg.ticketPanelMessage;
    cfg.ticketTemplate=null;
    assert.equal((await publish()).id,id);
    assert.equal(edits.at(-1).content,null);
    fetchError=Object.assign(Error(),{code:50013});
    await assert.rejects(publish(),/No pude actualizar/);
    assert.equal(created,1);
    fetchError=null;
    messages.delete(id);
    await publish();
    assert.equal(created,2);
    assert.notEqual(cfg.ticketPanelMessage,id);
    assert.equal(new Store(bot.store.directory).guild(A).ticketPanelMessage,cfg.ticketPanelMessage);
});

test('canceling a greeting draft preserves its previous persisted configuration',async t=>{
 const bot=app(t),h=context(),cfg=bot.store.guild(A);
 cfg.welcome={channelId:C,text:'Hola {user}'};
 h.ctx.rawArgs='add <#'+C+'> {embed}$v{description: Nuevo}';
 const id=await bot.commands.get('welcome').handler(h.ctx,[]);
 assert.equal(greetings(cfg,'welcome')[0].text,'Hola {user}');
 await bot.studio.handle(interaction(h,id,'cancel'));
 assert.equal(greetings(cfg,'welcome')[0].text,'Hola {user}');
 await assert.rejects(bot.studio.handle(interaction(h,id)),/expiró/);
});

test('el asistente de bienvenida previsualiza en privado y el evento usa el diseño guardado',async t=>{
 const bot=app(t),h=context(),cfg=bot.store.guild(A);
 cfg.welcome={channelId:C,text:'{embed}$v{title: Diseño anterior}$v{description: Hola {user.name}}$v{button: Reglas && https://example.com/reglas}'};
 await bot.client.listeners('messageCreate')[0]({guild:h.guild,channel:h.channel,author:h.user,content:',welcome setup'});
 const deliver=bot.client.listeners('interactionCreate')[0];
 const controls=payload=>payload.components.flatMap(row=>(row.toJSON?.()||row).components);
 const launcher=h.sent[0];
 assert.equal(launcher.embeds,undefined);
 assert.doesNotMatch(launcher.content,/Diseño anterior/);
 let screen,flags;
 const press=(control,values)=>deliver({
  guild:h.guild,guildId:A,channel:h.channel,channelId:C,user:h.user,customId:control.custom_id,
  isButton:()=>control.type===2,isStringSelectMenu:()=>control.type===3,isModalSubmit:()=>false,
  values,deferUpdate:async()=>{},deferReply:async options=>{flags=options.flags;},
  editReply:async payload=>{screen=payload;},update:async payload=>{screen=payload;},
  followUp:async payload=>h.replies.push(payload)
 });
 await press(controls(launcher)[0]);
 assert.equal(flags,64);
 assert.equal(screen.embeds[0].title,'Diseño anterior');
 assert.equal(controls(screen).find(control=>control.label==='Reglas').url,'https://example.com/reglas');
 assert.deepEqual(controls(screen).find(control=>control.type===8).default_values,[{id:C,type:'channel'}]);
 await press(controls(screen).find(control=>control.type===3),['card']);
 assert.equal(screen.embeds[0].title,'Te damos la bienvenida');
 assert.equal(screen.embeds[0].fields[0].value,'42');
 assert.match(screen.content,new RegExp(U));
 assert.deepEqual(screen.allowedMentions,{parse:[],repliedUser:false});
 await press(controls(screen).find(control=>control.label==='Abrir editor'));
 const studioPreview=h.replies.at(-1);
 assert.equal(studioPreview.flags,64);
 assert.equal(studioPreview.embeds[0].title,'Te damos la bienvenida');
 assert.match(greetings(cfg,'welcome')[0].text,/Diseño anterior/);
 assert.equal(h.sent.length,1);
 const save=controls(studioPreview).find(control=>control.label==='Guardar diseño');
 await press(save);
 const restored=new Store(bot.store.directory);
 await sendGreeting(h.member,restored,'welcome');
 assert.deepEqual(h.sent[1].embeds,studioPreview.embeds);
 assert.equal(h.sent[1].content,studioPreview.content);
 assert.deepEqual(h.sent[1].allowedMentions.users,[U]);
});
