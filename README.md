# Timmy Max v3.3

Timmy recibe a tus miembros, celebra sus niveles y agradece cada boost. También responde preguntas con las reglas y los permisos de tu servidor. Incluye música, tickets y un editor de embeds.

Con Timmy Voice AI puedes hablar con el bot usando la voz **Echo** en canales autorizados. Entra al canal, usa `/voice join` y pulsa **Activar Timmy** en el aviso. El creador habilita los servidores y canales en **Timmy Voice Control**. [Configuración, consentimiento y límites](docs/VOICE_AI.md)

## Sorteos y eventos con Timmy

Un dueño o administrador puede escribir `@Timmy Max créame un giveaway en #giveaway de 5 horas, premio: 5k Robux, ganadores: 2 y anúncialo en #evento`. Selecciona los canales reales al escribir. Timmy muestra ambos destinos antes de **Publicar**. También entiende minutos y días.

Los miembros pulsan **Entrar** y reciben una confirmación privada. Timmy guarda las entradas, el plazo y los resultados en `giveaways.sqlite`. Si se reinicia en mitad del sorteo, retoma el cierre. Sortea personas distintas y actualiza el embed original. El organizador se encarga de entregar el premio.

En la duración de `/giveaway` puedes combinar unidades. Por ejemplo, `1 hora 30 minutos` equivale a `90 minutos`. Si un envío falla y el plazo termina antes de que vuelvas a pulsar **Publicar**, tendrás que preparar otro sorteo.

### Torneos TSB

Si se eliminó el canal original, el dueño puede recuperar el tablero en otro canal con `>tsb torneo trasladar CONFIRMAR`, o cancelar el torneo con `>tsb torneo cancelar CONFIRMAR`. Timmy comprueba la eliminación en Discord. Un error de permisos o de conexión impide trasladarlo.

### Agenda del servidor

Como dueño o administrador, abre `/server evento`. Completa `nombre`, `inicio` y `fin`, y elige un solo destino entre `lugar` y `voz`. Puedes añadir una `descripcion` y elegir un canal en `aviso` para compartir el enlace. Para un canal de voz restringido, usa `/server evento` y deja `aviso` vacío.

Escribe las fechas con su zona horaria, como `2026-12-19T18:00-06:00` o `2026-12-20T00:00Z`. La vista previa muestra las horas según tu zona. Revísala y pulsa **Crear evento**. Los miembros pueden abrir el enlace o buscarlo en **Eventos** y pulsar **Interesado** para recibir una notificación cuando empiece.

Discord inicia y termina automáticamente los eventos con `lugar`. Para uno de voz, inicia el evento desde **Eventos** cuando llegue la hora. Timmy necesita **Crear eventos** en el servidor para un evento con `lugar`. En voz necesita **Crear eventos**, **Ver canal** y **Conectar** en el canal elegido.

Para preparar un anuncio como mensaje, prueba `>ask hazme un evento en #evento diciendo que el torneo TSB empieza el sábado a las 6`.

## Descargar un video de TikTok

Usa `/tiktok` con la opción `enlace` o escribe `>tiktok enlace` para un video público que tengas permiso de descargar. Timmy busca la variante de reproducción sin marca de TikTok de mayor calidad disponible, conserva sus dimensiones y muestra la resolución medida. Si el archivo supera el límite de Discord, busca una variante más pequeña de la fuente. Si no hay una variante adecuada, comparte el enlace oficial de TikTok.

El comando usa el acceso público de TikTok, sin iniciar sesión ni importar cookies. Las marcas que ya forman parte del contenido del video se conservan. La edición de archivos se hace con `/media`.

Si está configurado el respaldo de Apify y TikTok rechaza una descarga con 403, Timmy puede enviar la URL pública del video a Apify. Las reservas de las últimas 24 horas se guardan en `tiktok-apify.sqlite` en el directorio de datos. Se permiten hasta diez solicitudes por base de datos compartida. Si no se puede reservar el consumo, Timmy omite la solicitud de pago. Las reservas del sistema anterior solo existían en memoria.

### Conversión de archivos

Con `/media`, deja en blanco el campo de segundos si quieres conservar la duración del video al comprimirlo o convertirlo a MP4. Se admiten originales de hasta 60 segundos. Para extraer un clip, selecciona entre 1 y 10 segundos. Al convertir a GIF, Timmy avisa si va a limitar el video a los primeros 10 segundos. Se mantienen los límites de tamaño y recursos.

## Primeros pasos con la comunidad

1. El dueño y cualquier miembro con el permiso **Administrador** de Discord pueden usar `/setup` sin un rol adicional de Timmy. La jerarquía de Staff, Server Pro y la creación de paneles de tickets extra siguen reservados al dueño y a los administradores designados en Timmy. En **Inicio rápido** puedes preparar los registros, tickets y bienvenida. El botón **Prefijo** abre el formulario para cambiar cómo empiezan los comandos escritos en el chat.
2. En **Niveles**, configura el aviso y guarda para preparar los cinco roles de recompensa. Los miembros consultan su XP con `/level`. En **Boosts**, elige un canal, escribe los beneficios y selecciona un rol temporal si quieres entregarlo. En **Verificación**, puedes publicar un panel que abre solicitudes en tickets privados.
3. Pulsa **Siguiente** hasta llegar a **Revisión**. Usa **Atrás** para corregir los ajustes y **Guardar** para aplicarlos. Puedes practicar con `>levelmessage test` y `>boostmessage test`.

En **Diseños de embeds** puedes comparar estilos para los registros, tickets, bienvenidas, despedidas, niveles, boosts, verificación, sorteos y avisos de eventos. Guarda el diseño después de revisarlo en privado. Para un anuncio puntual, usa `/embed` y elige un `diseno` como punto de partida.

La web incluye una **Guía rápida** en `/guia` con ejemplos para copiar. Las configuraciones se conservan en el volumen de Timmy. Con niveles activos, la base `timmy-xp.sqlite` guarda la experiencia por servidor y miembro.

## Actualizar desde v3.2

1. En GitHub, integra la actualización en `main` con **Merge pull request → Confirm merge**. Railway construye esa versión si tienes activo el despliegue desde GitHub.
2. En **Deployments → View logs → Deploy Logs**, busca `Timmy Max v3.3 conectado`. La actualización usa el volumen actual y las variables que ya configuraste.
3. Desde la cuenta dueña de la aplicación de Discord, abre el DM de Timmy. Adjunta `emojigg-collection (1).zip`, escribe `>emojis importar` en el mismo mensaje y envíalo. Espera **Listos 22/22 emojis para Timmy**. Puedes repetir la importación si queda alguno pendiente. Usa `>emojis` para ver los dibujos. Son emojis de la aplicación que Timmy puede usar en sus servidores y en DM. Hasta importarlos usa sus equivalentes de teclado.
4. En un servidor que administras, prueba los tres ejemplos de abajo. Envía cada comando como un mensaje separado.

