'use strict';

const MAX_CONFIGURED_TIMEOUT_MINUTES = 1440;
const MAX_APPEAL_LENGTH = 1000;

const appealStates = new Map([['pending', 'pendiente'], ['accept', 'aceptada'], ['reject', 'rechazada']]);

// Both lists are append-only apart from deletions. Keep insertion order for
// entries that share a timestamp or were saved before timestamps were added.
function moderationList(records, kind) {
    const warnings = kind === 'warnings';
    const newest = [...records].reverse();
    const label = row => warnings
        ? row.id + ' · <@' + row.moderator + '>'
        : row.id + ' · ' + row.kind + ' · ' + (row.appeal ? 'apelación ' + (appealStates.get(row.appeal.status) || row.appeal.status) : 'sin apelación');
    const full = row => label(row) + ' · ' + (row.reason || 'Sin motivo registrado');
    const visible = newest.slice(0, 10);
    const body = visible.map(full).join('\n');
    if (newest.length <= 10 && body.length <= (warnings ? 4000 : 1800)) {
        return { text: body || (warnings ? 'Sin advertencias.' : 'No hay casos nuevos registrados.') };
    }
    const heading = 'Se muestran los ' + visible.length + ' registros más recientes. El archivo incluye todos los motivos.';
    return {
        text: heading + '\n' + visible.map(label).join('\n'),
        files: [{ name: warnings ? 'advertencias.txt' : 'casos.txt', attachment: Buffer.from(newest.map(full).join('\n\n')) }]
    };
}

module.exports = { MAX_CONFIGURED_TIMEOUT_MINUTES, MAX_APPEAL_LENGTH, moderationList };
