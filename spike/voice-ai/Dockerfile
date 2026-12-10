FROM node:24.22.3-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src/sensei.js src/core.js ./src/
COPY spike/voice-ai/discord.js spike/voice-ai/ownership.js ./spike/voice-ai/
USER node
CMD ["node", "spike/voice-ai/discord.js", "--runtime-check"]
