# syntax=docker/dockerfile:1

# Build context: the MONOREPO ROOT (the workspace lockfile and packages/contracts live there).
#   docker build --target runner  -f apps/backend/Dockerfile -t manga-online-backend .
#   docker build --target migrate -f apps/backend/Dockerfile -t manga-online-backend-migrate .
#
# Targets
#   dev     : development image, runs nodemon; compose mounts the source for live reload
#   migrate : one-off job that runs `prisma migrate deploy` (needs the prisma CLI, a devDependency)
#   runner  : production API image (HTTP + Socket.IO + mail worker in one process)

ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

# Workspace manifests. The frontend manifest is needed because `npm ci` checks the lockfile against every workspace.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/

# All backend dependencies. The root "prepare" script builds packages/contracts, so its sources must be present.
FROM manifests AS deps
COPY packages/contracts packages/contracts
RUN --mount=type=cache,target=/root/.npm npm ci -w manga-online-backend -w @manga-online/contracts

# Runtime dependencies only. Scripts are skipped (the contracts build needs typescript); bcrypt, the only package here that compiles or fetches a native binary on install, is rebuilt explicitly. The contracts dist is copied from the build stage.
FROM manifests AS prod-deps
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts -w manga-online-backend -w @manga-online/contracts \
 && npm rebuild bcrypt \
 && mkdir -p apps/backend/node_modules

FROM deps AS build
COPY apps/backend/tsconfig.json apps/backend/tsconfig.build.json apps/backend/prisma.config.ts apps/backend/
COPY apps/backend/src apps/backend/src
COPY apps/backend/prisma apps/backend/prisma
WORKDIR /app/apps/backend
# Generate the client from the schema (the committed copy may lag behind). No database is contacted; the URL only satisfies prisma.config.ts.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate
# Compiles to dist/ and copies the Pug templates to dist/view
RUN npm run build

FROM deps AS dev
ENV NODE_ENV=development \
    PORT=8500
COPY apps/backend apps/backend
WORKDIR /app/apps/backend
RUN mkdir -p public/img/manga public/img/users public/img/comments && chown -R node:node public /app/packages/contracts
USER node
EXPOSE 8500
# -L: poll for changes, which bind mounts on macOS and Windows need
CMD ["npx", "nodemon", "-L", "-w", "src", "-w", "/app/packages/contracts/dist", "src/server.ts"]

FROM deps AS migrate
COPY apps/backend/prisma apps/backend/prisma
COPY apps/backend/prisma.config.ts apps/backend/
WORKDIR /app/apps/backend
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

FROM base AS runner
ENV NODE_ENV=production \
    PORT=8500
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/backend/node_modules ./apps/backend/node_modules
# node_modules/@manga-online/contracts is a symlink to packages/contracts
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
# dist/ imports the client as ../../../prisma/generated, which resolves here
COPY --from=build /app/apps/backend/prisma/generated ./apps/backend/prisma/generated
COPY apps/backend/package.json ./apps/backend/package.json
WORKDIR /app/apps/backend
# Page images and covers are written to ./public/img (MANGA_IMAGES_ROOT). Mount a named volume here; it keeps the ownership set below.
# A new volume copies these folders; sharp does not create users/ or comments/ itself.
RUN mkdir -p public/img/manga public/img/users public/img/comments && chown -R node:node public
USER node
EXPOSE 8500
# Liveness only: a database outage must not get the container restarted. Traffic is gated by GET /ready.
# `docker stop` waits 10 s by default, less than the 5 s drain plus cleanup may take: use a grace period of 20 s.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/server.js"]
