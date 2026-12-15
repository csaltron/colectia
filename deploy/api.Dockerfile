# syntax=docker/dockerfile:1
# Imagen de la API. Construir desde la raíz del repo:
#   docker build -f deploy/api.Dockerfile -t colectia-api .
#   docker build -f deploy/api.Dockerfile --target migrate -t colectia-migrate .
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/domain packages/domain
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --filter "api..."
RUN pnpm --filter "api..." build
# Dependencias de producción aisladas (sin scripts: el cliente Prisma ya está compilado en dist).
RUN pnpm --filter api deploy --legacy --prod --ignore-scripts /out \
 && rm -rf /out/node_modules/@colectia/domain && mkdir -p /out/node_modules/@colectia/domain \
 && cp -r packages/domain/package.json packages/domain/dist /out/node_modules/@colectia/domain/

# Job de migraciones (Cloud Run Job): usa el CLI de Prisma de la etapa de build.
FROM build AS migrate
WORKDIR /repo/apps/api
ENV NODE_ENV=production
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/main.js"]
