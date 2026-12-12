'use strict';

const { DEFAULT_TEMPLATE } = require('./templates');

const initialTemplates = {
    welcome: DEFAULT_TEMPLATE,
    goodbye: '{embed}$v{description: {user.name} salió de {guild.name}.}$v{thumbnail: {user.avatar}}$v{footer: Quedamos {guild.count} miembros}'
};

const greetingDesigns = [
    { value: 'current', label: 'Diseño actual', description: 'Usa el diseño guardado en el canal o el clásico de Timmy.' },
    {
        value: 'card', label: 'Tarjeta', description: 'Avatar, color y contador de miembros.',
        welcome: '{message: ¡Hola, {user.mention}!}$v{embed}$v{title: Te damos la bienvenida}$v{description: Ya formas parte de **{guild.name}**. Nos alegra verte aquí.}$v{color: #a894f4}$v{thumbnail: {user.avatar}}$v{field: Miembros && {guild.count} && true}',
        goodbye: '{embed}$v{title: Hasta pronto, {user.name}}$v{description: Gracias por haber sido parte de **{guild.name}**.}$v{color: #807fbc}$v{thumbnail: {user.avatar}}$v{field: Miembros && {guild.count} && true}'
    },
    {
        value: 'compact', label: 'Compacto', description: 'Un embed de una línea con el nombre del servidor.',
        welcome: '{embed}$v{description: 👋 ¡{user.name} se unió a **{guild.name}**!}$v{color: #74beab}',
        goodbye: '{embed}$v{description: 👋 {user.name} se despidió de **{guild.name}**.}$v{color: #b4a7c5}'
    },
    {
        value: 'text', label: 'Solo texto', description: 'Un mensaje breve sin tarjeta.',
        welcome: '¡Bienvenido a **{guild.name}**, {user.mention}!',
        goodbye: '¡Hasta luego, **{user.name}**! Gracias por estar en {guild.name}.'
    }
];

module.exports = { greetingDesigns, initialTemplates };
