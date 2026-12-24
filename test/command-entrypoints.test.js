'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { ChannelType, PermissionsBitField, Collection, ActivityType, MessageFlags, InteractionContextType } = require('discord.js');
const { createAudioPlayer, NoSubscriberBehavior, VoiceConnectionStatus } = require('@discordjs/voice');
const { buildBot } = require('../index');
const { Store } = require('../src/core');
const { Assistant } = require('../src/ai');
const { CREATOR_ID } = require('../src/sensei');
const { toneBuffer } = require('../src/music');
const { TikTokDownloads } = require('../src/tiktok');

const G='110000000000000001', OWNER='210000000000000001', OTHER='210000000000000002', BOT='210000000000000003';
const CHILD='210000000000000004', DM='310000000000000005';
const PRIVATE_CHAT='310000000000000006', GROUP_DM='310000000000000007';
const CHANNEL='310000000000000001', CATEGORY='310000000000000002', VOICE='310000000000000003', ROLE='410000000000000001';
const SPOTIFY='https://open.spotify.com/intl-es/track/5DdWTn9Snp801vg4bm0EXP?si=prueba';
const TIKTOK='https://www.tiktok.com/@timmy/video/7234567890123456789';
const SUPPORT='410000000000000002', ADMIN='410000000000000003', ANNOUNCEMENTS='310000000000000004';
const avatar='https://cdn.discordapp.com/embed/avatars/0.png';
const noop=async()=>{};

// Only the transport is replaced. Selection, FFmpeg, the Opus player and the command handlers run normally.
function prepareAudio(dir) {
    const root=path.join(dir,'music-library');
    fs.mkdirSync(root,{recursive:true});
    const pcm=toneBuffer(3), header=Buffer.alloc(44);
    header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);
    header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22);
    header.writeUInt32LE(48000,24);header.writeUInt32LE(192000,28);header.writeUInt16LE(4,32);header.writeUInt16LE(16,34);
    header.write('data',36);header.writeUInt32LE(pcm.length,40);
    fs.writeFileSync(path.join(root,'tono.wav'),Buffer.concat([header,pcm]));
    fs.writeFileSync(path.join(root,'manifest.json'), JSON.stringify([
        {id:'tono',title:'Tono sintético',artist:'Prueba',file:'tono.wav',rights:'Tono generado para la prueba',spotifyUrl:SPOTIFY}
    ]));
}

function fixture(t, assistant) {
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-commands-'));
    const store=new Store(directory);
    prepareAudio(directory);
    const replies=[], messages=new Collection();
    const imageUrl='https://cdn.discordapp.com/attachments/'+CHANNEL+'/510000000000000001/test.png';
    const imageBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64');
    const attachment={id:'510000000000000001',url:imageUrl,size:imageBytes.length};
    let now=Date.now(), sequence=0;
    t.mock.method(Date,'now',()=>now);
    t.mock.method(globalThis,'fetch',async input=>{
        const url=String(input);
        if(url===imageUrl||url===avatar)return new Response(imageBytes);
        if(url==='https://users.roblox.com/v1/users/42')return Response.json({id:42,name:'Test',displayName:'Test'});
        if(url==='https://friends.roblox.com/v1/users/42/friends/count')return Response.json({count:3});
        throw Error('Unexpected HTTP request in command test');
    });
    const guild={id:G,ownerId:OWNER,name:'Servidor de prueba',memberCount:4,iconURL:()=>null,fetch:async()=>guild};
    const client=Object.assign(new EventEmitter(),{
        user:{id:BOT}, ws:{ping:12}, guilds:{cache:new Collection([[G,guild]]),fetch:async()=>guild},
        application:{fetch:async()=>({owner:{id:OWNER}})},fetchInvite:async()=>({guild}),destroy:noop
    });
    guild.client=client;
    function send(value) {
        const data=typeof value==='string'?{content:value}:value;
        replies.push(JSON.parse(JSON.stringify(data)));
        const m={id:String(510000000000000000n+BigInt(++sequence)),author:client.user,url:'https://discord.com/channels/'+G+'/'+CHANNEL+'/'+(510000000000000000n+BigInt(sequence)),edit:send,delete:noop,react:noop};
        messages.set(m.id,m);
        return Promise.resolve(m);
    }
    const members=new Collection();
    function member(id,position,admin) {
        const user={id,username:'usuario'+position,createdTimestamp:now,displayAvatarURL:()=>avatar,bannerURL:()=>avatar,send};
        const m={id,user,guild,displayName:user.username,displayAvatarURL:()=>avatar,joinedTimestamp:now,premiumSinceTimestamp:now,
            permissions:new PermissionsBitField(admin?['Administrator']:['ViewChannel','SendMessages','ReadMessageHistory']),
            roles:{cache:new Collection(),highest:{position,comparePositionTo:other=>position-other.position},add:noop,remove:noop},
            moderatable:true,kickable:true,bannable:true,setNickname:noop,timeout:noop,kick:noop,ban:noop};
        members.set(id,m);return m;
    }
    const owner=member(OWNER,100,true), bot=member(BOT,90,true);
    member(OTHER,1,false);
    member(CHILD,2,false);
    client.users={fetch:async id=>members.get(id).user};
    guild.members={me:bot,fetchMe:async()=>bot,fetch:async value=>members.get(value?.user||value),ban:noop};
    guild.presences={cache:new Collection([[OWNER,{activities:[{name:'Spotify',type:ActivityType.Listening,details:'Tono',state:'Prueba'}]}]])};
    const role={id:ROLE,guild,name:'Voluntario',position:5,editable:true,permissions:new PermissionsBitField()};
    guild.roles={cache:new Collection([[ROLE,role],[SUPPORT,{...role,id:SUPPORT,name:'Soporte'}],[ADMIN,{...role,id:ADMIN,name:'Admin designado',position:80,permissions:new PermissionsBitField(['Administrator'])}]]),fetch:async id=>id?guild.roles.cache.get(id):guild.roles.cache};
    owner.roles.cache.set(ADMIN,guild.roles.cache.get(ADMIN));
    guild.emojis={create:async data=>({id:'510000000000000002',name:data.name,toString:()=>'<:prueba:510000000000000002>'})};
    guild.stickers={create:async data=>({id:'510000000000000003',name:data.name})};
    const text={id:CHANNEL,guildId:G,guild,type:ChannelType.GuildText,name:'pruebas',send,sendTyping:noop,isThread:()=>false,
        isTextBased:()=>true,permissionsFor:m=>m.permissions,bulkDelete:async n=>({size:n}),setRateLimitPerUser:noop,
        permissionOverwrites:{cache:new Collection(),async edit(id,{SendMessages}){
            this.cache.set(id,{allow:new PermissionsBitField(SendMessages===true?['SendMessages']:[]),
                deny:new PermissionsBitField(SendMessages===false?['SendMessages']:[])});
        }},
        messages:{fetch:async ref=>typeof ref==='string'?messages.get(ref):new Collection(),edit:(id,data)=>messages.get(id).edit(data)}};
    const quoteId='510000000000000099';
    const originalQuote={id:quoteId,channelId:CHANNEL,author:members.get(OTHER).user,content:'ola soy yo',cleanContent:'ola soy yo',attachments:new Collection()};
    members.get(OTHER).displayName='Pendejoyo';messages.set(quoteId,originalQuote);
    const category={id:CATEGORY,type:ChannelType.GuildCategory,guildId:G,guild};
    const voice={id:VOICE,type:ChannelType.GuildVoice,parentId:CATEGORY,guildId:G,guild,permissionsFor:m=>m.permissions,setUserLimit:noop};
    const announcements={...text,id:ANNOUNCEMENTS,name:'avisos',permissionOverwrites:{...text.permissionOverwrites,cache:new Collection()}};
    guild.channels={cache:new Collection([[CHANNEL,text],[CATEGORY,category],[VOICE,voice],[ANNOUNCEMENTS,announcements]]),
        fetch:async id=>id?guild.channels.cache.get(id):guild.channels.cache};
    for(const m of members.values())m.voice={channelId:VOICE,channel:voice,serverMute:false};
    const ai=assistant || new Assistant({key:'',generate:async req=>({text:
        req.config.systemInstruction.includes('borrador de anuncio')?'{embed}$v{description: Hola}':'Respuesta de prueba'
    })});
    const app=buildBot({store,client,ai});
    app.music.legacyLocal=true; // Historical audio compatibility is tested explicitly.
    const cfg=store.guild(G);
    cfg.prefix='!';
    cfg.staffPolicy.admin=ADMIN;
    cfg.levels.enabled=true;
    cfg.temporaryVoice={[VOICE]:{owner:OWNER,category:CATEGORY}};
    cfg.warnings[OTHER]=[{id:'previa',reason:'Ejemplo',moderator:OWNER}];
    app.music._connect=async ctx=>{
        await app.music.access(ctx);
        let session=app.music.sessions.get(G);
        if(!session){
            const connection={state:{status:VoiceConnectionStatus.Ready},destroy:noop};
            const player=createAudioPlayer({behaviors:{noSubscriber:NoSubscriberBehavior.Play}});
            session={guildId:G,voiceId:VOICE,text,queue:[],current:null,volume:.65,loop:'off',player,connection};
            app.music.sessions.set(G,session);
        }
        return session;
    };
    t.after(async()=>{await app.shutdown();fs.rmSync(directory,{recursive:true,force:true});});

    async function invoke(surface,name,definition,values,raw,who=OWNER) {
        const actor=members.get(who);
        now+=45000;
        replies.length=0;
        if(surface==='slash'){
            const override={
                gif:[attachment.id,'normal',1],media:['sticker',attachment.id],speechbubble:[attachment.id],mt:[quoteId],
                autorole:[undefined,'off'],logs:[undefined,'off'],djrole:[undefined,'off'],
                customcmd:['text','saludo','Hola'],vc:['limit',undefined,3],
                embedai:['Haz un anuncio',CHANNEL],embed:[undefined,values[0]],
                rolebutton:[ROLE,'Prueba'],lockdownall:['lock','CONFIRMAR',undefined,ANNOUNCEMENTS],
                socialreply:values[0]?.split(' '),knowledge:['add','reglas','Reglas del servidor']
            };
            if(Object.hasOwn(override,name)&&override[name])values=override[name];
            const options={
                get(key){const i=definition.params.findIndex(p=>p.name===key);if(i<0||values[i]===undefined)return null;
                    return {value:definition.params[i].type===4?Number(values[i]):values[i]};},
                getSubcommandGroup:()=>name==='tsb'?null:'fakepermissions',getSubcommand:()=>name==='tsb'?'score':musicGrouped.has(name)?(name==='djrole'?'dj':name):grouped.has(name)?name:'list',getRole:()=>null,getString:key=>name==='tsb'?({resultado:values[2],nota:values[3]}[key]??null):null,getUser:key=>({id:key==='jugador_a'?values[0]:values[1]}),getAttachment:()=>['stealemoji','stealsticker','gif','media','speechbubble'].includes(name)?attachment:null
            };
            const interaction={guild,guildId:G,channel:text,channelId:CHANNEL,user:actor.user,member:actor,commandName:grouped.has(name)?'server':musicGrouped.has(name)?'musica':name,
                isButton:()=>false,isChatInputCommand:()=>true,options,editReply:send,followUp:send,reply:send,
                async deferReply(options){this.deferred=true;this.ephemeral=Boolean(options.flags);}};
            await client.listeners('interactionCreate')[0](interaction);
            assert.equal(interaction.deferred,true,name);
        }else{
            const content=surface==='bare' ? raw : '>'+name+' '+(raw??values.join(' '));
            await client.listeners('messageCreate')[0]({guild,channel:text,member:actor,author:actor.user,content,attachments:new Collection(['stealemoji','stealsticker','gif','media','speechbubble'].includes(name)?[[attachment.id,attachment]]:[]),...(name==='mt'?{reference:{messageId:quoteId},fetchReference:async()=>originalQuote}:{})});
        }
        return replies;
    }
    async function publishDraw(customId) {
        const common={guild,guildId:G,channelId:CHANNEL,user:owner.user,reply:send,editReply:send,deferReply:noop,message:{edit:noop}};
        await app.giveaways.handle({...common,customId});
        const id=customId.split(':').at(-1), message=messages.get(app.giveaways.find(id).message);
        for(const user of [owner.user,members.get(OTHER).user]){
            await app.giveaways.handle({...common,customId:'tm:draw:join:'+id,user,message});
        }
        return message.id;
    }
    function deletedAndEditedMessages(){
        const old={guild,channel:text,author:members.get(OTHER).user,content:'Texto de prueba'};
        client.emit('messageDelete',old);
        client.emit('messageUpdate',old,{...old,content:'Texto editado'});
    }
    async function nativeCall(name,values={},who=OWNER,sub=null,group=null,board=null,extra={}){
        now+=45000;replies.length=0;
        const actor=members.get(who);
        const opts={getAttachment:k=>values[k]??null,get:k=>values[k]===undefined?null:{value:values[k]},getString:k=>values[k]??null,getInteger:k=>values[k]??null,getUser:k=>members.get(values[k])?.user,getSubcommand:()=>sub,getSubcommandGroup:()=>group};
        const interaction={guild,guildId:G,channel:text,channelId:CHANNEL,user:actor.user,member:actor,commandName:name,options:opts,
            customId:board?'tm:tsbtournament:'+store.guild(G).tsbTournament.id:undefined,message:board?messages.get(board):undefined,
            isButton:()=>Boolean(board),isChatInputCommand:()=>!board,reply:send,editReply:send,followUp:send,
            showModal:async modal=>{replies.push({modal:modal.toJSON()});},
            async deferReply(o){this.deferred=true;this.ephemeral=Boolean(o.flags);},...extra};
        await client.listeners('interactionCreate')[0](interaction);
        return [...replies];
    }
    async function mediaMessage(content,{reference=false}={}){now+=45000;replies.length=0;const files=new Collection([[attachment.id,attachment]]);await client.listeners('messageCreate')[0]({guild,channel:text,member:owner,author:owner.user,content,attachments:reference?new Collection():files,...(reference?{reference:{messageId:'510000000000000009'},fetchReference:async()=>({channelId:CHANNEL,attachments:files})}:{})});return [...replies];}
    const dm={guild:null,guildId:null,channel:{id:DM,type:ChannelType.DM,send},channelId:DM,member:null,context:InteractionContextType.BotDM};
    async function dmMessage(content,who=OWNER){
        now+=45000;replies.length=0;
        await client.listeners('messageCreate')[0]({...dm,author:members.get(who).user,content,attachments:new Collection()});
        return [...replies];
    }
    return {app,store,invoke,publishDraw,deletedAndEditedMessages,nativeCall,member,messages,mediaMessage,dm,dmMessage};
}

