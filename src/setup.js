'use strict';

const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
    EmbedBuilder, MessageFlags, RoleSelectMenuBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder
} = require('discord.js');
const { canConfigure,roleIds } = require('./staff-policy');
const { UserError } = require('./core');
const { P } = require('./permissions');
const { policyOf, savePolicy } = require('./staff-policy');
const { botRoleInfo, autoModInfo } = require('./moderation');
const { greetings } = require('./templates');
const { sections: communitySections } = require('./community-setup');
const { state:tsbState } = require('./competitive');

const sections = [
    { value: 'moderation', label: 'Moderación', description: 'Baneos, roles, antispam y canal de registros' },
    ...communitySections,
    {value:'tsb',label:'TSB Competitive',description:'Fases, árbitros, clasificación y combates'},
    { value: 'autorole', label: 'Autorrol de bienvenida', description: 'Entrega un rol automáticamente al entrar' },
    {value:'staffpolicy',label:'Jerarquía de Staff',description:'Staff, Mod, Admin, avisos y protección'},
    {value:'serverpro',label:'Server Pro',description:'Copias, auditoría, historial y diagnóstico'},
    { value: 'tickets', label: 'Tickets', description: 'Categoría, equipo de soporte y panel publicado' },
    { value: 'greetings', label: 'Bienvenidas y despedidas', description: 'Revisa los canales y edita el diseño' },
    { value: 'assistant', label: 'Asistente', description: 'Activa la IA y revisa las fichas del servidor' }
];
const switches = {
    bans: { key: 'bansEnabled', page: 'moderation', label: 'baneos' },
    spam: { key: 'automod', page: 'logs', label: 'antispam' },
    ai: { key: 'ai', page: 'assistant', label: 'IA' }
};

