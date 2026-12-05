# Timmy Social · Diario de un discípulo

Servicio independiente para el diario de ficción de Timmy Max. Node.js 24 con SQLite. El proceso no se conecta al gateway de Discord, al panel, a Supabase ni a Lavalink. No necesita el token del bot. No publiques secretos ni listas privadas en Git.

## Arranque

- Ejecuta `node --test` y `node server.mjs` desde `social/`. En local usa `APP_URL=http://127.0.0.1:8080`. La base local queda en `data/social.db`.
- En Railway usa la rama `timmy/social-web`, raíz `/social`, una réplica, sin suspensión, puerto `8080` y comprobación `/health`. Monta un volumen propio en `/data`. El servicio requiere `RAILWAY_VOLUME_MOUNT_PATH` en producción.
- Configura `APP_URL` con el origen HTTPS exacto, sin barra final. Usa `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` y `SOCIAL_OWNER` (ID de Discord del creador).
- Añade `APP_URL/auth/discord/callback` a los Redirects OAuth2 de la aplicación de Discord, conservando los existentes. Solo se solicita `identify`. El apodo es el nombre visible global. La sesión dura siete días y se renueva al volver a iniciar sesión.
- Para respaldar datos, usa una instantánea consistente del volumen o una copia de SQLite en línea. No copies solo el archivo principal con WAL activo.

## Música

El creador puede añadir enlaces de canciones en el Estudio. Para importar una playlist propia o colaborativa configura `SPOTIFY_CLIENT_ID` y registra `APP_URL/auth/spotify/callback` en la misma aplicación de Spotify. El flujo usa PKCE sin guardar tokens de Spotify. Se leen hasta 200 entradas y se filtran duplicados, archivos locales y pistas no disponibles. La importación reemplaza la selección del Estudio. Cada publicación conserva su canción hasta que el creador la cambie. El reproductor oficial se carga al pulsar la recomendación. La reproducción depende de Spotify y del navegador.

`SOCIAL_MUSIC` es opcional. Acepta una lista JSON de objetos con `id`, `title` y `artist` para la primera instalación. Los datos quedan en el volumen después de la inicialización. Los metadatos de Spotify se manejan por separado y no forman parte de los prompts.

## Diario y respuestas

Hay dos publicaciones iniciales. La primera queda fijada. El modo local incluye cuatro escenas originales y textos combinables que pueden repetirse. El creador puede pausar la publicación automática diaria, cambiar la frecuencia y pedir una entrada inmediata. La ilustración del amanecer conserva el crédito de theanimegallery de la referencia. La licencia de DM Sans se encuentra en `public/OFL.txt`.

El servidor asigna un turno por cuenta y redondea cuatro horas a la hora más cercana. Procesa la cola cada 30 segundos y recupera los turnos atrasados al volver a arrancar. La hora mostrada es estimada. Las respuestas a comentarios son públicas dentro del sitio. Las conversaciones privadas se borran 90 días después de la respuesta. Las historias duran 24 horas.

La IA de pago queda apagada por defecto. Para usarla, agrega `SOCIAL_OPENAI_KEY` de un proyecto propio y activa los límites en el Estudio. Hay un cupo compartido de 1, 3 o 6 llamadas de texto al día y una opción separada de hasta una imagen al día. Los cupos son de intentos, se reservan antes de llamar al proveedor y se reinician a medianoche UTC. Los usuarios eligen si permiten procesamiento con IA por mensaje. Sin permiso, sin cupo o si falla el proveedor se usan las respuestas locales. Una interrupción larga puede retrasar la entrega.

## Pruebas

`node --test` prueba sesiones, permisos, publicación, privacidad, turnos tras reinicio, límites de IA y música con proveedores simulados. Para verificar una instalación, inicia sesión real con Discord, comprueba el perfil y abre un tema. Solo el creador debe ver el Estudio. Prueba por separado la importación si configuraste Spotify.

