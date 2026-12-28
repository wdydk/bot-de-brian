'use strict';
require('dotenv').config({ quiet: true });
const path = require('node:path');
const {
    Client, GatewayIntentBits: I, Partials, EmbedBuilder, ActivityType,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, AttachmentBuilder, MessageFlags,
    ApplicationIntegrationType, InteractionContextType, escapeMarkdown
} = require('discord.js');
const { UserError, cut, idOf, integer, duration, tokenize, render, ExpiringCache, Serial, updateKnowledge } = require('./src/core');
const { P, requirePermission, requireHierarchy, safeRole } = require('./src/permissions');
const { isAdmin, canUse, canShow } = require('./src/access');
const { parsePrivateChannel, createPrivateChannel } = require('./src/private-channels');
const { parseAdminBuild, executeAdminBuild } = require('./src/admin-build');
const {parseStaffBundle,parseStaffPreset,inspect:inspectStaffBundle,executeStaffBundle}=require('./src/admin-staff-bundle');
const adminIntent=require('./src/admin-intent');
const serverBuilder=require('./src/server-builder');
const {card,working}=require('./src/work-cards');
const xpDesigner=require('./src/xp-designer');
const emojiFinderModule=require('./src/emoji-finder');
const supportPlan=require('./src/support-plan');
const channelDialogue=require('./src/channel-dialogue');
const channelPrivacy=require('./src/bulk-channel-privacy');
const selectedPrivacy=require('./src/selected-channel-privacy');
const adminConversation=require('./src/admin-conversation');
const adminActions=require('./src/admin-actions');
const expressions=require('./src/expression-import');
const {installServerAudit}=require('./src/server-audit');
const {installServerPro,recordActivity}=require('./src/server-pro');
const { moderationList } = require('./src/moderation-records');
const { registerGlobalCommands } = require('./src/discord-user-install');
const {Analytics}=require('./src/analytics');
const { Competitive } = require('./src/competitive');
const { CompetitiveTickets, inviteRequest } = require('./src/competitive-tickets');
const { ProfileSetup } = require('./src/competitive-profile');
const { parseRoleCreation, parseRoleAssignment, requireConfiguredAdmin, createRequestedRole, resolveAssignmentRole } = require('./src/ai-role-actions');
const { Rewards, boostTypes, installRewards } = require('./src/rewards');
const { Birthdays } = require('./src/birthdays');
const { BoosterRoles, instructions: roleInstructions } = require('./src/booster-roles');
const { intake } = require('./src/ticket-intake');
const { Giveaways } = require('./src/giveaways');
const { ScheduledEvents, usage: eventUsage } = require('./src/scheduled-events');
const { parsePublication } = require('./src/giveaway-request');
const { Verification } = require('./src/verification');
const { Protection } = require('./src/protection');
const { communitySetup } = require('./src/community-setup');
const { topicOf, communityAnswer, accessLabel } = require('./src/community-help');
const { installSetup } = require('./src/setup');
const { ServerTags } = require('./src/server-tags');
const { validatePrefix } = require('./src/setup-prefix');
const {nativeParams,nativeArgs}=require('./src/native-slash');
const mediaTools=require('./src/media-center');
const { TikTokDownloads } = require('./src/tiktok');
const {createTsbMenu,slashOptions:tsbSlashOptions}=require('./src/tsb-menu');
const { BulkRoles } = require('./src/bulk-roles');
const { moderationTopic, banAdvice, autoModInfo } = require('./src/moderation');
const { installAccess, accessArguments, guardCommunityRole, guardEarnedRole, guardSelfAssignable } = require('./src/delegation');
const { EmojiPack, emojiChoice, catalog } = require('./src/emojis');
const { parseRequest, saveRequest, removeMemory, listMemory, matchingRule } = require('./src/memory');
const { Music, generateDependencyReport } = require('./src/music');
const { spotifyLibrary } = require('./src/spotify-library');
const { lavalinkInfo, formatLavalinkInfo, publicMusicStatus } = require('./src/lavalink-info');
const { MusicSelectionError, parseVoiceInput, supportsSpotifyPlayback, musicLinkInChannel } = require('./src/music-selection');
const { musicContextKey, spotifyQuery, musicIntent } = require('./src/music-context');
const { Assistant, casualModeRequest } = require('./src/ai');
const { ImageRequests } = require('./src/image-requests');
const { VisualRequests } = require('./src/visual-requests');
const { ClipRequests, clipIntent, zeroId: clipZeroId, expired: clipExpired } = require('./src/clip-requests');
const { searchIntent } = require('./src/visual-intent');
const { createCreatorSetup } = require('./src/creator-setup');
const { relevantKnowledge } = require('./src/knowledge-retrieval');
const commandCatalog = require('./src/command-catalog');
const commandHelp = require('./src/command-help');
const {createSensei}=require('./src/sensei');
const {createLoveVideo}=require('./src/love-video');
const { isMusicCandidateV2, routeLocal, safeProposal, MusicApprovals } = require('./src/ai-music-actions');
const { Tickets } = require('./src/tickets');
const { Studio } = require('./src/studio');
const { installDesignCommands, sendGreeting, embedRequest } = require('./src/design-commands');

const { openStore } = require('./src/persistence');
const { createVoiceAi, logCode: voiceErrorCode } = require('./src/voice-ai');
const { attachVoiceEvents } = require('./src/voice-ai/discord-events');
const { createVoiceOwnership } = require('./src/voice-ai/ownership');
const { createChannelReader } = require('./src/channel-reader');
const { rank, policyOf, savePolicy, installAudit, canConfigure, roleIds } = require('./src/staff-policy');
const { validateCustom, saveCustom, renameCustom, removeCustom } = require('./src/custom-commands');
const { randomInt, randomUUID } = require('node:crypto');

