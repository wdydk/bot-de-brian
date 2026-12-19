'use strict';

const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
    EmbedBuilder, MessageFlags, RoleSelectMenuBuilder, StringSelectMenuBuilder, UserSelectMenuBuilder
} = require('discord.js');
const { isAdmin } = require('./access');
const { CREATOR_ID } = require('./sensei');
const { canConfigure, roleIds, policyOf, savePolicy } = require('./staff-policy');
const { UserError } = require('./core');
const { P } = require('./permissions');
const { botRoleInfo, autoModInfo } = require('./moderation');
const { greetings, renderTemplate, validateTemplate } = require('./templates');
const { sections: communitySections } = require('./community-setup');
const { state:tsbState } = require('./competitive');
const { embedSections, installEmbedDesign } = require('./embed-setup');
const { PREFIX_INPUT, prefixModal, savePrefix } = require('./setup-prefix');
const { installServerTagSetup, opensTagModal } = require('./server-tag-setup');

const sections = [
    { value: 'designs', label: 'Diseños de embeds', description: 'Estilos y vistas previas para mensajes del servidor' },
    { value: 'moderation', label: 'Moderación', description: 'Baneos, roles, antispam y canal de registros' },
    { value: 'logs', label: 'Registros y antispam', description: 'Canal de auditoría y protección contra spam' },
    { value: 'greetings', label: 'Mensajes y embeds', description: 'Vista previa de bienvenidas y despedidas, editor y anuncios' },
    { value: 'tickets', label: 'Tickets', description: 'Categoría, equipo de soporte y panel publicado' },
    ...communitySections,
    {value:'tsb',label:'TSB Competitive',description:'Fases, árbitros, clasificación y combates'},
    { value: 'autorole', label: 'Autorrol de bienvenida', description: 'Entrega un rol automáticamente al entrar' },
    { value: 'tag', label: 'Etiqueta de servidor', description: 'Asigna o retira un rol según la etiqueta visible en el perfil' },
    {value:'staffpolicy',label:'Jerarquía de Staff',description:'Staff, Mod, Admin, avisos y protección'},
    {value:'serverpro',label:'Server Pro',description:'Copias, auditoría, historial y diagnóstico'},
    { value: 'assistant', label: 'Asistente', description: 'Activa la IA y revisa las fichas del servidor' }
];
function requiresDesignation(action) {
    return ['staffpolicy', 'staffwhitelist', 'serverpro', 'extra-ticket'].includes(action) || action.startsWith('staff-');
}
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
const line = (label, detail, state) => `${state === 'ready' ? '✅' : '○'} **${label}** ${detail}`;
const toggleLine = (label, enabled, on = 'activo', off = 'desactivado') => line(label, enabled ? on : off, enabled ? 'ready' : 'off');
const countChannels = count => count === 1 ? '1 canal' : `${count} canales`;

function ticketStatus(cfg) {
    if (cfg.ticketCategory && cfg.supportRole) {
        return cfg.ticketPanelChannel && cfg.ticketPanelMessage ? ['Panel publicado', 'ready'] : ['Falta publicar', 'pending'];
    }
    return ['Sin configurar', 'pending'];
}

function verificationStatus(cfg) {
    const v = cfg.verification;
    if (!v.enabled) return ['Desactivada', 'off'];
    return v.channelId && v.categoryId && v.roleId && v.messageId && v.nonce
        ? ['Panel publicado', 'ready'] : ['Incompleta', 'pending'];
}

