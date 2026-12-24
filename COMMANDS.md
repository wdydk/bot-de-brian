# Comandos · Timmy Max v3.3

Consulta `>help` o `/help` para ver los comandos disponibles con tus permisos. Timmy también reconoce la coma como prefijo. El panel de configuración requiere ser dueño o administrador del servidor.

Consulta [DISENO_Y_EMBEDS.md](DISENO_Y_EMBEDS.md) para los ejemplos completos de bienvenidas, despedidas, embeds, tickets y personalización de la página.

## Utilidades

| Comando | Función | Acceso |
| --- | --- | --- |
| `>help [categoría o comando]` | Ayuda breve según tus permisos · Alias: `ayuda` | Miembros |
| `>ping` | Comprueba conexión y latencia | Miembros |
| `>avatar [@usuario]` | Muestra un avatar. Responde «ponle una corona» para recibir una copia editada. Alias `av`, `pfp`. | Miembros |
| `>banner [@usuario]` | Muestra un banner. Responde «agrégale estrellas» para editarlo con IA. | Miembros |
| `>userinfo [@usuario]` | Consulta el perfil y la etiqueta visible de un miembro · Alias: `ui`, `whois` | Miembros |
| `>serverinfo` | Consulta el servidor · Alias: `si` | Miembros |
| `>sf [@usuario]` | Muestra Spotify compartido en Discord | Miembros |
| `/tiktok` con la opción `enlace` o `>tiktok enlace` | Descarga un video público autorizado y muestra su resolución medida | Miembros |

Timmy busca la mejor variante de reproducción sin marca de TikTok y conserva sus dimensiones. Puede usar una variante más pequeña de la fuente para respetar el límite de archivos de Discord. Si no encuentra una adecuada, devuelve el enlace oficial. El comando usa el acceso público de TikTok, sin iniciar sesión ni importar cookies. Usa `/media` para editar archivos.

## Configuración