```text
>ask si alguien dice brian dile ola soy yo
>recuerda si alguien dice "hay tarea", reacciona con nerdcat
>ask recuerda que los tryouts son los viernes
```

Escribe **brian** como un mensaje normal. Timmy contesta **ola soy yo**. Con **hay tarea** verás la reacción. La pregunta `>ask ¿cuándo son los tryouts?` usa la nota de este servidor. Las respuestas y reacciones guardadas también funcionan si el proveedor de IA está desconectado. Puedes añadir una respuesta y una reacción para la misma frase.

- Para avisar a alguien, escribe `>recuerda si alguien dice árbitro, dile te llaman @persona` y elige a la persona en el menú de menciones de Discord. Timmy envía la confirmación en silencio. Cuando se activa la regla, solo notifica a los usuarios mencionados en la respuesta guardada. Los roles, `@everyone` y `@here` quedan silenciados. Hay una pausa de cinco segundos entre avisos a la misma persona en el servidor.
- `>recuerda lista` te envía por privado las frases y notas. `>recuerda quitar brian` borra la regla. Para quitar un dato, usa el identificador `nota_…` que Timmy te da al guardarlo.
- Una frase se reconoce como palabras completas, incluso dentro de una oración, con mayúsculas o signos. Si coinciden varias, gana la más larga. Las reglas automáticas ignoran bots, webhooks, DMs y canales de tickets.
- El historial personal de la IA y las notas del servidor son independientes. `>forget` borra el historial de quien lo escribe en ese chat. Las notas y reglas compartidas se guardan y se administran desde cada servidor.

## Configurar la moderación

1. Abre `/setup` de **Timmy Max** dentro del servidor. También puedes escribir `>setup` y pulsar **Abrir configuración**. Solo quien abrió el panel puede usar sus controles.
2. Elige **Moderación**. Timmy lee el ID del dueño y el permiso **Administrador** de Discord. El selector **Comprobar un rol** te muestra si ese rol concede Administrador. Puedes activar o desactivar los baneos para todo el servidor.
3. Pulsa **Siguiente** y elige un canal de registros. Timmy necesita **Ver canal**, **Enviar mensajes** e **Insertar enlaces** allí. En esta pantalla también puedes activar el antispam.
4. Para consultar tu acceso, pregunta `@Timmy Max ¿puedes banear a alguien si te lo pido?`. Para **aplicar** un baneo, menciona al miembro con `@Timmy Max banea a @miembro motivo: spam`. Si omites el motivo, responde al mensaje de Timmy con el motivo o con `cancelar`.

Los baneos por mención, por prefijo y por `/ban` requieren dueño o Administrador. Timmy necesita **Banear miembros** y un rol por encima del objetivo. Si quien solicita el baneo es administrador, su rol también debe estar por encima. Los servidores existentes empiezan con los baneos habilitados. El panel y el comando `>logs` comparten el canal de registros del servidor.

## Etiqueta de servidor

Usa `>userinfo @miembro` para ver la etiqueta pública de una persona y el servidor de origen. El dueño o un administrador puede abrir `/setup` → **Etiqueta de servidor**. Cada servidor empieza con la función apagada. Timmy necesita **Server Members Intent** en el portal de Discord.

1. Elige **Este servidor** o pulsa **Otro servidor** y pega su ID. Puedes copiarlo desde el menú del servidor al activar el modo de desarrollador en Discord. Timmy comprueba el servidor de origen aunque dos etiquetas tengan las mismas letras.
2. Selecciona un rol exclusivo y deja **Sin sanción**. El rol debe estar por debajo de Timmy y carecer de permisos de moderación. Timmy necesita **Gestionar roles**.
3. Pulsa **Vista previa** para consultar cuántas personas muestran la etiqueta. Vuelve al panel y pulsa **Activar**. Timmy da el rol a quienes la muestran y lo retira al ocultarla o cambiarla. También sincroniza los roles asignados a mano.
4. Usa **Pausar** para cambiar la regla o detenerla. Los miembros conservan los roles que tienen al pausar. **Quitar rol** libera el rol para otros módulos.

Timmy revisa a los miembros al activar la regla, al iniciar y cada diez minutos. También intenta sincronizar el rol al entrar y cuando Discord avisa de cambios de etiqueta. Si faltan datos, espera a otra revisión. La protección antirraid puede aplazar las entregas.

**Expulsar** y **Banear** son opcionales y se pueden usar con o sin rol. Selecciona la acción, pulsa **Revisar antes de activar** y lee el recuento antes de confirmar. La regla abarca a miembros actuales y nuevos, incluso si nunca usaron la etiqueta. Timmy necesita el permiso correspondiente y los baneos deben estar habilitados en **Moderación** para usar **Banear**.

- La confirmación caduca en dos minutos. Para activar sanciones, al menos una persona debe mostrar la etiqueta elegida. Si deja de detectarse en todos los perfiles, Timmy suspende las sanciones.
- Se concede al menos una hora desde que se detecta la ausencia y se vuelve a consultar el perfil antes de actuar. El plazo empieza de nuevo si Timmy se reinicia. Cada revisión permite hasta cinco intentos.
- Se excluyen bots, dueño, administradores, personal de moderación, roles reservados y personas protegidas por la jerarquía o la lista de excepciones de Staff. Las sanciones se guardan como casos y aparecen en el canal de registros si está configurado.

## Dar acceso al rol de moderación

Escribe `/access fakepermissions add` en Discord. En **role** elige el rol del menú. En **permissions** pega `manage_messages, moderate_members, manage_nicknames, kick_members`. Puedes hacerlo con el dueño del servidor o una cuenta con Administrador. Los miembros del rol pueden usar los comandos correspondientes de Timmy desde ese momento.

| Permiso dentro de Timmy | Comandos |
| --- | --- |
| `manage_messages` | `purge`, `say`, `snipe`, `editsnipe` (snipe requiere activación) |
| `moderate_members` | `warn`, `warnings`, `clearwarn`, `timeout`, `untimeout` |
| `manage_nicknames` | `nick` |
| `kick_members` | `kick` |
| `manage_channels` | `lock`, `unlock`, `slowmode` |
| `manage_roles` | `role` para roles voluntarios o de bienvenida configurados |