test('solo Brian administra Astra y el servidor elegido no comparte el beneficio con los DM', async t => {
    const requests = [];
    const ai = new Assistant({openaiKey:'fake', generate:async req => {
        requests.push(req);
        return {text:'Una explicación de prueba.'};
    }});
    const {app, store, member, nativeCall, dm, dmMessage} = fixture(t, ai);
    member(CREATOR_ID, 80, true);
    const [home] = await nativeCall('setup', {}, CREATOR_ID);
    assert.match(JSON.stringify(home.components), /tm:creator:open/);
    const [ownerHome] = await nativeCall('setup', {}, OWNER);
    assert.doesNotMatch(JSON.stringify(ownerHome), /tm:creator|Astra/);
    assert.match((await dmMessage('>setup creador', OWNER))[0].content, /Solo el creador/);
    const [panel] = await dmMessage('>setup creador', CREATOR_ID);
    assert.equal(panel.components[0].components[0].options[0].value, G);
    const ask = who => nativeCall('ask', {pregunta:'Explica el ciclo del agua.'}, who);
    await ask(OWNER);
    assert.equal(requests.at(-1).model, 'gpt-6.2-sol');
    const change = async (actor, action) => {
        let payload;
        const send = async data => { payload = data; };
        await app.client.listeners('interactionCreate')[0]({
            ...dm, customId:'tm:creator:' + action + ':0:' + G, user:{id:actor},
            isButton:()=>true, deferUpdate:noop, editReply:send, reply:send
        });
        return payload;
    };
    assert.match((await change(OWNER,'on')).content,/Solo el creador/);
    assert.equal(store.guild(G).astraEnabled,false);
    await change(CREATOR_ID,'on');
    for (const user of [OWNER,OTHER]) {
        await ask(user);
        assert.equal(requests.at(-1).model, 'gpt-6.3-astra');
        assert.match((await nativeCall('ask',{pregunta:'¿Qué modelo usas?'},user))[0].content,/gpt-6\.3-astra/);
    }
    const image = {url:'https://cdn.discordapp.com/attachments/'+CHANNEL+'/510000000000000001/test.png',size:68};
    await nativeCall('ask', {pregunta:'Describe la foto', imagen:image}, OTHER);
    assert.equal(requests.at(-1).model, 'gpt-6.3-astra');
    assert.ok(requests.at(-1).contents.at(-1).parts.some(p => p.inlineData?.mimeType === 'image/png'));
    await nativeCall('translate', {idioma:'es', texto:'hello'}, OTHER);
    assert.equal(requests.at(-1).model, 'gpt-6.3-astra');
    assert.match(requests.at(-1).config.systemInstruction,/traduce/);
    await nativeCall('support', {pregunta:'Necesito ayuda para organizar mi comunidad'}, OTHER);
    assert.equal(requests.at(-1).model, 'gpt-6.3-astra');
    assert.match(requests.at(-1).config.systemInstruction,/soporte de Timmy/);
    await dmMessage('>ask Explica el ciclo del agua.', OTHER);
    assert.equal(requests.at(-1).model, 'gpt-6.2-sol');
    await change(CREATOR_ID,'off');
    await ask(OTHER);
    assert.equal(requests.at(-1).model, 'gpt-6.2-sol');
    await ask(CREATOR_ID);
    assert.equal(requests.at(-1).model, 'gpt-6.3-astra');
    const count = requests.length;
    store.patchGuild(G, {ai:false});
    await ask(CREATOR_ID);
    assert.equal(requests.length, count);
});

