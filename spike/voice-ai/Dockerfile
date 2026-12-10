FROM node:24.22.3-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates gosu python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/wake-worker \
    && /opt/wake-worker/bin/pip install --no-cache-dir vosk==0.3.45

ADD --checksum=sha256:09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip /tmp/vosk-model.zip
RUN python3 -m zipfile -e /tmp/vosk-model.zip /opt \
    && rm /tmp/vosk-model.zip \
    && install -d -o node -g node -m 0700 /data
ENV VOICE_SPIKE_PYTHON=/opt/wake-worker/bin/python \
    VOICE_SPIKE_WAKE_MODEL=/opt/vosk-model-small-es-0.42

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src/sensei.js src/core.js ./src/
COPY src/voice-ai ./src/voice-ai
COPY spike/voice-ai/*.js spike/voice-ai/wake.py ./spike/voice-ai/
COPY --chmod=755 spike/voice-ai/railway-entrypoint.sh /usr/local/bin/voice-spike-entrypoint
RUN gosu node /opt/wake-worker/bin/python -B spike/voice-ai/wake.py /opt/vosk-model-small-es-0.42 --stream </dev/null
ENTRYPOINT ["voice-spike-entrypoint"]
CMD ["node", "spike/voice-ai/discord.js", "--runtime-check"]
