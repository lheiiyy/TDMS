# TDMS API image (FS-04 PR 2, plan decisions 2 and 4). Build from the repository root:
#   docker build -f apps/api/Dockerfile -t tdms-api .
# No setting and no secret is in any layer: every value comes from the host's settings at run time
# (docs/STAGING.md). Base image: node 22 on Debian bookworm slim, exact tag (pushed 2026-11-05).

# ---- build: install every dependency, generate the Prisma client, compile shared and the API ----
FROM node:22.23.4-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w packages/shared && npm run build -w apps/api

# ---- runtime: production dependencies only, runs as the unprivileged node user ----
FROM node:22.23.4-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund -w packages/shared -w apps/api \
  && npm cache clean --force
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY tools/migrate.mjs tools/
COPY tools/lib/migrations.mjs tools/lib/
COPY db/migrations db/migrations
USER node
EXPOSE 10000
# Decision 2 (a): check the settings, apply pending migrations (advisory lock; a repeat is a
# no-op; a failure stops the start, so the previous deploy keeps serving), then start the API.
CMD ["sh", "-c", "node apps/api/dist/startup/check-config.js && node tools/migrate.mjs up && exec node apps/api/dist/main.js"]
