FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    DATA_DIR=/data \
    FFMPEG_PATH=/usr/bin/ffmpeg

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pil fonts-dejavu-core ca-certificates \
    && rm -rf /var/lib/apt/lists/*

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
COPY spike/voice-ai/wake.py ./spike/voice-ai/
# Normalize the uploaded iOS MOV for inline Discord playback.
RUN ffmpeg -hide_banner -loglevel error -y -i src/i-love.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/i-love.mp4 \
    && test -s src/i-love.mp4
# Convert the uploaded pendejo MOV to a browser-compatible MP4 for Discord.
RUN if [ -s src/pendejo.mov ]; then ffmpeg -hide_banner -loglevel error -y -i src/pendejo.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/pendejo.mp4 && test -s src/pendejo.mp4; fi
COPY scripts ./scripts
COPY web ./web
RUN npm run check && npm run doctor
CMD ["node", "index.js"]
