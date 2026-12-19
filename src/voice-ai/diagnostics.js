'use strict';

const { budgetBlock, RESERVATION_USD } = require('./budget');

// This is only a read. Each turn still requires an atomic reservation.
function checkBudget(ledger, scope) {
    try { return budgetBlock(ledger.totals(scope)); }
    catch { return 'VOICE_LEDGER_UNAVAILABLE'; }
}

const limits = {
    VOICE_BUDGET_TRIAL: 'acumulado de pruebas',
    VOICE_BUDGET_MONTHLY: 'mensual global',
    VOICE_BUDGET_GUILD: 'de este servidor',
    VOICE_DIALOGUE_BUDGET_LIMIT: 'de voz'
};

function budgetMessage(code, creator, showHint = true) {
    if (code === 'VOICE_LEDGER_UNAVAILABLE') return 'No pude comprobar el consumo de voz. La activación está en pausa hasta que se pueda verificar.';
    if (!creator) return 'No hay presupuesto disponible para otro turno de voz. Avísale al creador de Timmy.';
    const hint = showHint ? ' Revisa el saldo disponible y las reservas en `/voice usage`.' : '';
    return `El presupuesto ${limits[code]} no cubre la reserva de $${RESERVATION_USD.toFixed(2)} para otro turno.${hint}`;
}

const connection = 'Se perdió la conexión con OpenAI antes de activar la voz. Vuelve a pulsar **Activar Timmy** en unos segundos.';
const failures = {
    VOICE_DIALOGUE_HTTP_401: 'OpenAI rechazó la credencial de voz. El creador debe revisar la configuración de OpenAI.',
    VOICE_DIALOGUE_HTTP_403: 'OpenAI denegó el acceso al servicio de voz. El creador debe revisar los permisos de la cuenta.',
    VOICE_DIALOGUE_HTTP_404: 'OpenAI no encontró el servicio o el modelo de voz configurado.',
    VOICE_DIALOGUE_HTTP_429: 'OpenAI limitó las solicitudes de voz. Espera un momento. Si se repite, revisa la cuota de OpenAI.',
    VOICE_DIALOGUE_WEBSOCKET: connection,
    VOICE_DIALOGUE_DISCONNECTED: connection,
    VOICE_DIALOGUE_HANDSHAKE_TIMEOUT: 'OpenAI tardó demasiado en iniciar la voz. Vuelve a pulsar **Activar Timmy**.',
    VOICE_DIALOGUE_MODEL_MISMATCH: 'OpenAI respondió con un modelo de voz distinto del configurado.',
    VOICE_DIALOGUE_CONFIG_MISMATCH: 'OpenAI no confirmó los ajustes de voz necesarios para iniciar la sesión.',
    VOICE_DIALOGUE_PROTOCOL: 'No pude completar la configuración de voz con OpenAI.',
    VOICE_DIALOGUE_KEY_REQUIRED: 'Falta configurar la credencial de voz de OpenAI.',
    VOICE_CONTEXT_LIMIT: 'Timmy alcanzó su capacidad de conversaciones simultáneas.',
    VOICE_WAKE_UNAVAILABLE: 'La activación experimental no está disponible. Usa **Activar Timmy**.',
    VOICE_WAKE_LIMIT: 'El detector local está ocupado. Usa **Activar Timmy**.'
};

// Only exact known codes may reach logs. Never echo upstream text or session data.
function activationFailure(error, creator) {
    const code = error?.code ?? error?.message;
    if (typeof code === 'string') {
        if (Object.hasOwn(limits, code) || code === 'VOICE_LEDGER_UNAVAILABLE') return { code, message: budgetMessage(code, creator) };
        if (Object.hasOwn(failures, code)) return { code, message: failures[code] };
    }
    return { code: 'ACTIVATION_FAILED', message: 'No pude iniciar la conversación de voz. Consulta `/voice status` e inténtalo de nuevo.' };
}

module.exports = { checkBudget, budgetMessage, activationFailure };
