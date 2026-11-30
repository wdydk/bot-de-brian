# Música en directo — Timmy

El modo predeterminado no requiere subir archivos ni registrar una biblioteca. Entra en voz y pega una URL de Audius en un canal de música, o usa `>play enlace`, `/play`, o `>play título artista`. La fuente debe permitir la reproducción y el uso correspondiente. Timmy conserva los controles de voz y la cola.

Spotify no proporciona un stream de audio completo para Discord. El resolver puede identificar una grabación disponible en Audius a través de identificadores independientes; si no existe, ofrece abrir Spotify. No selecciona una grabación ambigua ni extrae audio de Spotify o YouTube. No se garantizan todas las canciones ni playlists.

Diagnóstico: `>audiotest`, luego `>musicdiag`, y prueba un enlace directo autorizado. Si el tono falla, revisar permisos y voz; si solo falla una pista, revisar catálogo y disponibilidad.

Los archivos y playlists históricos no se eliminan del volumen. Para rollback explícito, configurar `MUSIC_LEGACY_LIBRARY=true` en Railway; por defecto está desactivado. No borrar `/data`, Supabase ni variables existentes. La radio oficial ya configurada conserva sus pistas históricas. Las cargas y edición web quedan desactivadas en modo remoto.

## Catálogo en el nodo privado de Lavalink

LavaSrc identifica canciones y obtiene el audio a través de los `providers` configurados en el nodo. Para activar este modo, comprueba que tus acuerdos cubren la integración entre catálogos y la reproducción bajo demanda en los canales de voz del bot. La política estándar de Spotify restringe las integraciones con contenido de otros servicios. [Política de Spotify](https://developer.spotify.com/policy)

Configura LavaSrc en Lavalink v4 y habilita su fuente `spotify`. La búsqueda `spsearch:` requiere las credenciales de aplicación en la configuración de LavaSrc del **nodo**. Selecciona como origen de audio el proveedor que cubra el repertorio y el uso acordados. [Configuración de LavaSrc](https://github.com/topi314/LavaSrc#configuration)

1. En el servicio **del bot** en Railway, conserva la conexión privada existente de Lavalink y establece `MUSIC_CATALOG=lavasrc`. Despliega la versión que incluye este cambio.
2. Ejecuta `>musicdiag` como administrador. Comprueba que el catálogo para `>play` dice **LavaSrc**, que la conexión REST está activa, que aparece **spotify** en las fuentes y que la lista de plugins incluye **LavaSrc**.
3. Dentro de un canal de voz, prueba `>play Plastic Beach Gorillaz` o `>play https://open.spotify.com/track/2nZ33CKRbgpJQJJQKHuGXb`. En un canal ocupado la canción se añade a la cola. Para la primera canción Timmy espera el inicio y el avance del reproductor. Si hay varias versiones, puedes pedir una con el enlace que devuelve Timmy.

Si el diagnóstico funciona pero falla la canción, prueba `>audiotest lavalink` con la sesión detenida. Para el tono deben estar configurados el panel HTTPS de Timmy y la fuente HTTP del nodo. Un tono audible comprueba el camino hasta Discord. Si solo falla la música, revisa el proveedor de audio y su cobertura en los registros de Lavalink. Para volver a la búsqueda anterior, establece `MUSIC_CATALOG=audius`. Un enlace de Audius sigue abriendo esa pista directamente.
