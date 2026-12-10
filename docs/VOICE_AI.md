# Timmy Voice AI · Etapa 2

Timmy conserva el contexto mientras la sesión está abierta. Usa `gpt-realtime-2.1-mini` y Echo, con una personalidad serena y precisa inspirada en Genos. Reconoce al creador como su sensei, empieza en español y adapta la conversación al idioma que use el creador. El botón **Activar Timmy** es el método principal. «Oye, Timmy» requiere habilitar el detector local y activar la opción desde Discord.

## Comandos del piloto

| Comando | Acción |
|---|---|
| `/voice join` | Entra en el canal privado autorizado y coloca el aviso con el botón. |
| `/voice leave` | Cierra la conversación, detiene la captura y desconecta a Timmy. |
| `/voice settings` | Consulta o guarda la voz, el idioma preferido, la inactividad y la activación experimental. Se aplican al conectar la siguiente sesión. |
| `/voice status` | Muestra el estado de la conexión y la voz activa. |
| `/voice usage` | Muestra consumo estimado, reservas y saldo mensual. Durante las pruebas muestra además el saldo acumulado de $1. |

El comando se registra en el servidor piloto y comprueba el ID exacto del creador. Las respuestas de los comandos son privadas. El aviso de captura se publica en el chat del canal de voz antes de abrir la recepción. La aplicación cierra la sesión si el creador abandona el canal, entra otra persona, se pierde la conexión o se elimina el aviso. El tiempo inicial de inactividad es de 60 segundos. La espera sin activar el botón expira a los tres minutos, o 90 segundos en pruebas.

El audio se mantiene en memoria para decodificación, reproducción y detección. Las reservas y los ajustes se conservan de forma persistente. El historial de voz queda dentro de la sesión Realtime y se descarta al cerrarla. Los registros de Timmy contienen códigos y métricas, sin audio, transcripciones ni texto de conversación. La retención del proveedor sigue su [política de datos de Realtime](https://developers.openai.com/api/docs/guides/your-data).

## Conexión y presupuesto

Voice AI, música local, Lavalink y radio comparten un único propietario de la conexión por servidor piloto. El relevo espera tanto la salida de Discord como la finalización del transporte anterior. Lavalink también confirma el borrado de su reproductor. Las solicitudes simultáneas se rechazan mientras otro motor usa la conexión o está cerrándola.

El registro reutiliza `realtime-probe-usage.sqlite`. En Railway se abre en el volumen persistente. El nuevo esquema conserva los registros de la etapa 1 y controla de forma transaccional el tope de $20 por mes UTC y el dólar acumulado durante las pruebas. Antes de enviar audio, reserva $0.10 por turno acotado. La liquidación es idempotente y las reservas con uso desconocido siguen retenidas incluso al cambiar de mes. Los importes de consumo usan estimaciones conservadoras con las tarifas sin caché. Si el registro no está disponible, la voz se bloquea y las otras funciones siguen disponibles.

El piloto admite hasta 20 segundos de entrada por turno. Al alcanzar el límite, el bot conserva la parte admitida, espera el fin efectivo del habla y procesa la intervención recortada con la misma reserva. Se descarta el audio de una respuesta interrumpida que todavía no salió por Discord. El modo de pruebas conserva el límite de tres turnos, 45 segundos de conversación y ocho segundos de entrada por turno.

## Configuración para una validación autorizada

- `VOICE_AI_ENABLED=true`, `VOICE_AI_GUILD_ID` y `VOICE_AI_CHANNEL_ID` habilitan el piloto en un canal de voz normal, privado y exclusivo del creador. El bot necesita `Ver canal`, `Conectar`, `Hablar` y `Enviar mensajes` en ese canal.
- `OPENAI_API_KEY` reutiliza el secreto del servicio. `VOICE_AI_TESTING` aplica el tope acumulado de $1 por defecto. El proyecto de laboratorio conserva ese modo incluso si recibe `VOICE_AI_TESTING=false`.
- `RAILWAY_VOLUME_MOUNT_PATH` identifica el volumen que ya contiene el registro. `VOICE_AI_LEDGER_DIR` selecciona un directorio de registro existente en local. Para un registro nuevo en un entorno autorizado, `initializeVoiceBudget(ruta)` de `src/voice-ai/budget.js` inicializa el archivo de forma exclusiva y rechaza sobrescribirlo.
- Para la frase experimental, el Dockerfile principal admite `VOICE_AI_INSTALL_WAKE=1` como argumento de construcción. Configura `VOICE_AI_WAKE_MODEL=/opt/vosk-model-small-es-0.42` y `VOICE_AI_WAKE_PYTHON=/opt/wake-worker/bin/python`. El botón funciona con la instalación base.

El Dockerfile de la raíz arranca Timmy Max con el módulo integrado. La configuración Railway de esta rama conserva el contenedor de comprobaciones de la etapa 1. No se desplegó la etapa 2. El creador confirmó la recepción de Cedar y Echo en el celular durante la etapa 1 y eligió Echo. La validación desde PC y la comprobación en Discord del flujo modular siguen pendientes.

## Validación de la etapa 2

Pasaron `npm run check`, `npm run doctor` y las 575 pruebas de `npm test`. Otras 17 comprobaciones se ejecutaron en el contenedor local Node 24 Bookworm sin red. La regresión del turno largo verificó el recorte a 20 segundos, una sola reserva y una respuesta al turno siguiente sin reconectar. Las pruebas cubrieron también la cancelación de respuestas, los cierres de conexión tardíos, el registro de los cinco subcomandos y el tope acumulado compartido con la etapa 1. La etapa 2 no hizo llamadas a OpenAI.
