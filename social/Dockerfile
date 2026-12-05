FROM node:24-bookworm-slim AS reel
WORKDIR /render
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg librsvg2-bin espeak-ng fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY render-education.mjs .
RUN node render-education.mjs
FROM node:24-alpine
WORKDIR /app
COPY . .
COPY --from=reel /render/education.mp4 /app/education.mp4
COPY --from=reel /render/education.png /app/public/education.png
RUN node --test && node --check public/app.js
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.mjs"]