const row = (...controls) => new ActionRowBuilder().addComponents(controls);
const idFor = (ctx, action) => ['tm', 'setup', ctx.guild.id, ctx.user.id, action].join(':');
const button = (ctx, action, label, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(idFor(ctx, action)).setLabel(label).setStyle(style);
const channelName = id => id ? '<#' + id + '>' : 'sin configurar';
const roleName = id => id ? '<@&' + id + '>' : 'sin configurar';
const greetingChannels = (cfg, kind) => greetings(cfg, kind).map(entry => channelName(entry.channelId)).join(', ') || 'sin configurar';

function switchButton(ctx, cfg, name) {
    const { key, label } = switches[name];
    const enabled = cfg[key];
    return button(ctx, name + (enabled ? '-off' : '-on'), (enabled ? 'Desactivar ' : 'Activar ') + label,
        enabled ? ButtonStyle.Secondary : ButtonStyle.Primary);
}

function setupPage(ctx, cfg, page = 'home', notice = '') {
    const card = new EmbedBuilder().setColor(0x7188ef);
    const rows = [];
    const close = button(ctx, 'close', 'Cerrar');
    if (page === 'home') {
        card.setTitle('Configuración de ' + ctx.guild.name).setDescription([
            '**Moderación** · Baneos ' + (cfg.bansEnabled ? 'activados' : 'desactivados'),
            '**Antispam** · ' + (cfg.automod ? 'Activo' : 'Apagado'),
            '**Registros** · ' + channelName(cfg.logChannel),
            '**Tickets** · ' + (cfg.ticketPanelMessage ? 'Panel publicado' : cfg.ticketCategory && cfg.supportRole ? 'Falta publicar el panel' : 'Pendiente de configurar'),
            '**Autorrol** · ' + (cfg.autorole ? roleName(cfg.autorole) : 'Desactivado'),
            '**Bienvenida** · ' + greetingChannels(cfg, 'welcome'),
            '**Despedida** · ' + greetingChannels(cfg, 'goodbye'),
            '**Asistente** · ' + (cfg.ai ? 'Habilitado' : 'Apagado'),
            ...communitySections.map(s => '**' + s.label + '** · ' + (s.value === 'lockdown' ? Object.keys(cfg.locks).length + ' canales bloqueados' : (s.value === 'snipe' ? cfg.snipe : cfg[s.value].enabled) ? 'Activo' : 'Apagado'))
        ].join('\n')).setFooter({ text: 'Prefijo de este servidor · ' + cfg.prefix });
        rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx, 'section'))
            .setPlaceholder('Elige una función').addOptions(sections)));
        rows.push(row(button(ctx, 'moderation', 'Configurar moderación', ButtonStyle.Primary), close));
    } else if (page === 'moderation') {
        card.setTitle('Quién puede banear').setFooter({ text: 'Moderación · Paso 1 de 2' });
        const me = ctx.guild.members.me;
        const botStatus = me ? (me.permissions.has(P.BanMembers) ? 'Tengo **Banear miembros**.' : 'A mi rol le falta **Banear miembros**.') : 'Permisos del bot pendientes de comprobar.';
        card.setDescription([
            'El dueño y los miembros con **Administrador** pueden solicitar baneos.',
            ctx.user.id === ctx.guild.ownerId ? 'Discord te identifica como dueño de este servidor.' : 'Tu cuenta tiene **Administrador**.',
            [botStatus, botRoleInfo(me, ctx.guild)].filter(Boolean).join(' '),
            'Baneos ' + (cfg.bansEnabled ? 'activados' : 'desactivados') + '. Para ver el acceso de un rol, selecciónalo abajo.'
        ].join('\n\n'));
        rows.push(row(new RoleSelectMenuBuilder().setCustomId(idFor(ctx, 'inspect-role')).setPlaceholder('Comprobar un rol')));
        rows.push(row(switchButton(ctx, cfg, 'bans')));
        rows.push(row(button(ctx, 'home', 'Inicio'), button(ctx, 'logs', 'Siguiente', ButtonStyle.Primary), close));
    } else if (page === 'autorole') {
        card.setTitle('Autorrol de bienvenida').setDescription([
            'Estado: **' + (cfg.autorole ? 'Activado' : 'Desactivado') + '**',
            'Rol automático: ' + roleName(cfg.autorole),
            '', 'Selecciona el rol que recibirán los nuevos miembros humanos. Se guarda automáticamente.',
            'Timmy necesita Gestionar roles y su rol debe estar por encima del seleccionado.',
            'No se permiten roles administrativos, de staff o de recompensas. La protección antiraid puede retrasar la entrega.',
            'Cambiar o desactivar el autorrol no retira roles ya entregados.'
        ].join('\n'));
        rows.push(row(new RoleSelectMenuBuilder().setCustomId(idFor(ctx, 'set-autorole')).setPlaceholder('Elegir rol automático')));
        if (cfg.autorole) rows.push(row(button(ctx, 'remove-autorole', 'Desactivar autorrol', ButtonStyle.Danger)));
        rows.push(row(button(ctx, 'home', 'Inicio'), close));
    } else if (page === 'tsb') {
        const s=tsbState(cfg);
        card.setTitle('TSB Competitive').setDescription([
            'Estado: **'+(s.enabled?'Activado':'Desactivado')+'**',
            'Árbitros: '+roleName(s.refereeRole),'Canal de clasificación: '+channelName(s.channelId),
            'Jugadores inscritos: '+Object.keys(s.players).length,
            '', 'Phase 0 (élite) → Phase 4 (principiante). Subrangos Low, Mid, High y Weak, Stable, Strong.',
            'Perfil: >profile · Árbitros: >tsb add 1 @usuario · >phase 1 low weak @usuario · >tsb score @a @b 10-7',
            'Publica o actualiza la tabla con >tsb publish.'
        ].join('\n'));
        rows.push(row(new RoleSelectMenuBuilder().setCustomId(idFor(ctx,'tsb-referee')).setPlaceholder('Elegir rol árbitro')));
        rows.push(row(new ChannelSelectMenuBuilder().setCustomId(idFor(ctx,'tsb-channel')).setPlaceholder('Elegir canal de top').addChannelTypes(ChannelType.GuildText)));
        rows.push(row(button(ctx,s.enabled?'tsb-off':'tsb-on',s.enabled?'Desactivar':'Activar',ButtonStyle.Primary),button(ctx,'tsbtickets','Tickets TSB',ButtonStyle.Primary),button(ctx,'rankroles','Roles de rango'),button(ctx,'home','Inicio'),close));
    } else if (page === 'tsbtickets') {
        const s=tsbState(cfg);
        card.setTitle('TSB · Tickets competitivos').setDescription([
            'Categoría privada: '+channelName(s.ticketCategory),'Canal del panel: '+channelName(s.ticketPanelChannel),
            'Phase mínima: '+(s.challengePhase??2)+' (0 es la más alta)','IA general: '+(cfg.ai?'Activa':'Desactivada'),
            'Configura la categoría y el canal; publica el panel. Los árbitros reciben y resuelven los casos.'
        ].join('\n'));
        rows.push(row(new ChannelSelectMenuBuilder().setCustomId(idFor(ctx,'tsb-ticketcategory')).setPlaceholder('Categoría de tickets').addChannelTypes(ChannelType.GuildCategory)));
        rows.push(row(new ChannelSelectMenuBuilder().setCustomId(idFor(ctx,'tsb-ticketpanel')).setPlaceholder('Canal del panel').addChannelTypes(ChannelType.GuildText)));
        rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx,'tsb-minphase')).setPlaceholder('Phase mínima para retar').addOptions([0,1,2,3,4].map(n=>({label:'Phase '+n+' o superior',value:String(n),default:n===(s.challengePhase??2)})))));
        rows.push(row(button(ctx,'tsb-publishpanel','Publicar panel',ButtonStyle.Success),button(ctx,'tsb','Volver'),close));
    } else if (page === 'serverpro') {
        card.setTitle('TIMMY MAX · Server Pro').setDescription([
            '**Diagnóstico** — `/server serverpro check`',
            '**Actividad Staff** — `/server serverpro staff 7` o `staff 30`',
            '**Historial de usuario** — `>serverpro history @usuario`',
            '**Diseñador:** `>serverpro design competitive`, `community` o `support` (vista previa y confirmación).',
            '**Copias guardadas:** '+(cfg.serverBackups||[]).length+'/3',
            '**Crear copia (Owner)** — `>serverpro backup create`',
            '**Ver copias (Owner)** — `>serverpro backup list`',
            '**Vista previa (Owner)** — `>serverpro backup preview ID`',
            '**Seguridad Anti-Nuke:** '+(cfg.securityExpansion?.nuke?'Activa':'Desactivada'),
            'Configura Anti-Nuke en el panel web. Los canales recuperados quedan privados para revisión; nunca se eliminan los actuales.'
        ].join('\n'));
        rows.push(row(button(ctx,'staffpolicy','Jerarquía'),button(ctx,'logs','Registros'),button(ctx,'home','Inicio'),close));
    } else if (page === 'staffpolicy') {
        const p=policyOf(cfg);
        card.setTitle('Jerarquía de Staff').setDescription('Staff: '+(roleIds(p.staff).map(roleName).join(', ')||'—')+' · Mod: '+(roleIds(p.mod).map(roleName).join(', ')||'—')+' · Admin: '+(roleIds(p.admin).map(roleName).join(', ')||'—')+'\nAvisos: '+channelName(p.channel)+'\nModo: '+p.mode+' · Timeout: '+p.minutes+' min\nEl dueño y el Admin designado pueden configurar Staff, Mod, avisos, sanciones y whitelist. Solo el dueño cambia el rol Admin.');
        if(canConfigure(ctx.member,ctx.guild,cfg)) {
            for(const [key,label] of [['staff','Staff'],['mod','Mod'],['admin','Admin']].filter(([key])=>key!=='admin'||ctx.user.id===ctx.guild.ownerId)) rows.push(row(new RoleSelectMenuBuilder().setCustomId(idFor(ctx,'staff-'+key)).setPlaceholder('Elegir rol '+label).setMinValues(0).setMaxValues(10).setDefaultRoles(...roleIds(p[key]))));
            rows.push(row(new ChannelSelectMenuBuilder().setCustomId(idFor(ctx,'staff-channel')).setPlaceholder('Elegir canal de avisos').addChannelTypes(ChannelType.GuildText)));
            rows.push(row(button(ctx,'staff-audit','Solo avisos'),button(ctx,'staff-enforce','Sancionar'),button(ctx,'staff-off','Apagar'),button(ctx,'staffwhitelist','Whitelist'),button(ctx,'home','Inicio')));
        }else rows.push(row(button(ctx,'home','Inicio'),close));
    } else if (page === 'staffwhitelist') {
        const p=policyOf(cfg);
        card.setTitle('Jerarquía · Whitelist').setDescription('Usuarios exentos de la vigilancia y sanciones automáticas de la jerarquía Staff/Mod. No concede roles ni permisos nativos de Discord.\n\n**Usuarios: '+p.whitelist.length+'/50**\n'+(p.whitelist.map(id=>'<@'+id+'>').join('\n')||'Lista vacía.'));
        rows.push(row(new UserSelectMenuBuilder().setCustomId(idFor(ctx,'staff-wl-add')).setPlaceholder('Añadir usuario a whitelist').setMinValues(1).setMaxValues(1)));
        for(let n=0;n<p.whitelist.length;n+=25)rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx,'staff-wl-remove-'+n)).setPlaceholder('Retirar usuario'+(n?' (26–50)':' (1–25)')).addOptions(p.whitelist.slice(n,n+25).map(id=>({label:ctx.guild.members.cache?.get(id)?.user?.username?.slice(0,70)||id,value:id,description:id})))));
        rows.push(row(button(ctx,'staffpolicy','Volver'),close));
    } else if (page === 'logs') {
        card.setTitle('Registros y antispam').setFooter({ text: 'Moderación · Paso 2 de 2' })
            .setDescription('Canal de registros: ' + channelName(cfg.logChannel) + '\n\n' + autoModInfo(cfg));
        rows.push(row(new ChannelSelectMenuBuilder().setCustomId(idFor(ctx, 'set-log'))
            .setPlaceholder('Elegir canal de registros').addChannelTypes(ChannelType.GuildText)));
        const controls = [switchButton(ctx, cfg, 'spam')];
        if (cfg.logChannel) controls.push(button(ctx, 'remove-log', 'Desactivar registros'));
        rows.push(row(...controls), row(button(ctx, 'moderation', 'Atrás'), button(ctx, 'home', 'Inicio'), close));
    } else {
        if (page === 'tickets') {
            card.setTitle('Tickets').setDescription([
                'Categoría: ' + channelName(cfg.ticketCategory), 'Equipo: ' + roleName(cfg.supportRole),
                'Panel: ' + (cfg.ticketPanelMessage ? channelName(cfg.ticketPanelChannel) : 'pendiente de publicar'),
                '', '1. Configura la categoría y el rol con `>ticketsetup ID_CATEGORIA @Soporte`.',
                '2. Escribe `>ticketpanel` en el canal donde se abrirán los tickets.',
                '', 'Paneles extra: ' + Object.keys(cfg.extraTicketPanels||{}).length + ' · Crea otro sin cambiar el normal.'
            ].join('\n'));
            if(extraTicketsAvailable(cfg))rows.push(row(button(ctx,'extra-ticket','Crear ticket extra',ButtonStyle.Primary)));
        } else if (page === 'greetings') {
            card.setTitle('Bienvenidas y despedidas').setDescription([
                'Bienvenida: ' + greetingChannels(cfg, 'welcome'), 'Despedida: ' + greetingChannels(cfg, 'goodbye'),
                '', 'Guarda un mensaje con `>welcome add #canal ¡Hola {user.mention}!`.',
                'Usa `>goodbye add #canal Hasta pronto, {user.name}` para las salidas.'
            ].join('\n'));
        } else if (page === 'assistant') {
            card.setTitle('Asistente').setDescription('IA ' + (cfg.ai ? 'habilitada' : 'apagada') +
                '. Fichas guardadas: ' + (Object.keys(cfg.knowledgePages).length + Number(Boolean(cfg.knowledge))) +
                '.\n\nUsa `>knowledge add reglas Texto de las reglas` para añadir información de tu comunidad.');
            rows.push(row(switchButton(ctx, cfg, 'ai')));
        } else throw new UserError('Sección desconocida. Vuelve a abrir /setup.');
        rows.push(row(button(ctx, 'home', 'Inicio'), close));
    }
    return { content: notice || null, embeds: [card], components: rows, allowedMentions: { parse: [] } };
}