Las delegaciones antiguas de `ban_members` aparecen marcadas como inactivas. Puedes retirarlas con `/access fakepermissions remove`.

Para probar un permiso, alguien del rol puede escribir `>nick @miembro Papu` sobre un miembro de rango inferior. El bot también necesita **Gestionar apodos** y un rol por encima del destinatario. Para usar la versión con barra si Discord la oculta, abre **Ajustes del servidor → Integraciones → Timmy Max → Gestionar**, elige **/nick** y permite ese rol para ese comando. El prefijo `>` ya funciona con la delegación.

Usa `/access fakepermissions list` para consultar los roles. **remove** retira los permisos indicados o todo el acceso de un rol si omites **permissions**. **reset** retira las delegaciones de este servidor. La ayuda de Timmy consulta los roles de cada miembro. Los ajustes del servidor, los tickets y la web de administración siguen requiriendo sus permisos propios.

Los ejemplos de diseño están en [DISENO_Y_EMBEDS.md](DISENO_Y_EMBEDS.md). Para instalar la web por primera vez, consulta [PAGINA_Y_ACTUALIZACION.md](PAGINA_Y_ACTUALIZACION.md).

## Instalar en tu Railway actual

1. Descarga este repositorio desde **Code → Download ZIP** y descomprímelo. Si actualizas mediante un pull request, intégralo en `main` y conserva la conexión existente de Railway.
2. Guarda una copia del repositorio anterior y, si quieres conservar pruebas de tickets, exporta sus transcripciones. No subas el `.env` ni la memoria privada a GitHub.
3. En GitHub, abre `wdydk/bot-de-brian` → **Add file → Upload files**.
4. Sube **el contenido** de la carpeta del proyecto, no el ZIP ni una carpeta que deje `index.js` anidado. Deben quedar `index.js`, `package.json`, `package-lock.json`, `Dockerfile`, `railway.json`, `src/`, `scripts/` y `web/` en la raíz. Sube también los archivos de documentación y `test/` si quieres las pruebas. Actualiza `.gitignore` y `.dockerignore` si el selector oculta esos archivos.
5. Haz un solo commit con todos los cambios. **Reemplazar únicamente index.js no funciona:** ahora usa los módulos de `src/` y dependencias diferentes.
6. En Railway conserva `DISCORD_TOKEN`. Para Sol y Astra usa `OPENAI_API_KEY` con acceso a ambos modelos. Para usar Gemini configura `GEMINI_API_KEY` y `AI_PROVIDER=gemini`. Añade `GUILD_ID` (ID de tu servidor), `PREFIX=>` y `REGISTER_SLASH=true`.
7. Conecta un volumen al servicio con ruta **`/data`**. Railway inyecta `RAILWAY_VOLUME_MOUNT_PATH`. No montes el volumen sobre `/app`, donde está el código.
8. Usa **una sola réplica**. Desactiva Serverless/suspensión si estuviera activo. El Dockerfile instala FFmpeg y FFprobe para el audio, Python 3 para los emojis y una versión fijada del binario oficial de `yt-dlp` para TikTok. El comando funciona con las credenciales de Discord que Timmy ya usa. Para la página de comandos, sigue PAGINA_Y_ACTUALIZACION.md y activa WEB_ENABLED.
9. Comprueba en los logs la conexión de Timmy, la ruta `/data/timmy-v3.json` y el número de comandos registrados con `/`.
10. Apaga la copia del bot que tengas abierta en tu PC. Prueba `>ping`, `>help`, `/help` y un DM al bot.

El inicio reemplaza el catálogo GLOBAL de comandos de esta aplicación por el nuevo. Si defines GUILD_ID también reemplaza el catálogo de ese servidor, para retirar los viejos `/hola` y `/ping` de la captura. No toca comandos de otras aplicaciones. Si tienes comandos antiguos registrados en otros servidores, define ese servidor como GUILD_ID y despliega para reemplazar su catálogo; vuelve luego a tu ID principal. Los comandos globales pueden tardar en aparecer; reabre Discord. Se requiere la autorización `applications.commands` en la invitación del bot.

Si Railway tiene comandos personalizados de inicio/build configurados de antes, quítalos o deja el inicio en `node index.js`; no uses `npm test` como inicio.

## Discord Developer Portal

En la aplicación → Bot → Privileged Gateway Intents activa:

- **Server Members Intent** (bienvenida/autorrol).
- **Presence Intent** (`>sf`).
- **Message Content Intent** (comandos con prefijo y chat en servidor).

Invita la aplicación con scopes `bot` y `applications.commands`. Permisos del bot según las funciones que vayas a usar:

- Ver canales, Enviar mensajes, Insertar enlaces, Adjuntar archivos, Leer historial, Añadir reacciones.
- Conectar y Hablar para música.
- Gestionar roles para autorrol y roles con botones; coloca el rol del bot por encima de los roles que gestione.
- Gestionar canales para tickets y slowmode; Gestionar roles para sobrescrituras de canales.
- Gestionar mensajes, Moderar miembros, Expulsar miembros, Banear miembros para moderación.

No hace falta Administrador. Las funciones que carezcan de permisos mostrarán error. Tener un permiso de staff no concede todas las acciones. El bot también respeta la jerarquía del moderador. Nunca quita roles administrativos para forzar un timeout.

## Configuración inicial (ejemplos)

Ejecuta los siguientes en Discord, reemplazando las menciones/IDs por los tuyos. Para configurar necesitas ser dueño del servidor o tener Administrador; el bot necesita los permisos correspondientes para cada acción.

```text
>logs #logs
>welcome #bienvenidas ¡Bienvenido {user} a {server}! Ya somos {count}.
>welcome test
>goodbye #despedidas {username} salió de {server}.
>autorole @Miembro
>autoreact add "hola" 👋
>autoreact add "buenas noches" 🌙
>responder add redes Síguenos en nuestras redes; consulta el canal de anuncios.
>rolebutton @Eventos Avisos de eventos
>snipeconfig on
>automod on
>knowledge Aquí puedes explicar las normas, horarios y cómo contactar al staff.
>ticketsetup ID_DE_LA_CATEGORIA @Soporte
>ticketpanel
>config
```