test('hug, kiss y slap funcionan sin activar Social Center y conservan las preferencias del DM', async t => {
    const {app,store,nativeCall,dm,dmMessage}=fixture(t);
    const definitions=new Map(app.slashDefinitions().map(definition=>[definition.name,definition]));
    for (const name of ['help','hug','kiss','slap','socialprivacy','familia','divorce','unadopt','marry','adopt']) {
        assert.deepEqual(definitions.get(name).integration_types,[0,1],name);
        assert.deepEqual(definitions.get(name).contexts,['marry','adopt'].includes(name)?[0,2]:[0,1,2],name);
    }
    assert.deepEqual(definitions.get('ban').integration_types,[0]);
    assert.equal(Boolean(store.guild(G).socialEnabled),false);
    const card = (replies, name, target) => {
        assert.equal(replies.length,1);
        const [reply]=replies;
        assert.match(reply.embeds[0].description,new RegExp(`<@${target}>`));
        assert.equal(reply.embeds[0].image.url,`attachment://timmy-${name}.gif`);
        assert.equal(reply.files[0].name,`timmy-${name}.gif`);
        assert.deepEqual(reply.allowedMentions.parse,[]);
    };
    const callDm=(name,values,who=OWNER)=>nativeCall(name,values,who,null,null,null,dm);
    card(await nativeCall('hug',{usuario:OTHER}),'hug',OTHER);
    card(await callDm('kiss',{id:OTHER}),'kiss',OTHER);
    card(await callDm('slap',{}),'slap',BOT);
    card(await dmMessage('>hug'),'hug',BOT);
    const [ambiguous]=await callDm('kiss',{usuario:OTHER,id:CHILD});
    assert.match(ambiguous.content,/Elige un usuario o escribe un ID/);
    await callDm('socialprivacy',{estado:'off'},OTHER);
    const [blocked]=await callDm('kiss',{usuario:OTHER});
    assert.match(blocked.content,/no está disponible/);
    card(await nativeCall('kiss',{usuario:OTHER}),'kiss',OTHER);
});

function userChat(dm, group=false) {
    const id=group?GROUP_DM:PRIVATE_CHAT;
    return {...dm,channelId:id,context:InteractionContextType.PrivateChannel,channel:{
        id,type:group?ChannelType.GroupDM:ChannelType.DM,recipientIds:[OWNER,OTHER]
    }};
}

test('los comandos de anime se muestran en el DM entre usuarios y en grupos', async t => {
    const {nativeCall,dm}=fixture(t);
    const privateDM=userChat(dm), group=userChat(dm,true);
    const call=(name,values,where=privateDM,who=OWNER)=>nativeCall(name,values,who,null,null,null,where);
    const [kiss]=await call('kiss',{});
    assert.match(kiss.embeds[0].description,new RegExp(`<@${OTHER}>`));
    assert.match(kiss.embeds[0].image.url,/timmy-kiss\.gif$/);
    const [slap]=await call('slap',{usuario:CHILD},group);
    assert.match(slap.embeds[0].description,new RegExp(`<@${CHILD}>`));
    assert.deepEqual(slap.allowedMentions.parse,[]);
    const [missingUser]=await call('hug',{},group);
    assert.match(missingUser.content,/opción usuario/);
    const [outsider]=await call('hug',{usuario:CHILD});
    assert.match(outsider.content,/otra persona de este chat/);
    const partial={...privateDM,channel:{id:PRIVATE_CHAT,type:ChannelType.DM}};
    const [explicit]=await call('hug',{usuario:OTHER},partial);
    assert.match(explicit.embeds[0].description,new RegExp(`<@${OTHER}>`));
    await call('socialprivacy',{estado:'off'},dm,OTHER);
    const [blocked]=await call('kiss',{});
    assert.match(blocked.content,/no está disponible/);
    const [help]=await call('help',{categoria:'/marry'});
    assert.match(help.embeds[0].description,/elige \/marry/);
    assert.doesNotMatch(help.embeds[0].description,/Con prefijo/);
});

test('el matrimonio y la adopción se aceptan en el chat original con la persona invitada', async t => {
    const {store,nativeCall,dm}=fixture(t);
    const chat=userChat(dm), group=userChat(dm,true);
    const call=(name,values,who=OWNER,where=chat)=>nativeCall(name,values,who,null,null,null,where);
    const press=(customId,who,where=chat)=>call(null,{},who,{
        ...where,customId,message:{author:{id:BOT}},isButton:()=>true,isChatInputCommand:()=>false,
        async deferUpdate(){this.deferred=true;}
    });
    const [marriage]=await call('marry',{});
    const yes=marriage.components[0].components[0].custom_id;
    assert.match(yes,/^tm:social:dm:/);
    assert.equal(store.data.socialDirect,undefined);
    assert.match((await press(yes,OWNER))[0].content,/No hay solicitud vigente/);
    assert.match((await press(yes,OTHER,group))[0].content,/donde se creó/);
    const [accepted]=await press(yes,OTHER);
    assert.match(accepted.embeds[0].description,/celebraron un matrimonio/);
    assert.deepEqual(accepted.components,[]);
    assert.equal(store.data.socialDirect.socialMarriages[OWNER],OTHER);
    assert.equal(new Store(store.directory).data.socialDirect.socialMarriages[OTHER],OWNER);
    assert.equal(store.guild(G).socialMarriages,undefined);

    const [adoption]=await call('adopt',{usuario:CHILD},OWNER,group);
    const adoptionId=adoption.components[0].components[0].custom_id;
    assert.match((await press(adoptionId,OTHER,group))[0].content,/No hay solicitud vigente/);
    const [joined]=await press(adoptionId,CHILD,group);
    assert.match(joined.embeds[0].description,/se unió a la familia/);
    let replyFlags;
    const [profile]=await call('familia',{},OWNER,{...chat,async deferReply(options){this.deferred=true;replyFlags=options.flags;}});
    assert.equal(replyFlags,MessageFlags.Ephemeral);
    assert.deepEqual(profile.embeds[0].fields.map(field=>field.value),[`<@${OTHER}>`,'—',`<@${CHILD}>`]);
    assert.match((await call('divorce',{},OWNER,dm))[0].content,/disuelto/);
    assert.match((await call('unadopt',{usuario:OWNER},CHILD,group))[0].content,/retirado/);
    assert.deepEqual(store.data.socialDirect,{socialMarriages:{},socialParents:{}});
});

test('las invitaciones de matrimonio y adopción actualizan el perfil tras la aceptación', async t => {
    const {store,nativeCall,dm}=fixture(t);
    store.guild(G).socialEnabled=true;
    const invite = async (name, user) => (await nativeCall(name,{usuario:user}))
        .find(reply=>reply.components?.length).components[0].components[0].custom_id;
    const accept = (customId, who) => nativeCall(null,{},who,null,null,null,{
        ...dm,customId,message:{author:{id:BOT}},isButton:()=>true,isChatInputCommand:()=>false,
        async deferUpdate(){this.deferred=true;}
    });
    await accept(await invite('marry',OTHER),OTHER);
    const adoption=await invite('adopt',CHILD);
    const [wrongRecipient]=await accept(adoption,OTHER);
    assert.match(wrongRecipient.content,/❌/);
    const fields = async (usuario, who=OWNER) => {
        const [reply]=await nativeCall('familia',usuario?{usuario}:{},who);
        assert.deepEqual(reply.allowedMentions.parse,[]);
        return Object.fromEntries(reply.embeds[0].fields.map(field=>[field.name,field.value]));
    };
    assert.deepEqual(await fields(),{'Pareja virtual':`<@${OTHER}>`,'Padres virtuales':'—','Hijos virtuales':'—'});
    const accepted=await accept(adoption,CHILD);
    assert.ok(accepted.some(reply=>reply.embeds?.[0].description.includes('se unió a la familia virtual')));
    assert.equal((await fields(OWNER,OTHER))['Hijos virtuales'],`<@${CHILD}>`);
    assert.equal((await fields(CHILD))['Padres virtuales'],`<@${OWNER}>`);
    const [removed]=await nativeCall('unadopt',{usuario:OWNER},CHILD);
    assert.match(removed.content,/Vínculo de adopción retirado/);
    assert.equal((await fields())['Hijos virtuales'],'—');
});

