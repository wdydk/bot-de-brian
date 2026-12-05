FROM node:24-alpine
WORKDIR /app
COPY . .
RUN node --test && node --check public/app.js
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.mjs"]
