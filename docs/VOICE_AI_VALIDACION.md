# Timmy Voice AI · Validación de la etapa 4

La puerta de validación es la integración de la etapa 3 con Only She. Las herramientas de Realtime para ejecutar comandos requieren que esa validación se complete primero.

## Servicio temporal

La instancia de [Timmy Voice Control](https://timmy-voice-ai-spike-production.up.railway.app/creator/voice) usa el mismo enrutador de voz, gestor de sesiones, registro de consumo y panel que Timmy Max. Su arranque está limitado al servicio temporal autorizado, la aplicación de Discord prevista y un servidor de pruebas. Registra solo `/voice` en ese servidor cuando el creador lo habilita. Los comandos globales de Only She y el servicio de Timmy original quedan fuera de la prueba.

El despliegue aislado `0147691e-e2b7-4a92-bedd-cc77538b56b8` se inició correctamente y conectó Only She al servidor de pruebas. La prueba HTTPS obtuvo `200` en `/healthz`, redirección al flujo OAuth al abrir el panel sin sesión, `401` al intentar guardar sin sesión y `404` en las rutas de administración y web ajenas al laboratorio. El inicio del laboratorio lee el registro existente, con $0.0181716 de consumo estimado, $0.10 retenidos y $0.8818284 disponibles. El proceso se cierra al alcanzar la ventana de 45 minutos de esta comprobación.

## Prueba coordinada

1. Brian inicia sesión en el panel, elige el modo **Roles autorizados**, el rol desechable `Voice AI Lab` y el canal de prueba, y verifica que la configuración aparece guardada. El rol sirve únicamente para Voice AI. Los permisos de entrada al canal son independientes.
2. Desde PC, Brian ejecuta `/voice join`. Una segunda persona físicamente presente en el canal, sin rol, intenta activar. El bot debe rechazarla y el panel debe conservar su contador previo. Al recibir el rol, esa persona habla antes de pulsar el botón. La pista sigue fuera de la sesión hasta que acepta.
3. Tras obtener consentimiento de ambas personas, se realizan turnos alternos. Cada una da a Timmy una referencia diferente y comprueba que el bot la reconoce y la recuerda exclusivamente en su propio contexto. Se prueba una interrupción durante la reproducción y la continuidad del turno siguiente. Brian comprueba que Timmy suena con Echo, lo reconoce como sensei y mantiene el estilo analítico inspirado en L.
4. Mientras la segunda persona habla, Brian retira su rol sin sacarla del canal. Debe desaparecer como participante y su pista queda fuera inmediatamente. Brian repite una conversación breve desde el celular para comprobar audio en ambos dispositivos.
5. Brian usa la desconexión forzada y el interruptor global en el panel durante una sesión de prueba. Se revisa el saldo del registro y que las reservas pendientes sigan contabilizadas. Los participantes confirman lo que oyeron, sin guardar grabaciones ni transcripciones.

Las pruebas locales pasaron con 599 casos, incluidos los de seguridad web, permisos, aislamiento, concurrencia, música y presupuesto. Aquí constan por separado las comprobaciones HTTPS completadas y la prueba que requiere la participación de los usuarios en Discord.

## Guardado del panel desde iPhone

La primera escritura desde el navegador del iPhone devolvió 403 en el control de origen. El formulario corregido acepta una petición con `Origin` ausente u opaco únicamente cuando el navegador aporta evidencia del origen oficial. El backend mantiene el rechazo de orígenes ajenos y la validación de identidad de Brian y del token CSRF. Las casillas muestran directamente los roles y canales elegidos y se conservan al recargar después de guardar.

Tras desplegar la corrección solo en el servicio temporal, el panel respondió 200 con sesión de Brian y las solicitudes autenticadas de guardado devolvieron 303. Las 600 pruebas de regresión pasaron. La verificación de voz con los participantes se realiza aparte.

## Conexión de voz y primera conversación

Los rechazos iniciales de `/voice join` usaban el mismo mensaje para varios estados y se emitían antes de intentar la conexión con Discord. Con el despliegue aislado `2927de05-5cb6-4cb0-b133-cfe75eac057b`, la respuesta privada distingue un canal sin autorizar, la ausencia de conexión de voz, la desactivación del servidor y la pausa global. Al volver a arrancar, Only She confirmó que persistían el modo **Roles autorizados**, tres canales autorizados y la selección del canal de prueba. La pausa global estaba desactivada y Discord indicaba que Brian estaba conectado en un canal autorizado. Pasaron las 601 pruebas de regresión.

Antes del reinicio, entre 21:32 y 21:34 UTC del 10 de diciembre de 2026, el servicio registró dos activaciones con el botón, entrada de voz, cuatro respuestas de Realtime con audio y una interrupción seguida de otro turno. Dos respuestas se completaron y dos quedaron incompletas. El registro técnico no distingue el dispositivo desde el que se habló ni lo que oyó el participante. El arranque posterior leyó $0.031557 de consumo estimado acumulado, $0.10 retenidos y $0.868443 disponibles bajo el límite de $1. Quedan por confirmar la reproducción percibida, el dispositivo y el resto de la prueba con varios participantes.

## Activación y continuidad

Brian confirmó que oyó a Timmy y reportó respuestas cortadas. La prueba en Discord de las 22:49 UTC registró una sesión cerrada al tercer turno y otra al cumplir 45 segundos, con respuestas incompletas de aproximadamente seis a ocho segundos. La integración de Voice AI usa ahora una sola activación explícita por participante, continúa entre turnos y empieza a contar la inactividad tras terminar el habla y la reproducción. El piloto Only She muestra **Activar Timmy** y confirma en privado cuándo se puede hablar. La frase experimental requiere habilitación en la instancia antes de poder ofrecerse.

La regresión simula cinco turnos en 75 segundos, reproducción de 36 segundos con reinicio de la inactividad al terminar y rechazo preventivo del siguiente turno cuando las reservas agotan el saldo de pruebas. Para validar el cambio en Discord, pulsa el botón una vez, espera **Ya puedes hablar** y mantén al menos cuatro turnos durante más de 45 segundos. Pide una explicación algo más larga y comprueba que termina la idea. Repite una interrupción y comprueba que se puede continuar sin activar otra vez.

Las 604 pruebas de regresión pasaron. El despliegue aislado `83cf3651-d5e8-460c-b7ef-369d5bb567fe` confirmó el arranque en Discord, HTTP 200 en `/healthz`, activación experimental deshabilitada y un saldo disponible de $0.8482622 en pruebas. El saldo se calculó con $0.0517378 de consumo estimado y $0.10 retenidos. Queda pendiente confirmar la experiencia de una conversación larga con este despliegue en Discord.