- Bienvenidas/despedidas admiten `{user.mention}`, `{user.avatar}`, `{guild.name}`, `{guild.count}` y otras variables; consulta DISENO_Y_EMBEDS.md. Las variables anteriores `{user}`, `{username}`, `{server}`, `{count}` siguen funcionando, también en respuestas personalizadas.
- `>autoreact remove "hola"` quita una reacción. `>autoreact list` envía la lista por DM. Con la versión slash, solo tú ves la respuesta. Si la lista supera los 2000 caracteres, se entrega como archivo de texto.
- Los roles automáticos y voluntarios deben estar libres de permisos de moderación y de acceso reservado a soporte, arbitraje o mensajes eliminados. Timmy comprueba los permisos al configurar y entregar el rol. El dueño o el Admin designado puede usar `>serverpro check` para detectar conflictos anteriores. El diagnóstico no retira roles.
- El panel web permite elegir hasta diez roles por nivel de Staff, Mod y Admin. Al apagar la protección se conservan los ajustes guardados, incluso si ya falta algún rol o el canal de avisos. Repara las referencias antes de reactivarla.
- `>responder add redes ...` responde cuando alguien escribe `redes` solo, `>redes` o `>ask redes`.
- Los nombres de comandos personalizados admiten de 1 a 24 letras sin acento, números, guiones y guiones bajos. Timmy reserva los nombres de sus comandos y alias. Usa `>customcmd rename nombre_actual nombre_nuevo` o la acción `rename` de `/customcmd` para cambiar un nombre antiguo sin sobrescribir otro comando. También puedes seleccionar el comando en el panel web y editar su nombre.
- `>welcome off`, `>goodbye off`, `>autorole off` y `>logs off` desactivan esas funciones.
- Snipe está apagado inicialmente. `>snipe` y `>editsnipe` requieren Gestionar mensajes, solo recuperan texto observado mientras el bot estaba en línea y caducan a los 5 minutos. No recuperan archivos borrados ni mensajes previos al arranque. La respuesta llega por DM al usar prefijo, o de forma privada al usar slash.
- El antispam es una regla simple y opcional: 6 mensajes en 5 segundos en el mismo canal. Intenta eliminar el exceso y aplicar 1 minuto de timeout. Omite bots y moderadores. No es un sistema antiraid completo ni una garantía contra ataques.
- Los comandos de configuración slash usan un campo `opciones`. Ej.: `/welcome opciones:#bienvenidas Hola {user}`. No pongas el prefijo dentro de `opciones`.
- Abre `/help` para elegir una tarea o explorar los comandos por categoría. En `categoria` puedes escribir `Música`, un comando como `/musica play` o una pregunta como `¿Cómo pongo música?`. También puedes usar `>ayuda`. La ayuda de administración por prefijo se envía por DM. `>panel` abre el panel web privado del servidor.

## IA y mensajes privados

### Elegir el modelo de conversación

Con `OPENAI_API_KEY`, Timmy responde con [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) por defecto. Brian recibe [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) en todos los chats con IA habilitada, incluidos los mensajes directos. Timmy comprueba su ID de Discord. Un apodo, un rol o la propiedad del servidor no otorgan este acceso.

1. Brian envía `>setup creador` por DM a Timmy. También puede pulsar **Setup del creador** donde tenga permiso para usar `/setup`.
2. Elige el servidor, comprueba su nombre e ID y pulsa **Activar Astra**. Todos sus miembros usarán Astra solo dentro de ese servidor. El cambio queda guardado al reiniciar y no altera los permisos ni activa la IA donde esté apagada.
3. Para retirar el beneficio, entra en el mismo panel y pulsa **Volver a Sol**. Los demás servidores y los mensajes directos de los miembros conservan su modelo.
4. Pregunta «¿Qué modelo usas?» en el chat de Discord para consultar la selección sin gastar tokens.

Astra tiene un coste por token superior. En el chat de Discord usa razonamiento medio y un máximo de 3600 tokens de generación, incluido el razonamiento. Sol usa razonamiento bajo y un máximo de 1800. Los límites de frecuencia siguen vigentes.

La selección se aplica a conversaciones de texto y fotos, soporte y traducciones. El asistente web usa Sol salvo para la sesión verificada de Brian. Voz, borradores y acciones internas mantienen su configuración. `OPENAI_MODEL` controla las tareas internas de OpenAI. Al arrancar, Timmy consulta el catálogo de OpenAI sin generar texto. Si la clave carece de permiso para listar modelos, esta comprobación no interrumpe el bot.

Con `GEMINI_API_KEY` y sin clave de OpenAI, o con `AI_PROVIDER=gemini`, Timmy usa Gemini. Sin claves siguen funcionando los comandos que no requieren IA.

### Buscar referencias y editar GIFs

| Para | Escribe en Discord |
| --- | --- |
| Encontrar un GIF | `Timmy búscame a Zero Two gif` o `@Timmy Max busca GIFs de un gato bailando` |
| Buscar una foto | `>ask búscame imágenes de referencia de un faro` |
| Buscar anime gótico, emo y fantasía oscura sin frases | `@timmy búscame mse` o `>ask busca imágenes de MSE` |
| Cambiar el movimiento | Responde al GIF con `ponlo en reversa`, `hazlo boomerang` o `hazlo más lento`. |
| Agregar un rótulo | Adjunta un GIF y escribe `>ask ponle el texto «¡Llegué!»`. |
| Cambiar solo el color del pelo | Responde al GIF de Timmy con `Cámbiale el pelo a rojo` o `Tíñele el cabello de azul`. |
| Cambiar el estilo | Responde al GIF de Timmy con `conviértelo en acuarela y hazlo más rápido`. |

También funciona en `/ask` y por DM. Para editar un GIF de otro mensaje del canal, responde mencionando a Timmy. Si solo escribes `Timmy búscame`, responde a su pregunta con el tema y el formato. Usa **Anterior** y **Siguiente** para comparar los resultados durante cinco minutos. Solo quien hizo la búsqueda puede cambiar el archivo visible. El enlace a la fuente permite consultar los créditos y las condiciones de uso.

**MSE** combina retratos e ilustraciones de Safebooru con etiquetas predefinidas y clasificación general. Timmy descarga originales JPEG o PNG de al menos 900 × 1200 píxeles y hasta 7 MiB. Filtra las etiquetas y usa reconocimiento de texto local (OCR) para descartar frases, portadas y diálogos. Puede pasar por alto firmas pequeñas o letras decorativas. Si no puede verificar una imagen, la omite. El filtro busca ilustraciones de estilo similar y las entrega sin modificar. Puedes usarlo sin adjuntar una captura.

