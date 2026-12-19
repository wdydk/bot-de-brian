# Timmy Voice AI

Timmy Max usa `gpt-realtime-2.1-mini` y Echo para las conversaciones. Su personalidad se inspira en L de Death Note. Habla con calma, humor seco y concisión, distingue hechos de hipótesis y suposiciones y pide aclaraciones ante contradicciones. Reconoce a Brian como su creador y sensei mediante su identidad de Discord. Empieza en español y se adapta al idioma del interlocutor.

## Timmy Voice Control

El apartado privado vive en `/creator/voice`. El enlace aparece al creador global tras iniciar sesión. El servidor verifica la identidad con Discord en cada petición y comprueba el origen, el token CSRF y la sesión en cada mutación. La autorización usa el ID del creador de Timmy. Los permisos administrativos de Discord, la propiedad del servidor y el acceso a otros paneles quedan fuera de esta regla.

El cuadro de control muestra los servidores en los que está Timmy. Cada servidor tiene su modalidad, múltiples IDs de roles, múltiples canales de voz y un tope mensual de hasta $20. El panel muestra sesiones, consumo por servidor y por usuario, reservas pendientes y uso histórico sin atribuir. El creador puede desconectar una sesión o activar la pausa de emergencia para todos los servidores. La configuración y la pausa se conservan con el almacén existente de Timmy, sea local o Supabase.

| Modalidad | Quién puede optar por participar en los canales autorizados |
|---|---|
| Desactivado | Nadie. Es el valor inicial de cada servidor. |
| Solo creador | Exclusivamente Brian. |
| Roles autorizados | Miembros con al menos uno de los roles seleccionados. También se exige el rol a Brian para participar en este modo. |
| Público | Miembros del servidor presentes en el canal de voz autorizado. |

Los IDs de roles y canales se validan contra el servidor seleccionado. El modo por roles requiere al menos un rol y las modalidades activas requieren al menos un canal de voz normal. Se excluye `@everyone` del selector de roles. Los ajustes de una instalación de etapa 2 quedan desacoplados de estas autorizaciones. El creador decide qué servidores habilitar mediante el panel.

## Sesiones, consentimiento e interrupciones

Al empezar a hablar o interrumpir una respuesta, Timmy busca al menos 120 ms de señal en una ventana de 200 ms. Conserva el inicio en memoria para incluir la primera sílaba. Descarta los picos aislados antes de enviar audio o reservar presupuesto. Tras la última señal espera un segundo de silencio antes de solicitar la respuesta. Si sigues hablando durante esa pausa, el reloj vuelve a empezar. Si detecta un sonido justo al cumplirse el segundo, dedica hasta 200 ms a comprobar si estás retomando la frase. El tiempo que tarda OpenAI en generar la voz se suma a esa espera.

`/voice join` conecta al canal en el que está el solicitante si su acceso es válido, publica el aviso y presenta **Activar Timmy**. Cada usuario elegible acepta por separado. Sin aceptación, Timmy permanece sin suscripción a esa pista. El participante puede retirar el consentimiento con el botón o `/voice leave`. El creador puede cerrar toda la sesión. Si se habilita «Oye, Timmy», otro botón permite aceptar el detector local. En ese modo, el audio se envía a OpenAI a partir de la detección, con una comprobación de permisos previa.

El aviso muestra cuándo hay escucha o detección local y a quién corresponde el turno. Informa que las respuestas de Timmy se escuchan en el canal, incluidos quienes asisten sin participar. La autorización se revalida al iniciar, cuando llega audio y cuando cambian el rol, la pertenencia al servidor, la sala o la política. Si se revoca el acceso, se elimina la suscripción, se cierra el contexto de ese participante y se descarta su salida en cola.

Timmy usa un contexto Realtime independiente por participante y servidor. Cada canal tiene un turno de conversación a la vez. La persona que tiene el turno puede interrumpir la respuesta, y Timmy trunca lo que quedó sin reproducir. El turno de otro participante comienza cuando se libera el anterior. La voz no dispone de herramientas ni permisos de moderación. Una instancia admite hasta tres salas simultáneas, cuatro participantes con consentimiento por sala, ocho contextos Realtime y dos detectores locales. La conversación sigue disponible entre turnos mientras los participantes conservan su consentimiento, hay presupuesto y el servicio está activo. Los 60 segundos de inactividad predeterminados empiezan cuando terminan el habla y la reproducción. Cada intervención admite hasta 30 segundos antes del recorte, y las respuestas admiten hasta 1,024 tokens de salida con un límite defensivo de 45 segundos de audio en memoria.

