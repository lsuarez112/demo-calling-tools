# syntax=docker/dockerfile:1
# Un solo contenedor: Fastify sirve la API (/api/chat, /health) y el front estático.
# Etapa de build con el workspace pnpm completo; etapa final solo con el bundle
# del servidor y el dist del front (sin node_modules ni pnpm).

# ---------- build ----------
FROM node:24-slim AS build
ENV CI=true \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /repo

# corepack toma la versión de pnpm del campo "packageManager" del package.json raíz.
RUN corepack enable

# Primero solo manifests + lockfile: la capa de install se reutiliza mientras no
# cambien las dependencias. pnpm-workspace.yaml trae además allowBuilds
# (esbuild) y minimumReleaseAgeExclude, que el install necesita.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/sim-core/package.json packages/sim-core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# Código fuente (node_modules y dist locales quedan fuera por .dockerignore).
COPY packages/ packages/
COPY apps/ apps/

# web -> apps/web/dist (base '/demos/copiloto/' fija en vite.config)
# api -> apps/api/dist/server.js (bundle ESM autocontenido de tsup)
RUN pnpm --filter @copiloto/web build \
 && pnpm --filter @copiloto/api build \
 && test -f apps/api/dist/server.js \
 && test -f apps/web/dist/index.html

# ---------- runtime ----------
FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    APP_PORT=3000 \
    STATIC_DIR=/app/public
WORKDIR /app

COPY --from=build /repo/apps/api/dist/ ./
COPY --from=build /repo/apps/web/dist/ ./public/

# Sin root. No escribe en disco: compatible con read_only + tmpfs /tmp del compose.
USER node
EXPOSE 3000
CMD ["node", "server.js"]
