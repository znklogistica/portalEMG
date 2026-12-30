# Multi-stage Dockerfile para Google Cloud Run / Antigravity Apps
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci || npm install

COPY tsconfig.json ./
COPY server ./server
COPY client ./client

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev

# Copiar artefactos compilados
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

# Directorios para almacenamiento/fallback local cuando aplica
RUN mkdir -p /app/server/data /app/server/uploads && chown -R node:node /app

USER node

EXPOSE 8080

CMD ["node", "server/dist/index.js"]