Voice AI comparte la titularidad de la conexión de Discord con música, Lavalink y radio. La titularidad permanece durante el cierre aunque el creador cambie la política. Los servidores conservan conexiones independientes. Los comandos y configuraciones previos de Timmy siguen disponibles.

| Comando | Función |
|---|---|
| `/voice join` | Conecta al canal autorizado y abre el aviso de consentimiento. |
| `/voice leave` | Retira la participación propia. El creador puede cerrar la sesión. |
| `/voice settings` | Muestra Echo y los ajustes de idioma e inactividad. Solo el creador puede editar esos ajustes. |
| `/voice status` | Muestra el estado de la sesión. |
| `/voice usage` | El participante autorizado ve su consumo. El creador ve además los presupuestos globales y del servidor. |

## Presupuesto y datos

SQLite conserva el registro `realtime-probe-usage.sqlite`. La migración es aditiva y mantiene el gasto y las reservas de etapas anteriores. Las entradas históricas sin ID de servidor o usuario siguen contando para los topes global y de pruebas. Se muestran como uso sin atribuir. Las entradas nuevas se vinculan al servidor y al participante antes de enviar audio.

Una misma transacción comprueba el tope **global de $20 por mes UTC**, el tope **acumulado de $1 durante pruebas** y el límite del servidor. Cada turno acotado reserva $0.10. Cuando llega el consumo de Realtime, el registro liquida esa reserva una vez. Una reserva sin resultado fiable se mantiene incluso al cambiar de mes. Los importes se estiman conservadoramente con las tarifas sin caché. Si falta el registro persistente o falla la transacción, Voice AI bloquea los turnos.

El bot procesa el audio en memoria. El registro persistente contiene ajustes, IDs de atribución, marcas de tiempo, cantidades de tokens e importes. Timmy excluye audio, transcripciones y texto de conversación del registro y de los logs. La retención del proveedor sigue la [política de datos de Realtime de OpenAI](https://developers.openai.com/api/docs/guides/your-data).

## Operación y validación

Al arrancar, `VOICE_BUDGET_READY` indica que el saldo global cubre la reserva de otro turno. Antes de entrar a un canal nuevo y al activar la voz, Timmy también comprueba el saldo del servidor. Los códigos `VOICE_BUDGET_TRIAL`, `VOICE_BUDGET_MONTHLY` y `VOICE_BUDGET_GUILD` identifican el límite que impide continuar. El creador puede revisar el desglose en `/voice usage`. El importe reservado incluye turnos pendientes de confirmación y se descuenta del saldo disponible.

Si **Activar Timmy** falla, el aviso privado distingue problemas de presupuesto, acceso a OpenAI y conexión. Los avisos de cierre de sala distinguen cambios de canal, permisos de Discord, pausa global e inactividad. Los diagnósticos de activación solo registran códigos conocidos y omiten el texto del proveedor.

`VOICE_AI_ENABLED=true` habilita el motor de voz de la instancia. El creador elige el modo y los canales para cada servidor en `/creator/voice` mediante el OAuth de Discord. Timmy registra `/voice` en los servidores habilitados. El motor reutiliza `OPENAI_API_KEY` y exige el volumen persistente de Railway o el directorio local configurado en `VOICE_AI_LEDGER_DIR`.

`VOICE_AI_TESTING=true` aplica el límite inicial acumulado de 1 USD. En modo mensual, `VOICE_AI_TESTING=false` aplica el límite global de 20 USD al mes y el límite configurado por servidor. El piloto y el bot principal tienen registros separados.

En un volumen nuevo, `VOICE_AI_INITIALIZE_LEDGER=true` permite el primer arranque con un registro vacío. El arranque emite `VOICE_LEDGER_INITIALIZED` si lo crea y `VOICE_READY` cuando el motor está disponible. Retira la opción de inicialización al verificar el arranque. Un marcador persistente bloquea la recreación si posteriormente falta el registro. Si aparece `VOICE_LEDGER_UNAVAILABLE`, revisa el volumen y restaura el registro antes de reactivar la voz.

El botón **Activar Timmy** funciona con la imagen básica. Para el detector experimental, el Dockerfile admite `VOICE_AI_INSTALL_WAKE=1`. Configura `VOICE_AI_WAKE_MODEL=/opt/vosk-model-small-es-0.42` y `VOICE_AI_WAKE_PYTHON=/opt/wake-worker/bin/python`.
