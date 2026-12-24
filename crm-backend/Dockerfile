FROM node:24-bookworm-slim AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM base AS build

RUN npm install --global pnpm@12.15.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY prisma/schema.prisma ./prisma/
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
COPY api ./api
RUN POSTGRES_PRISMA_DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm build

FROM base AS runtime

ENV NODE_ENV=production HOST=0.0.0.0 PORT=5000

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/services/pdf/templates ./dist/src/services/pdf/templates

USER node
EXPOSE 5000
CMD ["node", "dist/src/server.js"]
