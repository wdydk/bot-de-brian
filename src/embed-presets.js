'use strict';

const embedPresets = [
    {
        name: 'Anuncio', value: 'anuncio',
        source: '{embed}$v{title: Anuncio de {guild.name}}$v{description: Escribe aquí la novedad y qué deben hacer los miembros.}$v{color: #b8a5ff}$v{footer: Equipo de {guild.name}}'
    },
    {
        name: 'Evento', value: 'evento',
        source: '{embed}$v{title: Nombre del evento}$v{description: Cuenta qué se hará en el evento y cómo participar.}$v{color: #459fd7}$v{field: Cuándo && Indica el día, la hora y la zona horaria. && true}$v{field: Dónde && Indica el canal o el lugar. && true}'
    },
    {
        name: 'Reglas', value: 'reglas',
        source: '{embed}$v{title: Reglas de {guild.name}}$v{description: Adapta estas reglas a tu comunidad.}$v{color: #ecad69}$v{field: Respeta a los demás && Evita los insultos y el acoso.}$v{field: Usa cada canal para su propósito && Evita el spam y respeta las indicaciones del equipo.}'
    }
];

module.exports = { embedPresets };