function setupOverview(cfg, designated) {
    const greetingLine = (label, kind) => {
        const count = greetings(cfg, kind).length;
        return count ? line(label, countChannels(count), 'ready') : line(label, 'sin configurar', 'pending');
    };
    const locked = Object.keys(cfg.locks).length;
    const staffMode = policyOf(cfg).mode;
    const staff = { audit: 'solo avisos', enforce: 'sanciones activas' };
    const [ticketDetail, ticketState] = ticketStatus(cfg);
    const [verificationDetail, verificationState] = verificationStatus(cfg);
    return [
        toggleLine('TSB Competitive', tsbState(cfg).enabled),
        line('Moderación', cfg.bansEnabled ? 'baneos habilitados' : 'baneos desactivados', cfg.bansEnabled ? 'ready' : 'off'),
        line('Verificación', verificationDetail.toLowerCase(), verificationState),
        toggleLine('Snipe', cfg.snipe),
        line('Lockdown', locked ? countChannels(locked) + (locked === 1 ? ' bloqueado' : ' bloqueados') : 'sin bloqueos', locked ? 'ready' : 'info'),
        cfg.protection.enabled && !cfg.logChannel ? line('Protección', 'faltan registros', 'pending') : toggleLine('Protección', cfg.protection.enabled, 'activa', 'desactivada'),
        line('Registros', cfg.logChannel ? 'configurados' : 'sin configurar', cfg.logChannel ? 'ready' : 'pending'),
        line('Tickets', ticketDetail.toLowerCase(), ticketState),
        line('Jerarquía de staff', staff[staffMode] || 'desactivada', staff[staffMode] ? 'ready' : 'off'),
        toggleLine('Asistente', cfg.ai, 'habilitado'),
        toggleLine('Antispam', cfg.automod),
        line('Autorrol', cfg.autorole ? 'configurado' : 'sin asignar', cfg.autorole ? 'ready' : 'pending'),
        cfg.serverTag?.enabled && cfg.serverTag.action === 'ban' && !cfg.bansEnabled
            ? line('Etiqueta de servidor', 'baneos en pausa', 'pending')
            : toggleLine('Etiqueta de servidor', cfg.serverTag?.enabled, 'activa', 'desactivada'),
        toggleLine('Niveles', cfg.levels.enabled),
        greetingLine('Bienvenidas', 'welcome'),
        greetingLine('Despedidas', 'goodbye'),
        cfg.boosts.enabled && !cfg.boosts.channelId ? line('Boosts', 'falta canal', 'pending') : toggleLine('Boosts', cfg.boosts.enabled),
        line('Server Pro', designated ? 'disponible' : 'reservado al dueño y al Admin designado', designated ? 'ready' : 'info')
    ];
}

function greetingOptions(ctx, cfg) {
    return ['welcome', 'goodbye'].flatMap(kind => greetings(cfg, kind).map(({ channelId }) => {
        const channel = ctx.guild.channels?.cache?.get(channelId);
        return {
            label: (kind === 'welcome' ? 'Bienvenida' : 'Despedida') + ' · ' + (channel ? '#' + channel.name : channelId),
            value: kind + ':' + channelId
        };
    })).map(option => ({ ...option, label: option.label.slice(0, 100) }));
}

function greetingPreview(ctx, cfg, value) {
    const selection = /^(welcome|goodbye):(\d{17,20})$/u.exec(value || '');
    const entry = selection && greetings(cfg, selection[1]).find(item => item.channelId === selection[2]);
    if (!entry) throw new UserError('Ese diseño ya no está disponible. Vuelve a elegir una vista previa.');
    const payload = renderTemplate(validateTemplate(entry.text, ctx.member), ctx.member);
    return {
        ...payload,
        content: payload.content || null,
        components: [...payload.components, row(button(ctx, 'greetings', 'Volver a mensajes'), button(ctx, 'home', 'Inicio'), button(ctx, 'close', 'Cerrar'))]
    };
}

function switchButton(ctx, cfg, name) {
    const { key, label } = switches[name];
    const enabled = cfg[key];
    return button(ctx, name + (enabled ? '-off' : '-on'), (enabled ? 'Desactivar ' : 'Activar ') + label,
        enabled ? ButtonStyle.Secondary : ButtonStyle.Primary);
}