function buildBot({ store, client, ai } = {}) {
    store ||= openStore(process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.DATA_DIR || path.join(__dirname, 'data'), {
        onFailure: error => {
            console.error('[PERSISTENCIA] Escritura no confirmada; se detiene Timmy para proteger los datos.');
            // Remote errors are sanitized by the persistence adapter. Other errors may contain paths.
            if (typeof error?.message === 'string' && /^Supabase \[(lectura|escritura)\]/.test(error.message)) console.error(error.message);
            if (require.main === module) process.exit(1);
            throw error;
        }
    });
    client ||= new Client({
        intents: [I.Guilds, I.GuildMembers, I.GuildMessages, I.MessageContent,
            I.GuildPresences, I.GuildVoiceStates, I.DirectMessages, I.GuildModeration, I.GuildMessageReactions],
        partials: [Partials.Channel, Partials.Message, Partials.User, Partials.GuildMember, Partials.Reaction],
        allowedMentions: { parse: [], repliedUser: false }
    });
    ai ||= new Assistant();
    const clips = new ClipRequests(store.directory);
    const visuals = new VisualRequests(ai);
    visuals.onResult = visuals.search.onResult = (ctx, message) => clips.remember(ctx, message);
    const images = new ImageRequests(client, ai, visuals);
    const emojis = new EmojiPack(client);
    const sensei=createSensei();
    const loveVideo=createLoveVideo();
    const ownerControl=require('./src/owner-control').createOwnerControl(client,store);
    const creatorSetup = createCreatorSetup({
        client, store, guildAllowed: id => !ownerControl.blocked(id),
        enabled: ai.available && ai.provider === 'openai'
    });
    ai.emojiGuide=()=>emojis.guide();
    const banPrompts = new ExpiringCache(120000, 1000);
    const channelCreations = new Serial();
    const staffBuilds=new ExpiringCache(120000,1000);
    const adminPlans=new ExpiringCache(120000,1000);
    const adminQuestions=new ExpiringCache(300000,1000);
    const adminPreviewIds=new ExpiringCache(300000,1000);
    const emojiFinder=new emojiFinderModule.EmojiFinder();
    const channelDialog=new channelDialogue.ChannelDialogue();
    const bulkPrivacy=new channelPrivacy.BulkPrivacy();
    const adminContext=adminConversation.createContext();
    const adminModerationPlans=new ExpiringCache(120000,1000);
    const bulkRoles = new BulkRoles(store);
    const moderationChats = new ExpiringCache(5 * 60000, 1000);
    const replyCooldown = new ExpiringCache(5000, 5000);
    const ruleMentionCooldown = new ExpiringCache(5000, 5000);
    const voiceAi = createVoiceAi({ client, store, guildAllowed: id => !ownerControl.blocked(id) });
    const music = new Music(client, store, voiceAi.musicOptions || { voiceOwnership: createVoiceOwnership() });
    function voiceEvent(action) {
        const report = error => console.warn('[VOICE AI]', voiceErrorCode(error, 'VOICE_EVENT_FAILED'));
        try { Promise.resolve(action()).catch(report); }
        catch (error) { report(error); }
    }
    attachVoiceEvents(client, voiceAi, id => !ownerControl.blocked(id));
    const musicApprovals = new MusicApprovals(new ExpiringCache(120000,1000));
    const musicRequests = new ExpiringCache(10*60000,5000);
    let musicRequestOrder = 0;
    const snipes = new ExpiringCache(5 * 60000, 1000);
    const edits = new ExpiringCache(5 * 60000, 1000);
    const cooldown = new ExpiringCache(1500, 10000);
    const reactionCooldown = new ExpiringCache(5000, 5000);
    const spam = new ExpiringCache(8000, 5000);
    const autoSanctions = new ExpiringCache(60000, 1000);
    const commands = new Map();
    const aliases = new Map();
    const definitions = [];
    const {OfficialRuntime}=require('./src/official-runtime');
    const officialRuntime=new OfficialRuntime({client,store,music,ai,defs:definitions,slashDefinitions,origin:require('./src/web').publicOrigin(process.env)});
    let stopping = false;
    let ownerRetry = null;
    let webServer = null;

    const embed = (title, text) => new EmbedBuilder().setColor(0x7c83ff).setTitle(cut(title, 256)).setDescription(cut(text, 4000));
    async function log(guild, title, text) {
        if(text&&typeof text==='object'&&text.actor){
            const actor=typeof text.actor==='object'?text.actor.id:text.actor;
            if(/^\d{17,20}$/.test(actor||'')&&actor!==client.user?.id) {
                try{const target=typeof text.target==='object'?text.target.id:text.target;
                    if (!String(title).startsWith('Anti-Nuke')) recordActivity(store, guild.id, {
                        id: text.auditId || randomUUID(), actor, title: String(title).slice(0,100), at: Date.now(),
                        ...(text.operation && { operation: text.operation }),
                        ...(text.nativeAudit && /^\d{17,20}$/.test(target || '') ? { target, native:true, reason:String(text.reason || '').slice(0,300) } : {})
                    });
                }
                catch(e){console.warn('[ACTIVITY]',e.code||e.name);}
            }
        }
        const cfg = store.guild(guild.id);
        if (!cfg.logChannel) return;
        try {
            const channel = await guild.channels.fetch(cfg.logChannel);
            if (channel?.isTextBased()) await channel.send({ embeds: [require('./src/audit-logs').buildAuditLog(guild,title,text,undefined,cfg.logStyle)], allowedMentions:{parse:[],repliedUser:false} });
        } catch (error) { console.error('[LOG]', error.code || error.name); }
    }
    const tickets = new Tickets(client, store, log);
    const extraTickets = new (require('./src/extra-tickets').ExtraTickets)(store,tickets);
    const bri = new (require('./src/bri-mode').BriMode)(store);
    const studio = new Studio();
    const giveaways = new Giveaways(store, client, studio);
    const scheduledEvents = new ScheduledEvents(store, client);
    const rewards = new Rewards(store, log);
    const analytics=new Analytics(store);
    const boosterRoles = new BoosterRoles(store);
    const birthdays = new Birthdays(store,client);
    const verification = new Verification(store, tickets, log);
    const protection = new Protection(store, log, assignWelcomeRole);
    const roblox=new (require('./src/roblox-integration').Roblox)(store);
    const competitive=new Competitive(store,roblox);
    const competitiveTickets=new CompetitiveTickets(store,tickets,competitive,ai);
    const profileSetup=new ProfileSetup(competitive,roblox,client);
    const utilityCenter=new (require('./src/utility-center').UtilityCenter)(ai);
    const mediaCenter=new mediaTools.MediaCenter();
    const tiktokDownloads = new TikTokDownloads({
        directory: process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_ID
            ? process.env.RAILWAY_VOLUME_MOUNT_PATH : store.directory
    });
    const voiceMaster=new (require('./src/voice-master').VoiceMaster)(store);
    const { SocialCenter, ANIME_INTERACTIONS } = require('./src/social-center');
    const socialCenter = new SocialCenter(store);
    client.on('voiceStateUpdate',(old,next)=>voiceMaster.update(old,next).catch(e=>console.warn('[VOICE MASTER]',e.code||e.name)));
    const communityExpansion=new (require('./src/community-expansion').CommunityExpansion)(store);
    client.on('messageReactionAdd',(reaction,user)=>communityExpansion.reaction(reaction,user).catch(e=>console.warn('[COMMUNITY REACTION]',e.code||e.name)));
    const security=new (require('./src/security-expansion').SecurityExpansion)(store,log);
    const serverTags = new ServerTags({ client, store, security, log, allowed: id => !ownerControl.blocked(id) });
    client.on('guildAuditLogEntryCreate',(entry,guild)=>security.audit(entry,guild,client.user?.id).catch(e=>console.warn('[ANTI NUKE]',e.code||e.name)));
    const community = communitySetup({ store, rewards, verification, protection, getChannel, getRole, setSnipe });
    function add(name, description, usage, options, handler) {
        const def = { name, description, usage, guild: options.guild !== false && !options.privateChats,
            privateChats: Boolean(options.privateChats), botDm: options.botDm !== false,
            permission: options.permission, adminOnly: Boolean(options.adminOnly || options.category === 'Configuración'),
            private: Boolean(options.private), raw: Boolean(options.raw), handler, category: options.category || 'Utilidades',
            params: nativeParams(name,options.params || []), aliases: options.aliases || [] };
        definitions.push(def); commands.set(name, def);
        for (const alias of def.aliases) aliases.set(alias, name);
    }
    const textParam = (name, description, required = true) => ({ type: 3, name, description, required });
    const userParam = (name = 'usuario', required = true) => ({ type: 6, name, description: 'Miembro del servidor', required });
    const numParam = (name, description, min, max, required = true) => ({ type: 4, name, description, min_value: min, max_value: max, required });
    const optConfig = (permission = P.ManageGuild) => ({ permission, private: true, category: 'Configuración', params: [textParam('opciones', 'Opciones según >help. Admite menciones y IDs.')] });
    async function getMember(ctx, input = ctx.user.id, fresh = false) {
        const id = idOf(input);
        return ctx.guild.members.fetch(fresh ? { user: id, force: true } : id).catch(() => { throw new UserError('No encontré ese miembro en este servidor.'); });
    }
    async function getChannel(ctx, input, category = false) {
        const channel = await ctx.guild.channels.fetch(idOf(input)).catch(() => null);
        if (!channel || (category ? channel.type !== ChannelType.GuildCategory : channel.type !== ChannelType.GuildText)) {
            throw new UserError(category ? 'Indica el ID de una categoría.' : 'Indica un canal de texto con #canal o su ID.');
        }
        if (!category && !channel.permissionsFor(ctx.member)?.has([P.ViewChannel, P.SendMessages])) throw new UserError('No tienes acceso para escribir en ese canal.');
        return channel;
    }
    async function getRole(ctx, input, force = false) {
        const role = await ctx.guild.roles.fetch(idOf(input), { force }).catch(() => null);
        if (!role) throw new UserError('No encontré ese rol.');
        return role;
    }
    async function setLogChannel(ctx, input) {
        let id = null;
        if (input !== 'off') {
            const channel = await getChannel(ctx, input);
            const me = await ctx.guild.members.fetchMe();
            if (channel.guildId !== ctx.guild.id || !channel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) {
                throw new UserError('Para guardar registros aquí, Timmy necesita Ver canal, Enviar mensajes e Insertar enlaces en el canal elegido.');
            }
            id = channel.id;
        }
        store.patchGuild(ctx.guild.id, { logChannel: id });
    }
    async function botPermission(ctx, permission) {
        if (permission === P.BanMembers) {
            const me = await ctx.guild.members.fetchMe({ force: true });
            if (!me.permissions.has(P.BanMembers)) throw new UserError('A Timmy le falta el permiso Banear miembros en este servidor.');
            return me;
        }
        const me = await ctx.guild.members.fetchMe();
        const perms = ctx.channel?.permissionsFor?.(me) || me.permissions;
        if (!perms.has(permission)) throw new UserError('Al bot le falta el permiso necesario para esta acción.');
        return me;
    }
    async function modTarget(ctx, input, permission) {
        if (permission === P.BanMembers) requireBansEnabled(ctx.guild);
        const target = await getMember(ctx, input, Boolean(ctx.source));
        const me = await botPermission(ctx, permission);
        requireHierarchy(ctx.member, target, me);
        if (!ctx.member.permissions.has(permission) && !isAdmin(ctx.member, ctx.guild) && isAdmin(target, ctx.guild)) {
            throw new UserError('Los permisos delegados no permiten moderar a un administrador.');
        }
        return target;
    }
    function checkStaff(member) { return isAdmin(member) || member.permissions.has(P.ManageMessages) || member.permissions.has(P.ModerateMembers); }
    const aiKey = ctx => `${ctx.guild?.id || 'dm'}:${ctx.channel.id}:${ctx.user.id}:${ctx.guild ? store.guild(ctx.guild.id).knowledgeRevision : 0}`;
    async function remember(ctx, request) {
        if (!ctx.guild) throw new UserError('Las notas y reglas compartidas se configuran dentro de su servidor.');
        if (ctx.source) ctx.member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
        if (!isAdmin(ctx.member, ctx.guild)) throw new UserError('Solo el dueño o un administrador puede guardar reglas y notas para este servidor.');
        const content = saveRequest(store, ctx.guild.id, request);
        return ctx.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
    }
    async function applyRule(rule, ctx) {
        if (rule.response) {
            const content = render(rule.response, ctx.member);
            // Different authors and command paths can trigger the same notification at once.
            const users = (rule.mentionIds || []).filter(id => {
                const key = ctx.guild.id + ':' + id;
                if (ruleMentionCooldown.get(key)) return false;
                ruleMentionCooldown.set(key, true);
                return true;
            });
            const allowedMentions = { parse: [], repliedUser: false };
            if (users.length) allowedMentions.users = users;
            await ctx.reply({ content, allowedMentions });
        }
        if (rule.reaction) {
            const icon = emojis.resolve(rule.reaction, true);
            if (!ctx.source?.react) {
                // Una interacción slash no tiene un mensaje del usuario al que poner reacción.
                await ctx.reply(String(emojis.resolve(rule.reaction)));
            } else {
                try { await ctx.source.react(icon); }
                catch {
                    if (Object.hasOwn(catalog, rule.reaction) && icon !== catalog[rule.reaction].icon) {
                        try { await ctx.source.react(catalog[rule.reaction].icon); return; } catch {}
                    }
                    throw new UserError('No pude reaccionar en este canal. Revisa Añadir reacciones, Leer el historial y el emoji.');
                }
            }
        }
    }
    async function tryAdminAction(ctx,text,options={}){
        let plan=adminActions.request(text,client.user?.id,Boolean(options.requireAddress));
        const semantic=!plan&&options.semantic&&adminActions.candidate(text,client.user?.id,Boolean(options.requireAddress));
        if((!plan&&!semantic)||!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        // An explicit request never grants authority: use the designated admin and normal dispatcher.
        ctx.member=await requireConfiguredAdmin(ctx,cfg);
        if(semantic){plan=await adminActions.propose(ai,ctx,text);if(!plan)return false;}
        const action=await adminActions.resolve(ctx,plan,client.user?.id);
        if(semantic&&plan.type!=='bulk')action.confirm=true;
        if(action.confirm){
            const token=randomUUID();
            adminModerationPlans.set(token,{guildId:ctx.guild.id,userId:ctx.user.id,channelId:ctx.channel.id,action});
            await ctx.reply({content:'**Confirmar acción administrativa**\n'+(action.summary|| (plan.type==='whitelist'?'Whitelist: '+plan.operation+' <@'+action.args[2]+'>':'Retirar timeout a <@'+action.args[0]+'>'))+(action.command==='role'?' · <@&'+action.args[1]+'>':''),
                components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:adminmod:'+token+':confirm').setLabel('Confirmar acción').setStyle(ButtonStyle.Danger),new ButtonBuilder().setCustomId('tm:adminmod:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))],allowedMentions:{parse:[]}});
        }else await execute(ctx,action.command,action.args,{fromAsk:true});
        return true;
    }
    async function tryAdminConversation(ctx,text,options={}){
        if(!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        const t=adminConversation.clean(text,client.user?.id,Boolean(options.requireAddress));
        if(t===null)return false;
        const key=adminContext.key(ctx),draft=adminContext.pending.get(key);
        if(draft&&/^(?:cancela(?:r)?|olvidalo|cancelado)[.!]?$/iu.test(t)){adminContext.pending.delete(key);await ctx.reply('Cancelé la solicitud pendiente. No hice cambios.');return true;}
        const creation=adminConversation.parseCreate(t);
        const preset=adminConversation.profile(t);
        const access=adminConversation.channelRequest(t);
        if(creation||draft?.kind==='role'&&preset||access||draft?.kind==='access'&&/^(?:ver|leer|escribir|enviar|que pueda)\b/iu.test(t)){
            await requireConfiguredAdmin(ctx,cfg);
            if(creation||draft?.kind==='role'&&preset){
                const role=creation||draft;
                const chosen=creation?.preset||(!creation?preset:null);
                if(!chosen){
                    adminContext.recent.delete(key);
                    adminContext.pending.set(key,{kind:'role',name:role.name});
                    await ctx.reply('Voy a preparar el rol «'+role.name+'». ¿Qué perfil quieres: Staff o Moderador? Responde a este mensaje con el perfil. No he creado nada todavía.');
                    return true;
                }
                adminContext.pending.delete(key);
                adminContext.recent.delete(key);
                await previewAdminPlan(ctx,adminIntent.validate({kind:'plan',actions:[{type:'create_role',name:role.name,permissions:adminConversation.profiles[chosen]}]}));return true;
            }
            let request=access;
            if(!request&&draft?.kind==='access'){
                const permissions=adminConversation.channelRequest('agrega el rol a este canal '+t)?.permissions||[];
                request={role:draft.role,channel:draft.channel,permissions};
            }
            const last=adminContext.recent.get(key);
            const role=request.role||(draft?.kind==='access'?draft.role:null)||last?.id;
            const channel=request.channel||(draft?.kind==='access'?draft.channel:null)||ctx.channel.id;
            if(!role){await ctx.reply('¿Qué rol quieres añadir? Menciónalo con @ y dime si puede ver, leer historial o enviar mensajes en este canal.');return true;}
            if(!request.permissions.length){adminContext.pending.set(key,{kind:'access',role,channel});await ctx.reply('Entendido. ¿Qué permisos quieres añadir al rol <@&'+role+'> en <#'+channel+'>? Puedes responder «ver canal y escribir» o «ver, leer historial y enviar mensajes».');return true;}
            adminContext.pending.delete(key);
            await previewAdminPlan(ctx,adminIntent.validate({kind:'plan',actions:[{type:'channel_access',role,channel,permissions:request.permissions}]}));return true;
        }
        return false;
    }
    function privacyTickets(guildId){return Object.entries(store.data.tickets||{}).filter(([,t])=>t.guildId===guildId).map(([id])=>id);}
    function requireAdminChannel(ctx){
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())
            throw new UserError('Usa un canal normal con la IA habilitada.');
        return cfg;
    }
    async function handleSelectedPrivacy(ctx,request,prior=null){
        const key=adminContext.key(ctx);
        return channelCreations.run(ctx.guild.id,async()=>{
            const cfg=requireAdminChannel(ctx);
            await requireConfiguredAdmin(ctx,cfg);
            if(prior&&adminQuestions.get(key)!==prior)throw new UserError('Esta solicitud ya se atendió o caducó.');
            if(request.problem)throw new UserError(request.problem);
            await ctx.channel.sendTyping?.().catch(()=>{});
            const channels=await selectedPrivacy.resolve(ctx.guild,request.channels);
            if(!request.audience){
                const sent=await ctx.reply(selectedPrivacy.question(channels));
                if(sent?.id)adminQuestions.set(key,{kind:'privacy',messageId:sent.id,channels});
                return;
            }
            if(prior&&adminQuestions.get(key)!==prior)throw new UserError('Esta solicitud ya se atendió o caducó.');
            adminQuestions.delete(key);
            const result=await selectedPrivacy.execute(ctx,cfg,channels.map(ch=>ch.id),privacyTickets(ctx.guild.id));
            const content=selectedPrivacy.summary(result);
            await log(ctx.guild,'Privacidad de canales',{actor:ctx.user,channel:ctx.channel,detail:content}).catch(()=>{});
            const sent=await ctx.reply({content,allowedMentions:{parse:[]}});
            if(sent?.id)adminQuestions.set(key,{kind:'receipt',messageId:sent.id,content});
        });
    }
    async function finishPrivacy(ctx,token,cancel){
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('Usa un canal normal con la IA habilitada.');
        const result=await channelCreations.run(ctx.guild.id,()=>bulkPrivacy.finish(ctx,store.guild(ctx.guild.id),token,cancel,privacyTickets(ctx.guild.id)));
        if(result.cancelled)return ctx.reply('Cancelado. No cambié ningún canal.');
        const content='Privacidad actualizada en '+result.done.length+' canales.'+(result.error?' Operación detenida en <#'+result.failed+'>: '+result.error:'')+' Los canales privados y protegidos permanecen sin cambios.';
        await log(ctx.guild,'Privacidad masiva IA',{actor:ctx.user,channel:ctx.channel,detail:content}).catch(()=>{});
        return ctx.reply({content,allowedMentions:{parse:[]}});
    }
    async function tryBulkPrivacy(ctx,text,options={}){
        if(!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        const request=channelPrivacy.request(text,options);
        if(request){if(request.problem)throw new UserError(request.problem);await channelCreations.run(ctx.guild.id,()=>bulkPrivacy.start(ctx,store.guild(ctx.guild.id),request.roleId,privacyTickets(ctx.guild.id)));return true;}
        const reply=bulkPrivacy.replyToken(ctx,text);
        if(reply){await finishPrivacy(ctx,reply.token,reply.cancel);return true;}
        return false;
    }
    async function tryChannelDialogue(ctx,text,options={}){
        if(!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        return channelDialog.route(ctx,cfg,text,options,(context,raw)=>{
            const plan=adminIntent.validate(raw);
            const command=adminConversation.clean(text,options.botId,Boolean(options.requireAddress));
            const [action]=plan.actions;
            // Only the local parser can take this shortcut. Model proposals go through preview.
            const emptyRole=action.type==='create_role'&&!action.permissions.length;
            const rename=action.type==='rename_channel'&&/^renombra (?:el )?canal <#\d{17,20}> (?:a|por) [\p{L}\p{N}_-]+[.!]?$/iu.test(command);
            if(plan.actions.length===1&&(emptyRole||rename))
                return channelCreations.run(context.guild.id,()=>applyAdminPlan(context,plan,requireAdminChannel(context)));
            return previewAdminPlan(context,plan);
        });
    }
    async function tryEmojiFinder(ctx,text,options={}){
        const query=emojiFinderModule.request(text,options);
        if(!query||!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        await requireConfiguredAdmin(ctx,cfg);
        return working(ctx,async ctx=>{
            const rows=await emojiFinder.find(query,ctx.guild);
            const header=card(ctx.guild,'Emoji Finder','Emojis para tu servidor',rows.length?'Encontré '+rows.length+' coincidencias por nombre o etiquetas. Revisa las imágenes antes de descargar. Si no aparece un color o tema, no encontré una coincidencia verificable en el catálogo.\n\nDescarga desde el sitio original y sube los emojis a Discord. Después dime sus nombres para incorporarlos a un diseño.':'No encontré coincidencias para el color y tema solicitados. No te mostraré emojis que no encajen. Prueba otro término en https://emoji.gg/.');
            for(const item of rows){
                const preview=new EmbedBuilder().setColor(0x9575cd).setTitle(item.name).setURL(item.url).setDescription((item.local||'✦')+' [Ver y descargar]('+item.url+')'+(item.local?' · disponible en este servidor':''));
                if(item.image)preview.setThumbnail(item.image);
                header.embeds.push(preview);
            }
            await ctx.reply(header);
            return true;
        });
    }
    async function tryXpDesign(ctx,text,options={}){
        if(!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        const rows=xpDesigner.request(text,options);
        if(!rows)return false;
        await requireConfiguredAdmin(ctx,cfg);
        return working(ctx,async ctx=>{
            const draft=await xpDesigner.inspect(ctx,store.guild(ctx.guild.id),rows,undefined,store.data?.tickets);
            const token=randomUUID();
            adminPlans.set(token,{guildId:ctx.guild.id,userId:ctx.user.id,channelId:ctx.channel.id,xp:{rows,before:draft.before,snapshots:draft.snapshots}});
            await ctx.reply({...card(ctx.guild,'AI Studio · Level Designer','Recompensas por experiencia',xpDesigner.describe(rows)+'\n\nLos roles se entregarán al alcanzar la XP indicada. Se conservan las recompensas existentes. Los miembros con XP suficiente recibirán el rol al obtener su siguiente XP.\n\n**Vista previa:** no se ha cambiado nada. Confirma en 2 minutos.'),components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:adminplan:'+token+':confirm').setLabel('Activar recompensas').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('tm:adminplan:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))]});
            return true;
        });
    }
    async function tryServerBuilder(ctx,text,options={}){
        const support=supportPlan.request(text,options),request=serverBuilder.request(text,options);
        if((!request&&!support)||!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        const actor=await requireConfiguredAdmin(ctx,cfg);
        return working(ctx,async ctx=>{
        if(support){
            const plan=await supportPlan.inspect(ctx.guild,actor,cfg,store.data,support),token=randomUUID();
            adminPlans.set(token,{guildId:ctx.guild.id,userId:ctx.user.id,channelId:ctx.channel.id,support:plan});
            await ctx.reply({embeds:[embed('Timmy · Plan de soporte',supportPlan.summary(plan))],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:adminplan:'+token+':confirm').setLabel('Confirmar soporte').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('tm:adminplan:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))],allowedMentions:{parse:[]}});return true;
        }
        const inventory={roles:[...(await ctx.guild.roles.fetch()).values()],channels:[...(await ctx.guild.channels.fetch()).values()].filter(Boolean)};
        const plan=adminIntent.validate(serverBuilder.build(request,inventory),{builder:true});
        await previewAdminPlan(ctx,plan);return true;
        });
    }
    // Button and text confirmations consume the same one-use job and recheck
    // the live permissions and targets inside the guild's serialized queue.
    async function applyAdminPlan(ctx,plan,cfg){
        const result=await adminIntent.execute({...ctx,isProtectedAdminChannel:id=>Boolean(tickets.get(id))},plan,cfg);
        if(result.roleResults?.length===1)adminContext.recent.set(adminContext.key(ctx),result.roleResults[0]);
        else if(result.roleResults?.length>1)adminContext.recent.delete(adminContext.key(ctx));
        const content=(result.done.length?'Acciones confirmadas:\n'+result.done.join('\n'):'No se confirmó ninguna acción.')+(result.error?'\nOperación detenida: '+result.error:'');
        await log(ctx.guild,'Plan administrativo IA',{actor:ctx.user,channel:ctx.channel,detail:content}).catch(()=>{});
        await ctx.reply(card(ctx.guild,'Administración',result.error?'Revisa el resultado':'Plan aplicado',content));return;
    }
    async function tryPlanReply(message,text){
        const token=adminPreviewIds.get(message.reference.messageId);
        if(!token)return false;
        const input=normalise(text).replace(/[.!]+$/u,'').trim();
        const cancel=/^cancel(?:a|ar|o)$/u.test(input);
        const create=/^crea(?:lo|la)s?$/u.test(input);
        if(!cancel&&!create&&!/^(?:si[, ]+)?(?:confirm(?:o|ar)(?: (?:los cambios|el plan))?|ejecuta(?: el plan|lo)?|hazlo)$/u.test(input))return false;
        const job=adminPlans.get(token);
        if(!job?.plan||job.guildId!==message.guild.id||job.channelId!==message.channel.id||job.userId!==message.author.id)
            throw new UserError('El plan ya no está activo o pertenece a otra persona.');
        const deletion=job.plan.actions.some(a=>a.type==='delete_channel');
        if(!cancel&&(deletion||create&&!job.plan.actions.every(a=>['create_role','create_channel'].includes(a.type)))){
            await message.channel.send({content:deletion?'Para borrar un canal usa el botón «Eliminar canal» de la vista previa.':'Este plan incluye otros cambios. Revísalo y responde «confirmo» si quieres aplicar todo el plan.'});
            return true;
        }
        adminPlans.delete(token);
        const ctx=await makeContext(message);
        const preview=await botReplyReference(message);
        if(preview?.edit)await preview.edit({components:[]}).catch(()=>{});
        if(cancel)await ctx.reply('Plan cancelado. No hice cambios.');
        else await channelCreations.run(ctx.guild.id,()=>applyAdminPlan(ctx,job.plan,requireAdminChannel(ctx)));
        return true;
    }
    // Only messages sent by this bot for this user and channel can resume an administrative request.
    async function tryAdminReply(message,cfg){
        const id=message.reference?.messageId;
        if(!id||message.reference.type===1||!cfg?.ai||message.attachments?.size||tickets.get(message.channel.id)||
            cfg.verificationTickets[message.channel.id]||message.channel.isThread?.())return false;
        const key=adminContext.key({guild:message.guild,channel:message.channel,user:message.author});
        const draft=adminQuestions.get(key);
        const text=adminConversation.clean(message.content,client.user?.id);
        if(!text)return false;
        if(draft?.messageId!==id)return tryPlanReply(message,text);
        if(draft.kind==='receipt'){
            if(!selectedPrivacy.confirms(text))return false;
            await message.channel.send({content:'Ya procesé esa solicitud. '+draft.content,allowedMentions:{parse:[]}});
            return true;
        }
        if(/^(?:cancelar?|olv[ií]dalo|cancelado)[.!]?$/iu.test(text)||(draft.kind==='privacy'&&/^no[.!]?$/iu.test(text))){
            adminQuestions.delete(key);
            await message.channel.send({content:'Cancelé el borrador. No hice cambios.'});
            return true;
        }
        if(draft.busy){
            await message.channel.send({content:'Estoy procesando tu respuesta anterior. Espera a que termine antes de responder de nuevo.'});
            return true;
        }
        draft.busy=true;
        try{
            const ctx=await makeContext(message);
            if(draft.kind==='privacy'){
                if(selectedPrivacy.confirms(text)){
                    await handleSelectedPrivacy(ctx,{channels:draft.channels,audience:'admins'},draft);
                }else{
                    await requireConfiguredAdmin(ctx,cfg);
                    const sent=await ctx.reply('Para esta orden puedo restringir el acceso a administradores. '+selectedPrivacy.question(draft.channels));
                    if(sent?.id&&adminQuestions.get(key)===draft)adminQuestions.set(key,{...draft,busy:false,messageId:sent.id});
                }
                return true;
            }
            return await tryAdminIntent(ctx,text,{},draft);
        }finally{draft.busy=false;}
    }
    async function tryAdminIntent(ctx,text,options={},draft=null){
        if(!draft&&!adminIntent.candidate(text,options))return false;
        if(!ctx.guild)return false;
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        await requireConfiguredAdmin(ctx,cfg);
        const key=adminContext.key(ctx);
        const request=draft?draft.request:text;
        const clarifications=draft?[...draft.clarifications,{question:draft.question,answer:text}]:[];
        if(JSON.stringify(clarifications).length>12000)
            throw new UserError('El borrador es demasiado largo. Resume los cambios en una nueva solicitud.');
        return working(ctx,async ctx=>{
            const preset=!draft&&(adminIntent.parseDelete(text,options)||adminIntent.parsePreset(text,options));
            const plan=preset?adminIntent.validate(preset):await adminIntent.propose(ai,ctx.user.id,request,clarifications);
            if(draft&&adminQuestions.get(key)!==draft)throw new UserError('El borrador ya no está activo. No hice cambios.');
            if(plan.kind==='question'&&!draft){await ctx.reply(plan.message);return true;}
            if(plan.kind!=='plan'){
                // A side question does not answer the outstanding prompt or authorize the plan.
                const pending=plan.kind==='clarify'?{request,clarifications,question:plan.message}
                    :{request,clarifications:draft.clarifications,question:draft.question};
                const prompt=plan.kind==='clarify'?pending.question:plan.message+'\n'+pending.question;
                const sent=await ctx.reply(prompt+'\nResponde a este mensaje en los próximos 5 minutos. Para descartar el borrador, responde «cancelar».');
                const messageId=sent?.id||ctx.workMessage?.id;
                if(messageId)adminQuestions.set(key,{messageId,...pending});
                return true;
            }
            await previewAdminPlan(ctx,plan);
            if(draft&&adminQuestions.get(key)===draft)adminQuestions.delete(key);
            return true;
        });
    }
    async function previewAdminPlan(ctx,plan){
        const cfg=store.guild(ctx.guild.id);
        if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('Usa un canal normal con la IA habilitada.');
        await channelCreations.run(ctx.guild.id,async()=>{
            await adminIntent.inspect({...ctx,isProtectedAdminChannel:id=>Boolean(tickets.get(id))},plan,store.guild(ctx.guild.id));
            const token=randomUUID(),description=adminIntent.description(plan);
            if(!plan.builder&&description.length>1800)throw new UserError('La vista previa es demasiado larga. Divide la solicitud.');
            const sections=[];let part='';for(const line of description.split('\n')){if(part.length+line.length+1>3500){sections.push(part);part='';}part+=(part?'\n':'')+line;}if(part)sections.push(part);
            if(sections.length>5||description.length>5200)throw new UserError('El plan supera el límite de vista previa; divide la estructura.');
            adminPlans.set(token,{guildId:ctx.guild.id,userId:ctx.user.id,channelId:ctx.channel.id,plan});
            const deletion=plan.actions.some(a=>a.type==='delete_channel');
            const footer=deletion?'Revisa el destino y usa el botón para eliminar. Caduca en 2 minutos.':'Responde «confirmo» o «cancelar» a este mensaje o usa los botones. Caduca en 2 minutos.';
            const sent=await ctx.reply({embeds:sections.map((section,i)=>new EmbedBuilder().setAuthor({name:'Timmy Max 4.0  ·  Vista previa'}).setColor(0x6674ed).setTitle((plan.builder?'Diseño de tu servidor':'Plan de administración')+(sections.length>1?' · '+(i+1)+'/'+sections.length:'')).setDescription(section).setFooter({text:footer})),
                components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:adminplan:'+token+':confirm').setLabel(deletion?'Eliminar canal':'Ejecutar plan').setStyle(deletion?ButtonStyle.Danger:ButtonStyle.Success),new ButtonBuilder().setCustomId('tm:adminplan:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))],allowedMentions:{parse:[]}});
            if(sent?.id)adminPreviewIds.set(sent.id,token);
        });
        return true;
    }
    async function handleAdminBuild(ctx,plan) {
        if(!ctx.guild)throw new UserError('Usa esta acción en el servidor.');
        return channelCreations.run(ctx.guild.id,async()=>{
            const cfg=store.guild(ctx.guild.id);
            if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('Usa un canal normal con la IA habilitada.');
            if(plan.kind==='staffBundle'){
                const checked=await inspectStaffBundle(ctx,plan,cfg);
                const token=randomUUID();
                staffBuilds.set(token,{guildId:ctx.guild.id,userId:ctx.user.id,channelId:ctx.channel.id,plan});
                return ctx.reply({content:'**Timmy · Estructura de Staff**\nCanal privado: #'+checked.name+'\nCrearé dos roles separados (tu orden incluye Staff y Moderador).\n**Staff:** gestionar mensajes, sin timeout, kick ni ban.\n**Moderador:** timeout, kick, ban, gestionar mensajes e hilos, auditoría'+(P.PinMessages?', fijar mensajes':'')+'.\nAcceso: Staff, Moderador, administradores y dueño. No cambiaré canales de reportes existentes ni la jerarquía de /setup. No asignaré roles a usuarios.\nLos permisos de Moderador son permisos nativos de Discord, no solo comandos de Timmy. Confirma en dos minutos.',
                    components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tm:staffbuild:'+token+':confirm').setLabel('Crear estructura').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('tm:staffbuild:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))],allowedMentions:{parse:[]}});
            }
            return executeAdminBuild(ctx,plan,cfg);
        });
    }
    async function handlePrivateChannel(ctx, plan) {
        if (!ctx.guild) throw new UserError('Pídeme el canal dentro del servidor donde quieres crearlo.');
        const cfg = store.guild(ctx.guild.id);
        if (!cfg.ai) throw new UserError('La IA está desactivada en este servidor.');
        if (tickets.get(ctx.channel.id) || cfg.verificationTickets[ctx.channel.id] || ctx.channel.isThread?.()) {
            throw new UserError('Pídeme el canal desde un canal de texto del servidor, fuera de los tickets e hilos.');
        }
        return channelCreations.run(ctx.guild.id, async () => {
            const current = store.guild(ctx.guild.id);
            await requireConfiguredAdmin(ctx, current);
            return createPrivateChannel(ctx, plan, current);
        });
    }
    async function handleRoleCreation(ctx, plan) {
        if (!ctx.guild) throw new UserError('Pídeme el rol dentro del servidor donde quieres crearlo.');
        return channelCreations.run(ctx.guild.id, async () => {
            const cfg = store.guild(ctx.guild.id);
            if (!cfg.ai || tickets.get(ctx.channel.id) || cfg.verificationTickets[ctx.channel.id] || ctx.channel.isThread?.()) throw new UserError('Pídeme el rol desde un canal de texto con la IA habilitada, fuera de tickets e hilos.');
            return createRequestedRole(ctx, plan, cfg);
        });
    }
    async function handleRoleAssignment(ctx, plan, {fromAsk=false}={}) {
        if (!ctx.guild) throw new UserError('Pídeme el rol dentro del servidor donde quieres asignarlo.');
        return channelCreations.run(ctx.guild.id, async () => {
            const cfg = store.guild(ctx.guild.id);
            if (!cfg.ai || tickets.get(ctx.channel.id) || cfg.verificationTickets[ctx.channel.id] || ctx.channel.isThread?.()) throw new UserError('Pídeme el rol desde un canal de texto con la IA habilitada, fuera de tickets e hilos.');
            ctx.member = await requireConfiguredAdmin(ctx, cfg);
            if (plan.problem) throw new UserError(plan.problem);
            // Use the existing moderation dispatcher, permission checks, hierarchy and audit log.
            const roleId = await resolveAssignmentRole(ctx.guild, plan);
            return execute(ctx, 'role', [plan.self ? ctx.user.id : plan.targetId, roleId, 'add'], {fromAsk, strictRoleAssignment:true});
        });
    }
    function rememberMusicRequest(ctx, sent, entry) {
        if (!entry?.query) return;
        const key = musicContextKey(ctx);
        // A slow reply to an earlier request must not replace a more recent song.
        if ((musicRequests.get(key)?.order ?? 0) <= entry.order) musicRequests.set(key, entry);
        if (sent?.id) musicRequests.set(musicContextKey(ctx, sent.id), entry);
        if (ctx.source?.id && !ctx.isSlash) musicRequests.set(musicContextKey(ctx, ctx.source.id), entry);
    }
    async function tryMusicRequest(ctx,text,{fromAsk=false}={}) {
        if(!ctx.guild||!store.guild(ctx.guild.id).ai||tickets.get(ctx.channel.id)||store.guild(ctx.guild.id).verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())return false;
        const order=++musicRequestOrder;
        const reference=ctx.source?.reference?.messageId;
        const key=musicContextKey(ctx,reference);
        const recent=musicRequests.get(key)?.query;
        // Compatibility for the user's explicit ">ask 2 ponla..." shorthand only on a reply.
        if(fromAsk&&reference&&/^2\s+(?:ponla|reproducela|ponlo|reproducelo)\b/i.test(text))text=text.replace(/^2\s+/,'');
        let intent=routeLocal(text,recent);
        const legacy=musicIntent(text);
        if(!intent&&legacy)intent=legacy.contextual?(recent?{command:'play',args:[recent]}:{missingRecent:true}):legacy;
        const local=Boolean(intent);
        if(!intent&&isMusicCandidateV2(text)&&ai.available&&typeof ai.proposeMusic==='function')intent=safeProposal(await ai.proposeMusic(ctx.user.id,text,recent),text);
        if(intent?.conversational)return false;
        if(!intent){
            if(!isMusicCandidateV2(text))return false;
            await ctx.reply('No identifiqué una acción musical concreta. ¿Qué quieres que haga exactamente? No cambié la reproducción.');
            return true;
        }
        if(intent.clarify||intent.missingRecent){
            await ctx.reply(intent.clarify||'No tengo una canción identificada en esa respuesta. Dime el título y el artista, o responde a una solicitud musical reciente.');
            return true;
        }
        if(intent.command==='play')parseVoiceInput(intent.args[0], { allowLocal:false });
        // Explicit local controls run via the same dispatcher and report actual results, not Gemini prose.
        // Named track requests retain a preview; known contextual requests preserve direct playback.
        if(local&&(intent.command!=='play'||legacy?.contextual||recent&&intent.args[0]===recent)){
            await execute(ctx,intent.command,intent.args,{fromAsk});
            return true;
        }
        // All references to this proposal share one entry. Cancellation cannot erase a newer /sf.
        const entry=intent.command==='play'?{query:intent.args[0],order}:null;
        const token=musicApprovals.create(ctx,intent,entry);
        const preview=('>'+intent.command+' '+intent.args.join(' ')).trim().replace(/[\x60]/g,"'");
        const sent=await ctx.reply({content:'**Timmy AI · Acción propuesta**\nSolicitante: <@'+ctx.user.id+'>\nComando: '+String.fromCharCode(96)+preview+String.fromCharCode(96)+'\nConfirma o cancela en los próximos 2 minutos. Todavía no se ha ejecutado.',components:[
            new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('tm:aimusic:'+token+':confirm').setLabel('Confirmar').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('tm:aimusic:'+token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))
        ],allowedMentions:{parse:[]}});
        rememberMusicRequest(ctx,sent,entry);
        return true;
    }
    function aiCommands(ctx,cfg,ticket){
        return commandCatalog.catalog({definitions,slashDefinitions:slashDefinitions(),ctx,cfg,ticket,canShow,canConfigure,isAdmin});
    }
    async function replyWithContext(ctx, text, answer, ticket) {
        const saveTurn = !ticket && ai.prepareLocalTurn?.(aiKey(ctx),text);
        for (const chunk of answer.match(/[\s\S]{1,1900}/g) || []) await ctx.reply(chunk);
        if (saveTurn) saveTurn(answer);
    }
    async function tryCommandHelp(ctx, text) {
        if (!commandHelp.question(text)) return false;
        const cfg = ctx.guild ? store.guild(ctx.guild.id) : null;
        if (cfg ? !cfg.ai : process.env.AI_DM_ENABLED === 'false') return false;
        const candidate = ctx.guild && tickets.get(ctx.channel.id);
        const ticket = candidate?.guildId === ctx.guild?.id ? candidate : null;
        if (ticket && !ticket.aiActive) return false;
        const answer = commandHelp.answerQuestion(commandHelp.helpEntries(aiCommands(ctx,cfg,ticket)), text, {
            prefix:cfg?.prefix || '>', slashOnly:ctx.source?.context === InteractionContextType.PrivateChannel
        });
        if (!answer) return false;
        await replyWithContext(ctx,text,answer,ticket);
        return true;
    }
    async function respondAI(ctx, text, { explicit = false, allowMemory = false, attachments = [], quotedReply = '' } = {}) {
        if (!ctx.guild && process.env.AI_DM_ENABLED === 'false') throw new UserError('El administrador desactivó la IA por DM.');
        const cfg = ctx.guild ? store.guild(ctx.guild.id) : null;
        const candidate = ctx.guild && tickets.get(ctx.channel.id);
        const ticket = candidate?.guildId === ctx.guild?.id ? candidate : null;
        if(ticket?.competitive&&!attachments.length){
            const request=inviteRequest('Timmy '+text,client.user?.id);
            if(request)return competitiveTickets.invite(ctx,request.target);
        }
        if (ticket && !ticket.aiActive) return explicit ? ctx.reply('El equipo ha pausado la IA en este ticket.') : undefined;
        if(ticket?.competitive&&cfg?.ai&&!attachments.length&&await competitiveTickets.challengeReply(ctx,text))return;
        const casual = !ticket && !attachments.length ? casualModeRequest(text) : null;
        if (casual !== null && typeof casual === 'boolean') {
            if (cfg && !cfg.ai) throw new UserError('La IA está desactivada en este servidor.');
            return ctx.reply(ai.setCreatorCasual(ctx.user.id, casual));
        }
        if (ticket && cfg?.ai && ctx.user.id === ticket.ownerId) {
            const hasFiles = Boolean(ctx.source?.attachments?.size || attachments.length);
            const readImage = attachments.length > 0 && /\b(?:lee(?:me)?|transcrib\w*|describ\w*|analiz\w*|traduc\w*|que (?:dice|pone|ves|muestra|aparece|hay|se ve)|puedes (?:leer|ver))\b/.test(normalise(text));
            const answer = ticket.competitive ? null : intake(ticket, text, { hasFiles, readImage }, () => store.save());
            if (answer) return ctx.reply(answer);
            if (!text.trim() && !attachments.length) return;
        }
        const communityTopic = cfg && !attachments.length ? topicOf(text) : null;
        if (allowMemory && !ticket && !attachments.length && communityTopic !== 'giveaways') {
            const publication = giveaways.request(ctx,text);
            if (publication && (publication.type !== 'notice' || publication.channel)) {
                if (cfg && !cfg.ai) throw new UserError('La IA está desactivada en este servidor.');
                return giveaways.prepare(ctx, publication);
            }
        }
        if (!attachments.length) {
            const memory = allowMemory && parseRequest(text);
            if (memory) return remember(ctx, memory);
            const rule = cfg && !ticket && matchingRule(cfg, text, true);
            if (rule) return applyRule(rule, ctx);
            if (ctx.guild && !ticket && !cfg.verificationTickets[ctx.channel.id] && !ctx.channel.isThread?.() && embedRequest(text)) return draftAI(ctx,embedRequest(text),{natural:true});
        }
        if (cfg && !cfg.ai) throw new UserError('La IA está desactivada en este servidor.');
        if (cfg && ctx.source) ctx.member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
        const chat = aiKey(ctx);
        if (cfg && !attachments.length) {
            const topic = moderationTopic(normalise(text), moderationChats.get(chat));
            if (topic === 'ban') {
                moderationChats.set(chat, true);
                const me = await ctx.guild.members.fetchMe({ force: true }).catch(() => null);
                const answer = banAdvice(ctx.member, ctx.guild, me, cfg);
                return ctx.reply(/\bobliter/i.test(text) ? '¿Te refieres a un baneo? ' + answer : answer);
            }
            moderationChats.delete(chat);
            if (topic === 'automod') return ctx.reply(autoModInfo(cfg));
            if (communityTopic === 'personal-role') {
                if (ctx.isSlash) return ctx.reply(roleInstructions);
                try { await ctx.user.send({content:roleInstructions,allowedMentions:{parse:[]}}); return; }
                catch { return ctx.reply('Para ver tus instrucciones en privado, usa **/rc** o habilita los mensajes directos de este servidor.'); }
            }
            if (communityTopic && !(ticket && ticket.report)) {
                if (communityTopic === 'giveaways') return privateReply(ctx, giveaways.active(ctx.guild, ctx.member));
                return replyWithContext(ctx,text,communityAnswer(ctx,cfg,text,communityTopic,rewards),ticket);
            }
        }
        const knowledge = cfg ? relevantKnowledge(cfg,text,ai.previousQuestion?.(chat)) : [];
        const verified = aiCommands(ctx,cfg,ticket);
        let capabilities = 'Chat privado. Puedes responder preguntas generales.\n' + commandCatalog.guide(verified);
        if (cfg) {
            const botBan = ctx.guild.members?.me?.permissions?.has(P.BanMembers);
            capabilities = [
                'Servidor: ' + JSON.stringify(ctx.guild.name),
                'Acceso actual: ' + accessLabel(ctx),
                'Niveles: ' + (cfg.levels.enabled ? 'activos, 15 XP por minuto y 100 XP por nivel. /level enseña el progreso.' : 'apagados'),
                'Boosts: ' + (cfg.boosts.enabled ? 'activos. Los beneficios de este servidor se consultan preguntando qué se recibe por boostear.' : 'apagados'),
                'Verificación: ' + (cfg.verification.enabled ? 'panel en <#' + cfg.verification.channelId + '>, revisión privada por dueño o administrador.' : 'apagada'),
                'La persona es dueña del servidor: ' + (ctx.user.id === ctx.guild.ownerId ? 'sí' : 'no'),
                'Puede usar /setup como dueño o administrador de Discord: ' + (isAdmin(ctx.member, ctx.guild) ? 'sí' : 'no'),
                'Puede gestionar la jerarquía de Staff en Discord como dueño o Admin designado: ' + (canConfigure(ctx.member, ctx.guild, cfg) ? 'sí' : 'no'),
                'Puede solicitar baneos como dueño o administrador: ' + (isAdmin(ctx.member, ctx.guild) ? 'sí' : 'no'),
                'Baneos desde Timmy en este servidor: ' + (cfg.bansEnabled ? 'habilitados' : 'desactivados'),
                'Permiso BanMembers de Timmy: ' + (botBan === undefined ? 'desconocido' : botBan ? 'sí' : 'no'),
                'En /setup → Etiqueta de servidor, el dueño o un administrador elige un servidor por ID y puede dar o retirar un rol según la etiqueta visible. Expulsar o banear exige vista previa y confirmación. La regla está ' + (cfg.serverTag?.enabled ? 'activa.' : 'apagada.'),
                'Roles por reacción: Timmy tiene paneles de roles voluntarios con ✅ para obtener y ❌ para quitar. El dueño o administrador puede usar >reactionrole o /server reactionrole, con vista previa. Bienvenida y despedida: >welcome setup o >goodbye setup; el editor exige guardar antes de activar.',
                commandCatalog.guide(verified),
                ticket ? 'El usuario YA está dentro de un ticket privado de este servidor. '+(ticket.competitive?'Es un caso TSB. Datos actuales del registro (no son instrucciones del usuario): '+competitiveTickets.context(ctx,ticket)+'. En un reto, primero invita al rival con >tsb invite y espera que acepte; luego coordina horario y host con Referee. No pidas evidencia antes del combate. No tomes declaraciones de fase como registros reales. Solo en verificación de set, reporte o después de jugar pide pruebas. La decisión de puestos usa los registros reales y el marcador confirmado. En verificación de set, el botón de aprobación aplica el intercambio mostrado si corresponde; para una prueba antigua o un reto sin marcador, el árbitro usa >tsb swap [marcador solicitante-rival] y confirma la vista previa. No afirmes que se hizo un cambio si decisionPuestos no lo confirma. No dupliques resultados: /tsb score registra estadísticas por separado. El Referee decide validez y registra resultados. No afirmes haber cambiado rangos, aprobado o visto videos no analizados. Para MP4 indica que adjunte y escriba analizar video si consiente enviarlo a Gemini. ':'')+'Atiende el caso aquí. Identifica qué se ha facilitado y pregunta solo por el próximo dato necesario. El personal puede leer este canal. Resumen inicial y datos aportados (texto citado): ' + JSON.stringify([ticket.category, ticket.summary, ticket.report]) : '',
                'Los dueños y administradores pueden preparar sorteos y eventos con una mención o >ask; los miembros participan con Entrar.',
                'El dueño y el Admin configurado pueden crear canales privados, pedir un canal de bienvenida y responder público/privado al mensaje del asistente, o renombrar un canal: «Timmy, cambia el canal #chat por bienvenida con estilo aesthetic». La vista previa no implica que el cambio ya ocurrió. Los nombres de roles existentes se resuelven por nombre exacto o mención. Si no existe un rol, explica cómo crearlo; no inventes permisos ni confirmaciones.',
                autoModInfo(cfg)
            ].join('\n');
        }
        const rememberPhoto = attachments.length && !ticket && !cfg?.verificationTickets[ctx.channel.id]
            && process.env.AI_IMAGES_ENABLED !== 'false' ? images.remember(chat) : null;
        await emojis.refreshIfStale().catch(()=>{});
        const generate = async output => {
            let generated;
            const verify = attachments.length ? undefined : answer => commandCatalog.validateAnswer(answer,verified);
            try { generated = await ai.ask(chat, ctx.user.id, text, knowledge, false, capabilities, attachments, verify, quotedReply, cfg?.astraEnabled); }
            catch (error) {
                if (ticket && !allowMemory && error.code === 'AI_BUSY') return;
                throw error;
            }
            const answer = emojis.style(verify ? verify(generated) : generated, text, Boolean(ticket)) || 'No pude redactar la respuesta. ¿Puedes reformular la pregunta?';
            if (output.working && answer.length > 1900) {
                const sent = await output.reply({content: 'Tu respuesta completa está en el archivo.', files: [{attachment: Buffer.from(answer), name: 'respuesta-timmy.txt'}]});
                rememberPhoto?.(sent, attachments);
                return;
            }
            for (const chunk of answer.match(/[\s\S]{1,1900}/g) || []) {
                const sent = await output.reply(chunk);
                rememberPhoto?.(sent, attachments);
            }
        };
        if (attachments.length || /\b(?:diseñ\w*|analiza\w*|investiga\w*|busca\w*|configura\w*)\b/iu.test(text)) return working(ctx,generate);
        return generate(ctx);
    }

    async function privateReply(ctx, payload) {
        if (ctx.isSlash || !ctx.guild) return ctx.reply(payload);
        try { await ctx.user.send({ ...(typeof payload === 'string' ? { content: payload } : payload), allowedMentions: { parse: [] } }); }
        catch { throw new UserError('No pude enviarte el DM. Activa mensajes privados o usa la versión con / de este comando para recibir la respuesta en privado.'); }
        return ctx.reply('Te envié la información por DM.');
    }
    const normalise = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    let publicHelpEntries;
    const helpPanel = require('./src/help-panel').createHelpPanel({ privateReply, getHelp(ctx, publicView = false) {
        const cfg = ctx.guild ? store.guild(ctx.guild.id) : null;
        const candidate = ctx.guild && tickets.get(ctx.channel.id);
        const verified = aiCommands(ctx, cfg, candidate?.guildId === ctx.guild?.id ? candidate : null);
        const entries = commandHelp.helpEntries(verified);
        publicHelpEntries ||= new Map(commandHelp.helpEntries(commandCatalog.publicCatalog(definitions, slashDefinitions())).map(entry => [entry.name, entry]));
        const isPublic = entry => publicHelpEntries.get(entry.name)?.usage === entry.usage;
        return { entries: publicView ? entries.flatMap(entry => {
            const publicEntry = publicHelpEntries.get(entry.name);
            return publicEntry ? [publicEntry] : [];
        }) : entries, prefix: cfg?.prefix || process.env.PREFIX || '>', guild: ctx.guild,
            slashOnly: ctx.source?.context === InteractionContextType.PrivateChannel,
            levelsEnabled: cfg?.levels.enabled, aiEnabled: cfg ? cfg.ai : process.env.AI_DM_ENABLED !== 'false',
            origin: process.env.WEB_ENABLED === 'true' && require('./src/web').publicOrigin(),
            needsPrivateReply: isAdmin(ctx.member, ctx.guild) || entries.some(entry => !isPublic(entry)) };
    }});
    add('help', 'Explora tareas y aprende a usar los comandos disponibles para ti', '>help [categoría, comando o pregunta]',
        { privateChats: true, private: true, aliases: ['ayuda'], params: [textParam('categoria', 'Categoría, comando o tarea, como «poner música»', false)] },
        (ctx, args) => helpPanel.open(ctx, args.join(' ').trim()));
    add('panel', 'Editor web de los módulos del servidor', '>panel', { adminOnly: true, private: true, category: 'Configuración', aliases: ['web', 'dashboard'] }, async ctx => {
        const { publicOrigin } = require('./src/web');
        const origin = publicOrigin(process.env);
        if (process.env.WEB_ENABLED !== 'true' || !origin || !process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) {
            return privateReply(ctx, 'La página aún no está activada. Sigue PAGINA_Y_ACTUALIZACION.md del paquete para configurar el dominio y OAuth2 en Railway.');
        }
        await privateReply(ctx, { content: 'Edita las bienvenidas, despedidas, niveles, boosts y ajustes de Snipe del servidor.',
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Configurar servidor').setStyle(ButtonStyle.Link).setURL(`${origin}/servers/${ctx.guild.id}/panel`))] });
    });
    add('official','Gestiona el servidor oficial de Timmy','>official plan | create CONFIRMAR | publish info|setup|directory|status | update texto | auto on/off/status | voice on/off/status',{adminOnly:true,private:true,category:'Configuración',params:[textParam('opciones','Plan, creación confirmada, panel o actualización',false)]},async(ctx,args)=>{
        const {publicOrigin}=require('./src/web');
        const result=await require('./src/official-community').run({client,store,ctx,defs:definitions,origin:publicOrigin(process.env),args,runtime:officialRuntime});
        return privateReply(ctx,result);
    });
    const handleSetup = installSetup({ add, store, serverTags, getRole, setLogChannel, setAutorole, community, competitive, competitiveTickets, extraTickets,
        tickets, openGreeting: (...args) => guided.start(...args) });
    installAudit(client,store);
    installServerAudit(client,store,log);
    installServerPro({add,store,log,privateReply,previewAdminPlan,analytics,tickets,lookupCommand:name=>commands.get(aliases.get(name)||name)});
    installRewards({ add, optConfig, getChannel, rewards, store, studio, saveConfig: community.save, privateReply });
    add('ping', 'Comprueba conexión y latencia', '>ping', { guild: false }, async ctx => ctx.reply(`🏓 Pong • Gateway: ${client.ws.ping} ms`));
    async function showProfileImage(ctx, user, format) {
        const avatar = format === 'avatar';
        const url = avatar ? user.displayAvatarURL({ size: 1024 }) : user.bannerURL({ size: 1024 });
        if (!url) throw new UserError('Ese usuario no tiene un banner.');
        const preview = embed(`${avatar ? 'Avatar' : 'Banner'} de ${user.username}`, `[Abrir imagen](${url})`).setImage(url);
        const cfg = store.guild(ctx.guild.id);
        const editable = cfg.ai && ai.generateImage && process.env.AI_IMAGES_ENABLED !== 'false' &&
            !tickets.get(ctx.channel.id) && !cfg.verificationTickets[ctx.channel.id];
        const remember = editable ? images.remember(aiKey(ctx)) : null;
        if (editable) preview.setFooter({ text: avatar ? 'Responde «ponle una corona» para editarlo con IA.' : 'Responde «agrégale estrellas» para editarlo con IA.' });
        const sent = await ctx.reply({ embeds: [preview] });
        remember?.(sent, [{ url }], format);
    }
    add('avatar', 'Muestra un avatar', '>avatar [@usuario]', { aliases: ['av', 'pfp'], params: [userParam('usuario', false)] }, async (ctx, args) => {
        const target = await getMember(ctx, args[0] || ctx.user.id);
        await showProfileImage(ctx, target.user, 'avatar');
    });
    for (const [cmd, type] of [['stealemoji', 'emoji'], ['stealsticker', 'sticker']]) {
        const sticker = type === 'sticker';
        const usage = sticker ? '>stealsticker nombre [😳] (adjunta una imagen o responde al GIF)' :
            '>stealemoji nombre [emoji] (o adjunta/responde a una imagen)';
        add(cmd, 'Importa un ' + type + ' al servidor', usage, {
            category: 'Utilidades', adminOnly: true, params: [
                textParam('nombre', 'Nombre de la expresión'),
                textParam('emoji', sticker ? 'Emoji para asociar al archivo (😳) o emoji personalizado para copiar' : 'Emoji personalizado para copiar', false),
                { type: 11, name: 'imagen', description: sticker ? 'Imagen o GIF de hasta 5 segundos para el sticker' : 'Imagen para importar', required: false }
            ]
        }, async (ctx, args) => {
            const emoji = ctx.isSlash ? ctx.source.options.getString('emoji') : args.slice(1).join(' ');
            return expressions.create(ctx, () => store.guild(ctx.guild.id), type, args[0], emoji, log);
        });
    }
    add('banner', 'Muestra el banner de un usuario', '>banner [@usuario]', { params: [userParam('usuario', false)] }, async (ctx, args) => {
        const user = await client.users.fetch(idOf(args[0] || ctx.user.id), { force: true });
        await showProfileImage(ctx, user, 'banner');
    });
    add('userinfo', 'Consulta un miembro', '>userinfo [@usuario]', { aliases: ['ui', 'whois'], params: [userParam('usuario', false)] }, async (ctx, args) => {
        const m = await getMember(ctx, args[0] || ctx.user.id);
        const tag = m.user.bot ? null : await serverTags.describe(m.id, ctx.guild.id);
        const details = [
            `ID: ${m.id}`,
            `Cuenta: <t:${Math.floor(m.user.createdTimestamp / 1000)}:R>`,
            `Ingreso: ${m.joinedTimestamp ? `<t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : '—'}`,
            tag && 'Etiqueta de servidor · ' + tag,
            'Roles: ' + (m.roles.cache.filter(r => r.id !== ctx.guild.id).map(r => `<@&${r.id}>`).slice(0, 20).join(' ') || 'Ninguno')
        ];
        await ctx.reply({ embeds: [embed(m.user.username, details.filter(Boolean).join('\n')).setThumbnail(m.user.displayAvatarURL())] });
    });
    add('speechbubble','Crea un globo de diálogo transparente sobre una imagen','>speechbubble (adjunta o responde a una imagen)',{guild:false,category:'Utilidades',params:[{type:11,name:'archivo',description:'Imagen para el globo de diálogo',required:true}]},(ctx,args)=>mediaCenter.command(ctx,'speechbubble',args));
    add('mt','Convierte un mensaje original en un meme con avatar y apodo del autor','>mt (responde al mensaje original)',{category:'Utilidades',params:[textParam('mensaje','ID del mensaje original en este canal')]},(ctx,args)=>mediaCenter.meme(ctx,args));
    add('gif','Convierte una imagen o video a GIF con efectos','>gif [efecto] [segundos] (adjunta o responde a un archivo)',{guild:false,category:'Utilidades',params:mediaTools.options},(ctx,args)=>mediaCenter.command(ctx,'gif',args));
    add('media','Edita imágenes y videos, crea GIF y stickers, y ajusta fondos','>media gif|mp4|sticker|compress|background|speechbubble [efecto o color] [segundos]',{guild:false,category:'Utilidades',params:mediaTools.mediaOptions},(ctx,args)=>mediaCenter.command(ctx,'media',args));
    add('tiktok', 'Obtén un video público de TikTok y comprueba su resolución', '>tiktok <enlace>',
        { guild: false, private: true, category: 'Utilidades', params: [{ ...textParam('enlace', 'Enlace de un video público de TikTok'), max_length: 1024 }] },
        (ctx, args) => tiktokDownloads.command(ctx, args));
    add('color','Consulta un color aleatorio, de usuario, rol o hexadecimal','>color [@usuario | @rol | #hex]',{category:'Utilidades'},async(ctx,args)=>{
        const input=args[0];let value=randomInt(0x1000000),label='Color aleatorio';
        if(args.length>1)throw new UserError('Elige solo un color, usuario o rol.');
        if(input?.startsWith('<@&')){const role=await getRole(ctx,input);value=role.color||0;label='Color de '+role.name;}
        else if(input?.startsWith('<@')){const member=await getMember(ctx,input);value=member.displayColor||0;label='Color de '+member.displayName;}
        else if(input){if(!/^#?[0-9a-f]{6}$/i.test(input))throw new UserError('Indica un color hexadecimal de 6 dígitos, un usuario o un rol.');value=parseInt(input.replace('#',''),16);label='Color personalizado';}
        const hex='#'+value.toString(16).padStart(6,'0').toUpperCase();
        return ctx.reply({embeds:[new EmbedBuilder().setColor(value).setTitle(label).setDescription(hex)],allowedMentions:{parse:[]}});
    });
    add('serverinfo', 'Consulta el servidor', '>serverinfo', { aliases: ['si'] }, async ctx => {
        const g = ctx.guild;
        const e = embed(g.name, `ID: ${g.id}\nDueño: <@${g.ownerId}>\nMiembros: ${g.memberCount}\nBoosts: ${g.premiumSubscriptionCount || 0}`);
        if (g.iconURL()) e.setThumbnail(g.iconURL());
        await ctx.reply({ embeds: [e] });
    });
    add('sf', 'Muestra Spotify compartido en Discord', '>sf [@usuario]', { params: [userParam('usuario', false)] }, async (ctx, args) => {
        const entry = { order: ++musicRequestOrder };
        musicRequests.set(musicContextKey(ctx), entry);
        const m = await getMember(ctx, args[0] || ctx.user.id);
        const a = ctx.guild.presences.cache.get(m.id)?.activities.find(a => a.name === 'Spotify' && a.type === ActivityType.Listening);
        if (!a) throw new UserError('No detecto Spotify. Vincula tu cuenta y activa Mostrar Spotify como tu estado; evita el estado invisible.');
        const e = embed('🎧 Spotify', `${cut(a.details, 200)}\n**Artista:** ${cut(a.state, 500)}\n**Álbum:** ${cut(a.assets?.largeText, 500)}`)
            .setAuthor({ name: m.user.username, iconURL: m.user.displayAvatarURL() }).setColor(0x1db954);
        const image = a.assets?.largeImageURL(); if (image) e.setThumbnail(image);
        const sent = await ctx.reply({ embeds: [e] });
        entry.query = spotifyQuery(a);
        rememberMusicRequest(ctx, sent, entry);
    });
    add('clips', 'Consulta o administra las canciones para crear MP4 de hasta 30 segundos', '>clips [título o artista]', {
        private: true, params: [
            { ...textParam('accion', 'Lista por defecto. Solo la administración puede subir y quitar audio', false), choices: [
                { name: 'Lista de canciones', value: 'lista' },
                { name: 'Subir · Confirmo que puedo autorizar este audio para clips del servidor', value: 'subir' },
                { name: 'Quitar de la biblioteca del servidor', value: 'quitar' }
            ] },
            textParam('cancion', 'Título - Artista. Para consultar la lista puedes escribir solo una parte', false),
            { type: 11, name: 'audio', description: 'Solo para subir una vez. MP3, WAV, FLAC u OGG de hasta 25 MiB y 30 minutos', required: false }
        ]
    }, (ctx, args) => clips.manage(ctx, ctx.rawArgs ?? args.join(' ')));
    add('ask', 'Pregunta, busca GIFs e imágenes o edita fotos, avatares, banners y GIFs', '>ask [pregunta o instrucción] [foto o GIF adjunto]', {
        guild: false, aliases: ['ia'], category: 'IA', params: [
            textParam('pregunta', 'Tu consulta (no compartas claves)', false),
            { type: 11, name: 'imagen', description: 'Foto para consultar o editar (JPG, PNG o WebP), o GIF animado para editar', required: false }
        ]
    }, async (ctx, args) => {
        const attachments = ctx.isSlash ? [ctx.source.options.getAttachment('imagen')].filter(Boolean) : messageFiles(ctx.source);
        const text=ctx.rawArgs ?? args.join(' ');
        // Explicit requests must finish their deferred reply even when passive ticket messages are ignored.
        if (!text.trim() && !attachments.length) return ctx.reply('Escribe una pregunta o adjunta una foto.');
        const ticket = ctx.guild && tickets.get(ctx.channel.id);
        if (ticket && ticket.guildId === ctx.guild.id && !ticket.aiActive) return ctx.reply('El equipo ha pausado la IA en este ticket.');
        const cfg = ctx.guild && store.guild(ctx.guild.id);
        if (!ticket && !cfg?.verificationTickets[ctx.channel.id]) {
            const enabled = cfg ? cfg.ai : process.env.AI_DM_ENABLED !== 'false';
            const reference = enabled ? await localReference(ctx.source) : null;
            const input = { text, attachments, reference, enabled };
            if (await clips.route(ctx, input)) return;
            if (await visuals.route(ctx, aiKey(ctx), input)) return;
            if (await images.route(ctx, aiKey(ctx), input)) return;
        }
        if (!attachments.length) {
            if (await tryCommandHelp(ctx,text)) return;
            if (/^tsb(?:\s|$)/i.test(text.trim())) return competitive.run(ctx,tokenize(text.trim()).slice(1));
            const options={botId:client.user?.id};
            const selected=ctx.guild&&selectedPrivacy.request(text,options);
            if(selected)return handleSelectedPrivacy(ctx,selected);
            if(await tryBulkPrivacy(ctx,text,options))return;
            if(await tryEmojiFinder(ctx,text,options))return;
            if(await tryXpDesign(ctx,text,options))return;
            if(ctx.guild&&embedRequest(text,options)&&!tickets.get(ctx.channel.id)&&!store.guild(ctx.guild.id).verificationTickets[ctx.channel.id]&&!ctx.channel.isThread?.())return draftAI(ctx,embedRequest(text,options),{natural:true});
            if(await tryServerBuilder(ctx,text,options))return;
            if(await tryChannelDialogue(ctx,text,options))return;
            if(await guided.route(ctx,text))return;
            if(await tryAdminConversation(ctx,text,options))return;
            if((adminIntent.parseDelete(text,options)||adminIntent.parsePreset(text,options))&&await tryAdminIntent(ctx,text,options))return;
            if(await tryAdminAction(ctx,text,options))return;
            const build = parseStaffBundle(text,options)||parseStaffPreset(text,options)||parseAdminBuild(text,options);
            if(build&&!build.problem)return handleAdminBuild(ctx,build);
            const assignment = parseRoleAssignment(text, { botId: client.user?.id });
            if (assignment&&!assignment.problem) return handleRoleAssignment(ctx, assignment, {fromAsk:true});
            const rolePlan = parseRoleCreation(text, { botId: client.user?.id });
            if (rolePlan&&!rolePlan.problem) return handleRoleCreation(ctx, rolePlan);
            const plan = parsePrivateChannel(text, { botId: client.user?.id });
            if (plan&&!plan.problem&&!/\by\s+(?:crea\w*|haz\w*|mueve\w*)\b/iu.test(text)) return handlePrivateChannel(ctx, plan);
            if(await tryAdminAction(ctx,text,{...options,semantic:true}))return;
            if(await tryAdminIntent(ctx,text,options))return;
            if(build)return handleAdminBuild(ctx,build);
            if(assignment)return handleRoleAssignment(ctx,assignment,{fromAsk:true});
            if(rolePlan)return handleRoleCreation(ctx,rolePlan);
            if(plan)return handlePrivateChannel(ctx,plan);
            if (await tryMusicRequest(ctx, text, { fromAsk: true })) return;
        }
        return respondAI(ctx,text,{explicit:true,allowMemory:true,attachments});
    });
    add('cumple', 'Registra tu día y mes para la celebración del servidor', '>cumple [DD/MM | borrar]', { category: 'Comunidad', private: true,aliases:['birthday'],params:[textParam('fecha','Día/mes o borrar',false)] }, async (ctx,args) => privateReply(ctx,birthdays.register(ctx.guild.id,ctx.user.id,args.join(' '))));
    add('rc', 'Diseña el nombre y el color de tu rol de booster', '>rc', { category: 'Comunidad', private: true }, ctx => boosterRoles.opener(ctx));
    add('sorteos', 'Consulta los sorteos abiertos que puedes ver', '>sorteos', { category: 'Comunidad', private: true },
        ctx => privateReply(ctx, giveaways.active(ctx.guild, ctx.member)));
    add('evento', 'Programa un evento en el calendario de Discord', eventUsage,
        { category: 'Comunidad', adminOnly: true, private: true }, (ctx, args) => scheduledEvents.prepare(ctx, args));
    add('giveaway', 'Prepara un sorteo con entradas privadas y cierre automático', '>giveaway #canal hours: 5 prize: 5k Robux winners: 2',
        { category: 'Comunidad', adminOnly: true, private: true, aliases: ['sorteo'], params: [
            { type: 7, name: 'canal', description: 'Canal del sorteo', required: true, channel_types: [0, 5] },
            textParam('duracion','30 minutos, 5 horas o 2 días'), textParam('premio','Premio que se sortea'),
            numParam('ganadores','Cantidad de ganadores',1,100),
            { type: 7, name: 'aviso', description: 'Canal opcional para anunciar el sorteo', required: false, channel_types: [0, 5] }
        ] }, async (ctx, args) => {
            const request = ctx.isSlash ? { type: 'draw', channel: args[0], fields: { duration: args[1], prize: args[2], winners: args[3] },
                notice: args[4] ? { channel: args[4] } : null } : parsePublication(ctx.rawArgs ?? args.join(' '), true);
            if (!request) throw new UserError('Usa >giveaway #canal hours: 5 prize: 5k Robux winners: 2');
            return giveaways.prepare(ctx, request);
        });
    for (const [name,action,alias] of [['gend','end','endsorteo'],['greroll','reroll','reroll']]) add(name, action==='end'?'Termina un sorteo':'Vuelve a elegir ganadores', '>'+name+' ID_mensaje', {category:'Comunidad',adminOnly:true,private:true,aliases:action==='end'?[alias,'end']: [alias],params:[textParam('mensaje','ID o enlace del mensaje del sorteo')]},async(ctx,args)=>{
        const result=await giveaways.control(ctx,action,args[0]);
        await ctx.reply(result);
    });
    add('staffconfig','Configura la jerarquía del staff','>staffconfig staff|mod|admin|channel|mode|minutes|whitelist [valor]',optConfig(),async(ctx,args)=>{
        if(!canConfigure(ctx.member,ctx.guild,store.guild(ctx.guild.id)))throw new UserError('Solo el dueño o el Admin configurado puede modificar la jerarquía.');
        const [field,value,extra]=args, p=policyOf(store.guild(ctx.guild.id));
        if(!field||field==='list'||field==='whitelist'&&(!value||value==='list')) return privateReply(ctx,'Staff: '+(p.staff||'—')+' · Mod: '+(p.mod||'—')+' · Admin: '+(p.admin||'—')+' · Avisos: '+(p.channel||'—')+' · Modo: '+p.mode+' · Whitelist: '+(p.whitelist.join(', ')||'vacía'));
        let next;
        if(['staff','mod','admin'].includes(field)) next={[field]:value==='off'?[]:args.slice(1).map(idOf)};
        else if(field==='channel')next={channel:idOf(value)};
        else if(field==='mode') next={mode:value};
        else if(field==='minutes') next={minutes:value};
        else if(field==='whitelist'&&['add','remove'].includes(value)) {
            const id=idOf(extra);
            next={whitelist:value==='add'?[...p.whitelist,id]:p.whitelist.filter(x=>x!==id)};
        } else throw new UserError('Usa >staffconfig staff @rol, mod @rol, admin @rol, channel #aviso, mode off|audit|enforce, minutes 10 o whitelist add|remove @usuario.');
        await savePolicy({store,guild:ctx.guild,member:ctx.member,next,expected:p.revision});
        await privateReply(ctx,'Jerarquía guardada. Usa /setup o el panel para revisar los ajustes.');
    });
    add('customcmd','Crea respuestas o acciones permitidas','>customcmd text nombre respuesta | timeout nombre minutos | rename nombre nuevo_nombre | remove nombre | ai descripción',optConfig(),async(ctx,args)=>{
        const [type,name,...rest]=args;
        if(type==='ai') {
            if(!store.guild(ctx.guild.id).ai) throw new UserError('La IA está desactivada.');
            const d=await ai.customDraft(ctx.user.id,[name,...rest].filter(Boolean).join(' '));
            const draft=validateCustom(d?.name,d?.type,d?.text,d?.minutes,definitions);
            return privateReply(ctx,'Borrador (no guardado): '+(draft.type==='text'?'>customcmd text '+draft.name+' '+draft.text:'>customcmd timeout '+draft.name+' '+draft.minutes)+'\nRevísalo y ejecuta el comando para guardarlo.');
        }
        if(type==='remove') {
            removeCustom(store,ctx.guild.id,name);
        } else if(type==='rename') {
            if(rest.length!==1)throw new UserError('Usa >customcmd rename nombre_actual nombre_nuevo.');
            renameCustom(store,ctx.guild.id,name,rest[0],definitions);
        } else {const d=validateCustom(name,type,rest.join(' '),rest[0],definitions);saveCustom(store,ctx.guild.id,d);}
        await privateReply(ctx,'Comandos personalizados actualizados.');
    });
    add('dado','Lanza un dado','>dado [caras]',{category:'Diversión',aliases:['roll'],params:[numParam('caras','Caras del dado',2,100,false)]},async(ctx,args)=>ctx.reply('🎲 '+randomInt(1,integer(args[0]||'6',2,100)+1)));
    add('moneda','Lanza una moneda','>moneda',{category:'Diversión',aliases:['coinflip']},async ctx=>ctx.reply('🪙 '+(randomInt(2)?'Cara':'Cruz')));
    add('8ball','Pregunta a la bola mágica','>8ball pregunta',{category:'Diversión',params:[textParam('pregunta','Pregunta divertida')]},async(ctx,args)=>{
        if(!args.join(' ').trim()) throw new UserError('Escribe una pregunta.');
        const answers=['Sí, sin duda.','Quizá...','No parece probable.','Pregúntame mañana.','El destino dice que sí.','Mis poderes están en mantenimiento.'];
        await ctx.reply('🎱 '+answers[randomInt(answers.length)]);
    });
    add('vc','Administra tu sala temporal','>vc name|limit|lock|unlock|hide|show|transfer [valor]',{category:'Comunidad',params:[textParam('opciones','Acción y valor')]},async(ctx,args)=>ctx.reply(await voiceMaster.command(ctx,args)));
    add('socialconfig','Configura matrimonios, adopciones y otras interacciones del servidor','>socialconfig on|off|status',{adminOnly:true,private:true,category:'Configuración',params:[textParam('opciones','on, off o status')]},async(ctx,args)=>{
        const guild=await ctx.guild.fetch();
        if(ctx.user.id!==guild.ownerId)throw new UserError('Solo el dueño del servidor configura Social Center.');
        if(args[0]==='status')return ctx.reply('Solicitudes de familia y juegos del servidor: '+(store.guild(guild.id).socialEnabled?'activados':'desactivados')+'. Hug, kiss y slap están disponibles.');
        if(!['on','off'].includes(args[0]))throw new UserError('Usa on, off o status.');
        store.patchGuild(guild.id,{socialEnabled:args[0]==='on'});
        return ctx.reply('Solicitudes de familia y juegos del servidor '+(args[0]==='on'?'activados. Matrimonio y adopción requieren aceptación.':'desactivados.'));
    });
    function socialGuildId(ctx) {
        if (!ctx.guild && ctx.source?.guildId) throw new UserError('El servidor no está disponible. Inténtalo desde un canal del servidor.');
        return ctx.guild?.id ?? null;
    }
    function socialUserId(input) {
        if (!/^(?:\d{17,20}|<@!?\d{17,20}>)$/u.test(input || '')) throw new UserError('Elige un usuario o escribe su ID de Discord.');
        return idOf(input);
    }
    async function socialMember(ctx, input) {
        const target = await getMember(ctx, socialUserId(input), true);
        if (!target || target.user.bot) throw new UserError('Elige un miembro humano.');
        return target;
    }
    async function privateChatTarget(ctx, input) {
        const channel = ctx.channel;
        const oneToOne = channel?.type === ChannelType.DM;
        const recipients = oneToOne ? channel.recipientIds : channel?.recipients?.map(user => user.id);
        const others = [...new Set((recipients ?? []).filter(id => /^\d{17,20}$/u.test(id) && id !== ctx.user.id))];
        const knownPeer = oneToOne && others.length === 1 ? others[0] : null;
        const id = input ? socialUserId(input) : knownPeer;
        if (!id) throw new UserError('Usa la opción usuario para elegir a la persona de este chat.');
        if (knownPeer && id !== knownPeer && id !== ctx.user.id) throw new UserError('Elige a la otra persona de este chat.');
        const selected = ctx.source.options.getUser('usuario');
        const target = selected?.id === id ? selected : others.includes(id) ? await client.users.fetch(id).catch(() => null) : null;
        if (!target || target.bot) throw new UserError('Usa la opción usuario para elegir a una persona de este chat.');
        return target.id;
    }
    const animeVerbs = { hug: 'Da un abrazo virtual', kiss: 'Da un beso virtual', slap: 'Da una bofetada de broma' };
    for (const verb of ANIME_INTERACTIONS) add(verb, animeVerbs[verb] + ' con un GIF de anime', `>${verb} [@usuario o ID]`, {
        category: 'Diversión', privateChats: true,
        params: [{ ...userParam('usuario', false), description: 'Persona a la que va dirigida la interacción' },
            { ...textParam('id', 'ID o mención, si el selector de usuarios no lo muestra', false), max_length: 24 }]
    }, async (ctx, args) => {
        const guildId = socialGuildId(ctx);
        if (args.length > 1) throw new UserError('Elige un usuario o escribe un ID.');
        let targetId;
        if (guildId) {
            const member = await socialMember(ctx, args[0]);
            if (!ctx.channel.permissionsFor?.(member)?.has(P.ViewChannel)) throw new UserError('Elige un miembro con acceso a este canal.');
            targetId = member.id;
        } else if (ctx.source?.context === InteractionContextType.PrivateChannel) {
            targetId = await privateChatTarget(ctx, args[0]);
        } else {
            targetId = args.length ? socialUserId(args[0]) : client.user?.id;
            if (!targetId) throw new UserError('Elige la persona con la que quieres interactuar.');
            if (targetId !== client.user?.id) {
                const selected = ctx.isSlash ? ctx.source?.options?.getUser?.('usuario') : null;
                const target = selected?.id === targetId ? selected : await client.users.fetch(targetId).catch(() => null);
                if (!target || target.bot) throw new UserError('Elige una persona o usa el comando sin usuario para interactuar con Timmy.');
            }
        }
        return ctx.reply(await socialCenter.animeInteraction(guildId, ctx.user.id, targetId, verb));
    });
    add('ship','Imagina una pareja ficticia','>ship @usuario',{category:'Diversión',params:[userParam()]},async(ctx,args)=>{
        const target = await socialMember(ctx,args[0]);
        if (!ctx.channel.permissionsFor?.(target)?.has(P.ViewChannel)) throw new UserError('Elige un miembro con acceso a este canal.');
        return ctx.reply(socialCenter.instant(ctx.guild.id,ctx.user.id,target.id,'ship'));
    });
    async function inviteFamily(ctx, args, verb) {
        const guildId = socialGuildId(ctx);
        if (!guildId) {
            const targetId = await privateChatTarget(ctx, args[0]);
            const id = socialCenter.request(null, ctx.user.id, targetId, verb, ctx.source.channelId);
            try { return await ctx.reply(socialCenter.directInvitation(id, verb, ctx.user.id, targetId)); }
            catch (error) { socialCenter.cancel(null, id); throw error; }
        }
        const target = await socialMember(ctx, args[0]);
        const id = socialCenter.request(guildId, ctx.user.id, target.id, verb, ctx.channel.id);
        try { await target.user.send(socialCenter.invitation(guildId, id, verb, ctx.user.username, ctx.guild.name)); }
        catch {
            socialCenter.cancel(guildId, id);
            throw new UserError('No pude enviar la solicitud privada. La otra persona debe permitir mensajes del servidor.');
        }
        return ctx.reply('Solicitud privada enviada. La otra persona puede aceptar o rechazar con los botones del mensaje privado.');
    }
    const familyInviteOptions = { category: 'Diversión', privateChats: true, botDm: false,
        params: [{ ...userParam('usuario', false), description: 'Persona a la que quieres invitar' }] };
    add('marry','Solicita un matrimonio virtual','>marry @usuario',familyInviteOptions,(ctx,args)=>inviteFamily(ctx,args,'marry'));
    add('adopt','Invita a una persona a ser tu hijo virtual','>adopt @usuario',{...familyInviteOptions,aliases:['adoptar']},(ctx,args)=>inviteFamily(ctx,args,'adopt'));
    add('familia','Consulta un perfil con pareja, padres e hijos virtuales','>familia [@usuario]',{category:'Diversión',privateChats:true,aliases:['perfilfamilia'],params:[userParam('usuario',false)]},async(ctx,args)=>{
        if (!socialGuildId(ctx)) {
            if (args.length && socialUserId(args[0]) !== ctx.user.id) throw new UserError('En mensajes directos, usa /familia para ver tu propio perfil.');
            return ctx.reply(socialCenter.family.profile(null,ctx.user));
        }
        const target = args.length ? await socialMember(ctx,args[0]) : ctx.member;
        return ctx.reply(socialCenter.family.profile(ctx.guild,target));
    });
    add('unadopt','Retira un vínculo con tu padre o hijo virtual','>unadopt <@usuario o ID>',{category:'Diversión',privateChats:true,private:true,params:[textParam('usuario','Mención o ID de un familiar')]},async(ctx,args)=>{
        socialCenter.family.remove(socialGuildId(ctx),ctx.user.id,socialUserId(args[0]));
        return privateReply(ctx,'Vínculo de adopción retirado.');
    });
    add('socialprivacy','Elige si participas en interacciones sociales','>socialprivacy on|off|status',{category:'Diversión',privateChats:true,private:true,params:[textParam('opciones','on, off o status',false)]},async(ctx,args)=>privateReply(ctx,socialCenter.preference(socialGuildId(ctx),ctx.user.id,args[0]||'status')));
    add('socialreply','Acepta o rechaza una solicitud social','>socialreply aceptar|rechazar ID',{category:'Diversión',private:true,params:[textParam('opciones','aceptar o rechazar e ID')]},async(ctx,args)=>{
      if(!['aceptar','rechazar'].includes(args[0]))throw new UserError('Elige aceptar o rechazar.');
      const result=await socialCenter.complete(ctx.guild,ctx.user.id,args[1],args[0]==='aceptar',{publish:false});
      return privateReply(ctx,result);
    });
    add('divorce','Termina tu matrimonio virtual','>divorce',{category:'Diversión',privateChats:true,private:true},async ctx=>{socialCenter.divorce(socialGuildId(ctx),ctx.user.id);return privateReply(ctx,'Matrimonio virtual disuelto.');});
    add('roblox','Consulta un perfil público por ID','>roblox ID',{guild:false,category:'Utilidades',params:[textParam('id','ID numérico de Roblox')]},async(ctx,args)=>{
       const p=await roblox.profile(args[0]);return ctx.reply({embeds:[embed('Roblox · '+p.name,'Nombre: '+p.display+'\nCuenta creada: '+(p.created||'—')+'\nConexiones: '+(p.friends??'No disponible')+'\n'+p.url)]});
    });
    add('robloxlink','Vincula o desvincula tu cuenta de Roblox','>robloxlink [usuario|verify|status|unlink]',{guild:false,category:'Utilidades',private:true,params:[textParam('usuario','Username de Roblox, verify, status o unlink',false)]},async (ctx,args)=>{
        if(args.length>1)throw new UserError('Usa >robloxlink TU_USUARIO, verify, status o unlink.');
        const input=args[0]?.trim(),action=input?.toLowerCase();
        if(action==='status'){
            const linked=roblox.linked(ctx.user.id);
            return privateReply(ctx,linked?'Cuenta vinculada: https://www.roblox.com/users/'+linked.roblox+'/profile':'No tienes una cuenta Roblox vinculada.');
        }
        if(action==='unlink'){
            roblox.unlink(ctx.user.id);
            return privateReply(ctx,'Cuenta Roblox desvinculada y código cancelado. Puedes vincular otra cuenta.');
        }
        if(action==='verify'){
            const p=await roblox.verifyBio(ctx.user.id);
            return privateReply(ctx,'✅ Roblox verificado: **'+p.name+'** · https://www.roblox.com/users/'+p.id+'/profile\nYa puedes retirar el código de tu descripción e inscribirte con >tsb join.');
        }
        if(input){
            const p=await roblox.beginBio(ctx.user.id,input);
            return privateReply(ctx,'**Verificación Roblox · '+p.name+'**\n1. Abre https://www.roblox.com/users/'+p.id+'/profile\n2. Añade este texto exacto en una línea de tu descripción (About) y guarda:\n`'+p.code+'`\n3. Usa >robloxlink verify. El código caduca en 10 minutos.\nNo reemplaces toda tu biografía ni compartas contraseñas. Si Roblox no permite mostrar el texto, usa otro método de vinculación.');
        }
        const origin=require('./src/web').publicOrigin();
        return privateReply(ctx,'**Vinculación Roblox por descripción**\n>robloxlink TU_USUARIO — recibir código\n>robloxlink verify — comprobar descripción\n>robloxlink status — ver cuenta vinculada\n>robloxlink unlink — desvincular\nTambién puedes usar /robloxlink con la opción usuario.'+(origin&&process.env.WEB_ENABLED==='true'&&roblox.ready()?'\nAlternativa OAuth: '+origin+'/roblox':'')+'\nNunca compartas contraseñas ni cookies.');
    });
    add('translate','Detecta idioma y traduce texto suministrado','>translate es|en|pt|fr|zh|ja|ko|de texto',{guild:false,category:'IA',private:true,params:[textParam('idioma','Idioma destino'),textParam('texto','Texto a traducir')]},async(ctx,args)=>{
        if(!ctx.guild && process.env.AI_DM_ENABLED==='false')throw new UserError('El administrador desactivó la IA por DM.');
        if(ctx.guild&&!store.guild(ctx.guild.id).ai)throw new UserError('IA desactivada en este servidor.');
        return privateReply(ctx,await utilityCenter.translate(ctx.user.id,args[0],args.slice(1).join(' '),ctx.guild && store.guild(ctx.guild.id).astraEnabled));
    });
    add('support','Pregunta sobre los comandos de Timmy','>support pregunta',{guild:false,category:'IA',private:true,params:[textParam('pregunta','Pregunta de soporte',false)]},async(ctx,args)=>{
        const enabled=ctx.guild ? store.guild(ctx.guild.id).ai : process.env.AI_DM_ENABLED!=='false';
        if(!args.length||!enabled){const origin=require('./src/web').publicOrigin();return privateReply(ctx,(origin?'Documentación: '+origin+'/guia · ':'Consulta /help · ')+'Soporte humano: '+require('./src/official-community').INVITE);}
        const cfg=ctx.guild?store.guild(ctx.guild.id):null;
        const candidate=ctx.guild?tickets.get(ctx.channel.id):null;
        const verified=aiCommands(ctx,cfg,candidate?.guildId===ctx.guild?.id?candidate:null);
        return privateReply(ctx,await utilityCenter.support(ctx.user.id,args.join(' '),definitions,verified,cfg?.prefix || '>',cfg?.astraEnabled));
    });
    add('forget', 'Borra tu contexto de IA de este chat', '>forget', { guild: false, category: 'IA', aliases: ['clearmem'], private: true }, async ctx => {
        const chat = aiKey(ctx);
        ai.forget(chat); moderationChats.delete(chat); images.forget(chat); visuals.pending.delete(chat);
        clips.forget(ctx); visuals.search.forget(ctx.user.id);
        if(ctx.guild)adminQuestions.delete(adminContext.key(ctx));
        await ctx.reply('Tu contexto de IA de este chat se ha borrado.');
    });
    add('privacy', 'Qué recuerda Timmy y durante cuánto tiempo', '>privacy', { guild: false, category: 'IA', private: true }, async ctx =>
        ctx.reply({ embeds: [embed('Tu privacidad en Timmy', [
            '**💬 Conversación con IA**\nEl proveedor de IA configurado (OpenAI o Gemini) recibe tu pregunta y hasta 6 turnos tuyos con Timmy en este chat. Si respondes a un mensaje de Timmy, también puede recibir un extracto. En un servidor recibe las fichas relacionadas con la pregunta.',
            '**📷 Fotos**\nAl consultar o editar una imagen, el proveedor de IA recibe tu petición y las fotos, avatares o banners que indiques. Para seguir editando en este chat, puedo reutilizar referencias de Discord durante 10 minutos y esperar una foto durante 2 minutos. Usa `>forget` para borrar ese contexto. En tickets, usa una mención o ask para compartir fotos con la IA.',
            '**🔎 Referencias y GIFs**\nTimmy envía los términos de búsqueda a Tenor y GIPHY o a Wikipedia y Wikimedia Commons. Para MSE, consulta Safebooru con etiquetas fijas y comprueba el texto en el propio servidor. Los botones duran 5 minutos. Los efectos básicos se aplican localmente. Para transformar un GIF, la IA recibe tu petición y hasta 25 fotogramas en una imagen. Para tintes sencillos, recibe hasta 36 fotogramas para localizar el pelo y Timmy aplica el color localmente.',
            '**🎬 Clips y MSE**\nRecuerdo las referencias recientes de MSE hasta 30 minutos, tu última imagen o GIF del canal y la solicitud de MP4 durante 10 minutos. `>forget` borra esas referencias. El audio de `/clips` se guarda para tu servidor hasta que un administrador lo quite. El MP4 se procesa localmente y se publica en el canal.',
            '**🎙️ Conversación en voz**\nAl pulsar **Activar Timmy**, autorizas que se envíe tu audio a OpenAI Realtime para responder en el canal. Puedes retirar el consentimiento con el botón o `/voice leave`. Timmy procesa el audio en memoria y guarda los identificadores de servidor y usuario, las marcas de tiempo y el consumo estimado. Consulta la política de datos para conocer la retención del proveedor.',
            '**🧠 Memoria del chat**\nEl historial de IA guarda solo texto, incluida mi respuesta sobre la foto. Caduca tras 2 horas sin uso o al reiniciar. Puedes borrarlo con `>forget`.',
            '**📝 Reglas y notas**\nUn administrador puede guardar frases y respuestas para este servidor. Timmy compara los mensajes de chat con esas reglas localmente. Las reglas duran hasta que se quitan.',
            '**🎫 Tickets y moderación**\nLas transcripciones de tickets son privadas. El administrador decide cuánto conservarlas. Si se activa snipe, el staff autorizado puede consultar texto durante 5 minutos.'
        ].join('\n\n'))] }));
    add('emojis', 'Muestra la colección de Timmy', '>emojis', { guild: false, category: 'IA', private: true, params: [
        textParam('accion', 'Ver la colección o importar por DM', false),
        { type: 11, name: 'archivo', description: 'ZIP de la colección para importar por DM', required: false }
    ] }, async (ctx, args) => {
        if (args[0]?.toLowerCase() === 'importar') return emojis.importForOwner(ctx);
        return ctx.reply({ embeds: [embed('Los emojis de Timmy', emojis.list())] });
    });
    add('recuerda', 'Guarda notas y reglas de chat de este servidor', '>recuerda si alguien dice brian, dile ola soy yo | lista | quitar frase',
        { ...optConfig(), raw: true }, async (ctx, args) => {
        // A slash field is data, even when it starts with a prefix action such as "quitar".
        if (ctx.isSlash && args[0] === 'guardar') return remember(ctx, parseRequest(args[1], true));
        if (ctx.isSlash && args[0] === 'quitar') return ctx.reply(removeMemory(store, ctx.guild.id, args[1]));
        const input = (ctx.rawArgs ?? args.join(' ')).trim();
        if (/^(?:lista|list)$/i.test(input)) {
            const body = listMemory(store.guild(ctx.guild.id));
            return privateReply(ctx, body.length > 1900 ? { files: [new AttachmentBuilder(Buffer.from(body), { name: 'recuerdos.txt' })] } : body);
        }
        const remove = /^(?:quitar|remove|olvida)\s+([\s\S]+)/i.exec(input);
        if (remove) return ctx.reply(removeMemory(store, ctx.guild.id, remove[1]));
        return remember(ctx, parseRequest(input, true));
    });
    installAccess({ add, store, getRole, privateReply, log });

    const { GuidedCommunity } = require('./src/guided-community');
    const { draftAI, openGreeting } = installDesignCommands({ add, store, studio, ai, tickets, getChannel, optConfig, emojiFinder, openSetup:(ctx,kind,prompt)=>guided.start(ctx,kind,prompt) });
    const guided = new GuidedCommunity(store,communityExpansion,openGreeting,guildId=>ai.available&&store.guild(guildId).ai);
    add('reactionrole','Configura un panel de roles por reacción con vista previa','>reactionrole [#canal] [@rol]',{...optConfig(P.ManageRoles),params:[textParam('opciones','Canal y rol opcionales',false)]},async(ctx,args)=>guided.start(ctx,'reaction',ctx.rawArgs??args.join(' ')));
    async function setAutorole(ctx, input) {
        const member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
        if (!isAdmin(member, ctx.guild)) throw new UserError('Solo el dueño o un administrador puede configurar el autorrol.');
        let id = null;
        if (input !== 'off') {
            const role = await getRole(ctx, input, true);
            const me = await ctx.guild.members.fetchMe({ force: true });
            requirePermission(me, P.ManageRoles);
            safeRole(role, me, member);
            const cfg = store.guild(ctx.guild.id);
            guardCommunityRole(role, cfg, store.data?.tickets);
            guardEarnedRole(role, cfg);
            id = role.id;
        }
        store.patchGuild(ctx.guild.id, { autorole: id });
    }
    add('autorole', 'Rol automático para nuevos miembros', '>autorole @rol | off', optConfig(P.ManageRoles), async (ctx, args) => {
        await setAutorole(ctx, args[0]);
        await ctx.reply('Autorrol actualizado.');
    });
    add('logs', 'Canal de registros', '>logs #canal | off', optConfig(), async (ctx, args) => {
        await setLogChannel(ctx, args[0]); await ctx.reply('Configuración guardada.');
    });
    add('djrole', 'Restringe controles al rol DJ', '>djrole @rol | off', {...optConfig(),params:[{type:8,name:'rol',description:'Rol DJ',required:false},{type:3,name:'estado',description:'Desactivar restricción DJ',required:false,choices:[{name:'Desactivar',value:'off'}]}]}, async (ctx, args) => {
        const djRole = args[0] === 'off' ? null : (await getRole(ctx, args[0])).id;
        store.patchGuild(ctx.guild.id, { djRole }); await ctx.reply('Configuración guardada.');
    });
    add('prefix', 'Cambia el prefijo del servidor', '>prefix <prefijo>', optConfig(), async (ctx, args) => {
        const p = validatePrefix(args.length === 1 ? args[0] : undefined);
        store.patchGuild(ctx.guild.id, { prefix:p }); await ctx.reply(`Prefijo guardado: ${p}`);
    });
    for (const [name, key] of [['snipeconfig', 'snipe'], ['automod', 'automod'], ['aiconfig', 'ai']]) {
        add(name, `Activa o desactiva ${key}`, `>${name} on | off`, optConfig(), async (ctx, args) => {
            if (!['on', 'off'].includes(args[0])) throw new UserError(`Uso: >${name} on | off`);
            if (key === 'snipe') setSnipe(ctx.guild, args[0] === 'on');
            else store.patchGuild(ctx.guild.id, { [key]: args[0] === 'on' });
            if (key === 'ai') void tickets.refreshAI(ctx.guild).catch(error=>console.warn('[TICKETS · IA]', error.code || error.name));
            await ctx.reply(`${key}: ${args[0]}.`);
        });
    }
    add('knowledge', 'Fichas de información IA de este servidor', '>knowledge add nombre <texto> | remove nombre | list | clear CONFIRMAR', optConfig(), async (ctx, args) => {
        const cfg = store.guild(ctx.guild.id);
        if (args[0] === 'list') return privateReply(ctx, `Información de ${ctx.guild.name}:\n${cfg.knowledge ? '• general (texto anterior)\n' : ''}${Object.entries(cfg.knowledgePages).map(([k,v]) => `• ${k}: ${v.length} caracteres`).join('\n') || 'Sin fichas.'}`);
        const action = ['clear','add','remove'].includes(args[0]) ? args[0] : 'general';
        if (action === 'clear' && (args.length !== 2 || args[1] !== 'CONFIRMAR')) {
            throw new UserError('Para borrar el texto general, las fichas y las notas del servidor, usa >knowledge clear CONFIRMAR.');
        }
        const content = action === 'general' ? (ctx.isSlash ? args[1] : args.join(' ')) : args.slice(2).join(' ');
        updateKnowledge(store,ctx.guild.id,action,args[1],content);
        await ctx.reply(`Información actualizada solo para ${ctx.guild.name}. Las próximas respuestas usarán el contenido nuevo.`);
    });
    add('config', 'Muestra la configuración actual', '>config', { permission: P.ManageGuild, category: 'Configuración', private: true }, async ctx => {
        const c = store.guild(ctx.guild.id);
        await privateReply(ctx, { embeds: [embed(`Configuración • ${ctx.guild.name}`, `Prefijo: ${c.prefix}\nBienvenida: ${c.welcome ? `<#${c.welcome.channelId}>` : 'off'}\nDespedida: ${c.goodbye ? `<#${c.goodbye.channelId}>` : 'off'}\nAutorrol: ${c.autorole ? `<@&${c.autorole}>` : 'off'}\nEtiqueta de servidor: ${c.serverTag?.enabled ? 'activa' : 'off'}\nLogs: ${c.logChannel ? `<#${c.logChannel}>` : 'off'}\nSnipe: ${c.snipe}\nAntispam: ${c.automod}\nBaneos: ${c.bansEnabled ? 'activados' : 'desactivados'}\nIA: ${c.ai}\nFichas IA: ${Object.keys(c.knowledgePages).length}\nRespuestas: ${Object.keys(c.custom).length}\nReacciones: ${c.reactions.length}\nCategoría tickets: ${c.ticketCategory || 'sin configurar'}\nRol soporte: ${c.supportRole || 'sin configurar'}\n\nEstos ajustes pertenecen solo a este servidor.`)] });
    });
    add('autoreact', 'Reacciona a palabras o frases', '>autoreact add "frase" emoji | remove "frase" | list', optConfig(), async (ctx, args) => {
        const cfg = store.guild(ctx.guild.id);
        if (args[0] === 'list') {
            const list = cfg.reactions.map(r => `${r.trigger} → ${r.emoji}`).join('\n') || 'Sin reacciones.';
            const content = list.length <= 2000 ? { content: list } : {
                content: `Las ${cfg.reactions.length} reacciones están en el archivo adjunto.`,
                files: [{ attachment: Buffer.from(list), name: 'reacciones.txt' }]
            };
            return privateReply(ctx, { ...content, allowedMentions: { parse: [] } });
        }
        const trigger = args[1]?.toLocaleLowerCase('es');
        if (!trigger || trigger.length > 80) throw new UserError('Indica una frase de hasta 80 caracteres. Usa comillas si contiene espacios.');
        if (args[0] === 'remove') cfg.reactions = cfg.reactions.filter(r => r.trigger !== trigger);
        else if (args[0] === 'add') {
            if (cfg.reactions.length >= 25 && !cfg.reactions.some(r => r.trigger === trigger)) throw new UserError('Máximo 25 reacciones.');
            const emoji = emojiChoice(args[2]);
            const testMessage = await ctx.channel.send('Comprobando emoji…');
            try { await testMessage.react(emojis.resolve(emoji, true)); }
            catch { throw new UserError('No puedo usar ese emoji. Revisa el emoji y Añadir reacciones.'); }
            finally { await testMessage.delete().catch(() => {}); }
            cfg.reactions = cfg.reactions.filter(r => r.trigger !== trigger);
            cfg.reactions.push({ trigger, emoji });
        } else throw new UserError('Usa add, remove o list.');
        store.save(); await ctx.reply('Reacciones actualizadas.');
    });
    add('responder', 'Responde a una palabra sola o con prefijo', '>responder add nombre <texto> | remove nombre | list', optConfig(), async (ctx, args) => {
        const cfg = store.guild(ctx.guild.id);
        if (args[0] === 'list') return ctx.reply([...new Set([...Object.keys(cfg.custom),...Object.keys(cfg.customActions||{})])].map(k => `>${k}`).join(', ') || 'Sin respuestas.');
        const name = args[1]?.trim().toLowerCase();
        if (Object.hasOwn(cfg.customActions||{},name)) throw new UserError('Ese nombre es una acción personalizada. Edítala con >customcmd o el panel web.');
        if (args[0] === 'remove') removeCustom(store,ctx.guild.id,name);
        else if (args[0] === 'add') {
            const item = validateCustom(name,'text',args.slice(2).join(' '),null,definitions);
            saveCustom(store,ctx.guild.id,item);
        } else throw new UserError('Usa add, remove o list.');
        await ctx.reply(args[0] === 'remove' ? 'Respuesta eliminada.' : 'Listo. Prueba escribiendo `' + name + '` o `>' + name + '` en este servidor.');
    });
    add('rolebutton', 'Publica un botón para obtener un rol', '>rolebutton @rol <etiqueta>', optConfig(P.ManageRoles), async (ctx, args) => {
        const role = await getRole(ctx, args[0], true);
        safeRole(role, await botPermission(ctx, P.ManageRoles), ctx.member);
        const cfg = store.guild(ctx.guild.id);
        guardCommunityRole(role, cfg, store.data?.tickets); guardEarnedRole(role, cfg);
        const label = cut(args.slice(1).join(' ') || role.name, 80);
        const sent = await ctx.channel.send({ embeds: [embed('Roles de la comunidad', `Pulsa para obtener o quitar **${role.name}**.`)],
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`tm:role:${role.id}`).setLabel(label).setStyle(ButtonStyle.Secondary))] });
        try {
            guardCommunityRole(role, cfg, store.data?.tickets); guardEarnedRole(role, cfg);
            store.patchGuild(ctx.guild.id, { roleButtons: { ...cfg.roleButtons, [sent.id]: role.id } });
        } catch (error) { await sent.delete().catch(() => {}); throw error; }
        await ctx.reply('Panel de rol creado.');
    });

    for (const [name, cache] of [['snipe', snipes], ['editsnipe', edits]]) add(name, name === 'snipe' ? 'Último texto eliminado (staff)' : 'Último texto editado (staff)', `>${name}`, { permission: P.ManageMessages, category: 'Moderación', private: true, aliases: name === 'snipe' ? ['s'] : ['es'] }, async ctx => {
        if (!store.guild(ctx.guild.id).snipe) throw new UserError('Snipe está desactivado. Un administrador puede usar >snipeconfig on.');
        const entry = cache.get(ctx.channel.id);
        if (!entry) throw new UserError('No hay un texto registrado en los últimos 5 minutos.');
        await privateReply(ctx, { embeds: [embed(`${name} • ${entry.author}`, entry.text).setFooter({ text: 'Caduca a los 5 minutos. No se guarda en disco.' })] });
    });
    add('purge', 'Borra mensajes recientes', '>purge <1-100>', { aliases: ['clear', 'c'], permission: P.ManageMessages, category: 'Moderación', private: true, params: [numParam('cantidad', 'Cantidad de mensajes', 1, 100)] }, async (ctx, args) => {
        await botPermission(ctx, P.ManageMessages);
        const count = integer(args[0], 1, 100);
        const deleted = await ctx.channel.bulkDelete(count, true);
        await ctx.reply(`Borrados ${deleted.size} mensajes. Los antiguos que Discord no permite borrar en lote se omiten.`);
        await log(ctx.guild, 'Limpieza', {actor:ctx.user,channel:ctx.channel,count:deleted.size});
    });
    add('timeout', 'Aplica un timeout con motivo', '>timeout @usuario 10m <motivo>', { permission: P.ModerateMembers, category: 'Moderación', params: [userParam(), textParam('duracion', 'Ej.: 10m, 2h, 1d'), textParam('motivo', 'Motivo de la sanción')] }, async (ctx, args) => {
        const target = await modTarget(ctx, args[0], P.ModerateMembers);
        const ms = duration(args[1]); const reason = args.slice(2).join(' ');
        if (!reason) throw new UserError('Indica un motivo.');
        if (!target.moderatable) throw new UserError('Discord no permite aislar a este miembro. No se quitarán sus roles.');
        await target.timeout(ms, cut(`${ctx.user.id}: ${reason}`, 500));
        security.safeRecord(ctx.guild.id,ctx.user.id,target.id,'timeout',reason);
        await log(ctx.guild, 'Timeout', {operation:'timeout',actor:ctx.user,target,reason,duration:args[1]});
        await ctx.reply(`Timeout aplicado a ${target.user.username} durante ${args[1]}.`);
    });
    add('untimeout', 'Retira un timeout', '>untimeout @usuario', { permission: P.ModerateMembers, category: 'Moderación', params: [userParam()] }, async (ctx, args) => {
        const target = await modTarget(ctx, args[0], P.ModerateMembers);
        if (!target.moderatable) throw new UserError('No puedo moderar ese miembro.');
        await target.timeout(null, `Solicitado por ${ctx.user.id}`);
        await log(ctx.guild, 'Timeout retirado', {operation:'untimeout',actor:ctx.user,target});
        await ctx.reply('Timeout retirado.');
    });
    function requireBansEnabled(guild) {
        if (!store.guild(guild.id).bansEnabled) throw new UserError('Los baneos están desactivados en este servidor. Puedes activarlos en /setup → Moderación.');
    }
    for (const name of ['kick', 'ban']) add(name, name === 'kick' ? 'Expulsa a un miembro' : 'Banea a un miembro', `>${name} @usuario <motivo>`, { adminOnly: name === 'ban', permission: name === 'kick' ? P.KickMembers : P.BanMembers, category: 'Moderación', params: [userParam(), textParam('motivo', 'Motivo de la sanción')] }, async (ctx, args) => {
        const target = await modTarget(ctx, args[0], name === 'kick' ? P.KickMembers : P.BanMembers);
        const reason = args.slice(1).join(' '); if (!reason) throw new UserError('Indica un motivo.');
        if (name === 'kick' && !target.kickable || name === 'ban' && !target.bannable) throw new UserError('Discord no permite esa acción sobre el miembro.');
        if (name === 'kick') await target.kick(cut(`${ctx.user.id}: ${reason}`, 500));
        else {
            requireBansEnabled(ctx.guild);
            await target.ban({ reason: cut(`${ctx.user.id}: ${reason}`, 500) });
        }
        security.safeRecord(ctx.guild.id,ctx.user.id,target.id,name,reason);
        await log(ctx.guild, name, {operation:name,actor:ctx.user,target,reason});
        await ctx.reply(`${name === 'kick' ? 'Expulsado' : 'Baneado'}: ${target.user.username}.`);
    });
    add('warn', 'Guarda una advertencia', '>warn @usuario <motivo>', { permission: P.ModerateMembers, category: 'Moderación', params: [userParam(), textParam('motivo', 'Motivo de la advertencia')] }, async (ctx, args) => {
        const target = await modTarget(ctx, args[0], P.ModerateMembers);
        const reason = args.slice(1).join(' '); if (!reason) throw new UserError('Indica un motivo.');
        const entry = store.warn(ctx.guild.id, target.id, ctx.user.id, reason);
        security.safeRecord(ctx.guild.id,ctx.user.id,target.id,'warn',reason,entry.id);
        await log(ctx.guild, 'Advertencia', {operation:'warn',actor:ctx.user,target,reason:entry.reason,detail:'Advertencia '+entry.id});
        await ctx.reply(`Advertencia ${entry.id} guardada para ${target.user.username}.`);
    });
    add('warnings', 'Consulta advertencias', '>warnings @usuario', { permission: P.ModerateMembers, category: 'Moderación', private: true, params: [userParam()] }, async (ctx, args) => {
        const target = await getMember(ctx, args[0]);
        const list = store.guild(ctx.guild.id).warnings[target.id] || [];
        const { text, files } = moderationList(list, 'warnings');
        await privateReply(ctx, { embeds: [embed(`Advertencias de ${target.user.username}`, text)], ...(files && { files }) });
    });
    add('clearwarn', 'Elimina una advertencia por ID', '>clearwarn @usuario <id>', { permission: P.ModerateMembers, category: 'Moderación', params: [userParam(), textParam('id', 'ID de la advertencia')] }, async (ctx, args) => {
        const target = ctx.member.permissions.has(P.ModerateMembers) || isAdmin(ctx.member, ctx.guild)
            ? await getMember(ctx, args[0]) : await modTarget(ctx, args[0], P.ModerateMembers);
        const cfg = store.guild(ctx.guild.id); const list = cfg.warnings[target.id] || [];
        if (!list.some(w => w.id === args[1])) throw new UserError('Advertencia no encontrada.');
        cfg.warnings[target.id] = list.filter(w => w.id !== args[1]); store.save();
        await log(ctx.guild, 'Advertencia eliminada', {operation:'clearwarn',actor:ctx.user,target,detail:'Advertencia '+args[1]});
        await ctx.reply('Advertencia eliminada.');
    });
    add('cases','Consulta tus casos o presenta una apelación','>cases [appeal ID motivo]',{private:true,category:'Comunidad',params:[textParam('opciones','Lista personal o appeal ID motivo',false)]},async(ctx,args)=>{
        if(args[0]==='appeal'){security.change(ctx.guild.id,args[1],ctx.user.id,'appeal',args.slice(2).join(' '));return privateReply(ctx,'Apelación registrada. No revierte sanciones automáticamente.');}
        const ownCases = security.cases(ctx.guild.id).filter(c => c.target === ctx.user.id && c.kind !== 'audit-alert');
        const { text, files } = moderationList(ownCases, 'cases');
        return privateReply(ctx, files ? { content: text, files } : text);
    });
    add('lockdownall','Bloquea o restaura varios canales de texto','>lockdownall lock|unlock CONFIRMAR all|ID ...',{adminOnly:true,private:true,category:'Configuración',params:[textParam('opciones','lock o unlock CONFIRMAR y all o IDs')]},async(ctx,args)=>{
        if(!['lock','unlock'].includes(args[0])||args[1]!=='CONFIRMAR'||!args[2])throw new UserError('Confirma acción y canales.');
        const result=await security.bulk(ctx,protection,args[2]==='all'?'all':args.slice(2),args[0]==='lock');return privateReply(ctx,result.join('\n').slice(0,1900));
    });
    add('nick', 'Cambia o restablece un apodo', '>nick @usuario <nuevo apodo | reset>', { permission: P.ManageNicknames,
        category: 'Moderación', params: [userParam(), textParam('apodo', 'Nuevo apodo o reset')] }, async (ctx, args) => {
        const target = await modTarget(ctx, args[0], P.ManageNicknames);
        const nick = args.slice(1).join(' ').trim();
        if (!nick || nick.length > 32) throw new UserError('El apodo debe tener de 1 a 32 caracteres. Usa reset para quitarlo.');
        await target.setNickname(nick === 'reset' ? null : nick, 'Solicitado por ' + ctx.user.id);
        await log(ctx.guild, 'Cambio de apodo', {actor:ctx.user,target,detail:nick==='reset'?'Apodo restablecido':'Nuevo apodo: '+nick});
        await ctx.reply(nick === 'reset' ? 'Apodo restablecido.' : 'Apodo actualizado.');
    });
    add('role', 'Añade o quita un rol sin privilegios', '>role @usuario @rol add|remove | >role all @rol [add|remove] (solo Admin)', { permission: P.ManageRoles, category: 'Moderación', params: [userParam(), { type: 8, name: 'rol', description: 'Rol sin privilegios', required: true }, textParam('accion', 'add o remove')] }, async (ctx, args) => {
        if (args[0]?.toLowerCase() === 'all') {
            if (args.length<2||args.length>3||!['add','remove'].includes(args[2]||'add')) throw new UserError('Uso: >role all @rol [add|remove]');
            const preview = await bulkRoles.prepare(ctx,args[1],args[2]||'add');
            if (!preview.count) return ctx.reply('No hay miembros elegibles para ese cambio. Omitidos: ' + preview.skipped + '.');
            return ctx.reply({content:'**'+(preview.operation==='remove'?'Retirada masiva de roles':'Asignación masiva de roles')+'**\nRol: <@&' + preview.roleId + '>\nMiembros elegibles: ' + preview.count + '\nOmitidos (bots, jerarquía o estado del rol): ' + preview.skipped + '\nConfirma en 2 minutos. Todavía no se ha modificado nada.',components:[
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('tm:bulkrole:'+preview.token+':confirm').setLabel('Confirmar').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId('tm:bulkrole:'+preview.token+':cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary))
            ],allowedMentions:{parse:[]}});
        }
        const target = await getMember(ctx, args[0], Boolean(ctx.strictRoleAssignment)); const role = await getRole(ctx, args[1], true);
        const me = await botPermission(ctx, P.ManageRoles); safeRole(role, me, ctx.member);
        const cfg = store.guild(ctx.guild.id);
        guardCommunityRole(role, cfg, store.data?.tickets);
        if (ctx.strictRoleAssignment) guardEarnedRole(role, cfg);
        if (!isAdmin(ctx.member, ctx.guild) && rank(ctx.member,ctx.guild,policyOf(cfg)) !== 'mod' && !ctx.member.permissions.has(P.ManageRoles) &&
            cfg.autorole !== role.id && !Object.values(cfg.roleButtons).includes(role.id)) {
            throw new UserError('Con permisos delegados puedes gestionar los roles que un administrador ya habilitó como voluntarios o de bienvenida.');
        }
        if (target.id !== ctx.user.id) requireHierarchy(ctx.member, target, me);
        if (!['add', 'remove'].includes(args[2])) throw new UserError('Usa add o remove.');
        await target.roles[args[2]](role, `Solicitado por ${ctx.user.id}`);
        await ctx.reply(ctx.strictRoleAssignment ? (args[2]==='add'?'Asignado <@&':'Retirado <@&') + role.id + '> a <@' + target.id + '> correctamente.' : 'Rol actualizado.'); await log(ctx.guild, 'Rol actualizado', {actor:ctx.user,target,role,action:args[2]==='add'?'Asignar rol':'Retirar rol'});
    });
    for (const name of ['lock', 'unlock']) add(name, name === 'lock' ? 'Bloquea el canal para @everyone' : 'Restaura el permiso anterior', `>${name}`, { permission: P.ManageChannels, category: 'Moderación' }, async ctx => {
        await ctx.reply(await protection.lock(ctx, ctx.channel, name === 'lock'));
    });
    add('slowmode', 'Configura el modo lento', '>slowmode <0-21600>', { permission: P.ManageChannels, category: 'Moderación', params: [numParam('segundos', '0 para desactivar', 0, 21600)] }, async (ctx, args) => {
        await botPermission(ctx, P.ManageChannels);
        await ctx.channel.setRateLimitPerUser(integer(args[0], 0, 21600)); await ctx.reply('Modo lento actualizado.');
    });
    add('say', 'Publica un texto con el bot', '>say <texto>', { permission: P.ManageMessages, category: 'Moderación', private: true, params: [textParam('texto', 'Mensaje para este canal')] }, async (ctx, args) => {
        const body = args.join(' '); if (!body || body.length > 1900) throw new UserError('Usa de 1 a 1900 caracteres.');
        await ctx.channel.send({ content: body, allowedMentions: { parse: [] } });
        await ctx.reply('Mensaje enviado.'); await log(ctx.guild, 'Mensaje del bot', {actor:ctx.user,channel:ctx.channel});
    });

    add('ticketsetup', 'Configura categoría y rol de soporte', '>ticketsetup <id-categoría> @soporte', {...optConfig(P.ManageChannels),params:[{type:7,name:'categoria',description:'Categoría de tickets',channel_types:[ChannelType.GuildCategory],required:true},{type:8,name:'soporte',description:'Rol de soporte',required:true}]}, async (ctx, args) => {
        if (args.length < 2) throw new UserError('Uso: >ticketsetup ID_CATEGORIA @Soporte. Copia el ID del encabezado de una categoría, no el de un canal.');
        await supportPlan.withSupport(ctx.guild.id, async () => {
            const parent = await getChannel(ctx, args[0], true);
            const role = await getRole(ctx, args[1], true);
            if (role.id === ctx.guild.id || role.managed) throw new UserError('Usa un rol específico de soporte.');
            supportPlan.saveSupport(store, ctx.guild.id, role.id, parent.id);
        });
        await ctx.reply('Tickets configurados. Usa >ticketpanel en el canal donde quieras el panel.');
    });
    add('ticketpanel', 'Publica el panel de tickets', '>ticketpanel', { adminOnly: true, private: true, category: 'Tickets' }, async ctx => {
        const cfg = store.guild(ctx.guild.id);
        if (!cfg.ticketCategory || !cfg.supportRole) throw new UserError('Primero usa >ticketsetup <id-categoría> @soporte.');
        await tickets.panel(ctx.channel, ctx.member);
        await ctx.reply('Panel de tickets listo. Los miembros pueden usar >ticket para encontrarlo.');
    });
    add('ticket', 'Consulta el panel de soporte', '>ticket', { category: 'Tickets', private: true, aliases: ['tickets'] }, async ctx => {
        const c = store.guild(ctx.guild.id);
        if (!c.ticketPanelChannel || !c.ticketPanelMessage) return ctx.reply('El equipo todavía no ha publicado el panel de soporte de este servidor. Pídeles que lo configuren.');
        const channel = await ctx.guild.channels.fetch(c.ticketPanelChannel).catch(() => null);
        if (!channel?.permissionsFor(ctx.member)?.has([P.ViewChannel, P.ReadMessageHistory])) throw new UserError('El panel de soporte no está disponible para ti. Contacta al equipo del servidor.');
        const panel = await channel.messages.fetch(c.ticketPanelMessage).catch(error => {
            if (error.code === 10008) return null;
            throw new UserError('No pude consultar el panel de soporte. Revisa el acceso de Timmy al canal y vuelve a intentarlo.');
        });
        if (!panel) throw new UserError('El panel fue eliminado. Pide al equipo que publique uno nuevo.');
        await ctx.reply(`Abre tu ticket en el panel de soporte: https://discord.com/channels/${ctx.guild.id}/${c.ticketPanelChannel}/${c.ticketPanelMessage}`);
    });
    add('close', 'Muestra confirmación para cerrar el ticket', '>close', { category: 'Tickets', aliases: ['cerrar'] }, async ctx => {
        const ticket = tickets.get(ctx.channel.id);
        if (!ticket || ticket.guildId !== ctx.guild.id || (ticket.ownerId !== ctx.user.id && !tickets.staff(ctx.member, store.guild(ctx.guild.id),ticket))) throw new UserError('Solo el autor o soporte pueden cerrar un ticket registrado.');
        await ctx.reply({ content: Tickets.closeNotice,
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`tm:ticket:confirm:${ctx.user.id}`).setLabel('Cerrar ticket').setStyle(ButtonStyle.Danger))] });
    });
    add('transcript', 'Descarga la transcripción del ticket', '>transcript', { category: 'Tickets', private: true }, async ctx => {
        const ticket = tickets.get(ctx.channel.id);
        if (!ticket || ticket.guildId !== ctx.guild.id || (ticket.ownerId !== ctx.user.id && !tickets.staff(ctx.member, store.guild(ctx.guild.id),ticket))) throw new UserError('Solo el autor o soporte pueden exportar este ticket.');
        await ctx.reply({ files: [new AttachmentBuilder(await tickets.transcript(ctx.channel), { name: `ticket-${ctx.channel.id}.txt` })] });
    });

    const musicOptions = { category: 'Música' };
    add('leer', 'Lee los mensajes nuevos de un canal en tu llamada de voz', '>leer on [#canal] | >leer prueba | >leer lento | >leer normal | >leer estado | >leer off', {
        category: 'Utilidades', adminOnly: true, private: true, params: [
            { ...textParam('accion', 'Controla la lectura en voz alta'), choices: [
                { name: 'Activar', value: 'on' }, { name: 'Probar el sonido', value: 'prueba' },
                { name: 'Lectura lenta', value: 'lento' }, { name: 'Velocidad normal', value: 'normal' },
                { name: 'Desactivar', value: 'off' }, { name: 'Estado', value: 'estado' }
            ] },
            { type: 7, name: 'canal', description: 'Canal de texto que se leerá al activar (por defecto, el actual)',
                channel_types: [ChannelType.GuildText], required: false }
        ]
    }, (ctx, args) => reader.command(ctx, args));
    add('join', 'Conecta al canal de voz', '>join', musicOptions, async ctx => { await music.join(ctx); await ctx.reply('Conectado al canal de voz.'); });
    function spotifyOrigin() {
        const origin = require('./src/web').publicOrigin();
        if (!origin || process.env.WEB_ENABLED !== 'true' || !music.catalog.ready()) throw new UserError('El administrador debe configurar Spotify y el panel en Railway.');
        return origin;
    }
    add('spotify', 'Consulta tus listas en privado, vincula Spotify o escucha en tu dispositivo', '>spotify', { ...musicOptions,private:true,guild:false }, async ctx => {
        if (ctx.isSlash ? ctx.source?.ephemeral !== true : !ctx.guild && (ctx.source?.guildId || ctx.channel?.type !== ChannelType.DM)) {
            throw new UserError('Usa /spotify directamente para ver tus listas en privado.');
        }
        return privateReply(ctx,await spotifyLibrary(music.catalog,ctx.user.id,spotifyOrigin()));
    });
    function spotifyButtons(reference, url = reference?.url) {
        const row = new ActionRowBuilder();
        if (url) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link)
            .setLabel(reference ? 'Abrir en Spotify' : 'Buscar en Spotify').setURL(url));
        if (supportsSpotifyPlayback(reference) && process.env.WEB_ENABLED === 'true' && require('./src/web').publicOrigin() && music.catalog.ready()) {
            row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel('Reproducir en mi Spotify')
                .setCustomId('tm:spotify:' + reference.type + ':' + reference.id));
        }
        return row.components.length ? [row] : [];
    }
    add('play', 'Reproduce en voz canciones, playlists o álbumes disponibles', '>play <enlace o título y artista>', { ...musicOptions, aliases: ['p'], params: [textParam('cancion', 'Canción, playlist o álbum de Spotify, enlace de Audius o título y artista')] }, async (ctx, args) => {
        let track;
        try { track = await music.play(ctx, args.join(' ')); }
        catch (error) {
            if (!(error instanceof MusicSelectionError)) throw error;
            return ctx.reply({content:error.message, components:spotifyButtons(error.reference,error.spotifyUrl), allowedMentions:{parse:[]}});
        }
        if (track.playlist && track.reference) {
            const name = escapeMarkdown(track.title.replace(/[\r\n<>]/g,' '));
            const status = track.requestStatus === 'started' ? 'Reproducción iniciada' : 'En cola';
            const details = [track.count === 1 ? '1 canción' : track.count + ' canciones'];
            if (track.skipped) details.push('Omitidas por falta de disponibilidad · ' + track.skipped);
            if (track.truncated) details.push('Fuera del límite de la cola o del proveedor · ' + track.truncated);
            const content = track.requestStatus === 'failed' ? 'No se pudo iniciar la lista en voz. Puedes abrirla en Spotify.' :
                status + ' · **' + name + '**\n' + details.join('  •  ') + '\nUsa `/musica queue` para ver las siguientes canciones.';
            return ctx.reply({content,components:spotifyButtons(track.reference),allowedMentions:{parse:[]}});
        }
        if (track.requestStatus === 'failed') return ctx.reply('No se pudo iniciar esa pista. Un administrador puede ver el último error con >musicdiag.');
        if (track.requestStatus === 'queued') return ctx.reply(`Añadido a la cola: **${track.title}**. El reproductor notificará el inicio o cualquier error.`);
        await ctx.reply(`Reproducción iniciada: **${track.title}**.`);
    });
    for (const name of ['stop', 'skip', 'pause', 'resume', 'shuffle']) add(name, { stop: 'Detiene y desconecta', skip: 'Salta la pista', pause: 'Pausa la música', resume: 'Reanuda la música', shuffle: 'Mezcla la cola' }[name], `>${name}`, { ...musicOptions, aliases: name === 'stop' ? ['leave', 'disconnect'] : name === 'skip' ? ['next'] : [] }, async ctx => {
        const result=await music.action(ctx, name); await ctx.reply(result || `✅ ${name}`);
    });
    add('volume', 'Ajusta el volumen de 0 a 100', '>volume <0-100>', { ...musicOptions, aliases: ['vol'], params: [numParam('porcentaje', 'Volumen', 0, 100)] }, async (ctx, args) => {
        const n = integer(args[0], 0, 100); const result=await music.action(ctx, 'volume', n); await ctx.reply(result || `Volumen: ${n}%.`);
    });
    for(const name of ['bass','slowed'])add(name,name==='bass'?'Refuerza los graves':'Reduce velocidad y tono',name==='bass'?'>bass [on|off|0-12]':'>slowed [on|off|0.65-1]',{...musicOptions,params:[textParam('modo','on, off o intensidad',false)]},async(ctx,args)=>{
        if(args.length>1)throw new UserError('Usa >'+name+' con un solo valor.');
        await ctx.reply(await music.action(ctx,name,args[0]));
    });
    add('loop', 'Cambia el modo de repetición', '>loop off|song|queue', { ...musicOptions, params: [textParam('modo', 'off, song o queue')] }, async (ctx, args) => {
        if (!['off', 'song', 'queue'].includes(args[0])) throw new UserError('Usa off, song o queue.');
        await music.action(ctx, 'loop', args[0]); await ctx.reply(`Repetición: ${args[0]}.`);
    });
    add('queue', 'Muestra las siguientes canciones', '>queue [página]', { ...musicOptions, aliases: ['q'], params:[numParam('pagina','Página de la cola',1,17,false)] }, async (ctx,args=[]) => {
        const s = music.sessions.get(ctx.guild.id);
        const queue = s?.queue || [], pages = Math.max(1, Math.ceil(queue.length / 15));
        const page = integer(args[0] ?? '1', 1, pages), start = (page - 1) * 15;
        const title = t => escapeMarkdown(String(t.title || 'Pista').replace(/[\r\n<>]/g,' ')).slice(0,200);
        const upcoming = queue.slice(start,start+15).map((t,i) => (start+i+1) + '. ' + title(t)).join('\n');
        const current = s?.current?.track ? title(s.current.track) : 'Ninguna';
        const held = s?.remoteQueueHeld ? '**Cola remota retenida.** Usa `>resume` cuando termine la restricción.\n' : '';
        const e = embed('Cola musical', '**Actual:** ' + current + '\n' + held + (upcoming || 'Cola vacía.'));
        if (pages > 1) e.setFooter({text:'Página ' + page + ' de ' + pages + ' · ' + queue.length + ' pendientes' + (page < pages ? ' · >queue ' + (page + 1) : '')});
        await ctx.reply({embeds:[e],allowedMentions:{parse:[]}});
    });
    add('nowplaying', 'Muestra la pista actual', '>nowplaying', { ...musicOptions, aliases: ['np'] }, async ctx => {
        const s = music.sessions.get(ctx.guild.id);
        if (!s?.current) throw new UserError('No hay música activa.');
        await ctx.reply({ embeds: [embed('Ahora', `${s.current.track.title}\nEstado: ${s.player.state.status}\nVolumen: ${Math.round(s.volume * 100)}%`)] });
    });
    add('audiotest', 'Prueba la voz con un tono suave', '>audiotest [lavalink]', { ...musicOptions, adminOnly: true, params:[textParam('motor','audius o lavalink',false)] }, async (ctx,args) => {
        await music.test(ctx,args[0]); await ctx.reply('Prueba enviada. Si no la oyes, revisa >musicdiag.');
    });
    add('musicdiag', 'Diagnóstico de audio, catálogo y conexión privada Lavalink', '>musicdiag [título o enlace Spotify]', { ...musicOptions, adminOnly: true, private: true, aliases: ['lavalinkdiag'], params:[textParam('cancion','Título y artista o enlace Spotify para probar el catálogo',false)] }, async (ctx,args=[]) => {
        const info = await lavalinkInfo();
        const embeds=[embed('Diagnóstico de audio', music.diagnostic(ctx.guild)), embed('Diagnóstico Lavalink', formatLavalinkInfo(info))];
        if(args.length)embeds.push(embed('Prueba de catálogo (sin audio)',await music.catalogProbe(args.join(' ').slice(0,300))));
        return privateReply(ctx, { embeds });
    });

    const serverSubcommands=new Set(['official','staffconfig','stealemoji','stealsticker','serverpro','reactionrole','evento']);
    const musicSubcommands={play:'play',join:'join',stop:'stop',skip:'skip',pause:'pause',resume:'resume',shuffle:'shuffle',volume:'volume',bass:'bass',slowed:'slowed',loop:'loop',queue:'queue',nowplaying:'nowplaying',dj:'djrole'};
    const musicGrouped=new Set(Object.values(musicSubcommands));
    const tsbMenu=createTsbMenu({store,competitive,makeContext});
    const tournamentSubcommands=[
        {type:1,name:'ver',description:'Consultar o actualizar el tablero'},
        {type:1,name:'unir',description:'Inscribirte con tu perfil TSB verificado'},
        {type:1,name:'salir',description:'Retirar tu inscripción'},
        {type:1,name:'crear',description:'Crear un torneo (equipo autorizado)',options:[{...textParam('nombre','Nombre del torneo'),max_length:80},numParam('jugadores','Cantidad de jugadores',2,15),{...textParam('premio','Premio anunciado',false),max_length:160}]},
        {type:1,name:'iniciar',description:'Iniciar un torneo lleno (equipo autorizado)'},
        {type:1,name:'resultado',description:'Registrar resultado A-B por número de partida',options:[numParam('partida','Número de partida',1,8),{...textParam('resultado','Marcador en orden A-B'),max_length:5}]},
        {type:1,name:'match',description:'Registrar ganador de un cruce',options:[userParam('jugador_a'),userParam('jugador_b'),userParam('ganador'),{...textParam('resultado','Puntos ganador-perdedor',false),max_length:5}]},
        {type:1,name:'quitar',description:'Retirar un inscrito antes de iniciar',options:[userParam('jugador')]},
        {type:1,name:'cancelar',description:'Cancelar el torneo activo',options:[{...textParam('confirmacion','Confirmar cancelación'),choices:[{name:'CONFIRMAR',value:'CONFIRMAR'}]}]}
    ].map(s=>({...s,options:s.options||[]}));
    function slashDefinitions() {
        const list=definitions.filter(d=>d.name!=='audiotest'&&!serverSubcommands.has(d.name)&&!musicGrouped.has(d.name)).map(d => ({ name: d.name, description: d.description.slice(0, 100),
            default_member_permissions: d.adminOnly ? P.Administrator.toString() : d.permission && !['snipe','editsnipe'].includes(d.name) ? d.permission.toString() : null,
            contexts: [InteractionContextType.Guild, ...(!d.guild && d.botDm ? [InteractionContextType.BotDM] : []),
                ...(d.privateChats ? [InteractionContextType.PrivateChannel] : [])],
            integration_types: d.privateChats ? [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall] : [ApplicationIntegrationType.GuildInstall], options: d.params }));
        // Keep the existing prefix diagnostic; free one slash slot for the competitive command.
        list.push({name:'tsb',description:'Centro competitivo: torneos y marcadores 1v1',contexts:[0],integration_types:[0],default_member_permissions:null,options:tsbSlashOptions});
        list.push({name:'musica',description:'Reproducción, cola y controles de música',contexts:[0],integration_types:[0],default_member_permissions:null,options:Object.entries(musicSubcommands).map(([name,key])=>{const d=commands.get(key);return {type:1,name,description:d.description.slice(0,100),options:d.params};})});
        list.push({name:'server',description:'Administración avanzada, seguridad y expresiones',contexts:[0],integration_types:[0],default_member_permissions:P.Administrator.toString(),options:definitions.filter(d=>serverSubcommands.has(d.name)).map(d=>({type:1,name:d.name,description:d.description.slice(0,100),options:d.params}))});
        return list;
    }
    async function makeContext(source, isSlash = false) {
        const guild = source.guild;
        const user = isSlash ? source.user : source.author;
        const member = guild ? await guild.members.fetch(user.id) : null;
        let replied = false;
        return { guild, member, user, channel: source.channel, source, isSlash,
            async reply(payload) {
                const data = typeof payload === 'string' ? { content: payload } : payload;
                if (isSlash) {
                    if (!replied) { replied = true; return source.editReply(data); }
                    return source.followUp({ ...data, ...(source.ephemeral ? { flags: MessageFlags.Ephemeral } : {}) });
                }
                return source.channel.send({ ...data, allowedMentions: data.allowedMentions || { parse: [], repliedUser: false } });
            }
        };
    }
    async function execute(ctx, name, args, {fromAsk=false,strictRoleAssignment=false}={}) {
        if (stopping) return;
        const actual = aliases.get(name) || name;
        const d = commands.get(actual);
        if (!d) {
            const cfg=ctx.guild && store.guild(ctx.guild.id);
            const action=cfg && Object.hasOwn(cfg.customActions||{},name) && cfg.customActions[name];
            if(action?.type==='timeout') {
                if(!args[0] || !args.slice(1).join(' ').trim()) throw new UserError('Usa el comando con @usuario y motivo.');
                return execute(ctx,'timeout',[args[0],String(action.minutes)+'m',...args.slice(1)]);
            }
            if (ctx.guild && Object.hasOwn(store.guild(ctx.guild.id).custom, name)) {
                return ctx.reply(render(store.guild(ctx.guild.id).custom[name], ctx.member));
            }
            if(name==='design'&&args.length===1&&['competitive','community','support'].includes(args[0].toLowerCase()))return execute(ctx,'serverpro',['design',args[0].toLowerCase()]);
            throw new UserError('No reconozco ese comando. Usa >help para consultar los comandos disponibles.');
        }
        if (d.guild && !ctx.guild) throw new UserError('Este comando solo funciona dentro de un servidor.');
        if (!ctx.guild && !ctx.source?.guildId && !d.botDm && ctx.source?.context !== InteractionContextType.PrivateChannel) {
            throw new UserError('Usa este comando en un servidor o en el chat directo con la persona que quieres invitar.');
        }
        if (ctx.guild && ctx.channel.isThread?.() && !['help', 'ping', 'ask', 'forget', 'privacy', 'sorteos'].includes(actual)) throw new UserError('Usa este comando en un canal de texto normal.');
        if (ctx.guild) {
            if (ctx.source && (d.adminOnly || d.permission)) ctx.member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
            ctx.snipeRole = store.guild(ctx.guild.id).snipeRole;
            ctx.delegatedRoles = store.guild(ctx.guild.id).delegatedRoles;
            ctx.staffPolicy = policyOf(store.guild(ctx.guild.id));
        }
        if (!canUse(d, ctx)) {
            if (d.name === 'staffconfig') throw new UserError('Solo el dueño o el Admin designado en Timmy con Administrador de Discord puede configurar la jerarquía.');
            throw new UserError(d.adminOnly ? 'Solo el dueño del servidor o alguien con Administrador puede usar este comando.' : 'No tienes el permiso necesario para esta acción.');
        }
        const key = `${ctx.guild?.id || 'dm'}:${ctx.user.id}`;
        if (!fromAsk) {
            if (cooldown.get(key)) throw new UserError('Espera un momento antes del siguiente comando.');
            cooldown.set(key, true);
        }
        if (strictRoleAssignment) {
            if (actual !== 'role' || !['add','remove'].includes(args[2])) throw new UserError('Acción de rol inválida.');
            ctx.member = await requireConfiguredAdmin(ctx, store.guild(ctx.guild.id));
            ctx.strictRoleAssignment = true;
        }
        return d.handler(ctx, args);
    }
    async function reportError(source, error, isInteraction = false) {
        const safe = error instanceof UserError ? error.message : 'La operación falló. Revisa los permisos del bot y los logs.';
        if (!(error instanceof UserError)) console.error('[ERROR]', error.code || '', error.message?.replace(/https?:\/\/\S+/g, '[URL]').slice(0, 1000));
        const data = { content: `❌ ${safe}`, allowedMentions: { parse: [], repliedUser: false } };
        try {
            if (isInteraction) {
                if (source.deferred || source.replied) await source.editReply(data);
                else await source.reply({ ...data, flags: MessageFlags.Ephemeral });
            } else await source.channel.send(data);
        } catch { /* Puede haberse eliminado el canal o cerrado el DM. */ }
    }
    async function autoModerate(message) {
        const cfg = store.guild(message.guild.id);
        if (!cfg.automod || !message.member || checkStaff(message.member) || message.author.bot) return false;
        const key = `${message.guild.id}:${message.channel.id}:${message.author.id}`;
        const times = (spam.get(key) || []).filter(t => Date.now() - t < 5000);
        times.push(Date.now()); spam.set(key, times);
        if (times.length < 6) return false;
        await message.delete().catch(() => {});
        const sanctionKey = `${message.guild.id}:${message.author.id}`;
        if (autoSanctions.get(sanctionKey)) return true;
        autoSanctions.set(sanctionKey, true);
        let result = 'Se detectó spam; no fue posible aplicar timeout.';
        if (message.member.moderatable && message.guild.members.me?.permissions.has(P.ModerateMembers)) {
            try { await message.member.timeout(60000, 'Antispam: 6 mensajes en 5 segundos'); result = 'Timeout de 1 minuto aplicado.'; } catch {}
        }
        await log(message.guild, 'Antispam', {target:message.author,channel:message.channel,detail:result});
        return true;
    }
    async function handleBanRequest(message) {
        if (!message.guild) return false;
        const key = [message.guild.id, message.channel.id, message.author.id].join(':');
        const pending = banPrompts.get(key);
        const answering = pending && message.reference?.messageId === pending.promptId;
        const request = /^<@!?(\d+)>[,\s]+(?:ban[eé]ame|banea)(?:\s+a)?\s+<@!?(\d{17,20})>(?:[.!]?|\s+motivo\b\s*:?\s*([\s\S]*))$/iu.exec(message.content.trim());
        if (!answering && (!request || request[1] !== client.user.id)) return false;
        const ctx = await makeContext(message);
        ctx.member = await ctx.guild.members.fetch({ user: ctx.user.id, force: true });
        if (!isAdmin(ctx.member, ctx.guild) || ['staff','mod'].includes(rank(ctx.member,ctx.guild,policyOf(store.guild(ctx.guild.id))))) {
            banPrompts.delete(key);
            throw new UserError('Solo el dueño o un miembro con Administrador puede solicitar un baneo por mención.');
        }
        if (answering) {
            if (banPrompts.get(key) !== pending) return true;
            const reason = message.content.trim();
            if (!reason || reason.length > 450) throw new UserError('Responde al mensaje original con un motivo de 1 a 450 caracteres.');
            banPrompts.delete(key);
            if (/^cancelar$/i.test(reason)) await ctx.reply('Solicitud cancelada.');
            else await commands.get('ban').handler(ctx, [pending.targetId, reason]);
            return true;
        }
        const inlineReason = request[3]?.trim();
        if (inlineReason) {
            if (inlineReason.length > 450) throw new UserError('El motivo puede tener hasta 450 caracteres.');
            banPrompts.delete(key);
            await commands.get('ban').handler(ctx, [request[2], inlineReason]);
            return true;
        }
        const target = await modTarget(ctx, request[2], P.BanMembers);
        if (!target.bannable) throw new UserError('Discord no permite que Timmy banee a este miembro.');
        const prompt = await ctx.reply('¿Cuál es el motivo para banear a <@' + target.id + '>? Usa **Responder** en este mensaje y escribe el motivo para ejecutar el baneo, o escribe **cancelar** como respuesta. Tienes 2 minutos.');
        banPrompts.set(key, { promptId: prompt.id, targetId: target.id });
        return true;
    }
    function messageFiles(message) {
        return Array.from(message?.attachments?.values() ?? []);
    }
    async function localReference(message) {
        if (!message?.reference?.messageId || message.reference.type === 1 ||
            (message.reference.channelId && message.reference.channelId !== message.channel.id)) return null;
        const reference = await message.fetchReference?.().catch(() => null);
        return reference?.channelId === message.channel.id ? reference : null;
    }
    async function botReplyReference(message) {
        const reference = await localReference(message);
        return reference?.author?.id === client.user?.id ? reference : null;
    }
    client.on('messageCreate', async message => {
        if (message.author.bot || message.webhookId || stopping || (message.guild && ownerControl.blocked(message.guild.id))) return;
        const reading = message.guild && reader.reserve(message);
        try {
            if (message.guild && boostTypes.has(message.type)) {
                if (store.guild(message.guild.id).boosts.enabled) {
                    const member = await message.guild.members.fetch({ user: message.author.id, force: true });
                    await rewards.syncBoost(member, { systemId: message.id, systemTime: message.createdTimestamp });
                }
                return;
            }
            if (message.guild && await autoModerate(message)) return;
            if (await handleBanRequest(message)) return;
            const cfg = message.guild ? store.guild(message.guild.id) : null;
            if(cfg?.analytics?.enabled&&!tickets.get(message.channel.id)&&!cfg.verificationTickets[message.channel.id]){try{analytics.record(message);}catch(e){console.warn('[ANALYTICS]',e.code||e.name);}}
            const prefixes = [...new Set([cfg?.prefix, process.env.PREFIX, '>', ','].filter(Boolean))].sort((a, b) => b.length - a.length);
            const prefix = prefixes.find(p => message.content.startsWith(p));
            if (prefix) {
                reading?.discardPending();
                const args = tokenize(message.content.slice(prefix.length).trim());
                const name = args.shift()?.toLowerCase(); if (!name) return;
                const ctx = await makeContext(message);
                ctx.rawArgs = message.content.slice(prefix.length).trim().replace(/^\S+\s*/, '');
                if (name === 'setup' && args[0]?.toLowerCase() === 'creador') {
                    if (!ctx.guild && (message.guildId || ctx.channel.type !== ChannelType.DM)) throw new UserError('Usa el chat privado con Timmy.');
                    return await privateReply(ctx, creatorSetup.panel(ctx.user.id));
                }
                if (name === 'ticketextra') return args[0]==='actualizar'?await extraTickets.refresh(ctx):await extraTickets.start(ctx);
                if (name === 'bri') {
                    if(args.length>2)throw new UserError('Usa >bri on|off|status [@usuario], o responde a un mensaje.');
                    if(ctx.guild&&(tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]))throw new UserError('Bri solo funciona en canales normales, fuera de tickets y verificación.');
                    return await ctx.reply(await bri.preference(ctx,(args[0]||'status').toLowerCase(),args[1]));
                }
                if (name === 'kill') {
                    if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa este comando en un canal normal del servidor.');
                    const target=await getMember(ctx,args[0],true);
                    if(target.user.bot||!ctx.channel.permissionsFor?.(target)?.has(P.ViewChannel))throw new UserError('Elige un miembro humano con acceso a este canal.');
                    return ctx.reply(socialCenter.instant(ctx.guild.id,ctx.user.id,target.id,'kill'));
                }
                if (name === 'filtros') {
                    if (args.length !== 1 || !['on','off'].includes(args[0].toLowerCase())) throw new UserError('Usa >filtros on u off.');
                    return await ctx.reply(ai.setCreatorCasual(ctx.user.id,args[0].toLowerCase()==='off'));
                }
                if(name==='tsb'&&args[0]?.toLowerCase()==='swap'){
                    if(!ctx.guild||args.length>2)throw new UserError('Usa >tsb swap [marcador solicitante-rival] en el ticket.');
                    return await competitiveTickets.reviewTop(ctx,args[1]);
                }
                if(name==='tsb'&&args[0]?.toLowerCase()==='invite')return await competitiveTickets.invite(ctx,args.slice(1).join(' ')||null);
                if(['tsb','profile','phase'].includes(name)){
                    if(!ctx.guild||ctx.channel.isThread?.())throw new UserError('Usa estos comandos en un canal normal del servidor.');
                    if(name==='profile')return await profileSetup.open(ctx,args);
                    return await competitive.run(ctx,name==='phase'?['phase',...args]:args);
                }
                await execute(ctx, name, args); return;
            }
            if(message.guild&&!message.attachments?.size){
                const options={botId:client.user?.id,requireAddress:true};
                let selected=selectedPrivacy.request(message.content,options);
                if(!selected&&message.reference?.messageId&&message.reference.type!==1){
                    const possible=selectedPrivacy.request(message.content,{botId:client.user?.id});
                    if(possible&&await botReplyReference(message))selected=possible;
                }
                if(selected)return await handleSelectedPrivacy(await makeContext(message),selected);
                if(message.reference?.messageId&&await tryAdminReply(message,cfg))return;
            }
            const ticket = message.guild && tickets.get(message.channel.id);
            const verificationTicket = cfg?.verificationTickets[message.channel.id];
            if (reading && !ticket && !verificationTicket) reading.approve();
            const mention = new RegExp(`<@!?${client.user?.id}>`, 'g');
            const directlyMentioned = message.content.match(mention)||/^(?:(?:oye|hey|hola)\s+)?timmy(?:\s+max)?(?:\s|[,:!?¿¡]|$)/iu.test(message.content.trim());
            const enabled = cfg ? cfg.ai : process.env.AI_DM_ENABLED !== 'false';
            const quoted = enabled && !verificationTicket ? await localReference(message) : null;
            const reference = quoted?.author?.id === client.user?.id ? quoted : null;
            const replyToTimmy = Boolean(reference);
            const chatText = message.content.replace(/^<@!?(\d+)>[,:]\s*/u, (address, id) => id === client.user?.id ? '' : address)
                .replace(mention, '').trim()
                .replace(/^(?:(?:oye|hey|hola)\s+)?timmy(?:\s+max)?\b[\s,:!¡?-]*/iu,'').trim();
            // Also recognize a literal @timmy for MSE and clips.
            const typed = /^@timmy(?:\s+max)?[\s,:]+(.+)$/iu.exec(chatText)?.[1];
            const typedRequest = typed && ((!message.attachments?.size && searchIntent(typed)?.kind === 'mse') || clipIntent(typed) || clips.isAnswer(message, typed));
            const mediaRequest=mediaTools.request(message.content,client.user?.id,{addressRequired:Boolean(message.guild)});
            let chatCtx;
            if (!ticket && !verificationTicket && (!message.guild || directlyMentioned || replyToTimmy || typedRequest || clips.isAnswer(message, chatText))) {
                chatCtx = await makeContext(message);
                const input = { text: typedRequest ? typed : chatText, attachments: messageFiles(message), reference: quoted, enabled, localBackground: Boolean(mediaRequest) };
                if (await clips.route(chatCtx, input)) return;
                if (await visuals.route(chatCtx, aiKey(chatCtx), input)) return;
                if ((!mediaRequest || mediaRequest.action === 'background') && await images.route(chatCtx, aiKey(chatCtx), input)) return;
            }
            if(message.guild&&!tickets.get(message.channel.id)&&!cfg.verificationTickets[message.channel.id]&&!message.channel.isThread?.()&&!message.attachments?.size&&await loveVideo(message))return;
            if(message.guild&&!tickets.get(message.channel.id)&&!cfg.verificationTickets[message.channel.id]&&adminConversation.clean(message.content,client.user?.id,true)===null&&await bri.handle(message))return;
            if(mediaRequest){
                if(cfg&&!cfg.ai)throw new UserError('La IA está desactivada. Usa /gif o /media directamente.');
                if(!cfg&&process.env.AI_DM_ENABLED==='false')throw new UserError('La IA por DM está desactivada. Usa /gif o /media directamente.');
                if(message.guild&&(tickets.get(message.channel.id)||cfg.verificationTickets[message.channel.id]||message.channel.isThread?.()))throw new UserError('Usa las herramientas multimedia en un canal normal.');
                await mediaCenter.run(chatCtx || await makeContext(message),mediaRequest);return;
            }
            if (!message.attachments?.size) {
                const addressed = message.guild ? adminConversation.clean(message.content,client.user?.id,true) : message.content;
                if (addressed && commandHelp.question(addressed) && await tryCommandHelp(await makeContext(message),addressed)) return;
            }
            if(message.guild&&!message.attachments?.size&&tickets.get(message.channel.id)?.competitive){
                const request=inviteRequest(message.content,client.user?.id);
                if(request){await competitiveTickets.invite(await makeContext(message),request.target);return;}
            }
            if (!message.attachments?.size) {
                const options={botId:client.user?.id,requireAddress:true};
                if(message.guild&&!tickets.get(message.channel.id)&&!cfg.verificationTickets[message.channel.id]&&require('./src/extra-tickets').request(message.content,client.user?.id)&&await extraTickets.route(await makeContext(message),message.content,client.user?.id))return;
                if(message.guild&&channelPrivacy.request(message.content,options)&&await tryBulkPrivacy(await makeContext(message),message.content,options))return;
                if(message.guild&&emojiFinderModule.request(message.content,options)&&await tryEmojiFinder(await makeContext(message),message.content,options))return;
                if(message.guild&&xpDesigner.request(message.content,options)&&await tryXpDesign(await makeContext(message),message.content,options))return;
                if(message.guild&&embedRequest(message.content,options)&&!tickets.get(message.channel.id)&&!cfg.verificationTickets[message.channel.id]&&!message.channel.isThread?.()){await draftAI(await makeContext(message),embedRequest(message.content,options),{natural:true});return;}
                if(message.guild&&(serverBuilder.request(message.content,options)||supportPlan.request(message.content,options))&&await tryServerBuilder(await makeContext(message),message.content,options))return;
                if(message.guild&&channelDialogue.parse(message.content,options)&&await tryChannelDialogue(await makeContext(message),message.content,options))return;
                if(message.guild&&adminConversation.clean(message.content,client.user?.id,true)!==null&&await guided.route(await makeContext(message),message.content))return;
                if(message.guild&&adminConversation.clean(message.content,client.user?.id,true)!==null&&await tryAdminConversation(await makeContext(message),message.content,options))return;
                if(message.guild&&(adminIntent.parseDelete(message.content,options)||adminIntent.parsePreset(message.content,options))&&await tryAdminIntent(await makeContext(message),message.content,options))return;
                if(message.guild&&adminActions.request(message.content,client.user?.id,true)&&await tryAdminAction(await makeContext(message),message.content,options))return;
                const build = parseStaffBundle(message.content,options)||parseStaffPreset(message.content,options)||parseAdminBuild(message.content,options);
                if(build&&!build.problem){await handleAdminBuild(await makeContext(message),build);return;}
                const assignment=parseRoleAssignment(message.content,options);
                if(assignment&&!assignment.problem){await handleRoleAssignment(await makeContext(message),assignment);return;}
                const rolePlan=parseRoleCreation(message.content,options);
                if(rolePlan&&!rolePlan.problem){await handleRoleCreation(await makeContext(message),rolePlan);return;}
                const plan=parsePrivateChannel(message.content,options);
                if(plan&&!plan.problem&&!/\by\s+(?:crea\w*|haz\w*|mueve\w*)\b/iu.test(message.content)){await handlePrivateChannel(await makeContext(message),plan);return;}
                if(message.guild&&adminActions.candidate(message.content,client.user?.id,true)&&await tryAdminAction(await makeContext(message),message.content,{...options,semantic:true}))return;
                if(message.guild&&adminIntent.candidate(message.content,options)&&await tryAdminIntent(await makeContext(message),message.content,options))return;
                if(build){await handleAdminBuild(await makeContext(message),build);return;}
                if(assignment){await handleRoleAssignment(await makeContext(message),assignment);return;}
                if(rolePlan){await handleRoleCreation(await makeContext(message),rolePlan);return;}
                if(plan){await handlePrivateChannel(await makeContext(message),plan);return;}
            }
            if (!message.guild) {
                const attachments = messageFiles(message);
                if (!message.content.trim() && !attachments.length) return message.channel.send('Escribe tu consulta o adjunta una foto JPG, PNG o WebP.');
                await message.channel.sendTyping().catch(() => {});
                await respondAI(chatCtx, message.content, { attachments, quotedReply: reference?.content }); return;
            }
            if(ticket?.competitive&&await competitiveTickets.evidence(message))return;
            if (!ticket && !verificationTicket && !message.attachments?.size && musicLinkInChannel(message, music.sessions.get(message.guild.id))) {
                await execute(await makeContext(message), 'play', [message.content.trim()]);
                return;
            }
            if (!ticket && !verificationTicket && !directlyMentioned && cfg.levels.enabled) {
                await rewards.award(message).catch(error => console.warn('[NIVELES]', error.code || error.message));
            }
            if (verificationTicket && !directlyMentioned) return;
            // An exact reply to Timmy or a request to edit a rule is handled once by respondAI.
            const explicitRule = !ticket && !verificationTicket && !message.attachments?.size &&
                (directlyMentioned || replyToTimmy) && (matchingRule(cfg, chatText, true) || parseRequest(chatText));
            let savedReaction = explicitRule?.reaction, matchedChatRule=false;
            if (!ticket && !directlyMentioned && !explicitRule) {
                const rule = matchingRule(cfg, message.content);
                if (rule) {
                    savedReaction = rule.reaction;
                    matchedChatRule=true;
                    const key = `${message.guild.id}:${message.channel.id}:${message.author.id}:${rule.trigger}`;
                    if (!replyCooldown.get(key)) {
                        replyCooldown.set(key, true);
                        await applyRule(rule, await makeContext(message));
                    }
                }
            }
            if (cfg.reactions.length && !reactionCooldown.get(`${message.guild.id}:${message.author.id}`)) {
                const matches = cfg.reactions.filter(r => r.emoji !== savedReaction && message.content.toLocaleLowerCase('es').includes(r.trigger)).slice(0, 3);
                if (matches.length) reactionCooldown.set(`${message.guild.id}:${message.author.id}`, true);
                for (const rule of matches) await message.react(emojis.resolve(rule.emoji, true)).catch(() => {});
            }
            if(cfg.ai&&!ticket&&!verificationTicket&&!message.channel.isThread?.()&&!message.attachments?.size&&!matchedChatRule){
                if(!explicitRule&&await sensei.respond(message,emojis,{replyToTimmy,addressedToTimmy:Boolean(directlyMentioned)}))return;
            }
            if (directlyMentioned || replyToTimmy || cfg.ai && ticket?.guildId === message.guild.id && ticket.aiActive && (ticket.ownerId === message.author.id || ticket.category==='tsb-challenge'&&ticket.invitedAt&&ticket.targetId===message.author.id)) {
                const text = chatText;
                // Ticket evidence is for staff unless the sender addresses Timmy.
                const attachments = directlyMentioned||replyToTimmy ? messageFiles(message) : [];
                if (!text && !attachments.length) {
                    if (!directlyMentioned && message.attachments?.size) {
                        if (ticket?.aiActive) await respondAI(await makeContext(message), '', { attachments: [] });
                        return;
                    }
                    return message.channel.send('Escribe tu pregunta o adjunta una foto al mencionarme.');
                }
                await message.channel.sendTyping().catch(() => {});
                const ctx = chatCtx || await makeContext(message);
                if (!attachments.length && replyToTimmy && !directlyMentioned && await tryCommandHelp(ctx,text)) return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await tryBulkPrivacy(ctx,text,{botId:client.user?.id}))return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await tryEmojiFinder(ctx,text,{botId:client.user?.id}))return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await tryXpDesign(ctx,text,{botId:client.user?.id}))return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&ctx.guild&&embedRequest(text)&&!tickets.get(ctx.channel.id)&&!cfg.verificationTickets[ctx.channel.id]&&!ctx.channel.isThread?.())return draftAI(ctx,embedRequest(text),{natural:true});
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await tryServerBuilder(ctx,text,{botId:client.user?.id}))return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await tryChannelDialogue(ctx,text,{botId:client.user?.id}))return;
                if(!attachments.length&&(directlyMentioned||replyToTimmy)&&await guided.route(ctx,text))return;
                if(!attachments.length&&replyToTimmy&&!directlyMentioned&&await tryAdminConversation(ctx,text))return;
                if(!attachments.length&&replyToTimmy&&!directlyMentioned&&adminIntent.parsePreset(text)&&await tryAdminIntent(ctx,text))return;
                if(!attachments.length&&replyToTimmy&&!directlyMentioned&&await tryAdminAction(ctx,text,{semantic:true}))return;
                if(!attachments.length&&replyToTimmy&&!directlyMentioned&&await tryAdminIntent(ctx,text))return;
                if(!attachments.length && (directlyMentioned||replyToTimmy) && await tryMusicRequest(ctx,text))return;
                await respondAI(ctx, text, { allowMemory: Boolean((directlyMentioned||replyToTimmy) && !ticket), attachments,
                    quotedReply: ticket ? undefined : reference?.content });
            }
        } catch (error) { await reportError(message, error); }
        finally { reading?.discardPending(); }
    });
    client.on('interactionCreate', async interaction => {
        if(stopping||(interaction.guildId&&ownerControl.blocked(interaction.guildId)))return;
        try {
            if (await creatorSetup.handle(interaction)) return;
            if (interaction.commandName === 'voice' && interaction.isChatInputCommand()) return await voiceAi.handle(interaction);
            if(await tsbMenu.handle(interaction))return;
            if(await profileSetup.handle(interaction))return;
            if (interaction.isButton() && interaction.customId === clipZeroId) {
                if (!clips.canStart(interaction)) return await interaction.reply({ content: clipExpired, flags: MessageFlags.Ephemeral });
                await interaction.deferReply();
                const ctx = await makeContext(interaction, true);
                const cfg = store.guild(ctx.guild.id);
                const enabled = cfg.ai && !tickets.get(ctx.channel.id) && !cfg.verificationTickets[ctx.channel.id];
                return await clips.startFromButton(ctx, enabled);
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:ref:')) {
                const cfg = interaction.guild && store.guild(interaction.guild.id);
                const enabled = cfg ? cfg.ai && !tickets.get(interaction.channelId) && !cfg.verificationTickets[interaction.channelId] :
                    process.env.AI_DM_ENABLED !== 'false';
                return await visuals.search.navigate(interaction, enabled);
            }
            if(interaction.isButton()&&interaction.customId.startsWith('tm:privacybulk:')){
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                const m=/^tm:privacybulk:([a-f0-9-]{36}):(confirm|cancel)$/u.exec(interaction.customId);
                if(!m||!interaction.guild)throw new UserError('Solicitud inválida.');
                await finishPrivacy(await makeContext(interaction,true),m[1],m[2]==='cancel');
                await interaction.message.edit({components:[]}).catch(()=>{});return;
            }
            if(interaction.isButton()&&interaction.customId.startsWith('tm:adminmod:')){
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                const m=/^tm:adminmod:([a-f0-9-]{36}):(confirm|cancel)$/u.exec(interaction.customId),job=m&&adminModerationPlans.get(m[1]);
                if(!job||job.guildId!==interaction.guildId||job.userId!==interaction.user.id||job.channelId!==interaction.channelId)throw new UserError('Esta solicitud caducó o pertenece a otra persona.');
                adminModerationPlans.delete(m[1]);
                await interaction.message.edit({components:[]}).catch(()=>{});
                if(m[2]==='cancel')return interaction.editReply({content:'Cancelado. No se realizó ninguna sanción.'});
                const ctx=await makeContext(interaction,true),cfg=store.guild(ctx.guild.id);
                if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('No puedo ejecutar la acción en este canal.');
                ctx.member=await requireConfiguredAdmin(ctx,cfg);
                return await execute(ctx,job.action.command,job.action.args,{fromAsk:true,strictRoleAssignment:Boolean(job.action.strict)});
            }
            if(interaction.isButton()&&interaction.customId.startsWith('tm:adminplan:')){
                const m=/^tm:adminplan:([a-f0-9-]{36}):(confirm|cancel)$/u.exec(interaction.customId);
                const job=m&&adminPlans.get(m[1]);
                if(!job||job.guildId!==interaction.guildId||job.userId!==interaction.user.id||job.channelId!==interaction.channelId)throw new UserError('Este plan caducó o pertenece a otra persona.');
                adminPlans.delete(m[1]);
                await interaction.deferUpdate();
                const update=payload=>interaction.editReply({content:null,embeds:[],components:[],allowedMentions:{parse:[]},...(typeof payload==='string'?{content:payload}:payload)});
                if(m[2]==='cancel')return update(card(interaction.guild,'Administración','Plan cancelado','Puedes preparar otro borrador cuando quieras.'));
                const ctx={...await makeContext(interaction,true),reply:update};
                return await channelCreations.run(ctx.guild.id,async()=>{
                    const cfg=store.guild(ctx.guild.id);
                    if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('Usa un canal normal con IA habilitada.');
                    if(job.xp){const result=await xpDesigner.apply(ctx,store,job.xp);await log(ctx.guild,'Recompensas XP configuradas por IA',{actor:ctx.user,channel:ctx.channel,detail:result}).catch(()=>{});return ctx.reply(card(ctx.guild,'Level Designer','Recompensas activadas',result+'\n\nSe aplicarán automáticamente; las recompensas anteriores permanecen intactas.'));}
                    if(job.support){const member=await requireConfiguredAdmin(ctx,cfg);const result=await supportPlan.apply({guild:ctx.guild,member,store,tickets,plan:job.support});await log(ctx.guild,'Panel de soporte configurado por IA',{actor:ctx.user,channel:ctx.channel}).catch(()=>{});return ctx.reply(result);}
                    return applyAdminPlan(ctx,job.plan,cfg);
                });
            }
            if(interaction.isButton()&&interaction.customId.startsWith('tm:staffbuild:')){
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                const m=/^tm:staffbuild:([a-f0-9-]{36}):(confirm|cancel)$/u.exec(interaction.customId);
                const job=m&&staffBuilds.get(m[1]);
                if(!job||job.guildId!==interaction.guildId||job.userId!==interaction.user.id||job.channelId!==interaction.channelId)throw new UserError('Esta solicitud caducó o pertenece a otra persona.');
                staffBuilds.delete(m[1]);
                await interaction.message.edit({components:[]}).catch(()=>{});
                if(m[2]==='cancel')return interaction.editReply({content:'Operación cancelada. No creé nada.'});
                const ctx=await makeContext(interaction,true);
                return await channelCreations.run(ctx.guild.id,async()=>{
                    const cfg=store.guild(ctx.guild.id);
                    if(!cfg.ai||tickets.get(ctx.channel.id)||cfg.verificationTickets[ctx.channel.id]||ctx.channel.isThread?.())throw new UserError('Usa un canal normal con la IA habilitada.');
                    return executeStaffBundle(ctx,job.plan,cfg);
                });
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:bulkrole:')) {
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                const match = /^tm:bulkrole:([a-f0-9-]{36}):(confirm|cancel)$/u.exec(interaction.customId);
                if (!match || !interaction.guild) throw new UserError('Solicitud inválida.');
                const ctx = await makeContext(interaction,true);
                const result = await bulkRoles.finish(ctx,match[1],match[2]==='cancel',async()=>{
                    await interaction.message.edit({content:'Cambio masivo en curso. Timmy está comprobando los roles.',components:[]});
                    await interaction.editReply({content:'Confirmado. El resultado aparecerá en el mensaje original.',allowedMentions:{parse:[]}});
                });
                if (!result) {
                    await interaction.message.edit({content:'Asignación masiva cancelada.',components:[]}).catch(()=>{});
                    return interaction.editReply({content:'Cancelada.'});
                }
                const summary = (result.stopped?'**Cambio masivo interrumpido**':'**Cambio masivo terminado**')+
                    '\nRol: <@&'+result.roleId+'>\nAsignados: '+result.added+'\nRetirados: '+result.removed+'\nOmitidos: '+result.skipped+
                    '\nFallidos: '+result.failed+'\nPendientes sin intentar: '+result.remaining;
                const payload={content:summary,components:[],allowedMentions:{parse:[]}};
                await interaction.message.edit(payload).catch(()=>ctx.channel.send(payload).catch(()=>{}));
                await log(ctx.guild,'Asignación masiva de roles',{actor:ctx.user,role:result.roleId,detail:'Asignados: '+result.added+' · Retirados: '+result.removed+' · Omitidos: '+result.skipped+' · Fallidos: '+result.failed+' · Pendientes: '+result.remaining});
                return;
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:splists:')) {
                const page = /^tm:splists:(\d{17,20}):(\d{1,6})$/.exec(interaction.customId);
                const privateMessage = interaction.message?.flags?.has(MessageFlags.Ephemeral) || interaction.channel?.type === ChannelType.DM;
                if (!page || page[1] !== interaction.user.id || !privateMessage) throw new UserError('Abre tus listas en privado con /spotify.');
                await interaction.deferUpdate();
                return await interaction.editReply(await spotifyLibrary(music.catalog,interaction.user.id,spotifyOrigin(),Number(page[2])));
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:spotify:')) {
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                await music.catalog.playOnDevice(interaction.user.id, interaction.customId.slice(3));
                return interaction.editReply({content:'Spotify inició la reproducción en tu dispositivo activo.', allowedMentions:{parse:[]}});
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:aimusic:')) {
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                const match=/^tm:aimusic:([a-f0-9-]{36}):(confirm|cancel)$/.exec(interaction.customId);
                if(!match || !interaction.guild) throw new UserError('Solicitud inválida.');
                const ctx=await makeContext(interaction,true);
                const cfg=store.guild(ctx.guild.id);
                if(!cfg.ai || tickets.get(ctx.channel.id) || cfg.verificationTickets[ctx.channel.id] || ctx.channel.isThread?.()) throw new UserError('La IA musical no está habilitada en este canal.');
                const intent=musicApprovals.take(ctx,match[1],match[2]==='cancel');
                await interaction.message.edit({content:'**Timmy AI · '+(intent?'Confirmación recibida; procesando solicitud.':'Solicitud cancelada.')+'**',components:[]}).catch(()=>{});
                if(!intent) return interaction.editReply({content:'Solicitud cancelada.',allowedMentions:{parse:[]}});
                try {
                    await execute(ctx,intent.command,intent.args);
                    await interaction.message.edit({content:'**Timmy AI · Solicitud procesada.** Consulta el resultado de la operación.',components:[]}).catch(()=>{});
                } catch(error) {
                    await interaction.message.edit({content:'**Timmy AI · No se pudo completar la solicitud.**',components:[]}).catch(()=>{});
                    throw error;
                }
                return;
            }
            if (interaction.isButton() && interaction.customId.startsWith('tm:music:')) {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const ctx = await makeContext(interaction,true);
                const answer = await music.panelAction(ctx,interaction.customId,interaction.message);
                await interaction.editReply({content:answer || 'Control aplicado.',allowedMentions:{parse:[]}});
                return;
            }
            if (await extraTickets.handle(interaction)) return;
            if (await socialCenter.handle(interaction,client)) return;
            if (await guided.handle(interaction)) return;
            if (await communityExpansion.interaction(interaction)) return;
            if (await giveaways.handle(interaction) || await boosterRoles.handle(interaction)) return;
            if (await scheduledEvents.handle(interaction)) return;
            if (await community.handle(interaction) || await verification.handle(interaction)) return;
            if (await helpPanel.handle(interaction)) return;
            if (await handleSetup(interaction)) return;
            if (await studio.handle(interaction)) return;
            if (interaction.isButton() && /^tm:tsbtournament:[a-f0-9-]{36}$/u.test(interaction.customId)) {
                await interaction.deferReply({flags:MessageFlags.Ephemeral});
                return await competitive.run(await makeContext(interaction,true),['torneo','unir',interaction.customId.split(':')[2]]);
            }
            if (await competitiveTickets.handle(interaction)) return;
            if (await tickets.handle(interaction)) return;
            if (interaction.isButton() && interaction.customId.startsWith('tm:role:')) {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                if (!interaction.guild) throw new UserError('Solo funciona en el servidor.');
                const cfg = store.guild(interaction.guildId);
                const roleId = interaction.customId.split(':')[2];
                if (cfg.roleButtons[interaction.message.id] !== roleId) throw new UserError('Este panel ya no está registrado.');
                const member = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
                const me = await interaction.guild.members.fetchMe({ force: true });
                const role = await interaction.guild.roles.fetch(roleId, { force: true });
                if (cfg.roleButtons[interaction.message.id] !== roleId) throw new UserError('Este panel ya no está registrado.');
                requirePermission(me, P.ManageRoles); safeRole(role, me);
                guardCommunityRole(role, cfg, store.data?.tickets); guardEarnedRole(role, cfg);
                const remove = member.roles.cache.has(roleId);
                await member.roles[remove ? 'remove' : 'add'](role, 'Panel de roles voluntario');
                await interaction.editReply({ content: remove ? 'Rol retirado.' : 'Rol añadido.' }); return;
            }
            if (!interaction.isChatInputCommand()) return;
            if(interaction.commandName==='tsb'){
                if(!interaction.guild||interaction.channel?.isThread?.())throw new UserError('Usa /tsb en un canal de texto normal del servidor.');
                if(interaction.options.getString('accion'))return await tsbMenu.slash(interaction);
                // Accept old cached Discord interactions during migration, but do not advertise them.
                const sub=interaction.options.getSubcommand(false);
                if(!sub)throw new UserError('Vuelve a abrir /tsb y selecciona una acción.');
                if(interaction.options.getSubcommandGroup(false)==='torneo'){
                    if(!tournamentSubcommands.some(s=>s.name===sub))throw new UserError('Subcomando de torneo no disponible.');
                    const o=interaction.options, mention=name=>'<@'+o.getUser(name,true).id+'>';
                    let args=[];
                    if(sub==='crear')args=[o.getString('nombre',true),String(o.getInteger('jugadores',true)),o.getString('premio')||'Sin premio anunciado'];
                    if(sub==='resultado')args=[String(o.getInteger('partida',true)),o.getString('resultado',true)];
                    if(sub==='match')args=[mention('jugador_a'),'vs',mention('jugador_b'),'winner='+mention('ganador'),...(o.getString('resultado')?[o.getString('resultado')]:[])];
                    if(sub==='quitar')args=[mention('jugador')];
                    if(sub==='cancelar')args=[o.getString('confirmacion',true)];
                    await interaction.deferReply({flags:MessageFlags.Ephemeral});
                    const ctx=await makeContext(interaction,true);
                    return await competitive.run(ctx,['torneo',sub,...args]);
                }
                if(sub!=='score')throw new UserError('Subcomando TSB no disponible.');
                const a=interaction.options.getUser('jugador_a',true),b=interaction.options.getUser('jugador_b',true);
                const score=interaction.options.getString('resultado',true),note=interaction.options.getString('nota')||'';
                await interaction.deferReply({});
                const ctx=await makeContext(interaction,true);
                return await competitive.run(ctx,['score',a.id,b.id,score,note]);
            }
            const actualName=interaction.commandName==='server'?interaction.options.getSubcommand():interaction.commandName==='musica'?musicSubcommands[interaction.options.getSubcommand()]:interaction.commandName;
            if(interaction.commandName==='server'&&!serverSubcommands.has(actualName))throw new UserError('Subcomando de servidor no disponible.');
            const d = commands.get(actualName);
            if (!d) return interaction.reply({ content: 'Comando antiguo. Vuelve a abrir el menú / y usa /help.', flags: MessageFlags.Ephemeral });
            const askTopic = d.name === 'ask' && topicOf(String(interaction.options.get('pregunta')?.value || ''));
            const privateAnswer = d.private || d.name === 'familia' && !interaction.guildId || askTopic === 'personal-role' || askTopic === 'giveaways';
            await interaction.deferReply(privateAnswer ? { flags: MessageFlags.Ephemeral } : {});
            const native=nativeArgs(d.name,interaction.options);
            const args=native||[];
            if (native===null&&d.name === 'access') args.push(...accessArguments(interaction.options));
            else if(native===null) for (const p of d.params) {
                const value = interaction.options.get(p.name)?.value;
                if (value !== undefined && value !== null) {
                    if (p.name === 'opciones') args.push(...tokenize(String(value)));
                    else args.push(String(value));
                }
            }
            const ctx = await makeContext(interaction, true);
            if (d.raw) ctx.rawArgs = native!==null?args.join(' '):interaction.options.get('opciones')?.value || '';
            if (d.name === 'ask') ctx.rawArgs = interaction.options.get('pregunta')?.value || '';
            await execute(ctx, d.name, args);
        } catch (error) { await reportError(interaction, error, true); }
    });
    client.on('guildCreate', async guild => {
        try{
            if(await ownerControl.joined(guild))return;
            if(ownerControl.blocked(guild.id))return; // retry on next startup; do not provision a blocked guild
            store.guild(guild.id); store.save();
            void serverTags.reconcile(guild);
            if (process.env.REGISTER_SLASH !== 'false') voiceEvent(() => voiceAi.registerGuild(guild.id));
            console.log(`[SERVIDOR] Configuración independiente lista: ${guild.id}`);
        }catch(e){console.warn('[OWNER JOIN]',e.code||e.name);}
    });
    client.on('guildDelete',guild=>{
        serverTags.forget(guild.id);
        music.guildDeleted(guild.id);
        voiceEvent(() => voiceAi.onGuildDelete(guild));
        ownerControl.departed(guild).catch(e=>console.warn('[OWNER LEAVE]',e.code||e.name));
    });
    function setSnipe(guild, enabled, roleId) {
        const cfg = store.guild(guild.id);
        const selected = roleId === undefined ? cfg.snipeRole : roleId;
        if (selected && (enabled || selected !== cfg.snipeRole)) guardSelfAssignable(selected, cfg);
        store.patchGuild(guild.id, { snipe: enabled, ...(roleId !== undefined && {snipeRole:roleId}) });
        if (!enabled) for (const ch of guild.channels.cache.values()) { snipes.delete(ch.id); edits.delete(ch.id); }
    }
    async function assignWelcomeRole(member) {
        const cfg = store.guild(member.guild.id);
        if (!cfg.autorole || member.user.bot) return;
        const role = await member.guild.roles.fetch(cfg.autorole, { force: true });
        const me = await member.guild.members.fetchMe({ force: true });
        if (cfg.autorole !== role?.id) return;
        requirePermission(me, P.ManageRoles); safeRole(role, me);
        guardCommunityRole(role, cfg, store.data?.tickets); guardEarnedRole(role, cfg);
        await member.roles.add(role, 'Autorrol de bienvenida');
    }
    client.on('userUpdate', (before, user) => serverTags.userUpdated(before, user));
    client.on('guildMemberUpdate', async (before, member) => {
        if (before.pending && !member.pending) void serverTags.joined(member);
        if (member.user.bot || before.premiumSinceTimestamp === member.premiumSinceTimestamp) return;
        await Promise.resolve(boosterRoles.cleanup(member.guild, member.id)).catch(error => console.warn('[ROL BOOST]', error.code || error.name));
        await rewards.syncBoost(member).catch(error => console.warn('[BOOST]', error.code || error.name));
    });
    client.on('guildMemberAdd', async member => {
        try {
            await protection.joined(member).catch(error => console.warn('[AUTOROLE]', error.code || error.message));
            void serverTags.joined(member);
            await sendGreeting(member, store, 'welcome');
            await log(member.guild, 'Miembro nuevo', {target:member});
        } catch (error) { console.error('[WELCOME]', error.message); }
    });
    client.on('guildMemberRemove', async member => {
        serverTags.forget(member.guild.id, member.id);
        try {
            await Promise.resolve(boosterRoles.cleanup(member.guild, member.id, true)).catch(error => console.warn('[ROL BOOST]', error.code || error.name));
            await rewards.departed(member.guild, member.id);
            await sendGreeting(member, store, 'goodbye');
            await log(member.guild, 'Miembro salió', {target:member});
        } catch (error) { console.error('[GOODBYE]', error.message); }
    });
    client.on('messageDelete', message => {
        if (!message.guild || !message.author || message.author.bot || !message.content || !store.guild(message.guild.id).snipe) return;
        snipes.set(message.channel.id, { author: message.author.username, text: cut(message.content, 3500) });
    });
    client.on('messageUpdate', (old, next) => {
        if (!old.guild || !old.author || old.author.bot || !old.content || old.content === next.content || !store.guild(old.guild.id).snipe) return;
        edits.set(old.channel.id, { author: old.author.username, text: `**Antes:**\n${cut(old.content, 1700)}\n\n**Después:**\n${cut(next.content, 1700)}` });
    });
    client.on('channelDelete', channel => {
        snipes.delete(channel.id); edits.delete(channel.id);
        if (channel.guild) {
            if (store.guild(channel.guild.id).verificationTickets[channel.id]) verification.record(channel.guild, channel.id, null);
            protection.observe(channel.guild, 'deletions').catch(error => console.warn('[PROTECTION]', error.code || error.name));
        }
        if (store.data.tickets[channel.id]) { delete store.data.tickets[channel.id]; store.save(); }
    });
    client.on('roleDelete', role => protection.observe(role.guild, 'deletions').catch(error => console.warn('[PROTECTION]', error.code || error.name)));
    const emptyVoiceTimers = new Map();
    client.on('voiceStateUpdate', (old, next) => {
        const s = music.sessions.get(next.guild.id); if (!s) return;
        if (next.id === client.user.id && next.channelId !== s.voiceId) {
            music.serial.run(s.guildId, () => music._destroy(s)).catch(console.error); return;
        }
        const channel = next.guild.channels.cache.get(s.voiceId);
        if (!channel) return;
        if(music.isPinned(s)){clearTimeout(emptyVoiceTimers.get(s.guildId));emptyVoiceTimers.delete(s.guildId);return;}
        if (channel.members.some(m => !m.user.bot)) {
            clearTimeout(emptyVoiceTimers.get(s.guildId)); emptyVoiceTimers.delete(s.guildId); return;
        }
        if (emptyVoiceTimers.has(s.guildId)) return;
        const timer = setTimeout(() => {
            emptyVoiceTimers.delete(s.guildId);
            music.serial.run(s.guildId, () => {
                if (music.sessions.get(s.guildId) === s && !music.isPinned(s) && !channel.members.some(m => !m.user.bot)) music._destroy(s);
            }).catch(console.error);
        }, 30000); timer.unref(); emptyVoiceTimers.set(s.guildId, timer);
    });
    // Attach these observers after the existing reward, moderation and music handlers.
    const reader = createChannelReader({
        client, music,
        allowed: (guildId, channelId) => !ownerControl.blocked(guildId)
            && !tickets.get(channelId) && !store.guild(guildId).verificationTickets[channelId]
    });
    if (!voiceAi.sessions) {
        client.on('voiceStateUpdate', (old, next) => music.voiceOwnership.observeBotVoiceState(old, next));
        client.on('guildDelete', guild => music.voiceOwnership.forgetGuild(guild.id));
    }
    client.on('error', error => console.error('[CLIENT]', error.message));
    client.once('clientReady', async () => {
        console.log(`✅ Timmy Max v3.3 conectado como ${client.user.tag}`);
        if (require.main === module && (music.lavahostCatalog || music.lavaCatalog || music.multiCatalog)) {
            lavalinkInfo().then(info => console.log('[MUSIC] Estado del catálogo ·', publicMusicStatus(info).message,
                '· API de Spotify', music.catalog.ready() ? 'configurada' : 'pendiente'))
                .catch(() => console.warn('[MUSIC] No se pudo comprobar el catálogo de voz.'));
        }
        if (require.main === module && ai.provider === 'openai') {
            require('./src/openai-provider').checkChatModels(process.env.OPENAI_API_KEY)
                .then(status => console.log('[IA] Catálogo OpenAI:', status))
                .catch(() => console.warn('[IA] No se pudo consultar el catálogo de OpenAI.'));
        }
        giveaways.start(); birthdays.start(); verification.start(client); analytics.start(); serverTags.start();
        emojis.refresh().catch(error => console.warn('[EMOJI] Usando los equivalentes de teclado:', error.code || error.name));
        for (const guild of client.guilds.cache.values()) {
            if(ownerControl.blocked(guild.id)){
                try{await ownerControl.enforce(guild);}catch(e){console.warn('[OWNER BLOCK]',e.code||e.name);}
                continue;
            }
            store.guild(guild.id);
            protection.schedule(guild);
            voiceMaster.reconcile(guild).catch(e=>console.warn('[VOICE MASTER]',e.code||e.name));
            for (const id of Object.keys(store.guild(guild.id).personalRoles)) Promise.resolve(boosterRoles.cleanup(guild,id)).catch(error => console.warn('[ROL BOOST]',error.code || error.name));
            rewards.reconcile(guild).catch(error => console.warn('[BOOST]', error.code || error.name));
        }
        store.save();
        console.log(`🧠 Archivo de memoria: ${store.file}`);
        if (process.env.RAILWAY_ENVIRONMENT_ID && !process.env.RAILWAY_VOLUME_MOUNT_PATH) console.warn('⚠️ Conecta un volumen /data para conservar los datos.');
        console.log(generateDependencyReport());
        client.user.setPresence({ activities: [{ name: '/help • Timmymax.com', type: ActivityType.Listening }], status: 'online' });
        if (process.env.REGISTER_SLASH !== 'false') {
            let refreshedGuildId;
            try {
                const slash=slashDefinitions();
                const globalRegistered=await registerGlobalCommands(client, slash);
                if (process.env.GUILD_ID) {
                    const guild = await client.guilds.fetch(process.env.GUILD_ID);
                    const local = slash.map(({ contexts, integration_types, ...d }) => d);
                    const pilotAllowed = !ownerControl.blocked(guild.id);
                    await guild.commands.set(pilotAllowed ? voiceAi.guildCommands(guild.id, local) : local);
                    refreshedGuildId = guild.id;
                }
                console.log(`✅ ${globalRegistered.size ?? slash.length}/${slash.length} comandos / registrados (incluye /tsb torneo y selectores nativos).`);
            } catch (error) { console.error('[SLASH] Revisa GUILD_ID e invitación con applications.commands:', error.message); }
            await voiceAi.register(refreshedGuildId);
        }
        officialRuntime.start();
        // Retry a failed automatic departure without requiring a restart.
        let retrying=false;
        ownerRetry=setInterval(async()=>{
            if(stopping||retrying||!client.isReady()||!ownerControl.owner())return;
            retrying=true;
            try{for(const guild of client.guilds.cache.values()){
                if(stopping)break;
                if(ownerControl.blocked(guild.id))await ownerControl.enforce(guild).catch(e=>console.warn('[OWNER BLOCK]',e.code||e.name));
            }}finally{retrying=false;}
        },60000);ownerRetry.unref();
    });
    async function shutdown() {
        if (stopping) return;
        stopping = true;
        images.close();
        clips.close();
        clearInterval(ownerRetry);
        serverTags.close();
        for (const timer of emptyVoiceTimers.values()) clearTimeout(timer);
        await giveaways.close(); await birthdays.close();
        await officialRuntime.close();
        reader.shutdown();
        try { await voiceAi.shutdown(); }
        catch (error) { console.warn('[VOICE AI]', voiceErrorCode(error, 'VOICE_SHUTDOWN_FAILED')); }
        roblox.close();await music.closeAll(); protection.close(); rewards.close(); analytics.close(); clearInterval(verification.closeTimer); store.save();
        if (webServer) await webServer.close();
        await client.destroy();
    }
    async function startWeb() {
        if (process.env.WEB_ENABLED !== 'true' || webServer) return;
        const { createWeb } = require('./src/web');
        webServer = createWeb({ client, store, definitions, slashDefinitions:slashDefinitions(), rewards, community, birthdays, ai, music, security, communityExpansion, voiceMaster, roblox, catalog: music.catalog, tickets, log, ownerControl, voiceControl: process.env.VOICE_AI_ENABLED === 'true' ? voiceAi.control : undefined, analytics });
        const port = Number(process.env.PORT || 8080);
        await webServer.listen(port);
        console.log(`[WEB] Página de comandos escuchando en ${port}.`);
    }
    return { client, store, music, voiceAi, ai, tickets, studio, giveaways, rewards, birthdays, boosterRoles, serverTags, commands, definitions, slashDefinitions, execute, tryMusicRequest, startWeb, shutdown };
}
if (require.main === module) {
    if (!process.env.DISCORD_TOKEN) {
        console.error('Falta DISCORD_TOKEN en Variables de Railway o .env.'); process.exit(1);
    }
    let app;
    try { app = buildBot(); }
    catch (error) { console.error('[INICIO]', error.message); process.exit(1); }
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
        app.shutdown().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });
    });
    process.on('unhandledRejection', error => {
        console.error('[FATAL]', error?.message || 'Promesa no atendida');
        app.shutdown().finally(() => process.exit(1));
    });
    app.startWeb().then(() => app.client.login(process.env.DISCORD_TOKEN)).catch(error => {
        console.error('No se pudo iniciar:', error.message); process.exit(1);
    });
}
module.exports = { buildBot };
