# Prueba local de «Oye, Timmy»

El benchmark envía PCM16 mono de 16 kHz a un proceso Vosk por `stdin`, con tramas equivalentes a 20 ms. Piper sintetiza los clips de prueba en RAM. El proceso devuelve tiempos y resultados booleanos de coincidencia. El informe de la ejecución solo incluye recuentos y métricas. La configuración `restricted` compara una hipótesis parcial estable durante seis tramas con el resultado que Vosk finaliza al detectar fin de habla.

## Reproducción

En Linux con Python, FFmpeg y `unzip`, ejecutar desde la raíz del checkout. Las descargas son el modelo de reconocimiento y las voces de síntesis de prueba. La revisión de Piper fija los mismos archivos de la ejecución original.

```sh
WAKE_BENCH_DIR=$(mktemp -d)
python3 -m venv "$WAKE_BENCH_DIR/venv"
"$WAKE_BENCH_DIR/venv/bin/python" -m pip install vosk==0.3.45 piper-tts==1.4.2 onnxruntime==1.32.0 numpy==2.5.5
curl -fsSL https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip -o "$WAKE_BENCH_DIR/vosk.zip"
(
  cd "$WAKE_BENCH_DIR" &&
  printf '%s\n' '09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f  vosk.zip' | sha256sum -c - &&
  unzip -q vosk.zip
)
WAKE_PIPER_URL=https://huggingface.co/rhasspy/piper-voices/resolve/b955d4c0b44d917ff51af8cd5710545f874ccc54/es
for WAKE_VOICE in es_MX/ald/medium/es_MX-ald-medium es_ES/davefx/medium/es_ES-davefx-medium; do
  WAKE_NAME=${WAKE_VOICE##*/}
  curl -fsSL "$WAKE_PIPER_URL/$WAKE_VOICE.onnx" -o "$WAKE_BENCH_DIR/$WAKE_NAME.onnx"
  curl -fsSL "$WAKE_PIPER_URL/$WAKE_VOICE.onnx.json" -o "$WAKE_BENCH_DIR/$WAKE_NAME.onnx.json"
done
for WAKE_GRAMMAR in restricted contrast free; do
  OMP_NUM_THREADS=2 "$WAKE_BENCH_DIR/venv/bin/python" -B spike/voice-ai/wake_bench.py \
    --model "$WAKE_BENCH_DIR/vosk-model-small-es-0.42" --voices "$WAKE_BENCH_DIR" \
    --detector "$WAKE_GRAMMAR"
done
```

Para repetir el comparador de Whisper multilingüe `tiny` local en CPU INT8 con dos hilos, usar el mismo entorno anterior. El comparador prueba la coincidencia al inicio de la frase con dos ventanas fijas desde el inicio de cada clip, 1.400 y 1.800 ms. Las claves `partial_ms` y `final_ms` del JSON corresponden a esas ventanas en este modo.

```sh
"$WAKE_BENCH_DIR/venv/bin/python" -m pip install faster-whisper==1.2.1 ctranslate2==4.9.2
mkdir -p "$WAKE_BENCH_DIR/whisper"
WAKE_WHISPER_URL=https://huggingface.co/Systran/faster-whisper-tiny/resolve/d90ca5fe260221311c53c58e660288d3deb8d356
for WAKE_WHISPER_FILE in config.json model.bin tokenizer.json vocabulary.txt; do
  curl -fsSL "$WAKE_WHISPER_URL/$WAKE_WHISPER_FILE" -o "$WAKE_BENCH_DIR/whisper/$WAKE_WHISPER_FILE"
done
OMP_NUM_THREADS=2 "$WAKE_BENCH_DIR/venv/bin/python" -B spike/voice-ai/wake_bench.py \
  --model "$WAKE_BENCH_DIR/whisper" --voices "$WAKE_BENCH_DIR" --detector whisper
```

## Interpretación

Las 133 entradas incluyen 48 activaciones, 84 ejemplos de habla sin la frase y un silencio. Se cruzaron dos voces sintéticas, dos velocidades y tres condiciones acústicas, sin ruido añadido y con ruido blanco a 20 y 10 dB SNR. Se incluyeron negativos fonéticamente cercanos para exigir discriminación. Las cifras son descriptivas de este conjunto y requieren confirmación con la voz del creador, micrófonos reales y el transporte Discord.