test('a single shared link reaches the play handler once in the music channel', async t => {
    const {app,invoke,store}=fixture(t);
    const channel=app.client.guilds.cache.get(G).channels.cache.get(CHANNEL);
    const played=[];
    const audius='https://audius.co/Artist/track';
    app.music.play=async(ctx,query)=>{played.push(query);return {title:'Pista',requestStatus:'started'};};
    await invoke('bare','',null,[],audius);
    assert.deepEqual(played,[]);
    channel.name='🎶・Music 24/7';
    const replies=await invoke('bare','',null,[],audius);
    assert.equal(replies.filter(r=>r.content?.includes('Reproducción iniciada')).length,1);
    await invoke('bare','',null,[],SPOTIFY);
    await invoke('bare','',null,[],'Mira esta canción '+audius);
    store.guild(G).verificationTickets[CHANNEL]={};
    await invoke('bare','',null,[],audius);
    assert.deepEqual(played,[audius,SPOTIFY]);
});

test('los diseños de /embed y >embed abren borradores en el canal elegido', async t => {
    const {nativeCall,invoke}=fixture(t);
    const slash=await nativeCall('embed',{canal:ANNOUNCEMENTS,diseno:'evento'});
    assert.equal(slash.find(reply=>reply.embeds)?.embeds[0].title,'Nombre del evento');
    assert.ok(slash.some(reply=>reply.content?.includes('<#'+ANNOUNCEMENTS+'>')));

    const prefixed=await invoke('prefix','embed',null,[],'<#'+ANNOUNCEMENTS+'> --diseno reglas');
    assert.equal(prefixed.find(reply=>reply.embeds)?.embeds[0].title,'Reglas de Servidor de prueba');
    assert.ok(prefixed.some(reply=>reply.content?.includes('<#'+ANNOUNCEMENTS+'>')));

    const invalid=await nativeCall('embed',{diseno:'evento',plantilla:'Mi texto'});
    assert.match(invalid[0].content,/Elige un diseño o escribe tu propia plantilla/);
    const literal=await nativeCall('embed',{plantilla:'--diseno evento'});
    assert.ok(literal.some(reply=>reply.content==='--diseno evento'));
});

test('/help guía por tarea y categoría, usa el prefijo actual y vuelve a comprobar los permisos', async t => {
    const {app,store,nativeCall,invoke}=fixture(t);
    const guild=app.client.guilds.cache.get(G), channel=guild.channels.cache.get(CHANNEL);
    const control=(panel,label)=>panel.components.flatMap(row=>row.components).find(component=>(component.label||component.placeholder)===label);
    async function press(component, value, who=OTHER) {
        assert.ok(component);
        const actor=await guild.members.fetch(who);
        const interaction={customId:component.custom_id,values:value?[value]:[],guild,guildId:G,channel,channelId:CHANNEL,user:actor.user,
            isButton:()=>component.type===2,isStringSelectMenu:()=>component.type===3,isModalSubmit:()=>false,
            isChatInputCommand:()=>false,async deferUpdate(){ this.deferred=true; },
            async editReply(payload){ this.payload=JSON.parse(JSON.stringify(payload)); },
            async reply(payload){ this.payload=JSON.parse(JSON.stringify(payload)); }};
        await app.client.listeners('interactionCreate')[0](interaction);
        return interaction.payload;
    }

    const [start]=await nativeCall('help',{},OTHER);
    assert.match(start.embeds[0].title,/Qué quieres hacer/);
    assert.ok(start.embeds[0].fields.some(field=>field.value.includes('!help')));
    const tasks=control(start,'Elige una tarea');
    assert.ok(tasks.options.some(option=>option.label==='Poner música'));
    assert.ok(!tasks.options.some(option=>option.value==='setup'));
    const stolen=await press(tasks,'play',OWNER);
    assert.equal(stolen.flags,MessageFlags.Ephemeral);
    assert.match(stolen.content,/pertenece a otra persona/);
    const play=await press(tasks,'play');
    assert.match(play.embeds[0].description,/\/musica play/);
    assert.match(play.embeds[0].description,/!play Blinding Lights/);
    assert.equal((await press(control(play,'Volver'))).embeds[0].title,start.embeds[0].title);

    const categories=control(start,'Explorar por categoría');
    const page1=await press(categories,'Música');
    assert.match(page1.embeds[0].footer.text,/1 de 2/);
    const page2=await press(control(page1,'Siguiente'));
    assert.match(page2.embeds[0].footer.text,/2 de 2/);
    const [direct]=await nativeCall('help',{categoria:'/musica play'},OTHER);
    assert.equal(direct.embeds[0].title,play.embeds[0].title);

    const [publicMenu]=await invoke('prefix','ayuda',null,[],undefined,OTHER);
    store.guild(G).delegatedRoles[ROLE]=['manage_nicknames'];
    const actor=await guild.members.fetch(OTHER);
    actor.roles.cache.set(ROLE,guild.roles.cache.get(ROLE));
    const publicRestricted=await press(control(publicMenu,'Explorar por categoría'),'Moderación');
    assert.match(publicRestricted.embeds[0].description,/no está disponible/);
    assert.ok(!control(publicRestricted,'Explorar por categoría').options.some(option=>option.value==='Moderación'));
    const [restricted]=await nativeCall('help',{categoria:'Moderación'},OTHER);
    assert.match(restricted.embeds[0].description,/!nick/);
    assert.doesNotMatch(restricted.embeds[0].description,/!ban/);
    actor.roles.cache.delete(ROLE);
    const revoked=await press(control(restricted,'Ver cómo se usa un comando'),'nick');
    assert.match(revoked.embeds[0].description,/ya no está disponible/);
});

const eventStart = new Date(Date.now() + 86400000).toISOString().slice(0, 16) + 'Z';
const eventEnd = new Date(Date.parse(eventStart) + 3600000).toISOString().slice(0, 16) + 'Z';
const grouped=new Set(['official','staffconfig','stealemoji','stealsticker','serverpro','reactionrole','evento']);
const musicGrouped=new Set(['play','join','stop','skip','pause','resume','shuffle','volume','bass','slowed','loop','queue','nowplaying','djrole']);
const inputs={
    stealemoji:['prueba'],stealsticker:['prueba'],serverpro:['check'],gif:['normal','1'],media:['sticker'],speechbubble:[],mt:[],tiktok:[TIKTOK],
    help:['play'],official:['plan'],levelmessage:['view'],boostmessage:['view'],ask:['¿Qué es una playlist?'],
    cumple:['31/12'],giveaway:[CHANNEL,'5 horas','premio','1'],staffconfig:['list'],
    evento:['Copa de prueba',eventStart,eventEnd,'Roblox TSB'],
    customcmd:['text saludo Hola'],dado:['6'],'8ball':['¿Jugamos?'],vc:['limit 3'],socialconfig:['on'],
    hug:[OTHER],kiss:[OTHER],slap:[OTHER],ship:[OTHER],marry:[OTHER],adopt:[CHILD],unadopt:[CHILD],socialprivacy:['status'],
    roblox:['42'],translate:['es','hello'],support:['Cómo uso play'],recuerda:['lista'],
    welcome:['list'],goodbye:['list'],embed:['{embed}$v{title: Prueba}'],embedai:[CHANNEL+' Haz un anuncio'],ticketdesign:['reset'],
    ticketstyle:['buttons'],ticketoption:['list'],reactionrole:[],autorole:['off'],logs:['off'],djrole:['off'],prefix:['>'],
    snipeconfig:['on'],automod:['off'],aiconfig:['on'],knowledge:['add reglas Reglas del servidor'],
    autoreact:['list'],responder:['list'],rolebutton:[ROLE+' Prueba'],purge:['2'],
    timeout:[OTHER,'10m','Prueba'],untimeout:[OTHER],kick:[OTHER,'Prueba'],ban:[OTHER,'Prueba'],warn:[OTHER,'Prueba'],
    warnings:[OTHER],clearwarn:[OTHER,'previa'],lockdownall:['lock CONFIRMAR '+ANNOUNCEMENTS],nick:[OTHER,'Apodo'],
    role:[OTHER,ROLE,'add'],slowmode:['5'],say:['Hola mundo'],ticketsetup:[CATEGORY,SUPPORT],
    play:[SPOTIFY],volume:['25'],loop:['off']
};
const prefixForms={access:'fakepermissions list',giveaway:'<#'+CHANNEL+'> hours: 5 prize: premio winners: 1',
    evento:'"Copa de prueba" '+eventStart+' '+eventEnd+' "Roblox TSB" - "Una descripción"'};
