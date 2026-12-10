# Timmy Voice AI · Etapa 1

Evaluación del 10 de diciembre de 2026. La base de `timmy/voice-ai` es el commit `d1449654013242f72a1349cd420270c4d097b95f`. El código de la prueba está aislado bajo `spike/voice-ai/`. La configuración de Railway de esta rama selecciona el Dockerfile de la prueba.

## Exitosas

- `npm run check` revisó 121 archivos del bot. `npm run doctor` verificó Node 24.22.3, `@discordjs/voice` 0.19.2, `opusscript` 0.0.8, `@snazzah/davey` 0.1.12 y FFmpeg/FFprobe. Pasaron **527 pruebas**, incluidas las 512 del repositorio base y 15 de la prueba aislada.
- El despliegue `432a77ae-3ccb-4d64-bf2a-7360a6035216` en el servicio temporal `timmy-voice-ai-spike` de `content-solace` terminó en `SUCCESS` en `iad`. El log registra `nativeDave=KEY_PACKAGE_OK`, Node 24.22.3, x64. La VM se detuvo después de ejecutar el chequeo. Un contenedor local con red desactivada y sistema de archivos de solo lectura produjo el mismo resultado. La creación local del paquete de claves comprueba el binario DAVE, mientras que la negociación con Discord necesita el bot de pruebas.
- La conversión PCM → Opus → PCM procesó los 48.000 fotogramas de un tono generado en memoria. Las pruebas de sala comprueban la identidad única del creador, la exclusión de terceros y la verificación del protocolo DAVE negociado mediante un estado simulado.
- Las pruebas del coordinador simulan Voice AI, música local, Lavalink y radio. Protegen la conexión desde la adquisición hasta las confirmaciones de salida de Discord y cierre del motor. También comprueban callbacks tardíos y concurrencia entre servidores. La integración con las rutas de música existentes es trabajo posterior.
- El WebSocket simulado verifica dos sesiones con el mismo texto breve en español y voces `cedar` y `echo`. El registro SQLite guarda modelo, voz, fecha, tokens, reservas y coste estimado. La prueba inspecciona los archivos SQLite/WAL y confirma que las frases, bytes de audio y la llave de prueba permanecen fuera de ellos. La reserva de $0.10 por intento antecede a la apertura del WebSocket. El límite de la etapa es $1 y las reservas inciertas se conservan tras reiniciar. Gasto real de OpenAI en estas comprobaciones: **$0.00**.

## Fallidas y corregidas

- El primer despliegue tomó el Dockerfile general porque Railway priorizó el `railway.json` del repositorio. La imagen no incluía la prueba y el arranque falló. El siguiente despliegue eligió el Dockerfile de la prueba mediante la configuración de la rama y completó el chequeo nativo.
- La construcción local del Dockerfile recibió `SELF_SIGNED_CERT_IN_CHAIN` de npm bajo el proxy del entorno. El mismo Dockerfile construyó correctamente en Railway. La comprobación local del binario se repitió en `node:24.22.3-bookworm-slim` con las dependencias del checkout montadas en modo de solo lectura.

## Detección de «Oye, Timmy»

La detección se ejecutó en RAM con [un corpus sintético reproducible](wake-notes.md). Los 85 negativos incluyen muchas frases fonéticamente próximas al disparador. Las tasas sirven para comparar configuraciones bajo estrés. La precisión con Brian, sus micrófonos y el audio de Discord necesita medición aparte.

| Variante Vosk | Disparos correctos | Falsos disparos | Resultado |
|---|---:|---:|---|
| Gramática restringida y parciales estables | 48/48 | 56/85 | Falla por falsos disparos |
| Gramática con frases de contraste y parciales estables | 45/48 | 21/85 | Falla por falsos disparos. Latencia p95 de 415 ms después de la frase y 136 MiB de RSS |
| Gramática abierta y parciales estables | 2/48 | 0/85 | Falla por baja sensibilidad |
| Whisper Tiny multilingüe, ventanas de 1,4 y de 1,8 s | 1/48 en cada ventana | 0/85 | Falla por baja sensibilidad. Pico de 238 MiB de RSS |

La traza con la telemetría de ONNX desactivada confirmó que los ensayos sintéticos no abrieron archivos regulares en modo escritura. Los modelos se cargaron de archivos locales y el audio se procesó en RAM.

