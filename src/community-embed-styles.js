'use strict';

const { DEFAULT_MESSAGES } = require('./rewards');

const styles = [
    { value: 'clasico', label: 'Clásico', description: 'Diseño habitual de Timmy' },
    { value: 'compacto', label: 'Compacto', description: 'Una tarjeta breve para seguir la conversación' },
    { value: 'destacado', label: 'Destacado', description: 'Una tarjeta con los datos principales en campos' }
];

const templates = {
    levels: {
        clasico: DEFAULT_MESSAGES.levels,
        compacto: '{embed}$v{message: {user.mention}}$v{title: Nivel {level}}$v{description: {user.name} ya tiene **{xp} XP**.}$v{color: #6676b5}',
        destacado: '{embed}$v{message: {user.mention}}$v{title: ¡Nuevo nivel para {user.name}!}$v{description: Celebramos tu progreso en **{guild.name}**.}$v{field: Nivel actual && {level} && true}$v{field: XP total && {xp} XP && true}$v{thumbnail: {user.avatar}}$v{color: #9b79ff}'
    },
    boosts: {
        clasico: DEFAULT_MESSAGES.boosts,
        compacto: '{embed}$v{message: {user.mention}}$v{title: Gracias por impulsar {guild.name}}$v{description: Gracias, **{user.name}**. {boost.perks}}$v{color: #d879a9}',
        destacado: '{embed}$v{message: {user.mention}}$v{title: ¡{user.name} impulsó el servidor!}$v{description: Tu apoyo hace crecer a **{guild.name}**.}$v{field: Beneficios del boost && {boost.perks}}$v{thumbnail: {user.avatar}}$v{color: #dc75b4}'
    }
};

module.exports = { styles, templates };