const musicOrder=['join','spotify','play','queue','nowplaying','pause','resume','volume','bass','slowed','loop','shuffle','skip','audiotest','stop','musicdiag'];
for(const surface of ['prefix','slash']){
    test('ejecuta el catálogo completo por '+surface+' con los transportes de prueba',async t=>{
        const config={WEB_BASE_URL:'https://timmy.example',WEB_ENABLED:'true',DISCORD_CLIENT_ID:BOT,DISCORD_CLIENT_SECRET:'test',
            SPOTIFY_CLIENT_ID:'test',SPOTIFY_CLIENT_SECRET:'test',ROBLOX_CLIENT_ID:'test',ROBLOX_CLIENT_SECRET:'test'};
        t.mock.property(process,'env',{...process.env,...config});
        const {app,store,invoke,publishDraw,deletedAndEditedMessages}=fixture(t), failures=[];
        const tiktokCalls=[];
        t.mock.method(TikTokDownloads.prototype,'command',(ctx,args)=>{
            tiktokCalls.push(args);
            return ctx.reply('Video de prueba.');
        });
        const values={...inputs};
        const names=[...app.commands.keys()].filter(n=>!musicOrder.includes(n)).concat(musicOrder);
        assert.equal(new Set(names).size,app.commands.size);
        assert.deepEqual(app.slashDefinitions().map(d=>d.name),[...app.commands.keys()].filter(n=>n!=='audiotest'&&!grouped.has(n)&&!musicGrouped.has(n)).concat('tsb','musica','server'));
        assert.deepEqual(new Set(app.slashDefinitions().find(d=>d.name==='server').options.map(o=>o.name)),grouped);
        for(const name of names.filter(n=>surface!=='slash'||n!=='audiotest')){
            if(name==='close'||name==='transcript')store.data.tickets[CHANNEL]={guildId:G,ownerId:OWNER};
            if(name==='join')delete store.data.tickets[CHANNEL];
            if(name==='snipe')deletedAndEditedMessages();
            try{
                const out=await invoke(surface,name,app.commands.get(name),values[name]||[],prefixForms[name],name==='socialreply'?OTHER:OWNER);
                assert.ok(out.length,'sin respuesta');
                const errors=out.filter(p=>p.content?.startsWith('❌')).map(p=>p.content).join('\n');
                assert.equal(errors,'');
                if(name==='giveaway'){
                    const id=await publishDraw(out.at(-1).components[0].components[0].custom_id);
                    values.gend=[id];values.greroll=[id];
                }
                if(name==='gend'||name==='greroll')assert.match(out.at(-1).content,/Sorteo terminado|Ganadores reemplazados/);
                if(name==='lockdownall')assert.ok(out.some(p=>p.content?.includes('avisos: OK')));
                if(name==='marry'){
                    const invitation=out.find(p=>p.components?.length);
                    const id=invitation.content.match(/ID de solicitud: `([a-f0-9-]+)`/)[1];
                    assert.ok(invitation.content.includes('/socialreply accion:aceptar id:'+id));
                    values.socialreply=['aceptar '+id];
                }
                if(name==='adopt'){
                    const invitation=out.find(p=>p.components?.length);
                    const id=invitation.content.match(/ID de solicitud: `([a-f0-9-]+)`/)[1];
                    assert.ok(invitation.content.includes('/socialreply accion:rechazar id:'+id));
                    await invoke('prefix','socialreply',app.commands.get('socialreply'),['aceptar '+id],undefined,CHILD);
                }
                if(name==='reactionrole'){
                    assert.ok(out.at(-1).components.length>=2);
                    assert.equal(out.at(-1).components.at(-1).components[0].disabled,true);
                    assert.equal(Object.keys(store.guild(G).voluntaryPanels||{}).length,0);
                }
                if(name==='prefix')assert.equal(store.guild(G).prefix,'>');
                if(name==='play'){
                    assert.ok(out.some(p=>p.content?.includes('Reproducción iniciada')));
                    assert.ok(app.music.sessions.get(G).current.bytes>0);
                }
                if(name==='audiotest')assert.equal(app.music.sessions.get(G).current.track.test,true);
            }catch(error){failures.push(name+' — '+error.message);}
        }
        assert.deepEqual(failures,[]);
        assert.deepEqual(tiktokCalls,[[TIKTOK]]);
    });
}
test('cada alias por prefijo despacha el mismo comando canónico', async t=>{
    const {app,invoke}=fixture(t);
    const seen=new Set();
    for(const d of app.definitions){
        t.mock.method(d,'handler',ctx=>ctx.reply(d.name));
        for(const alias of d.aliases){
            assert.ok(!seen.has(alias)&&!app.commands.has(alias),alias);
            seen.add(alias);
            const out=await invoke('prefix',alias,d,[]);
            assert.equal(out.at(-1)?.content,d.name,alias);
        }
    }
    assert.ok(seen.size>0);
});

test('native TSB slash score accepts independent fields and enforces referee role',async t=>{
    const {app,store,invoke}=fixture(t);
    const {Roblox}=require('../src/roblox-integration');
    const r=new Roblox(store);
    try{
        r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OWNER,'42',Date.now());
        r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OTHER,'43',Date.now());
    }finally{r.close();}
    const cfg=store.guild(G);
    cfg.tsb={enabled:true,refereeRole:ROLE,players:{
        [OWNER]:{roblox:'42',username:'A',phase:1,tier:'low',wins:0,losses:0},
        [OTHER]:{roblox:'43',username:'B',phase:2,tier:'mid',wins:0,losses:0}
    },matches:[]};
    const definition=app.slashDefinitions().find(d=>d.name==='tsb');
    assert.deepEqual(definition.options.map(p=>[p.name,p.type,p.required]),[['accion',3,true],['operacion',3,false]]);
    let out=await invoke('slash','tsb',{params:[]},[OWNER,OTHER,'10-7','Buen combate']);
    assert.match(out.at(-1).content,/árbitro/);
    assert.equal(cfg.tsb.matches.length,0);
    const guild=app.client.guilds.cache.get(G),member=await guild.members.fetch(OWNER);
    member.roles.cache.set(ROLE,{id:ROLE});
    out=await invoke('slash','tsb',{params:[]},[OWNER,OTHER,'10-7','Buen combate']);
    assert.equal(cfg.tsb.matches[0].note,'Buen combate');
    assert.equal(cfg.tsb.players[OWNER].wins,1);
    const result=out.at(-1);
    assert.equal(result.embeds,undefined);
    assert.equal(result.files.length,1);
    assert.match(result.files[0].name,/^tsb-score-.*\.png$/);
    assert.match(result.files[0].description,/10-7.*Buen combate/);
    const png=Buffer.from(result.files[0].attachment.data);
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    assert.equal(png.readUInt32BE(16),1000);
    assert.equal(png.readUInt32BE(20),490);
});

test('screenshot bulk privacy request reaches a real preview and button executes only public channels',async t=>{
 const {app,invoke}=fixture(t),g=app.client.guilds.cache.get(G),ch=g.channels.cache.get(CHANNEL),writes=[];
 g.roles.everyone={id:G,permissions:new PermissionsBitField(['ViewChannel','SendMessages'])};
 for(const c of g.channels.cache.values()){
  if(c.type===ChannelType.GuildCategory)continue;
  c.permissionOverwrites={cache:new Collection(),set:async value=>writes.push({id:c.id,value})};
 }
 const out=await invoke('bare','',null,[],'<@'+BOT+'> pon todos los canales existentes sean privados role a <@&'+ROLE+'>');
 const preview=out.find(x=>x.embeds?.[0]?.title==='Timmy · Privacidad de canales');
 assert.ok(preview,JSON.stringify(out));assert.equal(writes.length,0);
 const customId=preview.components[0].components[0].custom_id,actor=await g.members.fetch(OWNER),replies=[];
 const interaction={guild:g,guildId:G,channel:ch,channelId:CHANNEL,user:actor.user,member:actor,customId,
   isButton:()=>true,isChatInputCommand:()=>false,async deferReply(){this.deferred=true;this.ephemeral=true;},
   editReply:async p=>replies.push(p),followUp:async p=>replies.push(p),message:{edit:noop}};
 await app.client.listeners('interactionCreate')[0](interaction);
 assert.ok(replies.some(x=>x.content?.includes('Privacidad actualizada en 3 canales')),JSON.stringify(replies));
 assert.equal(writes.length,3);
 await app.client.listeners('interactionCreate')[0](interaction);
 assert.equal(writes.length,3);
});