## Pendientes y cómo realizar las pruebas reales

### Discord y Railway

1. Crear una aplicación en el [Portal de desarrolladores de Discord](https://discord.com/developers/applications) e invitar su bot a un servidor de pruebas. Crear un canal de voz normal con `Ver canal` denegado a `@everyone`. Dar al bot y a Brian acceso al canal y conceder al bot `Ver canal`, `Conectar`, `Hablar` y `Enviar mensajes`.
2. En el [servicio temporal](https://railway.com/project/ef724dec-f708-42cd-bfb2-e130b9057705/service/67846a42-bd73-450e-8805-5ba9d53fab9e?environmentId=df9c91db-3924-4fe5-99a5-730903ee40db), guardar `VOICE_SPIKE_DISCORD_TOKEN` como secreto y añadir `VOICE_SPIKE_APP_ID`, `VOICE_SPIKE_GUILD_ID` y `VOICE_SPIKE_CHANNEL_ID`. `content-solace` usa la etiqueta predeterminada `production` para su entorno vacío de pruebas. Es un proyecto independiente del que ejecuta Timmy en producción.
3. Para una sesión coordinada, Brian entra al canal. Activar `VOICE_SPIKE_ENABLE=true` y ejecutar `node spike/voice-ai/discord.js` como comando de inicio del servicio temporal. La prueba se detiene al reunir evidencia de transporte o al llegar a su tiempo límite. El bot publica el aviso antes de admitir audio y recibe únicamente la pista de Brian. Repetir desde Discord de escritorio y desde el celular.
4. Registrar la versión de DAVE negociada, tiempo hasta conexión, primeros paquetes de señal y reproducción. Brian confirma de oído el tono. Probar salida o ingreso de un tercero y verificar el corte de recepción. El estado `Playing` por sí solo demuestra despacho local, así que la confirmación de oído forma parte de la validación.

### OpenAI Realtime con la clave existente

La comparación usa un turno de texto deliberadamente breve, con salida de audio en RAM. Así se mide el acceso y la primera respuesta con Cedar y Echo. La conversación bidireccional, interrupción por voz, latencia extremo a extremo y validación de contexto quedan para una prueba conectada al transporte de Discord.

En una terminal aislada con Node 24, `npm ci` y `ffplay`, inicializar el registro una sola vez y usar la variable `OPENAI_API_KEY` ya configurada. Si se introduce manualmente, usar entrada oculta en la terminal. Guardar el registro para que los intentos siguientes consuman del mismo tope y el gasto de la prueba se descuente de los $20 mensuales.

```bash
export TIMMY_VOICE_PROBE_DATA_DIR="$HOME/.local/state/timmy-voice-ai-stage1"
mkdir -p -m 700 "$TIMMY_VOICE_PROBE_DATA_DIR"
node spike/voice-ai/realtime-cli.js --init-ledger
read -rsp 'OPENAI_API_KEY: ' OPENAI_API_KEY
printf '\n'
export OPENAI_API_KEY
TIMMY_VOICE_PROBE_ENABLED=1 node spike/voice-ai/realtime-cli.js --listen
unset OPENAI_API_KEY
```

Usar `--measure` para métricas sin reproducción. `--status` consulta el registro sin conexión a OpenAI. Confirmar la voz recibida y valorar dicción y naturalidad de ambas con el mismo texto. Los logs incluyen tiempos, tokens y coste estimado. La medición de almacenamiento con sesiones reales todavía está pendiente.

## Continuación de la etapa 1

El servicio temporal cuenta con un volumen de 100 MB en `/data`, autorizado para conservar el registro acumulado entre despliegues. Los modos de conversación y comparación validan el proyecto, entorno y servicio exactos de `content-solace`, además de exigir ese montaje. El ledger se inicializa una sola vez y bloquea cada llamada sin reserva. El tope acumulado de $1 sigue incluido en los $20 mensuales de voz.

### Preparación del bot temporal

1. Crea una aplicación en el [Portal de desarrolladores de Discord](https://discord.com/developers/applications). Copia el **Application ID** desde **General Information**. Genera el token en **Bot** y guárdalo directamente como secreto de Railway.
2. Instala el bot en un servidor de pruebas mediante **Guild Install**, con los scopes `bot` y `applications.commands`. En un canal de voz normal, deniega **Ver canal** a `@everyone`. Permite que entre la cuenta creadora. Concede al bot **Ver canal**, **Conectar**, **Hablar** y **Enviar mensajes**.
3. Activa **Modo desarrollador** en Discord → Ajustes → Avanzado y copia los ID del servidor y del canal. Configura las variables en el [servicio temporal](https://railway.com/project/ef724dec-f708-42cd-bfb2-e130b9057705/service/67846a42-bd73-450e-8805-5ba9d53fab9e). Usa `VOICE_SPIKE_DISCORD_TOKEN` (secreto), `VOICE_SPIKE_APP_ID`, `VOICE_SPIKE_GUILD_ID` y `VOICE_SPIKE_CHANNEL_ID`. Para Realtime añade la clave existente como secreto `OPENAI_API_KEY`. Comunica solo que las variables quedaron listas.
4. Ejecuta `node spike/voice-ai/discord.js --init-ledger` una vez para iniciar el ledger vacío del laboratorio. Con el creador en el canal y `VOICE_SPIKE_ENABLE=true`, ejecuta `node spike/voice-ai/discord.js` para la prueba DAVE sin coste de API. Confirma señal de micrófono y que se oye el tono en cada dispositivo.
5. Ejecuta `node spike/voice-ai/discord.js --compare` para escuchar Cedar y Echo en Discord con la misma frase. Registra la preferencia de oído. El bot mide el tiempo hasta el primer audio, duración de la muestra, tokens y coste estimado.
6. Ejecuta `node spike/voice-ai/discord.js --conversation` y pulsa **Activar Timmy**. Espera el aviso de escucha. Haz una pregunta breve y vuelve a hablar mientras Timmy responde. Verifica que el audio se detiene y que el siguiente turno responde a tu intervención. Opcionalmente prueba `VOICE_SPIKE_WAKE_ENABLED=true` y di «Oye, Timmy». Espera el aviso antes de dictar la pregunta. La frase sigue siendo experimental y el botón está disponible como alternativa.

En Railway, el operador puede seleccionar la misma prueba con `VOICE_SPIKE_MODE` usando `init-ledger`, `budget-status`, `tone`, `compare` o `conversation`. Fuera de una prueba coordinada, `runtime-check` mantiene el servicio en un chequeo de dependencias de una sola ejecución.

El modo de conversación abre Realtime solo después de la activación. La prueba acota la sesión a tres turnos y 45 segundos, sin transcripción auxiliar. Perder una respuesta final conserva su reserva como uso pendiente. El contenedor descarta el audio al terminar. En caso de interrupción se detiene el reproductor, se vacía la cola y se informa a Realtime del tiempo de audio que salió del reproductor. Los tiempos del reproductor no sustituyen la confirmación de oído desde Discord.

### Resultados de la continuación

- **Exitosas.** Pasaron las 546 pruebas de Node, incluidas 34 de voz. Las pruebas del botón rechazan a terceros y a mensajes caducados. Las simulaciones de Realtime verifican el corte, el truncado, el descarte de audio tardío y la liquidación tras cancelar. Pasaron cuatro pruebas de Python del detector.
- **Activación experimental.** En el corpus independiente de 481 muestras sintéticas, los falsos positivos bajaron de 158 a 26 entre 385 negativos al comparar ambas variantes al final del habla. Los aciertos bajaron de 85 a 63 entre 96 activaciones. La demora p95 tras la frase fue de 1,44 s, con 85 ms de CPU por entrada y un pico de 133 MiB. El botón queda como método predeterminado. [Datos y reproducción](wake-notes.md)
- **Runtime en Railway.** La imagen del commit `be3d651` compiló en `iad` con Vosk, el modelo español validado por SHA-256 y las dependencias Node. El proceso Python emitió `ready` durante la construcción. El despliegue aislado completó el chequeo DAVE sin conectarse a Discord.
- **Persistencia en Railway.** El primer intento de inicialización recibió `EACCES` en el volumen. El arranque del commit `68509f7` ajusta la propiedad del montaje aprobado y baja de privilegios antes de ejecutar Node. Un despliegue inicializó SQLite y un segundo lo abrió desde el mismo volumen. Ambos registraron $0 confirmados, $0 reservados y $1 disponible. El servicio volvió al modo de chequeo.
- **Pendientes.** Recepción y reproducción reales en Discord desde ambos dispositivos, autenticación y comparación Cedar/Echo en OpenAI, e interrupción audible en una conversación. Las pruebas automatizadas usaron simulaciones. Gasto efectivo de API en esta revisión: **$0.00**.

## Primera ejecución con credenciales del laboratorio

`Only She` inició sesión en el Gateway de Discord con la aplicación configurada. El despliegue anterior ejecutaba solo `runtime-check`, que carga DAVE y se cierra sin iniciar sesión. Se activó `tone` en el servicio temporal. El controlador verificó que el canal configurado era de voz normal y privado, y esperó hasta dos minutos sin abrir el micrófono. El primer intento se cerró porque el canal seguía vacío. En el intento siguiente detectó al creador, negoció **DAVE v1**, recibió y decodificó **12 paquetes con señal** y envió el tono. El despacho del tono comenzó **88 ms** después de preparar la prueba de audio. Queda pendiente confirmar de oído el tono e identificar el dispositivo utilizado.

OpenAI aceptó la clave del servicio temporal para `gpt-realtime-2.1-mini`. La primera solicitud de Cedar devolvió uso facturable y una respuesta que la prueba clasificó como incompleta. Se acortó la frase y se acotó la salida a 320 tokens, dentro de la misma reserva por intento. Cedar y Echo completaron el segundo ensayo desde Railway. La prueba consumió los fragmentos PCM en RAM, sin reproducirlos por Discord.

| Voz | Primer fragmento | Duración del audio | Coste estimado de la muestra completa |
|---|---:|---:|---:|
| Cedar | 501 ms | 3,35 s | $0.0014756 |
| Echo | 613 ms | 2,55 s | $0.0012516 |

En una segunda prueba, el bot envió ambas muestras al reproductor del canal bajo DAVE v1. Cedar entregó su primer fragmento en **468 ms** y generó **2,80 s** de audio. Echo lo entregó en **396 ms** y generó **3,05 s**. Cada pasada invirtió el orden de latencia observado desde Railway, de modo que estas observaciones individuales sirven para verificar el flujo y momento de la prueba. La preferencia auditiva queda pendiente de confirmación del creador.

La primera conversación real se activó con el botón. El primer turno empezó a devolver audio 481 ms después de la solicitud de respuesta. Una intervención detuvo el reproductor, truncó la salida a **80 ms** de audio despachado y canceló la respuesta en OpenAI. El turno siguiente terminó correctamente, con el primer audio en 345 ms. El límite de seis segundos cerró la sesión durante el tercer turno. El ajuste posterior recorta las intervenciones a ocho segundos y conserva la sesión. La prueba local verifica que no se crea otra reserva ni se empieza a responder hasta que cesa la intervención.

La segunda conversación, con Echo y activada también mediante el botón, completó sus tres turnos y llegó al cierre previsto. Se comprobó una segunda variante de la interrupción, con la generación ya finalizada y audio aún en reproducción. Timmy cortó la salida tras **2,32 s** de los 4,85 s generados y procesó la respuesta siguiente. El primer audio de los tres turnos llegó en 432, 425 y 460 ms desde cada solicitud de respuesta.

El registro acumuló **$0.0181716 de coste estimado**, **$0.10 en reserva conservadora del turno sin cierre contable** y **$0.8818284 disponibles** tras las dos conversaciones. Todas las solicitudes usaron el volumen del laboratorio.

La pasada `wake-check` validó la frase en Discord sin abrir un WebSocket de OpenAI. El detector emitió `WAKE_DETECTED` con **31 paquetes con señal** y **700 ms** de demora según el reloj PCM de Vosk. Es una detección real con la voz del creador. El corpus sintético independiente conserva su utilidad para medir la sensibilidad y los falsos positivos en condiciones variadas. Al terminar, el servicio temporal volvió a `VOICE_SPIKE_MODE=runtime-check` con la captura deshabilitada.

El creador confirmó que las pasadas se hicieron desde celular y que escuchó correctamente ambas voces. Eligió Echo como predeterminada. La validación desde PC queda pendiente. El diseño modular de la etapa 2 se documenta en [Voice AI](../../docs/VOICE_AI.md).