Vuelve a pedir `@timmy búscame mse` para ver otra selección. Timmy alterna los estilos y da prioridad a imágenes nuevas. Cuenta también las que abriste con **Anterior** o **Siguiente**. Si agotas las opciones, vuelve a mostrar primero las que viste hace más tiempo. Por persona, recuerda en memoria hasta 60 imágenes vistas y 30 propuestas mediante sus enlaces. Ese historial se borra tras 30 minutos de inactividad o con `>forget`.

Las demás búsquedas envían los términos a Tenor y GIPHY para GIFs o a las API de Wikipedia y Wikimedia Commons para fotos. Timmy filtra sus metadatos y ofrece enlaces si no encuentra archivos compatibles. Ninguna búsqueda requiere claves adicionales.

Los efectos locales incluyen reversa, boomerang, media o doble velocidad, espejo, zoom, giro, rebote, vibración, parpadeo suave, escala de grises, sepia, negativo, pixelado, texto de hasta 160 caracteres y recortes de avatar o banner. Con `AI_IMAGES_ENABLED=false`, siguen funcionando las búsquedas y los efectos locales en los chats con IA activa.

Para cambiar solo el color del pelo, Timmy pide a la IA que identifique el cabello en hasta 36 fotogramas y aplica el tinte sobre cada fotograma original. En los GIFs más largos estima la zona entre dos muestras. Si la selección resulta inválida, te avisa. Para cambios de estilo o peticiones combinadas, envía una cuadrícula de hasta 25 fotogramas y conserva la duración de los intervalos. El movimiento y los detalles pueden variar.

Cada edición con IA usa una sola petición de imagen. Timmy usa GPT Image 2.6 Sunburst con calidad máxima en OpenAI o Nano Banana 3 a 2K en Gemini. **La calidad alta puede aumentar el coste y la espera.** Si has elegido un modelo de imagen, Timmy respeta esa elección. Para elegir otro solo para GIFs, define `OPENAI_GIF_MODEL` o `GEMINI_GIF_MODEL` para el proveedor activo. La cuenta necesita acceso al modelo elegido.

Usa GIFs animados de hasta 12 MiB, 30 segundos y 300 fotogramas. El procesamiento limita la resolución y reduce el tamaño de salida para ajustarse a 7 MiB. Los archivos temporales se eliminan al acabar. Los GIFs publicados quedan en Discord.

### Poner música a una imagen o un GIF

Para crear el MP4 en un solo mensaje, responde a la imagen o al GIF con `Timmy, ponle Hilito-Romeo Santos desde 0:00`. Usa el título y el artista tal como aparecen en la biblioteca de tu servidor. Puedes añadir `hasta 0:16` para terminar en el segundo 16.

Si prefieres elegir el inicio después, sigue estos pasos.

1. Consulta las canciones con `/clips`. Este comando solo sirve para listar y gestionar la biblioteca. Filtra por título o artista con `/clips cancion:Hilito` o `>clips Hilito`. Timmy no descarga canciones de Spotify.
2. Responde a la imagen o al GIF con `Timmy, ponle Hilito-Romeo Santos`. También puedes adjuntar la imagen o el GIF a tu mensaje. Si acabas de buscar una imagen con MSE, basta con escribir la petición en el mismo canal. Timmy recuerda tu último resultado durante 10 minutos.
3. Tienes 10 minutos para pulsar **Crear MP4 desde 0:00** o responder con `0:00`, otro inicio como `1:25` o un intervalo como `Desde 0:00 hasta 0:16`. Para salir, escribe `cancelar`. Si la solicitud caduca, vuelve a responder a la imagen o al GIF con la canción y el inicio.

Timmy entrega un MP4 de hasta 30 segundos. Si la canción acaba antes, el video termina con ella. Los GIFs se repiten durante el fragmento.

**Administrar la biblioteca de clips**

Solo el dueño del servidor o alguien con permiso de **Administrador** puede subir y quitar canciones. Usa el comando de barra `/clips`. Timmy responde en privado.

- Para subir una canción, usa `/clips accion:subir cancion:Hilito - Romeo Santos audio:[archivo]`. Selecciona el archivo en Discord. Al subirlo confirmas que tienes permiso para usarlo en clips.
- Para quitarla, usa `/clips accion:quitar cancion:Hilito - Romeo Santos`.

Timmy admite MP3, WAV, OGG y FLAC de hasta 25 MiB y 30 minutos por archivo. Cada servidor puede guardar hasta 100 canciones. La biblioteca ocupa como máximo 1 GiB entre todos los servidores. Los archivos se guardan en la subcarpeta `clip-library` del directorio de datos de Timmy.

### Crear un sticker animado del servidor

Responde a un GIF adjunto en el mismo canal con `>stealsticker saludo 😳`. Timmy usa el archivo para crear el sticker **saludo** y asocia 😳 para que Discord lo sugiera. El emoji es opcional. También puedes adjuntar el GIF al comando o usar `/server stealsticker` con los campos `nombre`, `imagen` y `emoji`. Para copiar un emoji personalizado de Discord como sticker, pon ese emoji en lugar del archivo.

El dueño o un Admin configurado en Timmy con permiso de Administrador puede importar stickers. Timmy necesita **Crear expresiones del servidor** y un espacio libre. Usa un GIF de hasta 10 MiB y 5 segundos. Si hace falta, Timmy reduce el detalle y los fotogramas para crear un APNG de 320 × 320 de hasta 512 KiB. Para recortar un GIF más largo, responde con `>gif normal 4` y usa el resultado. `>media sticker` produce un PNG estático.

Si el servidor se queda sin espacios para stickers, Timmy te avisa y adjunta el archivo convertido si tiene permiso para **Adjuntar archivos**. La extensión `.png` también se usa para animaciones APNG. Timmy no borra ni reemplaza stickers. Cuando haya un espacio libre, vuelve a responder al GIF original con el mismo comando.

### Crear y editar imágenes en Discord

| Si quieres… | Prueba esto |
| --- | --- |
| Crear desde cero | Escribe `Timmy, genera una imagen de una ciudad flotante al amanecer` o `>ask crea un banner de neón`. |
| Cambiar un avatar o banner | Usa `>avatar` o `>banner @usuario` y responde al mensaje de Timmy con `hazlo estilo anime` o `agrégale estrellas`. También puedes pedir `Timmy, ponle gafas a mi avatar`. |
| Retocar una foto | Adjunta la foto con `@Timmy Max cámbiale el fondo por un bosque`. Para usar una foto de otra persona en el mismo canal, responde a su mensaje mencionando a Timmy. En `/ask`, pon la instrucción en `pregunta` y la foto en `imagen`. |
| Ajustar el encuadre | Adjunta la foto y escribe `>ask Amplía un poco el encuadre. Conserva el ángulo desde arriba y la iluminación original.` Puedes incluir varios cambios en el mismo mensaje. |
| Seguir editando | Responde a la imagen que entregó Timmy con `conviértela en un banner`. Si Timmy describió tu foto, puedes responder a esa descripción durante 10 minutos. |