function setupPage(ctx, cfg, page = 'home', notice = '') {
    const card = new EmbedBuilder().setColor(0x7188ef);
    if (page !== 'home') card.setAuthor({ name: 'Timmy Max · Configuración' });
    const rows = [];
    const close = button(ctx, 'close', 'Cerrar');
    if (page === 'home') {
        const designated = canConfigure(ctx.member, ctx.guild, cfg);
        const available = sections.filter(section => designated || !requiresDesignation(section.value));
        card.setTitle('Ajustes de Timmy')
            .setDescription(['────────────────────', ...setupOverview(cfg, designated)].join('\n'))
            .setFooter({ text: 'Prefijo ' + cfg.prefix + ' · Español' });
        rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx, 'section'))
            .setPlaceholder('Elige una función').addOptions(available)));
        rows.push(row(button(ctx, 'quick-start', 'Inicio rápido', ButtonStyle.Primary), button(ctx, 'designs', 'Embeds'),
            button(ctx, 'prefix', 'Prefijo')));
        if (ctx.user.id === CREATOR_ID) {
            rows.at(-1).addComponents(new ButtonBuilder().setCustomId('tm:creator:open')
                .setLabel('Setup del creador').setStyle(ButtonStyle.Primary));
        }
    } else if (page === 'quick-start') {
        const welcomeCount = greetings(cfg, 'welcome').length;
        card.setTitle('Inicio rápido').setDescription('Prepara los registros, el soporte y el mensaje que reciben los nuevos miembros.').addFields(
            { name: 'Registros', value: cfg.logChannel ? `Canal elegido: ${channelName(cfg.logChannel)}.` : 'Elige a qué canal se enviarán las acciones de moderación.' },
            { name: 'Tickets · ' + ticketStatus(cfg)[0], value: 'Selecciona una categoría y el rol de soporte. Luego publica el panel para que los miembros puedan abrir tickets.' },
            { name: 'Bienvenida', value: welcomeCount ? `Configurada en ${countChannels(welcomeCount)}. Puedes abrir el editor para cambiar el diseño.` : 'Elige un canal, revisa la vista previa del mensaje y guarda el diseño.' }
        );
        rows.push(row(button(ctx, 'logs', 'Registros'), button(ctx, 'tickets', 'Tickets'), button(ctx, 'edit-welcome', 'Bienvenida')));
        rows.push(row(button(ctx, 'home', 'Volver al panel'), close));
    } else if (page === 'designs') {
        card.setTitle('Diseños de embeds').setDescription('Elige un tipo de mensaje para comparar estilos y ver una muestra antes de guardar. Para un mensaje puntual, usa `/embed` o `/embedai`.');
        rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx, 'section'))
            .setPlaceholder('Tipo de mensaje').addOptions(embedSections)));
        rows.push(row(button(ctx, 'home', 'Inicio'), close));
    } else if (page === 'moderation') {
        card.setTitle('Quién puede banear').setFooter({ text: 'Moderación · Paso 1 de 2' });
        const me = ctx.guild.members.me;
        const botStatus = me ? (me.permissions.has(P.BanMembers) ? 'Tengo **Banear miembros**.' : 'A mi rol le falta **Banear miembros**.') : 'Permisos del bot pendientes de comprobar.';
        card.setDescription([
            'Los baneos requieren ser dueño o tener **Administrador**. Si la jerarquía de Timmy está activa, los rangos Staff y Mod no pueden solicitar baneos.',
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
        const rolePicker = new RoleSelectMenuBuilder().setCustomId(idFor(ctx, 'set-autorole')).setPlaceholder('Elegir rol automático');
        if (cfg.autorole) rolePicker.setDefaultRoles(cfg.autorole);
        rows.push(row(rolePicker));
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
            for(const [key,label] of [['staff','Staff'],['mod','Mod'],['admin','Admin']]) {
                if(key==='admin' && ctx.user.id!==ctx.guild.ownerId) continue;
                const current=roleIds(p[key]).filter(id=>!ctx.guild.roles?.cache||ctx.guild.roles.cache.has(id));
                rows.push(row(new RoleSelectMenuBuilder().setCustomId(idFor(ctx,'staff-'+key)).setPlaceholder('Elegir rol '+label).setMinValues(0).setMaxValues(10).setDefaultRoles(...current)));
            }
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
        const logPicker = new ChannelSelectMenuBuilder().setCustomId(idFor(ctx, 'set-log'))
            .setPlaceholder('Elegir canal de registros').addChannelTypes(ChannelType.GuildText);
        if (cfg.logChannel) logPicker.setDefaultChannels(cfg.logChannel);
        rows.push(row(logPicker));
        const controls = [switchButton(ctx, cfg, 'spam'), button(ctx, 'design:log', 'Diseño de registros')];
        if (cfg.logChannel) controls.push(button(ctx, 'remove-log', 'Desactivar registros'));
        rows.push(row(...controls), row(button(ctx, 'moderation', 'Atrás'), button(ctx, 'home', 'Inicio'), close));
    } else {
        if (page === 'tickets') {
            const [panelStatus, panelState] = ticketStatus(cfg);
            const designated = canConfigure(ctx.member, ctx.guild, cfg);
            card.setTitle('Tickets').setDescription([
                'Categoría: ' + channelName(cfg.ticketCategory), 'Equipo: ' + roleName(cfg.supportRole),
                'Panel: ' + (panelState === 'ready' ? channelName(cfg.ticketPanelChannel) : panelStatus),
                '', `1. Configura la categoría y el rol con \`${cfg.prefix}ticketsetup ID_CATEGORIA @Soporte\`.`,
                '2. Personaliza el diseño con `/ticketdesign`.',
                `3. Ejecuta \`${cfg.prefix}ticketpanel\` en el canal donde quieres mostrar el panel.`,
                '', designated ? 'Paneles extra: ' + Object.keys(cfg.extraTicketPanels||{}).length + ' · Crea otro sin cambiar el normal.'
                    : 'El dueño y el Admin designado pueden crear paneles extra.'
            ].join('\n'));
            const controls = [];
            controls.push(button(ctx, 'design:panel', 'Diseño del panel'), button(ctx, 'design:ticket', 'Diseño de apertura'));
            if (cfg.ticketPanelChannel && cfg.ticketPanelMessage) controls.push(new ButtonBuilder().setStyle(ButtonStyle.Link)
                .setLabel('Ver panel publicado').setURL(`https://discord.com/channels/${ctx.guild.id}/${cfg.ticketPanelChannel}/${cfg.ticketPanelMessage}`));
            if (designated && extraTicketsAvailable(cfg)) controls.push(button(ctx, 'extra-ticket', 'Crear ticket extra', ButtonStyle.Primary));
            if (controls.length) rows.push(row(...controls));
        } else if (page === 'greetings') {
            const options = greetingOptions(ctx, cfg);
            card.setTitle('Mensajes y embeds').setDescription(options.length
                ? 'Elige un mensaje guardado para verlo aquí en privado.'
                : 'Configura un mensaje automático para ver aquí cómo quedará.').addFields(
                { name: 'Bienvenidas', value: greetingChannels(cfg, 'welcome'), inline: true },
                { name: 'Despedidas', value: greetingChannels(cfg, 'goodbye'), inline: true },
                { name: 'Editar diseños', value: '`/welcome` y `/goodbye` abren los ajustes de mensajes automáticos.\nCrea anuncios con `/embed` o `/embedai`.' }
            );
            if (options.length) rows.push(row(new StringSelectMenuBuilder().setCustomId(idFor(ctx, 'greeting-preview'))
                .setPlaceholder('Previsualizar un mensaje guardado').addOptions(options)));
            rows.push(row(button(ctx, 'edit-welcome', 'Diseñar bienvenida'), button(ctx, 'edit-goodbye', 'Diseñar despedida')));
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

function installSetup({ add, store, getRole, setLogChannel, setAutorole, serverTags, community, competitive, competitiveTickets, extraTickets, tickets, openGreeting }) {
    const home = (ctx, notice) => setupPage(ctx, store.guild(ctx.guild.id), 'home', notice);
    const embedDesign = installEmbedDesign({ store, tickets, idFor, button, row });
    const tagSetup = installServerTagSetup({ store, serverTags, idFor, button, row });
    add('setup', 'Abre el panel privado de configuración del servidor', '>setup',
        { adminOnly: true, private: true, category: 'Configuración' }, async ctx => {
            if (ctx.isSlash) return ctx.reply(home(ctx));
            return ctx.reply({ content: 'Abre tu panel privado de Timmy Max.',
                components: [row(button(ctx, 'open', 'Abrir configuración', ButtonStyle.Primary))] });
        });

    return async function handleSetup(i) {
        if (!i.customId?.startsWith('tm:setup:')) return false;
        const [, , guildId, userId, ...parts] = i.customId.split(':');
        const action = parts.join(':');
        if (!i.guild || i.guild.id !== guildId || i.user.id !== userId) {
            await i.reply({ content: 'Este panel pertenece a otra persona o servidor.', flags: MessageFlags.Ephemeral });
            return true;
        }
        const opensPrefix = action === 'prefix' && i.isButton();
        const opensModal = opensPrefix || opensTagModal(action, i);
        if (action === 'open') await i.deferReply({ flags: MessageFlags.Ephemeral });
        else if (!opensModal) await i.deferUpdate();
        const member = await i.guild.members.fetch({ user: userId, force: true });
        const cfg = store.guild(guildId);
        const authorized = isAdmin(member, i.guild);
        if (!authorized || action === 'close') {
            const content = authorized ? 'Panel cerrado.' : 'Solo el dueño o alguien con el permiso Administrador de Discord puede usar este panel.';
            if (opensModal) await i.reply({ content, flags: MessageFlags.Ephemeral });
            else await i.editReply({ content, embeds: [], components: [] });
            return true;
        }
        const ctx = { guild: i.guild, user: i.user, member };
        let page = action;
        if (action === 'open') page = 'home';
        if (action === 'section' && i.isStringSelectMenu()) page = i.values[0];
        if (typeof page !== 'string') throw new UserError('Elige una sección del menú.');
        // Recheck old menus and buttons even if the user still has Discord Administrator.
        if (requiresDesignation(page) && !canConfigure(member, i.guild, cfg)) {
            await i.editReply(home(ctx, 'Solo el dueño o el Admin designado en Timmy puede usar esa función.'));
            return true;
        }
        if (opensPrefix) {
            await i.showModal(prefixModal(idFor(ctx, 'save-prefix'), cfg.prefix));
            return true;
        }
        if (page === 'tag' || action.startsWith('tag:')) {
            await tagSetup(ctx, i, page);
            return true;
        }
        if (action === 'save-prefix' && i.isModalSubmit()) {
            await savePrefix({ store, guild: i.guild, user: i.user, value: i.fields.getTextInputValue(PREFIX_INPUT) });
            await i.editReply(home(ctx, 'Prefijo guardado.'));
            return true;
        }
        if (action === 'greeting-preview' && i.isStringSelectMenu()) {
            await i.editReply(greetingPreview(ctx, cfg, i.values[0]));
            return true;
        }
        if(action==='extra-ticket'&&i.isButton()){
            await extraTickets.start({...ctx,channel:i.channel,reply:payload=>i.followUp({...payload,flags:MessageFlags.Ephemeral})});
            return true;
        }
        let notice = '';
        if (page.startsWith('design:')) {
            await i.editReply(embedDesign(ctx, i, page));
            return true;
        }
        if (page === 'edit-welcome' || page === 'edit-goodbye') {
            await openGreeting({ ...ctx, channel: i.channel, source: i, isSlash: true, reply: payload => i.editReply(payload) },
                page.slice('edit-'.length), '', { privateView: true });
            return true;
        }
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
                ? ' concede **Administrador**. Sus miembros pueden usar /setup sin un rol adicional de Timmy.'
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
            if (key === 'bansEnabled' && !cfg.bansEnabled && cfg.serverTag?.action === 'ban') serverTags.forget(guildId);
            if (key === 'ai') void tickets.refreshAI(i.guild).catch(error=>console.warn('[TICKETS · IA]', error.code || error.name));
            page = target;
            notice = 'Ajuste guardado.';
        }
        const screen = communitySections.some(section => section.value === page)
            ? community.open(ctx, page, home) : setupPage(ctx, store.guild(guildId), page, notice);
        await i.editReply(screen);
        return true;
    };
}

module.exports = { installSetup };
