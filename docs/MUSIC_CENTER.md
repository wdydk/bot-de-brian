# Música en directo — Timmy

El modo predeterminado no requiere subir archivos ni registrar una biblioteca. Entra en voz y pega una URL de Audius en un canal de música, o usa `>play enlace`, `/musica play` o `>play título artista`. La fuente debe permitir la reproducción y el uso correspondiente. Timmy conserva los controles de voz y la cola.

### Listas y álbumes de Spotify

Con `MUSIC_CATALOG=lavahost`, `lavasrc` o `multi` con la fuente Spotify habilitada, Timmy consulta el enlace público de la playlist o álbum en el catálogo mediante `/v4/loadtracks`. Solo acepta una colección y descarta las pistas incompatibles, los adelantos declarados y las pistas de más de 30 minutos. Si el catálogo solo ofrece parte de la lista, la cola incluye las pistas recibidas hasta agotar las 250 plazas. Un administrador puede comprobar un enlace con `>musicdiag enlace` sin iniciar audio. El modo Audius admite coincidencias individuales. Spotify no proporciona audio directo para Discord.

Para consultar tus propias listas o las que sigues, usa `/spotify`. La [API de Spotify](https://developer.spotify.com/personal/documentation/web-api/reference/get-a-list-of-current-users-playlists) permite leerlas con la autorización de tu cuenta. Las páginas de cuatro listas aparecen en una respuesta privada. El [control del dispositivo](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback) requiere Spotify Premium. Las credenciales personales se usan solo con Spotify. No se envían al nodo de voz.

Diagnóstico: `>audiotest`, luego `>musicdiag`, y prueba un enlace directo autorizado. Si el tono falla, revisar permisos y voz; si solo falla una pista, revisar catálogo y disponibilidad.

Los archivos y playlists históricos no se eliminan del volumen. Para rollback explícito, configurar `MUSIC_LEGACY_LIBRARY=true` en Railway; por defecto está desactivado. No borrar `/data`, Supabase ni variables existentes. La radio oficial ya configurada conserva sus pistas históricas. Las cargas y edición web quedan desactivadas en modo remoto.

## Catálogo en el nodo privado de Lavalink

LavaSrc identifica canciones y obtiene el audio a través de los `providers` configurados en el nodo. Para activar este modo, comprueba que tus acuerdos cubren la integración entre catálogos y la reproducción bajo demanda en los canales de voz del bot. La política estándar de Spotify restringe las integraciones con contenido de otros servicios. [Política de Spotify](https://developer.spotify.com/policy)

Configura LavaSrc en Lavalink v4 y habilita su fuente `spotify`. La búsqueda `spsearch:` requiere las credenciales de aplicación en la configuración de LavaSrc del **nodo**. Selecciona como origen de audio el proveedor que cubra el repertorio y el uso acordados. [Configuración de LavaSrc](https://github.com/topi314/LavaSrc#configuration)

1. En el servicio **del bot** en Railway, conserva la conexión privada existente de Lavalink y establece `MUSIC_CATALOG=lavasrc`. Despliega la versión que incluye este cambio.
2. Ejecuta `>musicdiag` como administrador. Comprueba que el catálogo para `>play` dice **LavaSrc**, que la conexión REST está activa, que aparece **spotify** en las fuentes y que la lista de plugins incluye **LavaSrc**.
3. Dentro de un canal de voz, prueba `>play Plastic Beach Gorillaz` o `>play https://open.spotify.com/track/2nZ33CKRbgpJQJJQKHuGXb`. En un canal ocupado la canción se añade a la cola. Para la primera canción Timmy espera el inicio y el avance del reproductor. Si hay varias versiones, puedes pedir una con el enlace que devuelve Timmy.

Si el diagnóstico funciona pero falla la canción, prueba `>audiotest lavalink` con la sesión detenida. Para el tono deben estar configurados el panel HTTPS de Timmy y la fuente HTTP del nodo. Un tono audible comprueba el camino hasta Discord. Si solo falla la música, revisa el proveedor de audio y su cobertura en los registros de Lavalink. Para volver a la búsqueda anterior, establece `MUSIC_CATALOG=audius`. Un enlace de Audius sigue abriendo esa pista directamente.


### Búsqueda multifuente y reproductor compacto

El modo optativo `MUSIC_CATALOG=multi` consulta Audius junto con las fuentes de Lavalink autorizadas en `LAVALINK_SEARCH_SOURCES=spotify,soundcloud`. Se verifican las fuentes activas mediante `/v4/info`; no se intenta una fuente deshabilitada. Spotify identifica una grabación, no proporciona directamente audio completo; el operador debe disponer de una fuente de reproducción autorizada. SoundCloud requiere una pista completa y que su uso esté permitido. No se añaden extractores ni se evaden restricciones. Los resultados se deduplican por ISRC o URL y ante varias grabaciones se muestran enlaces para elegir. Usa `>play título artista` o `>play enlace` (SoundCloud solo en modo multi con fuente habilitada). Si una cola activa usa otro motor, termina la cola o utiliza `>stop` antes de cambiar; no se descarta automáticamente. Si falta la portada se omite la miniatura. El tamaño final lo controla Discord, pero se reducen los campos visibles a dos y se conservan los ocho botones.

### Prueba con Lavahost (opcional)

Conserva las variables LAVALINK_* y el nodo privado existentes. En el servicio del bot añade LAVAHOST_KEY mediante el panel de Railway y activa MUSIC_CATALOG=lavahost únicamente tras confirmar los derechos de reproducción en voz. El host fijo usa TLS y nunca recibe la contraseña del nodo privado. El modo usa search: y enlaces Spotify canónicos, acepta pistas finitas y rechaza previews declarados. Si el catálogo no devuelve una coincidencia consulta Audius; no reintenta solicitudes rechazadas. Se conservan los comandos, los controles y la cola. Ejecuta >musicdiag y después >play con una pista autorizada. El diagnóstico no confirma audio real. La prueba HTTP de tono puede no estar admitida por el nodo administrado; >audiotest prueba el motor local. Para volver al nodo anterior establece MUSIC_CATALOG=multi. Documentación: https://lavahost.net/docs. El plan y las licencias son responsabilidad del operador.