test('Discord conversation keeps welcome channel through privacy reply and prepares aesthetic rename',async t=>{
 const {app}=fixture(t),g=app.client.guilds.cache.get(G),ch=g.channels.cache.get(CHANNEL),actor=await g.members.fetch(OWNER);
 const replies=[],writes=[];let seq=0;
 g.roles.everyone={id:G,permissions:new PermissionsBitField(['ViewChannel'])};
 ch.send=async payload=>{const data=typeof payload==='string'?{content:payload}:payload;const msg={id:String(++seq),author:app.client.user,channelId:CHANNEL};replies.push({data:JSON.parse(JSON.stringify(data)),msg});return msg;};
 ch.setName=async n=>{writes.push(n);ch.name=n;};
 const receive=app.client.listeners('messageCreate')[0];
 async function say(content,ref){await receive({guild:g,channel:ch,member:actor,author:actor.user,content,attachments:new Collection(),...(ref?{reference:{messageId:ref.id},fetchReference:async()=>ref}:{})});return replies.at(-1);}
 const first=await say('Timmy hazme un canal de bienvenida');
 assert.match(first.data.content,/#bienvenida/);
 const second=await say('privado',first.msg);assert.match(second.data.content,/#bienvenida será privado/);
 const missing=await say('Timmy, crea un canal privado para @Miembros');assert.match(missing.data.content,/todavía no existe/);
 const added='410000000000000092';
 g.roles.create=t.mock.fn(async ({name,permissions})=>{
  const role={...g.roles.cache.get(ROLE),id:added,name,permissions:new PermissionsBitField(permissions)};
  g.roles.cache.set(added,role);return role;
 });
 const empty=await say('creame un rol llamado miembros sin permisos',missing.msg);
 assert.match(empty.data.embeds[0].description,/Rol miembros creado/);
 assert.equal(g.roles.create.mock.callCount(),1);
 assert.equal(g.roles.cache.get(added).permissions.bitfield,0n);
 const draft=await say('Timmy, crea un canal privado para <@&'+added+'>');
 assert.match(draft.data.embeds[0].description,/Crear canal de texto.*bienvenida/);
 const rename=await say('timmy modifica el canal <#'+CHANNEL+'> por bienvenida con estilo de texto astetic');
 assert.match(rename.data.embeds[0].description,/✦・bienvenida/);assert.equal(writes.length,0);
 const customId=rename.data.components[0].components[0].custom_id,results=[];
 const i={guild:g,guildId:G,channel:ch,channelId:CHANNEL,user:actor.user,member:actor,customId,isButton:()=>true,isChatInputCommand:()=>false,async deferUpdate(){this.deferred=true;},async deferReply(){this.deferred=true;this.ephemeral=true;},editReply:async p=>results.push(p),followUp:async p=>results.push(p),message:{edit:noop}};
 await app.client.listeners('interactionCreate')[0](i);assert.deepEqual(writes,['✦・bienvenida']);
 assert.equal(results.length,1);assert.match(results[0].embeds[0].toJSON().description,/renombrado/);
});

test('/server staffconfig permite apagar con el canal eliminado y bloquea la reactivación',async t=>{
    const {app,store,nativeCall}=fixture(t), cfg=store.guild(G);
    const guild=app.client.guilds.cache.get(G), mod='410000000000000087';
    guild.roles.cache.set(mod,{...guild.roles.cache.get(ROLE),id:mod});
    const initial={mode:'enforce',staff:ROLE,mod,admin:ADMIN,channel:'310000000000000087',minutes:10,whitelist:[],revision:7};
    cfg.staffPolicy=initial;
    const change=(modo,who=OWNER)=>nativeCall('server',{accion:'mode',modo},who,'staffconfig');
    await change('off',OTHER);
    assert.deepEqual(cfg.staffPolicy,initial);
    const result=await change('off');
    assert.match(result.at(-1).content,/Jerarquía guardada/);
    assert.deepEqual(cfg.staffPolicy,{...initial,mode:'off',revision:8});
    const refused=await change('enforce');
    assert.match(refused.at(-1).content,/canal de avisos/);
    assert.equal(cfg.staffPolicy.mode,'off');
});

test('native slash configuration saves role, text and action fields, and blocks unauthorized writes',async t=>{
 const {store,nativeCall}=fixture(t);
 let out=await nativeCall('autorole',{rol:ROLE});assert.match(out.at(-1).content,/Autorrol actualizado/);assert.equal(store.guild(G).autorole,ROLE);
 out=await nativeCall('autorole',{rol:ROLE,estado:'off'});assert.match(out.at(-1).content,/Selecciona/);assert.equal(store.guild(G).autorole,ROLE);
 out=await nativeCall('automod',{estado:'off'},OTHER);assert.match(out.at(-1).content,/permiso|administrador/i);
 await nativeCall('automod',{estado:'off'});assert.equal(store.guild(G).automod,false);
 out=await nativeCall('autoreact',{accion:'add',frase:'hola mundo',emoji:'✨'});assert.match(out.at(-1).content,/Reacciones actualizadas/);assert.equal(store.guild(G).reactions[0].trigger,'hola mundo');
 out=await nativeCall('color',{valor:'#a2d67c'});assert.equal(out.at(-1).embeds[0].description,'#A2D67C');
 await nativeCall('autorole',{estado:'off'});assert.equal(store.guild(G).autorole,null);
});
test('/ask completa solicitudes vacías o pausadas sin responder a mensajes pasivos del ticket', async t => {
    const {app,store,nativeCall,invoke}=fixture(t);
    const ticket=store.data.tickets[CHANNEL]={guildId:G,ownerId:OWNER,aiActive:true,category:'soporte'};
    for (const pregunta of [undefined,'   ']) {
        const result=await nativeCall('ask',{pregunta});
        assert.equal(result.length,1);
        assert.match(result[0].content,/pregunta o adjunta/);
    }
    ticket.aiActive=false;
    for (const who of [OWNER,OTHER]) {
        const out=await nativeCall('ask',{pregunta:'¿Qué tal?'},who);
        assert.equal(out.length,1);
        assert.match(out[0].content,/pausado la IA/);
    }
    const prefix=await invoke('prefix','ask',app.commands.get('ask'),['Hola']);
    assert.match(prefix[0].content,/pausado la IA/);
    assert.deepEqual(await invoke('bare','ask',null,[],'¿Qué tal?'),[]);
    assert.equal(ticket.aiActive,false);
});

test('/autoreact entrega toda la lista sin exceder el límite ni activar menciones', async t => {
    const {store,nativeCall}=fixture(t),cfg=store.guild(G);
    const read=async()=> (await nativeCall('autoreact',{accion:'list'}))[0];
    assert.match((await read()).content,/Sin reacciones/);
    cfg.reactions=[{trigger:'@everyone',emoji:'🎉'}];
    const single=await read();
    assert.equal(single.content,'@everyone → 🎉');
    assert.deepEqual(single.allowedMentions.parse,[]);
    cfg.reactions=Array.from({length:25},(_,n)=>({trigger:String(n).padStart(80,'ñ'),emoji:'🎉'}));
    const reply=await read();
    assert.ok(reply.content.length<=2000);
    assert.equal(reply.files[0].name,'reacciones.txt');
    assert.equal(Buffer.from(reply.files[0].attachment.data).toString(),cfg.reactions.map(r=>r.trigger+' → '+r.emoji).join('\n'));
});

test('los comandos personalizados reservan rutas y permiten renombrar respuestas y acciones anteriores', async t => {
    const {app,store,nativeCall,invoke}=fixture(t),cfg=store.guild(G);
    for (const nombre of ['tsb','PROFILE','phase','bri','kill','filtros','ticketextra','design','ping','ayuda','constructor']) {
        await nativeCall('responder',{accion:'add',nombre,respuesta:'Hola'});
        await nativeCall('customcmd',{accion:'timeout',nombre,minutos:10});
        assert.equal(Object.hasOwn(cfg.custom,nombre.toLowerCase()),false);
        assert.equal(Object.hasOwn(cfg.customActions,nombre.toLowerCase()),false);
    }
    cfg.custom.bri='Anterior';
    cfg.customActions.tsb={type:'timeout',minutes:7};
    await nativeCall('responder',{accion:'add',nombre:'mi_saludo',respuesta:'Mi respuesta'});
    const mover=(nombre,nuevo_nombre,who=OWNER)=>nativeCall('customcmd',{accion:'rename',nombre,nuevo_nombre},who);
    await mover('bri','mi_saludo');
    await mover('bri','redes',OTHER);
    await mover('bri','ping');
    assert.equal(cfg.custom.bri,'Anterior');
    assert.equal(cfg.custom.mi_saludo,'Mi respuesta');
    assert.equal(cfg.custom.redes,undefined);
    await mover('bri','otro_saludo');
    await invoke('prefix','customcmd',app.commands.get('customcmd'),['rename','tsb','sancion']);
    const saved=new Store(store.directory).guild(G);
    assert.deepEqual(saved.custom,{mi_saludo:'Mi respuesta',otro_saludo:'Anterior'});
    assert.deepEqual(saved.customActions,{sancion:{type:'timeout',minutes:7}});
    const guild=app.client.guilds.cache.get(G);
    const ctx={user:{id:OWNER},guild,member:await guild.members.fetch(OWNER),channel:guild.channels.cache.get(CHANNEL)};
    const catalog=require('../src/command-catalog').catalog({ctx,cfg,definitions:app.definitions,slashDefinitions:app.slashDefinitions(),canShow:()=>true,canConfigure:()=>true,isAdmin:()=>true});
    assert.equal(catalog.prefix.get('mi_saludo').usage,'>mi_saludo');
    assert.equal((await invoke('prefix','otro_saludo',null,[]))[0].content,'Anterior');
    cfg.custom.kill='Antigua';
    await nativeCall('responder',{accion:'remove',nombre:'kill'});
    assert.equal(cfg.custom.kill,undefined);
});

test('la confirmación de /recuerda es silenciosa y /ask puede activar el aviso guardado', async t => {
    const {nativeCall} = fixture(t);
    const texto = 'si alguien dice árbitro, dile te llaman <@' + OWNER + '>';
    const [saved] = await nativeCall('recuerda', {accion:'guardar', texto});
    assert.match(saved.content, /responderé/);
    assert.deepEqual(saved.allowedMentions, {parse:[], repliedUser:false});
    const [reply] = await nativeCall('ask', {pregunta:'árbitro'}, OTHER);
    assert.equal(reply.content, 'te llaman <@' + OWNER + '>');
    assert.deepEqual(reply.allowedMentions, {parse:[], users:[OWNER], repliedUser:false});
});

test('los campos de texto slash conservan las palabras reservadas sin ejecutar acciones destructivas', async t => {
    const {store,nativeCall}=fixture(t);
    const cfg=store.guild(G);
    cfg.knowledgePages={reglas:'Conservar'};
    cfg.ticketTemplate='Panel anterior';
    cfg.ticketPanelTheme='personalizado';
    cfg.chatRules=[{trigger:'saludo',response:'hola'}];
    for(const contenido of ['clear','list','add','remove','general','primera línea\nsegunda línea']){
        const out=await nativeCall('knowledge',{accion:'general',contenido});
        assert.match(out[0].content,/Información actualizada/);
        assert.equal(cfg.knowledge,contenido);
        assert.deepEqual(cfg.knowledgePages,{reglas:'Conservar'});
    }
    for(const texto of ['quitar saludo','remove saludo','olvida saludo','lista']){
        await nativeCall('recuerda',{accion:'guardar',texto});
        assert.ok(Object.values(cfg.knowledgePages).includes(texto));
        assert.equal(cfg.chatRules.length,1);
    }
    await nativeCall('recuerda',{accion:'quitar',texto:'saludo'});
    assert.equal(cfg.chatRules.length,0);
    for(const accion of ['edit',undefined]){
        const out=await nativeCall('ticketdesign',{accion,plantilla:'reset'});
        assert.match(out[0].content,/Borrador/);
        assert.equal(cfg.ticketTemplate,'Panel anterior');
        assert.equal(cfg.ticketPanelTheme,'personalizado');
    }
    await nativeCall('ticketdesign',{accion:'reset'});
    assert.equal(cfg.ticketTemplate,null);
    assert.equal(cfg.ticketPanelTheme,null);
});

test('vaciar la información requiere confirmación explícita por slash y prefijo',async t=>{
    const {app,store,nativeCall,invoke}=fixture(t);
    const cfg=store.guild(G);
    const command=app.commands.get('knowledge');
    assert.equal(command.params.find(p=>p.name==='nombre').max_length,32);
    const prefijo=(...values)=>invoke('prefix','knowledge',command,values);
    await prefijo('Texto','anterior');
    await nativeCall('knowledge',{accion:'add',nombre:'reglas',contenido:'Conservar'});
    const rev=cfg.knowledgeRevision;
    await nativeCall('knowledge',{accion:'clear'});
    await nativeCall('knowledge',{accion:'clear',confirmacion:'CONFIRMAR',contenido:'incompatible'});
    await nativeCall('knowledge',{accion:'clear',confirmacion:'CONFIRMAR'},OTHER);
    await prefijo('clear');
    await prefijo('clear','CONFIRMAR','extra');
    assert.equal(cfg.knowledgeRevision,rev);
    assert.equal(cfg.knowledge,'Texto anterior');
    assert.equal(cfg.knowledgePages.reglas,'Conservar');
    await nativeCall('knowledge',{accion:'clear',confirmacion:'CONFIRMAR'});
    assert.equal(cfg.knowledge,'');
    assert.deepEqual(cfg.knowledgePages,{});
    await prefijo('add','reglas','Prueba');
    assert.equal(cfg.knowledgePages.reglas,'Prueba');
    await prefijo('clear','CONFIRMAR');
    assert.deepEqual(new Store(store.directory).guild(G).knowledgePages,{});
});

test('ticketsetup protege los casos normales y permite repetir los mismos ajustes',async t=>{
    const {app,store,nativeCall,invoke}=fixture(t);
    const cfg=store.guild(G), guild=app.client.guilds.cache.get(G);
    const otherCategory='310000000000000099';
    guild.channels.cache.set(otherCategory,{id:otherCategory,type:ChannelType.GuildCategory,guildId:G,guild});
    const setup=(soporte,categoria=CATEGORY)=>nativeCall('ticketsetup',{categoria,soporte});
    await setup(SUPPORT);
    store.data.tickets[CHANNEL]={guildId:G,ownerId:OTHER};
    assert.match((await setup(ROLE))[0].content,/Cierra los tickets/);
    assert.match((await setup(SUPPORT,otherCategory))[0].content,/Cierra los tickets/);
    assert.match((await invoke('prefix','ticketsetup',app.commands.get('ticketsetup'),[CATEGORY,ROLE]))[0].content,/Cierra los tickets/);
    assert.match((await setup(SUPPORT))[0].content,/Tickets configurados/);
    assert.equal(cfg.ticketCategory,CATEGORY);
    assert.equal(cfg.supportRole,SUPPORT);
    store.data.tickets={
        other:{guildId:'otro'},closed:{guildId:G,status:'closed'},archived:{guildId:G,closedAt:1},
        extra:{guildId:G,extraPanelId:'extra'},tsb:{guildId:G,competitive:true}
    };
    await setup(ROLE,otherCategory);
    assert.equal(new Store(store.directory).guild(G).supportRole,ROLE);
    assert.equal(cfg.ticketCategory,otherCategory);
});

test('ticketsetup espera una creación en curso y mantiene el mismo rol que los permisos del canal',async t=>{
    const {app,store,nativeCall}=fixture(t);
    const guild=app.client.guilds.cache.get(G);
    const user=(await guild.members.fetch(OTHER)).user;
    const cfg=store.guild(G);
    store.patchGuild(G,{supportRole:SUPPORT,ticketCategory:CATEGORY});
    const started=Promise.withResolvers(),finish=Promise.withResolvers();
    guild.channels.create=async data=>{started.resolve(data);await finish.promise;return guild.channels.cache.get(CHANNEL);};
    const opening=app.tickets.open({guild,user,fields:{getTextInputValue:()=>'Ayuda'},editReply:noop},'soporte');
    const permissions=(await Promise.race([started.promise,opening])).permissionOverwrites;
    assert.ok(permissions.some(o=>o.id===SUPPORT));
    const updating=nativeCall('ticketsetup',{categoria:CATEGORY,soporte:ROLE});
    await new Promise(resolve=>setImmediate(resolve));
    finish.resolve();
    await opening;
    assert.match((await updating).at(-1).content,/Cierra los tickets/);
    assert.equal(cfg.supportRole,SUPPORT);
    assert.ok(store.data.tickets[CHANNEL]);
});

test('programa un evento tras confirmar /server evento y vuelve a comprobar al organizador', async t => {
    const { app, nativeCall, member, messages } = fixture(t);
    const guild = app.client.guilds.cache.get(G);
    const channel = guild.channels.cache.get(CHANNEL);
    const announcements = guild.channels.cache.get(ANNOUNCEMENTS);
    const eventId = '610000000000000001';
    const eventUrl = 'https://discord.com/events/' + G + '/' + eventId;
    const requests = [], notices = [];

    app.client.token = 'mock-discord-token';
    app.client.rest = {
        options: {
            makeRequest: async (url, options) => {
                requests.push({ url, method: options.method, body: JSON.parse(options.body) });
                return Response.json({ id: eventId }, { status: 201 });
            }
        }
    };
    announcements.send = async payload => notices.push(payload);

    const server = app.slashDefinitions().find(definition => definition.name === 'server');
    const eventOptions = server.options.find(option => option.name === 'evento').options;
    assert.deepEqual(eventOptions.map(option => option.name), ['nombre', 'inicio', 'fin', 'lugar', 'voz', 'aviso', 'descripcion']);
    assert.deepEqual(eventOptions.find(option => option.name === 'voz').channel_types, [ChannelType.GuildVoice]);
    assert.deepEqual(eventOptions.find(option => option.name === 'aviso').channel_types, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
    const fields = {
        nombre: 'Copa de prueba', inicio: eventStart, fin: eventEnd,
        lugar: 'Roblox TSB', aviso: ANNOUNCEMENTS, descripcion: 'Eliminación directa'
    };

    let flags;
    const prepare = who => nativeCall('server', fields, who, 'evento', null, null, {
        async deferReply(options) {
            this.deferred = true;
            flags = options.flags;
        }
    });
    const receive = app.client.listeners('interactionCreate')[0];
    async function confirm(preview, message, who) {
        const customId = preview.components[0].components[0].custom_id;
        assert.match(customId, /^tm:event:create:[a-f0-9]{24}$/);
        const replies = [];
        const reply = async payload => replies.push(payload);
        await receive({
            guild, guildId: G, channel, channelId: CHANNEL, user: member(who).user, message, customId,
            isButton: () => true, isChatInputCommand: () => false, reply, editReply: reply, followUp: reply,
            async deferUpdate() { this.deferred = true; }
        });
        return replies.at(-1);
    }

    const refused = await prepare(OTHER);
    assert.match(refused.at(-1).content, /administrador/i);
    const conflicting = await nativeCall('server', { ...fields, voz: VOICE }, OWNER, 'evento');
    assert.match(conflicting.at(-1).content, /solo una de las dos/);

    const [preview] = await prepare(OWNER);
    const previewMessage = messages.last();
    assert.equal(flags, MessageFlags.Ephemeral);
    assert.equal(preview.embeds[0].title, fields.nombre);
    assert.equal(preview.embeds[0].description, fields.descripcion);
    assert.equal(requests.length, 0);
    assert.equal(notices.length, 0);
    assert.match((await confirm(preview, previewMessage, OTHER)).content, /❌/);
    assert.equal(requests.length, 0);

    const outcomes = await Promise.all([confirm(preview, previewMessage, OWNER), confirm(preview, previewMessage, OWNER)]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'POST');
    assert.equal(new URL(requests[0].url).pathname, '/api/v10/guilds/' + G + '/scheduled-events');
    assert.equal(requests[0].body.name, fields.nombre);
    assert.equal(requests[0].body.description, fields.descripcion);
    assert.equal(requests[0].body.entity_metadata.location, fields.lugar);
    const created = outcomes.find(outcome => outcome.components?.[0]?.components[0]?.url === eventUrl);
    assert.ok(created);
    assert.deepEqual(created.embeds, []);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].components[0].components[0].url, eventUrl);

    member(OTHER).permissions.add('Administrator');
    const [revokedPreview] = await prepare(OTHER);
    member(OTHER).permissions.remove('Administrator');
    assert.match((await confirm(revokedPreview, messages.last(), OTHER)).content, /ya no tiene permiso/i);
    assert.equal(requests.length, 1);
    assert.equal(notices.length, 1);
});

test('native tournament route renders, enrolls through button, updates one board and announces champion',async t=>{
 const {app,store,nativeCall,member,messages}=fixture(t);
 const REF='210000000000000004';
 const referee=member(REF,10,false);referee.roles.cache.set(ROLE,{id:ROLE});
 const {Roblox}=require('../src/roblox-integration'),r=new Roblox(store);
 try{
   r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OWNER,'42',Date.now());
   r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OTHER,'43',Date.now());
 }finally{r.close();}
 store.guild(G).tsb={enabled:true,refereeRole:ROLE,players:{
  [OWNER]:{roblox:'42',username:'A',phase:1,tier:'low',wins:0,losses:0},
  [OTHER]:{roblox:'43',username:'B',phase:2,tier:'mid',wins:0,losses:0}},matches:[]};
 const current=()=>store.guild(G).tsbTournament;
 const call=(sub,values={},who=OWNER,board=null)=>nativeCall('tsb',values,who,sub,'torneo',board);
 const err=(out,re)=>assert.match(out.at(-1).content,re);
 err(await call('crear',{nombre:'Copa',jugadores:2},OTHER),/Solo Staff/);
 const created=await call('crear',{nombre:'Copa 2026',jugadores:2,premio:'1000 Robux'});
 assert.match(created.at(-1).content,/Torneo creado/);
 const png=created.find(p=>p.files?.length).files[0];assert.match(png.name,/tsb-torneo/);assert.deepEqual(png.attachment.data.slice(0,8),[137,80,78,71,13,10,26,10]);
 const board=current().messageId, original=messages.get(board), edits=[];
 original.edit=async payload=>{edits.push(payload);return original;};
 err(await call('unir',{},REF,board),/perfil/);
 await call('unir',{},OWNER,board);assert.equal(current().players.length,1);
 err(await call('unir',{},OWNER,board),/inscrito/);
 await call('unir',{},OTHER,board);assert.equal(current().players.length,2);
 assert.equal(edits.at(-1).components.length,0);assert.equal(current().messageId,board);
 await call('iniciar',{},REF);assert.equal(current().status,'running');
 err(await call('match',{jugador_a:OWNER,jugador_b:OTHER,ganador:OTHER,resultado:'10-0'},OWNER),/Otro miembro/);
 const out=await call('match',{jugador_a:OWNER,jugador_b:OTHER,ganador:OTHER,resultado:'10-0'},REF);
 assert.equal(current().status,'finished');assert.equal(current().winner,OTHER);assert.equal(current().rounds[0][0].score,'0-10');
 assert.match(out.at(-1).content,/Campeón/);assert.equal(current().messageId,board);
 assert.ok(edits.length>=4);assert.equal(edits.at(-1).files[0].attachment.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});

