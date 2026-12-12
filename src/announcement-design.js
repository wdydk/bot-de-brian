'use strict';

const announcementStyles = [
    { value: 'clasico', label: 'Clásico', description: 'El formato habitual de Timmy' },
    { value: 'ficha', label: 'Ficha', description: 'Una tarjeta con los datos en secciones' },
    { value: 'compacto', label: 'Compacto', description: 'Una tarjeta breve con los datos juntos' }
];

function announcementStyle(value) {
    return announcementStyles.some(style => style.value === value) ? value : 'clasico';
}

function compactDetails(description, fields) {
    return [description, fields.map(({ name, value }) => '**' + name + '** · ' + value).join('\n')].filter(Boolean).join('\n\n');
}

module.exports = { announcementStyles, announcementStyle, compactDetails };
