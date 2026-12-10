# Timmy Voice AI · Etapa 3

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

`VOICE_AI_ENABLED=true` habilita el motor de voz de la instancia. El permiso para cada servidor se configura en Timmy Voice Control. La web usa el OAuth de Discord existente. El motor reutiliza `OPENAI_API_KEY` y exige el volumen persistente de Railway o el directorio local configurado en `VOICE_AI_LEDGER_DIR`. `VOICE_AI_TESTING` aplica el dólar acumulado por defecto. En el proyecto temporal de Railway el modo de pruebas es obligatorio.

Para usar el detector experimental, el Dockerfile principal admite `VOICE_AI_INSTALL_WAKE=1`. Configura `VOICE_AI_WAKE_MODEL=/opt/vosk-model-small-es-0.42` y `VOICE_AI_WAKE_PYTHON=/opt/wake-worker/bin/python`. El botón funciona con la imagen básica. La rama conserva el contenedor de comprobaciones de la etapa 1 como configuración Railway.

La etapa 1 verificó voz desde celular y el creador eligió Echo. La etapa 2 verificó por regresión que una intervención larga se recorta sin cerrar la sesión. La etapa 3 prueba adicionalmente los cuatro modos, la revocación de roles durante captura, la retirada de consentimiento, el aislamiento entre participantes y servidores, la persistencia, la seguridad del panel, las reservas de presupuesto y la coordinación con los otros motores de voz. La validación en Discord desde PC y una prueba real con varios participantes quedan pendientes. La etapa 3 se verificó localmente, sin nuevas solicitudes a OpenAI ni despliegues.

Pasaron `npm run check`, `npm run doctor` y **597 pruebas** en `npm test`. Se repitieron 38 pruebas de comandos, presupuesto, sesiones y web en un contenedor Node 24 Bookworm sin red. Las pruebas web cubrieron cuentas ajenas, falta de CSRF, origen ajeno, selección de roles de otro servidor y cierre de sesión durante una escritura pendiente.
