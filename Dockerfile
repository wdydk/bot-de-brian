FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    DATA_DIR=/data \
    FFMPEG_PATH=/usr/bin/ffmpeg

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pil fonts-dejavu-core ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY index.js ./
COPY src ./src
# Normalize the uploaded iOS MOV for inline Discord playback.
RUN ffmpeg -hide_banner -loglevel error -y -i src/i-love.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/i-love.mp4 \
    && test -s src/i-love.mp4
# Convert the uploaded pendejo MOV to a browser-compatible MP4 for Discord.
RUN if [ -s src/pendejo.mov ]; then ffmpeg -hide_banner -loglevel error -y -i src/pendejo.mov -map 0:v:0 -map '0:a:0?' -c:v libx264 -preset fast -pix_fmt yuv420p -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -crf 27 -c:a aac -b:a 96k -movflags +faststart src/pendejo.mp4 && test -s src/pendejo.mp4; fi
COPY scripts ./scripts
COPY web ./web
RUN npm run check && npm run doctor
CMD ["node", "index.js"]