Si Timmy te pide la foto, responde a esa pregunta con el archivo durante los siguientes 2 minutos. También puedes pegar un enlace directo de Discord a un avatar, un banner o una foto del mismo canal. En un DM puedes enviar el archivo directamente. Una pregunta como «¿Qué dice aquí?» junto con tu foto sigue usando la lectura de imágenes.

Si Timmy duda de si quieres aplicar un cambio, responde **a su pregunta** con `hazlo` o `cancelar` en los próximos 2 minutos. No hace falta volver a adjuntar la foto. Solo puede confirmar quien hizo la petición.

Timmy devuelve un archivo al chat. Tu perfil se mantiene intacto. Los avatares salen en PNG de 1024 × 1024 y los banners en PNG de 1500 × 600, con recorte centrado. Los perfiles animados usan una imagen fija. Para editar, usa JPG, PNG o WebP con un máximo conjunto de 10 MiB. El editor funciona en canales con IA y en DM, fuera de tickets y verificación. Timmy necesita **Adjuntar archivos** y para usar una respuesta necesitas poder leer el historial del canal.

El editor utiliza la clave del proveedor de IA activo. OpenAI usa `gpt-image-2.6-flare` y Gemini usa `gemini-2.5-flash-image` por defecto. Puedes configurar `OPENAI_IMAGE_MODEL` o `GEMINI_IMAGE_MODEL` con un modelo compatible. La cuenta necesita acceso al modelo y saldo o cuota. **Las solicitudes pueden generar cargos.** Con `AI_IMAGES_ENABLED=false` se desactivan la creación y la edición sin apagar el chat ni la lectura de fotos.

Las órdenes claras van directamente al editor. Para interpretar una petición indirecta con foto, Timmy puede hacer una consulta adicional al modelo de texto con la instrucción actual, sin fotos ni historial. El modelo de imágenes recibe la instrucción y las fotos de referencia, sin historial de chat. Timmy puede reutilizar hasta tres referencias temporales de Discord del mismo usuario y canal durante 10 minutos. Las peticiones pendientes de una foto o confirmación caducan en 2 minutos. `>forget` borra ese contexto. Los archivos publicados siguen en Discord.

#### Modo +18 del creador para imágenes fijas

El modo empieza apagado. Solo la cuenta de Discord que Timmy reconoce como su creador puede activarlo y usarlo. Los resultados se publican en el canal, donde pueden verlos los demás miembros con acceso.

1. En un canal de texto con **restricción de edad** en Discord y con la IA de imágenes habilitada, escribe `,imagenes18 on`. Solo puede estar activo en un canal a la vez.
2. Adjunta una foto o responde a ella con una petición concreta, por ejemplo `@Timmy Max ajusta las proporciones del busto conservando la ropa y la postura`. Usa únicamente imágenes de adultos con su autorización. También funciona con `/ask` y al generar desde texto.
3. Si la revisión admite la foto recortada de una persona adulta, Timmy muestra **Confirmo edad y permiso** y **Cancelar**. Tienes dos minutos para elegir. Confirma solo si sabes que la persona tiene al menos 18 años y te autoriza a editar y publicar la imagen en ese canal. El botón solo sirve para esa solicitud y solo puede usarlo el creador.
4. Consulta `,imagenes18 estado` o escribe `,imagenes18 off` para apagarlo, incluso por DM. Se apaga al reiniciar, al eliminar el canal o al quitarle la restricción de edad. Los cambios de modo invalidan las peticiones pendientes de ese modo.

Cada solicitud del modo +18 incluye una revisión adicional de la instrucción y las imágenes por el proveedor activo. **Puede generar cargos.** Mientras espera la confirmación, Timmy mantiene en memoria la imagen revisada para editar exactamente ese archivo. Si cancelas o se vence el plazo, descarta la solicitud sin llamar al editor.

Las personas deben ser adultas y estar vestidas en una escena sin contenido explícito. La ausencia de un rostro por sí sola no impide la edición. Si la edad sigue siendo incierta, hay indicios de menores, el proveedor bloquea la petición o falla la revisión, Timmy detiene la solicitud sin ofrecer el botón. La revisión automática puede equivocarse y no acredita ni la edad ni el consentimiento.

OpenAI utiliza la opción de moderación `low` solo para solicitudes aprobadas en este modo. Gemini conserva sus ajustes de seguridad. Ambos pueden rechazar la solicitud. Timmy respeta los bloqueos y excluye los resultados +18 de las referencias automáticas para futuras ediciones o clips. Los GIF, las búsquedas, los tickets, los mensajes privados y el modo de conversación `,filtros` quedan fuera de este ajuste.

### Consultas y privacidad

- Consulta con `>ask pregunta`, `/ask` o una mención directa al bot.
- Como administrador, `>embedai #anuncios instrucciones` prepara un borrador con botones de edición y publicación. También puedes empezar `>ask crea un embed ... #anuncios`. El contenido se envía al proveedor configurado sin el historial del chat. El modelo no publica ni elige permisos; el editor confirma el destino y requiere pulsar **Publicar**.
- Por DM, escribe directamente al bot. No hace falta prefijo. La IA responde a mensajes recibidos; no envía DMs masivos ni contacta por iniciativa propia a miembros.
- El usuario debe permitir los DMs correspondientes en Discord. El bot no puede eludir sus ajustes.
- Para leer un meme o una captura, adjunta la foto al mismo mensaje que «¿Qué dice ahí?». Por DM también puedes enviar solo la foto. En un servidor, menciona a Timmy con la foto, usa `>ask` con el adjunto o selecciona `imagen` en `/ask`. Admite JPG, PNG y WebP, hasta 10 MiB en total por consulta.
- El proveedor configurado recibe las fotos de esa consulta y hasta 6 turnos de texto del mismo usuario y chat. El historial del bot guarda la pregunta y la respuesta, incluida la transcripción que dé Timmy. Las fotos se procesan en memoria para ese turno. En los tickets, el staff revisa las pruebas. Para consultar una foto con la IA, adjúntala al mencionar a Timmy o al usar `ask`.
- El contexto se mantiene en RAM, caduca tras 2 horas sin uso y se pierde al reiniciar. `>forget` elimina el contexto de ese usuario en ese chat. `>privacy` explica el uso de datos.
- `>aiconfig off` desactiva IA en el servidor. `AI_DM_ENABLED=false` desactiva la IA en DMs.
- `>knowledge add nombre texto` permite hasta 20 fichas por servidor (4000 caracteres por ficha, 16000 en total). El formato anterior `>knowledge texto` sigue disponible. Para vaciar el texto general, las fichas y las notas, usa `/knowledge accion:clear confirmacion:CONFIRMAR` o `>knowledge clear CONFIRMAR`. En la acción `general` de Discord incluso la palabra `clear` se guarda como texto. Los DMs no usan información de servidores.
- La IA no ejecuta moderación, no lee otros canales, no entrega roles y no toma decisiones sobre reportes. Ya no existe Berserk/Hellflash ni castigos por insultar al personaje.
- Hay cooldown por usuario y máximo 3 consultas simultáneas. No se envían múltiples llamadas al fallar por cuota. El proveedor de IA factura su consumo por separado de Railway.

