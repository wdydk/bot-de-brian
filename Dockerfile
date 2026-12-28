FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    DATA_DIR=/data \
    FFMPEG_PATH=/usr/bin/ffmpeg

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pil fonts-dejavu-core ca-certificates tesseract-ocr tesseract-ocr-eng \
        espeak-ng python3-venv curl libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Local speech only. Keep a working Spanish voice even during a model registry outage.
RUN set -e; \
    model=es_MX-ald-medium.onnx; \
    url=https://huggingface.co/rhasspy/piper-voices/resolve/4a409e3cbfd0a189930b38f127a38e107677e8ac/es/es_MX/ald/medium; \
    if python3 -m venv /opt/reader \
        && /opt/reader/bin/pip install --no-cache-dir --only-binary=:all: --retries 2 piper-tts==1.9.2 \
        && curl -fsSL --retry 2 --max-time 90 "$url/$model" -o "/opt/reader/$model" \
        && echo "6ca4b9bc22b3fa19792c212822186fa0f34cb73c1bdced6be83e4038aa946e10  /opt/reader/$model" | sha256sum -c - \
        && curl -fsSL --retry 2 --max-time 30 "$url/$model.json" -o "/opt/reader/$model.json" \
        && echo Hola | /opt/reader/bin/python -m piper_tts -m "/opt/reader/$model" --output-raw > /tmp/reader.raw \
        && test -s /tmp/reader.raw; then echo "Reader: Piper es_MX"; \
    else rm -rf /opt/reader; echo "Reader: eSpeak NG es-419"; fi; \
    rm -f /tmp/reader.raw

ARG VOICE_AI_INSTALL_WAKE=0
RUN if [ "$VOICE_AI_INSTALL_WAKE" = 1 ]; then \
        apt-get update \
        && apt-get install -y --no-install-recommends curl python3-venv \
        && rm -rf /var/lib/apt/lists/* \
        && python3 -m venv /opt/wake-worker \
        && /opt/wake-worker/bin/pip install --no-cache-dir vosk==0.3.45 \
        && curl -fsSL https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip -o /tmp/vosk-model.zip \
        && echo '09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f  /tmp/vosk-model.zip' | sha256sum -c - \
        && python3 -m zipfile -e /tmp/vosk-model.zip /opt \
        && rm /tmp/vosk-model.zip; \
    fi

# Keep the TikTok extractor separate from the optional local music resolver.
ADD --checksum=sha256:72dc239eb5d7706361f166198753981d5353ef2d44672d0a5034a57ce595b26d --chmod=755 https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/yt-dlp /opt/timmy/yt-dlp-tiktok
RUN test "$(/opt/timmy/yt-dlp-tiktok --ignore-config --version)" = 2026.12.06

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY index.js ./
COPY src ./src
RUN node -e "require('./src/reader-speech').synthesize('Hola, soy Timmy.').then(b => { if (b.length < 19200 || !b.some(Boolean)) throw Error('Empty speech'); console.log('Reader: PCM OK', b.length); })"
# Normalize the uploaded iOS MOV for inline Discord playback.
RUN ffmpeg -hide_banner -loglevel error -y -i src/i-love.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/i-love.mp4 \
    && test -s src/i-love.mp4
# Convert the uploaded pendejo MOV to a browser-compatible MP4 for Discord.
RUN if [ -s src/pendejo.mov ]; then ffmpeg -hide_banner -loglevel error -y -i src/pendejo.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/pendejo.mp4 && test -s src/pendejo.mp4; fi
COPY scripts ./scripts
COPY web ./web
RUN npm run check && npm run doctor
CMD ["node", "index.js"]