La demora toma como origen el último punto audible del fragmento sintético de la frase, antes de una posible continuación. Un valor negativo indica que el detector coincidió antes de que terminara el fragmento, lo que puede aumentar las activaciones accidentales. El uso de recursos corresponde a cada proceso de reconocimiento en Cloud Debian 13 x86_64, con Python 3.12.14 y FFmpeg 7.1.5, separado del coste de síntesis. La medida de CPU es tiempo por entrada procesada en lote y la demora es tiempo de audio, sin incluir decodificación, red, Discord ni Realtime.

## Resultados observados

| Gramática | Coincidencia | Activaciones correctas | Falsos positivos | Demora p50 / p95 tras la frase |
|---|---|---:|---:|---:|
| Restringida | Parcial estable | 48 de 48 | 56 de 85 | −156,5 / −6,6 ms |
| Restringida | Fin de habla | 48 de 48 | 47 de 85 | 807,1 / 1.223,0 ms |
| Con frases de contraste | Parcial estable | 45 de 48 | 21 de 85 | 231,8 / 414,9 ms |
| Con frases de contraste | Fin de habla | 46 de 48 | 25 de 85 | 801,0 / 1.211,2 ms |
| Libre | Parcial estable | 2 de 48 | 0 de 85 | 332,2 / 349,6 ms |
| Libre | Fin de habla | 2 de 48 | 0 de 85 | 1.192,2 / 1.209,6 ms |
| Whisper tiny | Ventana de 1.400 ms | 1 de 48 | 0 de 85 | 651,8 ms en la única detección |
| Whisper tiny | Ventana de 1.800 ms | 1 de 48 | 0 de 85 | 1.051,8 ms en la única detección |

| Gramática | Carga del modelo | CPU p95 por entrada | Pico de memoria del proceso |
|---|---:|---:|---:|
| Restringida | 502 ms | 67,1 ms | 135,7 MiB |
| Con frases de contraste | 341 ms | 71,8 ms | 136,1 MiB |
| Libre | 395 ms | 524,6 ms | 173,0 MiB |
| Whisper tiny, dos inferencias | 618 ms | 1.872,9 ms | 238,3 MiB |

**Resultado funcional.** Las gramáticas restringidas presentan demasiadas coincidencias ajenas. Vosk con gramática libre omite 46 de 48 activaciones y Whisper tiny, 47 de 48. La gramática de contraste se derivó tras observar el primer resultado, por lo que su mejora requiere una muestra independiente. Antes de abrir sesiones facturables por activación, hace falta evaluar un detector específico de palabra clave en español y comprobarlo con entradas nuevas y con una sesión del creador. En Discord queda por validar la conservación de la frase que se diga inmediatamente después de «Oye, Timmy».

**Privacidad observada.** El seguimiento de aperturas y renombrados con `strace -f` en la corrida de Whisper con `ORT_DISABLE_TELEMETRY=1` vio dos accesos para escritura, metadatos de hilos bajo `/proc` y un semáforo efímero en `/dev/shm`. El procesamiento del conjunto completo se hizo sin escribir archivos regulares. La primera corrida de Vosk, anterior a desactivar esa opción, detectó la caché de telemetría del runtime ONNX usado para sintetizar los clips de prueba. El benchmark desactiva esa telemetría antes de cargar las dependencias.