## Música en Discord y Spotify

Entra en voz y usa `/musica play` o `>play enlace` con una canción, playlist pública o álbum de Spotify. También puedes pegar el enlace en el chat de la llamada o en un canal como `#music-24-7`, pedir una pista de Audius o escribir un título con artista.

Timmy envía el enlace canónico al catálogo de voz configurado. Con Lavahost o un nodo compatible de Lavalink, las listas y los álbumes cuentan como una solicitud. Se conserva el orden, incluidas las repeticiones, hasta completar 250 pistas pendientes. Timmy indica cuántas pudo cargar y cuántas omitió. Usa `>queue 2` o `/musica queue pagina:2` para avanzar por la cola. El audio en Discord depende del proveedor y de los permisos de uso. Timmy no retransmite la sesión de Spotify.

Para consultar tus listas personales, usa `/spotify`, vincula tu cuenta y repite el comando. La respuesta aparece en privado. Con `>spotify` en un servidor se envía por mensaje directo. Puedes abrir una lista en la app o pulsar **Reproducir en mi Spotify** para escucharla en tu dispositivo activo con Premium. La consulta de tus listas no las pone en la cola del servidor. Para pedir una lista en voz, elige un enlace público.

### Comprobar la voz

En un canal sin música activa, un administrador puede usar `>audiotest` para oír un tono de tres segundos y `>musicdiag` para ver conexión, volumen, número de pistas y último error. Si se oye el tono, prueba un enlace directo de una pista de Audius que permita el uso. Si el tono se queda en silencio, revisa los permisos Conectar y Hablar, el silencio del servidor y el volumen individual de Timmy en Discord.

Hay una sesión por servidor. Al cambiar entre reproducción local y Lavalink en el mismo canal se conservan el volumen, los efectos y la repetición. Al detener y crear una sesión nueva se recuperan los ajustes iniciales. `>queue`, `>nowplaying`, `>skip`, `>pause`, `>resume`, `>volume`, `>loop`, `>shuffle` y `>stop` controlan la cola de voz. Los límites son 30 minutos por pista, 50 solicitudes pendientes por servidor y 10 por persona. La cola es temporal. No se requieren archivos locales. La biblioteca histórica y los datos del volumen se conservan sin cambios; el modo de compatibilidad se activa explícitamente con `MUSIC_LEGACY_LIBRARY=true`. [Detalles de reproducción](docs/MUSIC_CENTER.md).

### Configurar el control de Spotify en Railway