| Comando | Función | Acceso |
| --- | --- | --- |
| `>panel` | Enlace privado a la página de comandos · Alias: `web`, `dashboard` | Administrador / dueño |
| `/access fakepermissions add / list / remove / reset` | Administra permisos internos por rol | Administrador / dueño |
| `>recuerda si alguien dice frase, dile texto` | Guarda respuestas, reacciones y notas | Administrador / dueño |
| `>setup` | Panel privado con permisos, canal de registros y antispam | Administrador / dueño |
| `>welcome add #canal <plantilla> \| edit\|view\|test\|remove #canal \| list \| off` | Bienvenidas con texto, embeds y editor | Administrador / dueño |
| `>goodbye add #canal <plantilla> \| edit\|view\|test\|remove #canal \| list \| off` | Despedidas con texto, embeds y editor | Administrador / dueño |
| `/setup` → [Etiqueta de servidor](README.md#etiqueta-de-servidor) | Sincronizar un rol con la etiqueta visible de un servidor. Expulsión y baneo opcionales con vista previa y confirmación. | Administrador / dueño |
| `>autorole @rol \| off` | Rol automático para nuevos miembros | Administrador / dueño |
| `>logs #canal \| off` | Canal de registros | Administrador / dueño |
| `>djrole @rol \| off` | Restringe controles al rol DJ | Administrador / dueño |
| `>prefix <prefijo>` | Cambia el prefijo del servidor | Administrador / dueño |
| `>snipeconfig on \| off` | Activa o desactiva snipe | Administrador / dueño |
| `>automod on \| off` | Activa o desactiva automod | Administrador / dueño |
| `>aiconfig on \| off` | Activa o desactiva ai | Administrador / dueño |
| `>knowledge add nombre <texto> \| remove nombre \| list \| clear CONFIRMAR` | Fichas de información IA de este servidor | Administrador / dueño |
| `>config` | Muestra la configuración actual | Administrador / dueño |
| `>autoreact add "frase" emoji \| remove "frase" \| list` | Reacciona a palabras o frases | Administrador / dueño |
| `>responder add nombre <texto> \| remove nombre \| list` | Responde a una palabra sola o con prefijo | Administrador / dueño |
| `>customcmd text nombre respuesta \| timeout nombre minutos \| rename nombre_actual nombre_nuevo \| remove nombre \| ai descripción` | Gestiona respuestas y acciones personalizadas | Administrador / dueño |
| `>rolebutton @rol <etiqueta>` | Publica un botón para obtener un rol | Administrador / dueño |
| `>ticketsetup <id-categoría> @soporte` | Configura categoría y rol de soporte | Administrador / dueño |

## IA

| Comando | Función | Acceso |
| --- | --- | --- |
| `>emojis` | Colección de Timmy. El dueño de la aplicación importa el ZIP por DM con `>emojis importar` | Miembros |
| `@timmy búscame mse` o `>ask búscame mse` | Busca retratos de anime gótico y emo en alta resolución y descarta los que tengan texto detectable. Usa **Siguiente** o repite la búsqueda para ver otra selección. Timmy da prioridad a las imágenes que aún no viste. | Miembros |
| `>ask [pregunta o instrucción] [foto adjunta]` | Pregunta, crea o edita. Prueba `>ask crea un avatar de un búho` o adjunta una foto con `>ask conviértela en un banner`. En `/ask`, selecciona `imagen`. Alias `ia`. | Miembros |
| `>setup creador` | Abre por DM el selector privado de servidores para compartir GPT-6.3 Astra o volver a GPT-6.2 Sol. | Solo Brian |
| `>forget` o `>clearmem` | Borra tu contexto de IA de este chat y tu historial de imágenes MSE. | Miembros |
| `>privacy` | Explica el uso de datos de IA y snipe | Miembros |

### Canales privados por chat

Con la IA del servidor activada, el dueño o un administrador puede escribir estas órdenes en un canal de texto. También funcionan al mencionar a Timmy o desde `/ask`.

| Mensaje | Acceso al canal nuevo |
| --- | --- |
| `Timmy, haz un canal privado llamado charla para @Miembros` | El rol mencionado puede ver el canal, leer el historial y enviar mensajes. Los demás permisos del canal de texto quedan desactivados para ese rol. |
| `Oye Timmy, créame un canal admin y que sea privado y solo tenga el permiso de admin` | Solo el dueño y quienes ya tienen el permiso Administrador pueden acceder a `#admin`. |

Selecciona la mención del rol en Discord. Si omites el nombre del canal, Timmy usa el del rol o `admin`. El dueño y quienes tienen Administrador siempre pueden ver los canales privados. Para aplicar la restricción de tres permisos, Discord exige que Timmy pueda desactivar también **Gestionar permisos**, algo reservado a bots con Administrador.

### Cambiar canales existentes por chat

Con la IA habilitada en el servidor, el dueño o un miembro con el rol Admin designado en `/setup` puede pedir cambios en un canal normal. Estas órdenes también funcionan con `>ask` o `/ask`.

| Mensaje | Resultado |
| --- | --- |
| `Timmy, haz privados #bienvenidas, #despedidas y #logs solo para admins y dueños` | Restringe los tres canales en una sola orden. Timmy verifica el resultado en Discord. |
| `Timmy, haz privado #logs` | Timmy pregunta si debe dejarlo solo para administradores y el dueño. Responde a esa pregunta con `sí`, `solo admins` o `cancelar`. |
| `Timmy, renombra el canal #avisos a anuncios` | Cambia el nombre directamente si seleccionas la mención de Discord y usas un nombre sencillo de una palabra. |
| `Timmy, crea un rol llamado Invitado sin permisos` | Crea el rol sin permisos adicionales. |

Para hacer privados los canales, selecciona las menciones en Discord o escribe nombres exactos con `#`. Si un nombre se repite, usa la mención. Timmy comprueba la lista completa antes de empezar. Deniega **Ver canal** a @everyone y retira los permisos explícitos de visibilidad de roles y miembros. El dueño y quienes tengan **Administrador** mantienen el acceso. Timmy conserva acceso técnico. Los demás permisos no cambian. Los canales pueden dejar de estar sincronizados con su categoría.

Las menciones individuales pueden incluir el canal de registros o los de bienvenida y despedida. Los miembros sin acceso dejarán de ver los mensajes que se publiquen allí. Se excluyen categorías, hilos, tickets activos y canales reservados para verificación o Comunidad. Si Discord interrumpe el cambio, revisa el resultado por canal antes de reintentar.

Cuando falte información, responde directamente a la última pregunta de Timmy en los próximos cinco minutos. Si aparece una vista previa de administración, su autor dispone de dos minutos para responder `confirmo` o `cancelar`. Para planes que solo crean canales o roles también sirve `créalos`. Para eliminar un canal usa el botón de confirmación.

## Diseño

| Comando | Función | Acceso |
| --- | --- | --- |
| `>embed [#canal] [plantilla]` | Crea un borrador con editor y publicación · Alias: `ce` | Administrador / dueño |
| `>embedai #canal <instrucciones>` | Diseña un anuncio con IA antes de publicarlo | Administrador / dueño |

## Tickets

| Comando | Función | Acceso |
| --- | --- | --- |
| `>ticketdesign [plantilla \| reset]` | Edita el aspecto del panel de tickets | Administrador / dueño |
| `>ticketstyle menu\|buttons` | Elige menú o botones para abrir tickets | Administrador / dueño |
| `>ticketoption add clave "Etiqueta" "Emoji" "Pregunta" \| remove clave \| list \| reset` | Configura las opciones y preguntas del ticket | Administrador / dueño |
| `>ticketpanel` | Publica el panel de tickets | Administrador / dueño |
| `>ticket` | Indica dónde abrir tu ticket · Alias: `tickets` | Miembros |
| `>close` | Muestra confirmación para cerrar el ticket · Alias: `cerrar` | Autor del ticket / soporte |
| `>transcript` | Descarga la transcripción del ticket | Autor del ticket / soporte |

## Moderación

| Comando | Función | Acceso |
| --- | --- | --- |
| `>snipe` | Último texto eliminado (staff) · Alias: `s` | ManageMessages |
| `>editsnipe` | Último texto editado (staff) · Alias: `es` | ManageMessages |
| `>purge <1-100>` | Borra mensajes recientes · Alias: `clear`, `c` | ManageMessages |
| `>timeout @usuario 10m <motivo>` | Aplica un timeout con motivo | ModerateMembers |
| `>untimeout @usuario` | Retira un timeout | ModerateMembers |
| `>kick @usuario <motivo>` | Expulsa a un miembro | KickMembers |
| `>ban @usuario <motivo>` | Banea a un miembro con el motivo indicado | Administrador / dueño |
| `>nick @usuario apodo` | Cambia el apodo. Usa `reset` para quitarlo | ManageNicknames |
| `>warn @usuario <motivo>` | Guarda una advertencia | ModerateMembers |
| `>warnings @usuario` | Consulta advertencias | ModerateMembers |
| `>clearwarn @usuario <id>` | Elimina una advertencia por ID | ModerateMembers |
| `>role @usuario @rol add\|remove` | Añade o quita un rol sin privilegios | ManageRoles |
| `>lock` | Bloquea el canal para @everyone | ManageChannels |
| `>unlock` | Restaura el permiso anterior | ManageChannels |
| `>slowmode <0-21600>` | Configura el modo lento | ManageChannels |
| `>say <texto>` | Publica un texto con el bot | ManageMessages |

## Clips con música

| Comando | Función | Acceso |
| --- | --- | --- |
| `/clips` o `>clips [filtro]` | Lista las canciones del servidor. Filtra por título o artista con `/clips cancion:Hilito` o `>clips Hilito`. | Miembros |
| `Timmy, ponle Hilito-Romeo Santos desde 0:00` | Responde a una imagen o GIF con el título y el artista tal como aparecen en la biblioteca. Puedes añadir `hasta 0:16` para indicar el final. | Miembros |
| `Timmy, ponle Hilito-Romeo Santos` | Responde a una imagen o GIF de Discord, adjunta el archivo o usa tu último resultado de Timmy en el mismo canal durante 10 minutos. | Miembros |
| `/clips accion:subir cancion:Hilito - Romeo Santos audio:[archivo]` | Sube un archivo y confirma que tienes permiso para usarlo en clips. | Dueño o Administrador |
| `/clips accion:quitar cancion:Título - Artista` | Quita la canción de la biblioteca del servidor. | Dueño o Administrador |

Si Timmy te pregunta dónde empezar, tienes 10 minutos para pulsar **Crear MP4 desde 0:00** o responder con `0:00`, otro inicio como `1:25` o un intervalo como `Desde 0:00 hasta 0:16`. Escribe `cancelar` para salir. El MP4 dura hasta 30 segundos o hasta que termine la canción.

`/clips` solo sirve para listar y gestionar las canciones. Timmy responde en privado. Admite MP3, WAV, OGG y FLAC de hasta 25 MiB y 30 minutos. No descarga canciones de Spotify.

## Música

| Comando | Función | Acceso |
| --- | --- | --- |
| `>join` | Conecta al canal de voz | Miembros |
| `>spotify` | Vincula tu cuenta, consulta tus listas en privado y controla tu dispositivo Spotify con Premium | Miembros |
| `>play <nombre o enlace>` | Pide una canción, playlist pública o álbum de Spotify, una pista de Audius o un título con artista · Alias `p` | Miembros |
| `>stop` | Detiene y desconecta · Alias: `leave`, `disconnect` | Miembros |
| `>skip` | Salta la pista · Alias: `next` | Miembros |
| `>pause` | Pausa la música | Miembros |
| `>resume` | Reanuda la música | Miembros |
| `>shuffle` | Mezcla la cola | Miembros |
| `>volume <0-100>` | Ajusta el volumen de 0 a 100 · Alias: `vol` | Miembros |
| `>loop off\|song\|queue` | Cambia el modo de repetición | Miembros |
| `>queue [página]` | Muestra las siguientes canciones en páginas de 15 · Alias `q` | Miembros |
| `>nowplaying` | Muestra la pista actual · Alias: `np` | Miembros |
| `>audiotest` | Prueba la voz con un tono suave | Administrador / dueño |
| `>musicdiag` | Diagnóstico de la sesión de audio | Administrador / dueño |

En los comandos slash de configuración, escribe los argumentos en el campo `opciones` sin el prefijo ni el nombre del comando. Los comandos de diseño conservan los saltos de línea de la plantilla.

Las delegaciones de moderación admiten las siete capacidades enumeradas en el [README](README.md#dar-acceso-al-rol-de-moderación). Los ajustes administrativos requieren Administrador o ser el dueño.

## Sorteos y eventos

| Pedido | Resultado |
| --- | --- |
| `>sorteos` o `/sorteos` | Muestra en privado los próximos diez sorteos abiertos en canales que puedes leer. También puedes preguntar «¿Qué sorteos hay activos?». |
| `>giveaway #giveaway hours: 5 prize: 5k Robux winners: 2` | Prepara el embed y el botón de entrada. Admite `minutes`, `hours` y `days`. |
| `@Timmy Max crea un sorteo en #giveaway de 2 días, premio: VIP, ganadores: 2 y anúncialo en #evento` | Prepara el sorteo y el anuncio en los dos canales indicados. |
| `/server evento` o `>evento` | Prepara un evento de Discord con horario y enlace. |
| `>ask hazme un evento en #evento diciendo que el torneo TSB empieza el sábado a las 6` | Abre el borrador del anuncio con el texto indicado. |

El dueño o un administrador publica. Si Timmy pregunta cuántos ganadores habrá, basta responder `>ask 2`. Si solo falta el premio, responde por ejemplo `>ask 5k Robux`. Comprueba el borrador y pulsa **Publicar**. Cada miembro puede entrar una vez. Los resultados aparecen en el embed al finalizar.

### Programar un evento

En `/server evento`, completa `nombre`, `inicio` y `fin`. Usa `lugar` para indicar dónde se celebra o selecciona el canal en `voz`. Añade `aviso` y `descripcion` si los necesitas. En el comando de prefijo, selecciona las menciones reales de Discord al indicar un canal. Usa `-` si quieres escribir una descripción sin publicar un aviso.

```text
>evento "nombre" inicio fin "lugar o #voz" [#avisos|-] ["descripción"]
>evento "Torneo TSB" 2026-12-19T18:00-06:00 2026-12-19T20:00-06:00 "Roblox" - "Trae a tu equipo"
```

Usa fechas futuras con un desplazamiento horario explícito o con `Z` para UTC. Revisa los datos y pulsa **Crear evento**. Los miembros pueden pulsar **Interesado** en Discord para recibir una notificación al inicio. Para voz restringida, usa `/server evento` y deja `aviso` vacío. Consulta los permisos y el inicio de eventos de voz en el [README](README.md#agenda-del-servidor).

## Niveles, boosts y verificación

El dueño o un administrador abre `/setup`, elige un módulo y revisa el resumen antes de guardar. La guía web está en `/guia`.

| Comando | Uso |
| --- | --- |
| `>rc` o `/rc` | Un booster elige nombre y color de su rol en un formulario. |
| `/cumple fecha:21/11` | Registra día y mes en este servidor. Usa `borrar` para retirar la fecha. |
| `/level` o `>nivel` | Muestra tu nivel, tus XP y cuánto te falta. |
| `>levelmessage add #canal <plantilla>` | Guarda un aviso con las variables de bienvenida, `{level}` y `{xp}`. También admite `{level.new_rank}` y `{level.user_xp}`. |
| `>boostmessage add #canal <plantilla>` | Guarda el agradecimiento. `{boost.perks}` muestra los beneficios escritos en el setup. |
| `>levelmessage test` o `>boostmessage test` | Muestra al solicitante un ejemplo de diseño. |
| `>levelmessage edit` o `>boostmessage edit` | Abre el editor visual. `view` exporta la plantilla. |

Los mensajes puntuables dan 15 XP por persona y por servidor como máximo una vez por minuto. Cada 100 XP se sube de nivel. Los roles son acumulables. Timmy guarda la experiencia en `timmy-xp.sqlite` junto a su configuración en el volumen. Para una copia en caliente usa el mecanismo de backup de SQLite, o detén el proceso antes de copiar el volumen completo.

En **Boosts** puedes elegir un rol temporal y describir los beneficios. En **Verificación** puedes publicar el panel, elegir hasta tres preguntas y revisar solicitudes en un ticket privado. En **Protección**, **Snipe** y **Lockdown** el asistente explica la acción antes de guardarla.