[Modelo Vosk](https://alphacephei.com/vosk/models) · [Voces sintéticas de Piper](https://huggingface.co/rhasspy/piper-voices/tree/b955d4c0b44d917ff51af8cd5710545f874ccc54/es) · [Modelo Whisper tiny](https://huggingface.co/Systran/faster-whisper-tiny/tree/d90ca5fe260221311c53c58e660288d3deb8d356)

## Verificación conservadora

El modo `verified` espera el fin de la intervención y exige que «oye timmy» sean las primeras palabras de la mejor hipótesis. La gramática incluye negativos como «oye Jimmy», «oye Timothy» y «oye, dime». El detector comprueba la duración de ambas palabras, la pausa entre ellas y la diferencia entre las cinco mejores hipótesis para rechazar coincidencias ambiguas. La diferencia de puntuación tiene sentido dentro de una misma decodificación de Vosk.

En las 133 muestras originales, la verificación pasó de **21 a 0 falsos positivos de 85** frente a los parciales estables de la gramática de contraste. Detectó **25 de 48** activaciones en total, incluidas 14/16 sin ruido, 8/16 con ruido a 20 dB y 3/16 a 10 dB. La demora p95 fue de **1.417 ms** tras el final de la frase. El p95 de CPU por clip fue de **78 ms** y el pico de RSS fue de **133 MiB**. Es un intercambio entre sensibilidad y falsos disparos que hace importante la alternativa manual.

### Ensayo independiente

El corpus independiente usa voces Piper inéditas de Argentina, México y España, dos velocidades nuevas, frases de llamada y de conversación distintas, así como negativos con nombres parecidos y citas de la frase. La condición `phone` limita la banda a 300–3.400 Hz y añade ruido de 20 dB. Es una simulación acústica, sin dispositivos móviles ni Discord. Los dos detectores reciben exactamente las mismas tramas, con una semilla nueva.

```sh
for WAKE_VOICE in es_AR/daniela/high/es_AR-daniela-high es_MX/claude/high/es_MX-claude-high es_ES/sharvard/medium/es_ES-sharvard-medium; do
  WAKE_NAME=${WAKE_VOICE##*/}
  curl -fsSL "$WAKE_PIPER_URL/$WAKE_VOICE.onnx" -o "$WAKE_BENCH_DIR/$WAKE_NAME.onnx"
  curl -fsSL "$WAKE_PIPER_URL/$WAKE_VOICE.onnx.json" -o "$WAKE_BENCH_DIR/$WAKE_NAME.onnx.json"
done
OMP_NUM_THREADS=1 "$WAKE_BENCH_DIR/venv/bin/python" -B spike/voice-ai/wake_bench.py \
  --model "$WAKE_BENCH_DIR/vosk-model-small-es-0.42" --voices "$WAKE_BENCH_DIR" \
  --detector contrast --detector verified --corpus holdout
```

| Configuración | Activaciones correctas | Falsos positivos | Demora p95 tras la frase | CPU p95 por entrada | Pico de RSS |
|---|---:|---:|---:|---:|---:|
| Contraste, parciales estables | 83/96 | 138/385 | 384,4 ms | 75,1 ms | 131,7 MiB |
| Contraste, fin de habla | 85/96 | 158/385 | 1.046,4 ms | 75,1 ms | 131,7 MiB |
| Verificación, fin de habla | 63/96 | 26/385 | 1.435,5 ms | 84,9 ms | 132,6 MiB |

La verificación redujo en un 84 % los falsos disparos del modo de contraste con fin de habla. A cambio, dejó pasar 33 activaciones correctas. En la variante verificada, el resultado fue 21/24 aciertos y 7/96 falsos positivos sin ruido, 17/24 y 10/96 a 20 dB, 9/24 y 2/96 a 10 dB, y 16/24 y 7/96 en la simulación de banda telefónica. El silencio no activó el detector. La tasa de disparos de estos negativos deliberadamente difíciles es una medida del corpus y queda por comprobar con la voz de Brian. El botón es la opción predeterminada de la prueba.

### Proceso persistente

`python3 -B spike/voice-ai/wake.py RUTA_MODELO --stream` lee PCM16LE mono a 16 kHz en bloques de 640 bytes. La salida JSON por línea consta del evento `ready` y eventos `wake` con `elapsedMs` y `wakeEndMs` en el reloj del audio recibido. Los dos tiempos permiten medir la demora sin publicar hipótesis. Para finalizar el habla, el despachador aporta silencio PCM cuando cesan los paquetes de Discord. Las cuatro pruebas de `python3 -B spike/voice-ai/wake_test.py` verifican el filtro de coincidencias. La comprobación del flujo real del proceso, con cuatro clips sintéticos consecutivos, produjo dos eventos para las dos invocaciones correctas y rechazó «Oye Jimmy» y «Hola Timmy».