1. Registra `WEB_BASE_URL` seguido de `/musica/spotify/callback` como URI de retorno HTTPS en tu aplicación de Spotify. Configura `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` en Railway. Si la aplicación está en modo de desarrollo, verifica el acceso de la cuenta en **Users Management**. [Panel de Spotify](https://developer.spotify.com/dashboard).
2. Activa el panel web con acceso de Discord y conserva el volumen. Cada usuario puede vincular su propia cuenta con `>spotify`. Quienes ya la vincularon pueden pulsar **Actualizar permisos** para conceder el control de su dispositivo. [Configuración del panel](PAGINA_Y_ACTUALIZACION.md).
3. Abre Spotify en tu celular o PC, reproduce algo para activar ese dispositivo y pulsa **Reproducir en mi Spotify** en el mensaje de Timmy. La reproducción remota en voz y los enlaces **Abrir en Spotify** funcionan también sin configurar estas credenciales.

## Tickets

1. Como dueño o administrador, configura categoría y rol específico de soporte con `>ticketsetup`. Para cambiar el rol o la categoría, primero cierra los tickets normales de soporte. Los paneles adicionales y las partidas competitivas se gestionan por separado.
2. Como dueño o administrador, publica `>ticketpanel` en un canal de texto. Los miembros usan `>ticket` para encontrar ese panel.
3. Personaliza el diseño con `>ticketdesign`, las opciones con `>ticketoption` y menú/botones con `>ticketstyle`. Publica de nuevo el panel después de guardar los cambios.
4. El usuario selecciona categoría y rellena un formulario de hasta 1000 caracteres. Si el panel cambia antes del envío, usa `/ticket` para abrir el formulario vigente.
5. Se permite un ticket normal abierto por usuario y servidor. La IA responde al autor cuando está habilitada en el servidor y en el ticket. Si soporte la pausa, `/ask` informa de la pausa.
6. Soporte puede atender/reclamar el ticket y pausar/reactivar IA. Reclamar pausa IA automáticamente.
7. Solo el autor y soporte pueden exportar/cerrar. El cierre necesita confirmación.
8. Antes de eliminar un ticket o una verificación, Timmy guarda la transcripción en `/data/transcripts/ID.txt`. Si no puede leer el historial, guardar el archivo o confirmar que el último mensaje sigue siendo el mismo, deja el canal abierto.

El archivo de cierre incluye el historial que Discord permite recuperar, en orden cronológico, y la solicitud original del ticket cuando está disponible. Los adjuntos aparecen como enlaces que pueden caducar. Descarga las pruebas importantes antes del cierre. La descarga manual con `/transcript` o el botón admite hasta 10 MiB. Si supera ese tamaño, Timmy avisa y conserva el historial completo al archivar el canal.

No se envían transcripciones a un canal público. Los administradores de Discord siempre pueden acceder a canales privados. Los registros de moderación solo anuncian IDs/estados de tickets, sin copiar su contenido.

Las transcripciones permanecen en el volumen hasta que el administrador las retire o borre el volumen. Define tu política de retención e informa a la comunidad.

### Reportes, boosters, XP y cumpleaños

Dentro de un ticket abierto, Timmy conserva el usuario reportado, pregunta qué pasó y acepta una captura, un enlace o la indicación de que no hay pruebas. El staff puede pausar la IA del ticket.

Para los beneficios de boost, `>knowledge add beneficios-boost Texto` define lo que reciben y `>knowledge add reclamar-boost Texto` explica cómo reclamarlo. La ficha `boost` sirve como alternativa. Las fichas describen los beneficios del servidor. Cada booster activo puede crear o editar un rol personal con `>rc`, **Diseñar mi rol**, nombre y color. Si menciona a Timmy para preguntar por su rol, los pasos llegan por DM. `/rc` abre el formulario de manera privada.

En la web, entra por `>panel` y abre **Experiencia y ajustes**. En **Experiencia**, busca por ID o pulsa **Editar** en la clasificación. En **Avisos de nivel**, `{level.new_rank}` y `{level.user_xp}` muestran el nivel y la XP total, también en el pie. Las secciones de mensajes permiten editar, previsualizar y guardar. Para **Cumpleaños**, activa la celebración, elige zona horaria, hora, canal y rol. Timmy puede crear el rol al guardar. Los miembros registran solo su día y mes con `/cumple fecha:21/11`. El rol que entrega Timmy dura 24 horas.

## Memoria por servidor y copias de seguridad

**Al actualizar de v3, v3.1 o v3.2 a v3.3 se conserva timmy-v3.json, los tickets y la configuración existentes.** Los campos nuevos se añaden automáticamente. Los servidores nuevos empiezan sin ajustes propios. Si vienes del index antiguo anterior a v3, bot_memory.json no se importa ni se borra; sus botones antiguos no son compatibles.

La memoria guarda configuración por servidor, advertencias y tickets activos. Cada guardado escribe un temporal, lo sincroniza y lo renombra, conservando la versión anterior como `timmy-v3.json.bak`. No borra memoria si el JSON está corrupto: detiene el inicio y permite recuperar la copia. No hay comandos `wipe` o `nuke`.

La copia `.bak` está en el mismo volumen y no protege frente al borrado del volumen. Para restaurar, detén el bot y reemplaza `timmy-v3.json` por una copia válida. No edites el archivo mientras corre el bot. Configura además backups del volumen si tu plan los ofrece.

## Ejecutar en PC

Instala Node.js 24.17+ de la rama 24, Python 3 y FFmpeg con FFprobe. Para MSE, instala también Pillow y Tesseract con el modelo de inglés (`python3-pil tesseract-ocr tesseract-ocr-eng` en Debian). El Dockerfile ya los incluye. Comprueba la instalación desde la carpeta del proyecto.

```sh
npm ci
npm run check
npm run doctor
```

Copia `.env.example` a `.env`, rellena las variables y ejecuta `npm start`. Si FFmpeg o FFprobe están fuera de PATH, define `FFMPEG_PATH` y `FFPROBE_PATH` en `.env`. Ejecuta una sola instancia de Timmy por token.

Para usar `/tiktok` en PC, instala el binario oficial de `yt-dlp` y apunta `TIKTOK_YTDLP_PATH` a su ruta.

## Pruebas y límites de la entrega

Consulta VALIDACION.md para resultados y límites. La página requiere configurar tu dominio y credenciales OAuth2 reales antes de usarla; no está publicada automáticamente.

`npm test` verifica permisos, jerarquía, aislamiento de memoria/IA, persistencia, JSON corrupto, formularios, catálogo slash, validación de fuentes de música, generación PCM con FFmpeg y codificación PCM→Opus con AudioPlayer. No necesita token de Discord ni clave de Gemini.

No se ha desplegado esta versión ni se han enviado mensajes con tu cuenta. No se ha confirmado audio real en tu servidor, acceso real de tu clave a Gemini ni todas las funciones contra la API de Discord. La comprobación final incluye unirse con dos cuentas, probar permisos, abrir/cerrar un ticket, escuchar el tono y reiniciar con una configuración guardada.

## Referencias técnicas

- https://discord.js.org/docs/packages/voice/main
- https://docs.discord.com/developers/events/gateway
- https://docs.railway.com/volumes/reference
- https://ai.google.dev/gemini-api/docs/models

No se incluye el código propietario, marca, pagos, last.fm, redes sociales, economía, herramientas avanzadas antinuke ni todo el catálogo de Bleed. El alcance exacto es la lista COMMANDS.md.

## Persistencia opcional en Supabase

Antes de activar la base remota, sigue [la guía de migración segura](docs/PERSISTENCIA.md). El modo local sigue siendo el predeterminado. Conserva un volumen para SQLite, imágenes y transcripciones.

## Lavalink — reproducción HTTP autorizada (experimental)

Conserva el motor Audius y el almacenamiento de Timmy. En Railway configura `LAVALINK_HOST`, `LAVALINK_PORT`, `LAVALINK_PASSWORD` y `LAVALINK_SECURE` en el servicio del bot. Con el dashboard HTTPS activo (`WEB_ENABLED=true`, `WEB_BASE_URL`), entra en un canal de voz, usa `>stop` si hay una sesión activa y prueba `>audiotest lavalink` (o `/audiotest motor:lavalink`). Se genera y transmite un WAV de 5 segundos, sin subir archivos. Confirma que el tono se oye; el mensaje de inicio no basta. `>musicdiag` comprueba la API. No se añade otro comando slash.

Para audio completo de un proveedor que expresamente autorice la retransmisión, el operador puede configurar `LAVALINK_AUTHORIZED_URLS` con URLs HTTPS exactas separadas por comas, verificando también que las redirecciones son seguras. `>play URL` carga únicamente pistas HTTP finitas de hasta 30 minutos. `>stop` antes de cambiar entre motores. Los controles, cola, roles DJ y panel existentes se conservan; la radio oficial continúa usando su motor anterior. Spotify/LavaSrc identifica metadatos pero no se utiliza para retransmitir el catálogo Spotify ni para mirroring a servicios no autorizados. No se envían URLs arbitrarias de Discord a Lavalink. No es un catálogo comercial universal. Desactiva los enlaces autorizados retirando la variable; conserva las variables de conexión si quieres usar el diagnóstico.