test('single /tsb menu shows only required native modal fields and completes a tournament',async t=>{
 const {store,nativeCall,member}=fixture(t),REF='210000000000000004';
 member(REF,10,false).roles.cache.set(ROLE,{id:ROLE});
 const {Roblox}=require('../src/roblox-integration'),r=new Roblox(store);
 try{r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OWNER,'42',Date.now());r.db().prepare('INSERT INTO links VALUES(?,?,?)').run(OTHER,'43',Date.now());}finally{r.close();}
 store.guild(G).tsb={enabled:true,refereeRole:ROLE,players:{[OWNER]:{roblox:'42',username:'A',phase:1,tier:'low',wins:0,losses:0},[OTHER]:{roblox:'43',username:'B',phase:2,tier:'mid',wins:0,losses:0}},matches:[]};
 const slash=(op,who=OWNER,accion='torneo')=>nativeCall('tsb',{accion,...(op?{operacion:op}:{})},who);
 const submit=(modal,v,who=OWNER)=>nativeCall('tsb',{},who,null,null,null,{customId:modal.custom_id,isChatInputCommand:()=>false,isModalSubmit:()=>true,fields:{getTextInputValue:k=>v[k]||'',getSelectedUsers:k=>new Map([[v[k],{}]])}});
 const out=await slash(null,OTHER);assert.deepEqual(out[0].components[0].components[0].options.map(x=>x.value),['salir','unir','ver']);
 const managerMenu=await slash(null);const selector=managerMenu[0].components[0].components[0];
 assert.equal(selector.options.length,9);
 const chosen=await nativeCall('tsb',{},OWNER,null,null,null,{customId:selector.custom_id,isChatInputCommand:()=>false,isStringSelectMenu:()=>true,values:['crear']});
 const modal=chosen[0].modal;assert.deepEqual(modal.components.map(x=>x.component.custom_id),['nombre','jugadores','premio']);
 assert.match((await submit(modal,{nombre:'Copa',jugadores:'2'},OTHER)).at(-1).content,/pertenece/);
 assert.match((await submit(modal,{nombre:'Copa',jugadores:'2',premio:'100 Robux'})).at(-1).content,/Torneo creado/);
 assert.match((await submit(modal,{nombre:'Copa',jugadores:'2'})).at(-1).content,/caducó/);
 await slash('unir',OWNER);await slash('unir',OTHER);await slash('iniciar',REF);
 const match=(await slash('match',REF))[0].modal;
 assert.deepEqual(match.components.map(x=>x.component.type),[5,5,5,4]);
 await submit(match,{jugador_a:OWNER,jugador_b:OTHER,ganador:OTHER,resultado:'10-0'},REF);
 assert.equal(store.guild(G).tsbTournament.winner,OTHER);
 const score=(await slash(null,REF,'score'))[0].modal;
 assert.deepEqual(score.components.map(x=>x.component.custom_id),['jugador_a','jugador_b','resultado','nota']);
 await submit(score,{jugador_a:OWNER,jugador_b:OTHER,resultado:'10-7',nota:'Prueba'},REF);
 assert.equal(store.guild(G).tsb.matches.length,1);
});

test('natural language media requests intercept AI and return a real GIF, including message replies',async t=>{
 const {store,mediaMessage}=fixture(t);store.guild(G).ai=true;
 for(const reference of [false,true]){
  const out=await mediaMessage('<@'+BOT+'> hazlo gif we',{reference});
  const file=out.at(-1).files[0];assert.equal(file.name,'timmy-gif.gif');
  assert.match(Buffer.from(file.attachment.data).subarray(0,6).toString(),/^GIF8[79]a$/);
 }
});

test('mt uses referenced author server nickname and avatar, not caller identity',async t=>{
 const {app,invoke}=fixture(t);
 for(const surface of ['prefix','slash']){
  const out=await invoke(surface,'mt',app.commands.get('mt'),[]);
  const f=out.at(-1).files[0];assert.equal(f.name,'timmy-mt.png');
  assert.equal(f.description,'Cita de Pendejoyo: ola soy yo');
  const b=Buffer.from(f.attachment.data);assert.equal(b.readUInt32BE(16),1536);assert.equal(b.readUInt32BE(20),864);
 }
});