function extraTicketsAvailable(cfg){return Object.keys(cfg.extraTicketPanels||{}).length<25;}

function installSetup({ add, store, getRole, setLogChannel, setAutorole, community, competitive, competitiveTickets, extraTickets }) {
    add('setup', 'Configura la moderación y consulta los módulos del servidor', '>setup',
        { adminOnly: true, private: true, category: 'Configuración' }, async ctx => {
            if (ctx.isSlash) return ctx.reply(setupPage(ctx, store.guild(ctx.guild.id)));
            return ctx.reply({ content: 'Abre tu panel privado de Timmy Max.',
                components: [row(button(ctx, 'open', 'Abrir configuración', ButtonStyle.Primary))] });
        });

    return async function handleSetup(i) {
        if (!i.customId?.startsWith('tm:setup:')) return false;
        const [, , guildId, userId, action] = i.customId.split(':');
        if (!i.guild || i.guild.id !== guildId || i.user.id !== userId) {
            await i.reply({ content: 'Este panel pertenece a otra persona o servidor.', flags: MessageFlags.Ephemeral });
            return true;
        }
        if (action === 'open') await i.deferReply({ flags: MessageFlags.Ephemeral });
        else await i.deferUpdate();
        const member = await i.guild.members.fetch({ user: userId, force: true });
        const authorized = canConfigure(member,i.guild,store.guild(guildId));
        if (!authorized || action === 'close') {
            const content = authorized ? 'Panel cerrado.' : 'Solo el dueño o el rol Admin configurado puede usar este panel.';
            await i.editReply({ content, embeds: [], components: [] });
            return true;
        }
        const ctx = { guild: i.guild, user: i.user, member };
        if(action==='extra-ticket'&&i.isButton()){
            await extraTickets.start({...ctx,channel:i.channel,reply:payload=>i.followUp({...payload,flags:MessageFlags.Ephemeral})});
            return true;
        }
        let page = action;
        let notice = '';
        if (action === 'open') page = 'home';
        if (action === 'section' && i.isStringSelectMenu()) page = i.values[0];
        if(/^staff-(staff|mod|admin|channel|audit|enforce|off)$/.test(action)) {
            const key=action.slice(6), p=policyOf(store.guild(guildId));
            if(!(['staff','mod','admin'].includes(key)&&i.isRoleSelectMenu() || key==='channel'&&i.isChannelSelectMenu() || ['audit','enforce','off'].includes(key)&&i.isButton())) throw new UserError('Control inválido.');
            await savePolicy({store,guild:i.guild,member,next:['audit','enforce','off'].includes(key)?{mode:key}:{[key]:['staff','mod','admin'].includes(key)?i.values:i.values[0]},expected:p.revision});
            page='staffpolicy';notice='Jerarquía guardada.';
        }
        if(action==='staff-wl-add'||/^staff-wl-remove-(0|25)$/.test(action)){
            const add=action==='staff-wl-add';
            if(!(add?i.isUserSelectMenu?.():i.isStringSelectMenu())||i.values?.length!==1||!/^\d{17,20}$/.test(i.values[0]))throw new UserError('Selecciona un usuario válido.');
            const id=i.values[0],p=policyOf(store.guild(guildId));
            if(add&&!await i.guild.members.fetch({user:id,force:true}).catch(()=>null))throw new UserError('El usuario no pertenece al servidor.');
            if(!add&&!p.whitelist.includes(id))throw new UserError('El usuario ya no está en la whitelist.');
            await savePolicy({store,guild:i.guild,member,next:{whitelist:add?[...p.whitelist,id]:p.whitelist.filter(x=>x!==id)},expected:p.revision});
            page='staffwhitelist';notice=(add?'Usuario añadido a whitelist.':'Usuario retirado de whitelist.');
        }
        if (action === 'inspect-role' && i.isRoleSelectMenu()) {
            const role = await getRole(ctx, i.values[0], true);
            notice = roleName(role.id) + (role.permissions.has(P.Administrator)
                ? ' concede **Administrador**. Sus miembros pueden solicitar baneos; para /setup deben tener el rol Admin designado por el dueño.'
                : ' por sí solo no concede **Administrador**.');
            page = 'moderation';
        }
        if ((action === 'set-log' && i.isChannelSelectMenu()) || action === 'remove-log') {
            const destination = action === 'remove-log' ? 'off' : i.values[0];
            await setLogChannel(ctx, destination);
            notice = destination === 'off' ? 'Registros desactivados.' : 'Canal de registros guardado.';
            page = 'logs';
        }
        if (action === 'set-autorole' || action === 'remove-autorole') {
            if (action === 'set-autorole' ? !i.isRoleSelectMenu() || i.values.length !== 1 : !i.isButton()) throw new UserError('Control de autorrol inválido.');
            await setAutorole(ctx, action === 'remove-autorole' ? 'off' : i.values[0]);
            page = 'autorole';
            notice = action === 'remove-autorole' ? 'Autorrol desactivado.' : 'Autorrol guardado correctamente.';
        }
        if (['tsb-referee','tsb-channel','tsb-on','tsb-off'].includes(action)) {
            if(action==='tsb-referee'&&i.isRoleSelectMenu())await competitive.configure(ctx,'refereeRole',i.values[0]);
            else if(action==='tsb-channel'&&i.isChannelSelectMenu())await competitive.configure(ctx,'channelId',i.values[0]);
            else if(['tsb-on','tsb-off'].includes(action)&&i.isButton())await competitive.configure(ctx,'enabled',action==='tsb-on');
            else throw new UserError('Control TSB inválido.');
            page='tsb';notice='Configuración TSB guardada.';
        }
        if(['tsb-ticketcategory','tsb-ticketpanel','tsb-minphase','tsb-publishpanel','rankroles'].includes(action)){
            if(action==='tsb-ticketcategory'&&i.isChannelSelectMenu())await competitive.configure(ctx,'ticketCategory',i.values[0]);
            else if(action==='tsb-ticketpanel'&&i.isChannelSelectMenu())await competitive.configure(ctx,'ticketPanelChannel',i.values[0]);
            else if(action==='tsb-minphase'&&i.isStringSelectMenu())await competitive.configure(ctx,'challengePhase',i.values[0]);
            else if(action==='tsb-publishpanel'&&i.isButton())await competitive.serial.run(guildId,()=>competitiveTickets.publish(ctx,tsbState(store.guild(guildId))));
            else if(action==='rankroles'&&i.isButton())await competitive.configure(ctx,'rankRoles',true);
            else throw new UserError('Control TSB inválido.');
            page=action==='rankroles'?'tsb':'tsbtickets';notice=action==='rankroles'?'Roles de rango preparados.':'Configuración de tickets guardada.';
        }
        const change = /^(bans|spam|ai)-(on|off)$/.exec(action);
        if (change && i.isButton()) {
            const { key, page: target } = switches[change[1]];
            store.patchGuild(guildId, { [key]: change[2] === 'on' });
            page = target;
            notice = 'Ajuste guardado.';
        }
        const screen = communitySections.some(section => section.value === page)
            ? community.open(ctx, page) : setupPage(ctx, store.guild(guildId), page, notice);
        await i.editReply(screen);
        return true;
    };
}

module.exports = { installSetup };
