'use strict';

const { P } = require('./permissions');

const basePermissions = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory'];

const permissions = {
    ViewChannel: 'Ver canales',
    SendMessages: 'Enviar mensajes',
    EmbedLinks: 'Insertar enlaces',
    ReadMessageHistory: 'Leer el historial de mensajes',
    ManageRoles: 'Gestionar roles',
    ManageChannels: 'Gestionar canales',
    AttachFiles: 'Adjuntar archivos',
    ManageMessages: 'Gestionar mensajes',
    ModerateMembers: 'Moderar miembros',
    KickMembers: 'Expulsar miembros',
    BanMembers: 'Banear miembros',
    Connect: 'Conectar a voz',
    Speak: 'Hablar en voz',
    CreateEvents: 'Crear eventos'
};

const modules = [
    {
        id: 'comunidad', title: 'Comunidad',
        description: 'Recibe a nuevos miembros y entrega roles por niveles o boosts.',
        permissions: ['ManageRoles'], guide: '/guia#niveles', command: '/setup',
        tip: 'Coloca el rol de Timmy por encima de los roles de recompensa.'
    },
    {
        id: 'tickets', title: 'Tickets',
        description: 'Abre canales privados de soporte y entrega sus transcripciones.',
        permissions: ['ManageChannels', 'ManageRoles', 'AttachFiles'], guide: '/guia#bienvenidas', command: '/setup',
        tip: 'Elige la categoría de tickets y un rol de soporte en el panel de configuración.'
    },
    {
        id: 'moderacion', title: 'Moderación',
        description: 'Borra mensajes, aplica timeouts, expulsa o banea a miembros.',
        permissions: ['ManageMessages', 'ModerateMembers', 'KickMembers', 'BanMembers'], guide: '/guia#proteccion', command: '/timeout',
        tip: 'El rango de Timmy debe quedar por encima del miembro que quieres moderar.'
    },
    {
        id: 'musica', title: 'Música',
        description: 'Reproduce audio de fuentes compatibles y controla la cola desde Discord.',
        permissions: ['Connect', 'Speak'], guide: '/guia#musica', command: '/musica play',
        tip: 'Entra a un canal de voz donde Timmy pueda conectar y hablar.'
    },
    {
        id: 'eventos', title: 'Eventos',
        description: 'Programa eventos de Discord para un canal de voz o un lugar externo.',
        permissions: ['CreateEvents', 'Connect'], guide: '/guia#agenda', command: '/server evento',
        tip: 'Revisa la hora y el destino antes de publicar el evento.'
    },
    {
        id: 'multimedia', title: 'Multimedia',
        description: 'Crea GIF, quita fondos uniformes y convierte imágenes o videos adjuntos.',
        permissions: ['AttachFiles'], guide: '/commands?cmd=media', command: '/media',
        tip: 'Adjunta un archivo al comando y elige el formato o efecto.'
    }
];

function selectedModules(ids) {
    const selected = new Set(ids);
    const result = modules.filter(({ id }) => selected.has(id));
    if (result.length !== selected.size) throw new RangeError('El módulo seleccionado no existe.');
    return result;
}

function readModules(params) {
    return selectedModules(params.getAll('modulo')).map(({ id }) => id);
}

function permissionMask(moduleIds = []) {
    const requested = [...basePermissions, ...selectedModules(moduleIds).flatMap(module => module.permissions)];
    return requested.reduce((mask, permission) => mask | P[permission], 0n);
}

function discordInvite(baseURL, moduleIds) {
    const invite = new URL(baseURL);
    invite.searchParams.set('permissions', permissionMask(moduleIds).toString());
    invite.searchParams.set('scope', 'bot applications.commands');
    return invite.href;
}

module.exports = { readModules, permissionMask, discordInvite, basePermissions, permissions, modules };
