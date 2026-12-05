# SPDX-License-Identifier: GPL-3.0-or-later
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/Example ./Example

RUN mkdir -p /app/data/vault /app/data/drive_sync

VOLUME ["/app/data/vault", "/app/data/drive_sync"]
EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
