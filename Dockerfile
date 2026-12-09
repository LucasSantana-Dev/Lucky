# syntax=docker/dockerfile:1
# Multi-stage Dockerfile for Lucky services
# Usage: docker compose --env-file .env.production up -d --build
#
# CI (.github/actions/docker-build-service, .github/workflows/docker-publish.yml)
# runs this with BuildKit's max-parallelism=1 — the "failed to calculate
# checksum of ref ...: not found" errors documented throughout this file
# turned out to be a BuildKit solver-level race under its default
# concurrent stage scheduling, not caching or job-level concurrency
# (issue #2015). A plain `docker buildx build` (default concurrent
# scheduler) is how to reproduce it locally; max-parallelism=1 is what
# suppresses it, not what causes it.

# Node 24 = Active LTS (since Oct 2025). @discordjs/opus ships no prebuilt for
# this ABI, so it source-compiles via the toolchain the build/deps stages carry
# (build-base python3-dev opus-dev). Verified on linux/amd64 — the arch CI builds
# and the homelab runs. NOTE: opus 0.10.0's bundled NEON code fails to compile on
# linux/arm64 (musl) regardless of Node version (already broken on Node 22) — see
# issue #1406; Apple-Silicon local dev should run the bot natively rather than
# via the Docker dev stage.
# Digest-pinned (tag kept for readability) — a floating `node:24-alpine` tag
# can be repointed to a new image mid-CI, which produced intermittent
# `failed to calculate checksum of ref ...: not found` errors on the
# deps-production COPY steps (a stage built against one digest, referenced
# against another). Bump the digest deliberately when moving to a new Node
# patch, not implicitly via upstream republish.
ARG NODE_VERSION=24-alpine@sha256:e67514e5d0f6c46656005e1b693b2ec9d52e80b641307de684d4a015ba7a4eaf

FROM node:${NODE_VERSION} AS base-runtime

# yt-dlp is installed into a dedicated venv at /opt/ytdlp so we avoid
# `--break-system-packages` (Alpine's PEP 668 marker). The venv binary
# is symlinked into /usr/local/bin so callers don't need to know the path.
# libexpat is pulled in as a python3 dependency; upgrade only that package
# to the current index to close CVE-2026-76641 / CVE-2026-66046
# (libexpat < 2.8.4-r0) without floating the rest of the digest-pinned base.
# Same targeted upgrade for the base image's openssl (libssl3/libcrypto3
# < 3.5.8-r0, CVE-2026-14456 and siblings) and zlib (< 1.3.2-r1,
# CVE-2026-85091). production-backend repeats it (it does not FROM here).
# yt-dlp-ejs ships the scripts yt-dlp runs (with the node runtime the bot
# passes via --js-runtimes) to solve YouTube's signature and n challenges;
# without it yt-dlp skips solving and formats can go missing (#2664). yt-dlp
# only accepts the yt-dlp-ejs version it pins, so it comes in through the
# `default` extra, which carries that pin. yt-dlp itself is pinned to
# YTDLP_VERSION (#2974): to bump it, set the new release (see
# https://github.com/yt-dlp/yt-dlp/releases) in the ARG below, the only place
# it appears, and rebuild.
# bgutil-ytdlp-pot-provider is the yt-dlp plugin for the po_token sidecar
# (ADR 2026-06-18, amendment 2026-10-21). Pinned to the version of the
# bgutil-pot image in docker-compose.yml: bump both together. --target puts it
# in /opt/ytdlp-plugins/<package>/, outside the venv's site-packages, so yt-dlp
# only loads it when the bot passes --plugin-dirs (YTDLP_POT_PROVIDER_URL set).
# It has no dependencies, hence --no-deps.
ARG BGUTIL_POT_PROVIDER_VERSION=2.0.2
ARG YTDLP_VERSION=2026.12.6
RUN apk add --no-cache \
    python3 \
    py3-pip \
    ffmpeg \
    opus \
    opus-tools \
    && apk upgrade --no-cache libexpat libssl3 libcrypto3 zlib \
    && python3 -m venv /opt/ytdlp \
    && /opt/ytdlp/bin/pip install --no-cache-dir --upgrade pip "yt-dlp[default]==${YTDLP_VERSION}" \
    && ln -s /opt/ytdlp/bin/yt-dlp /usr/local/bin/yt-dlp \
    && /opt/ytdlp/bin/pip install --no-cache-dir --no-deps \
        --target /opt/ytdlp-plugins/bgutil-ytdlp-pot-provider \
        "bgutil-ytdlp-pot-provider==${BGUTIL_POT_PROVIDER_VERSION}" \
    && rm -rf /var/cache/apk/* /root/.cache \
    && npm install -g npm@latest \
    && npm cache clean --force

WORKDIR /app

# Development stage — full deps + native build tools + media binaries.
# Source is bind-mounted by docker-compose.dev.yml (`.:/app`), so this
# image only needs the runtime + global tooling. node_modules is preserved
# inside the container via an anonymous volume.
FROM base-runtime AS development
RUN apk add --no-cache git build-base python3-dev opus-dev && rm -rf /var/cache/apk/*
WORKDIR /app
ENV NODE_ENV=development \
    NPM_CONFIG_LOGLEVEL=warn
# Compose mounts host source over /app; node_modules is installed at first
# run via the entrypoint to populate the anonymous volume. Dev stage runs as
# root because the bind-mounted host source needs write access matching the
# host user's UID and `npm ci` writes the anonymous volume's node_modules.
# Production stages below all set a non-root USER.
# nosemgrep: dockerfile.security.missing-user.missing-user
CMD ["sh", "-c", "npm ci --legacy-peer-deps --no-audit --no-fund && npx prisma generate && npm run dev --workspace=packages/bot"]

# Version-independent dependency manifests. release-please bumps only the root
# version fields (package.json "version", package-lock.json top-level "version"
# and packages[""].version; workspace package.json versions never change), so a
# release commit used to invalidate every `COPY package*.json` and with it both
# `npm ci` layers and everything built on them. This stage normalizes those
# three fields to 0.0.0; the npm ci stages copy manifests only from here, so a
# release commit yields byte-identical layers and the npm layers stay cached.
# The real root package.json is copied late in each production stage instead.
# LEAF stage: nothing may FROM it, only `COPY --from=manifests` (see #2015).
FROM node:${NODE_VERSION} AS manifests
WORKDIR /m
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/bot/package.json ./packages/bot/
COPY packages/backend/package.json ./packages/backend/
COPY packages/frontend/package.json ./packages/frontend/
RUN node -e "\
const fs = require('fs');\
const rw = (f, fn) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j, null, 4) + '\\n'); };\
rw('package.json', (j) => { j.version = '0.0.0'; });\
rw('package-lock.json', (j) => { j.version = '0.0.0'; j.packages[''].version = '0.0.0'; });\
"

# Build stage — installs all deps. Prisma generation and the per-workspace
# builds happen in the stages below (source-copied, build-shared, build-bot,
# build-backend, build-frontend), split apart to avoid coupling unrelated
# COPY --from steps to each other's build RUNs — see the comments there.
FROM node:${NODE_VERSION} AS build

RUN apk add --no-cache git build-base python3 python3-dev opus-dev && rm -rf /var/cache/apk/* && npm install -g npm@latest && npm cache clean --force

WORKDIR /app

COPY --from=manifests /m/ ./

# Constant-id cache mount (not keyed by version or lockfile hash, so release
# commits are unaffected): shares downloaded tarballs between the two npm ci
# stages within one build. A cache mount is not part of the layer.
RUN --mount=type=cache,id=npm,target=/root/.npm,sharing=locked \
    YOUTUBE_DL_SKIP_DOWNLOAD=1 \
    npm ci --legacy-peer-deps --no-audit --no-fund

# Checkpoint right after npm ci, before any source COPY or per-workspace
# build runs: every workspace's node_modules is fully installed and final
# here. deps-production-* copies node_modules from this stage instead of a
# later one — `COPY --from=<stage>` always waits for that stage's LAST
# instruction, and a RUN further down that stage's chain intermittently
# corrupted BuildKit's cache-key resolution for an earlier-ready path COPY'd
# from the same stage ("failed to calculate checksum of ref ...: not found"
# immediately after that RUN completed — reproduced consistently across
# buildx versions, with/without the GHA cache, concurrent and alone; never
# root-caused beyond decoupling the two). None of the per-workspace build
# scripts write into node_modules, so this is a behavior-neutral extraction
# point, not a functional change.
#
# This has to be its own empty stage, not just a label slapped on `build`:
# every instruction between a `FROM ... AS x` and the next `FROM` belongs to
# x's own chain, so if source gets COPY'd and workspaces get built before the
# next FROM, "installed-deps" would still end at the last of those
# instructions — no earlier checkpoint at all, just a rename.
FROM build AS installed-deps

# Same bug, same fix, one level further in: shared/dist, shared/src/generated,
# and the prisma directory are all COPY'd into the production images from
# whichever stage last touched them. Building bot/backend/frontend
# sequentially in one stage means each of their `RUN npm run build` steps
# becomes the "last instruction" that a COPY --from of the earlier-ready
# shared/prisma output has to wait on too, even though that output has
# nothing to do with the later builds. Splitting bot/backend/frontend into
# their own stages branching off build-shared removes that coupling (and
# lets them build in parallel, since none of the three depends on the
# others' output).
FROM installed-deps AS source-copied
COPY packages/shared ./packages/shared
COPY packages/bot ./packages/bot
COPY packages/backend ./packages/backend
COPY prisma ./prisma
RUN npx prisma generate

FROM source-copied AS build-shared
WORKDIR /app
RUN npm run build:shared

# Source maps for Sentry (#3086). tsc emits a .js.map next to each file
# (sourceMap + inlineSources in the package tsconfigs); `sourcemaps inject`
# stamps a debug id into each .js and its map, which is how Sentry pairs an
# event frame with the uploaded map, with no release or path matching. The
# CLI is the lockfile-pinned @sentry/cli (a root devDependency, pinned to
# the CI version), so this step needs no network. shared/dist is injected here and
# not in build-shared: build-frontend bundles shared/dist, and an injected
# snippet inside a vite chunk would register the wrong debug id for it. That
# is why the production stages copy shared/dist from build-bot/build-backend.
# docker-publish.yml uploads the same files from the sourcemaps-* stages.
FROM build-shared AS build-bot
RUN npm run build --workspace=packages/bot \
    && npx --no-install sentry-cli sourcemaps inject packages/shared/dist packages/bot/dist

FROM build-shared AS build-backend
RUN npm run build --workspace=packages/backend \
    && npx --no-install sentry-cli sourcemaps inject packages/shared/dist packages/backend/dist

# Leaf stages holding only the injected .js and .js.map files, exported by
# docker-publish.yml (`--target sourcemaps-<service> --output type=local`)
# and uploaded to Sentry. Not part of any runtime image.
FROM scratch AS sourcemaps-bot
COPY --from=build-bot /app/packages/shared/dist /packages/shared/dist
COPY --from=build-bot /app/packages/bot/dist /packages/bot/dist

FROM scratch AS sourcemaps-backend
COPY --from=build-backend /app/packages/shared/dist /packages/shared/dist
COPY --from=build-backend /app/packages/backend/dist /packages/backend/dist

# Frontend build — inherits build-shared's deps + toolchain, so we get
# build-base + python3-dev + opus-dev "for free." Previously the standalone
# Dockerfile.frontend re-ran `npm ci` for ~all workspace deps (including
# @discordjs/opus) but lacked the C toolchain, which broke node:26-alpine
# in PR #846. Sharing the build stage eliminates that class of failure.
# Must branch from build-shared, not installed-deps: frontend imports
# @lucky/shared/constants, which only resolves once shared's dist output
# exists.
FROM build-shared AS build-frontend
COPY packages/frontend ./packages/frontend
# Frontend's /changelog page imports the repo-root CHANGELOG.md via
# `import md from '../../../../CHANGELOG.md?raw'` (vite raw loader). The
# build context's project root is /app, so the file must be present there.
COPY CHANGELOG.md ./CHANGELOG.md
# The homelab nginx serves this build on lucky.lucassantana.tech since the
# site left Cloudflare Pages (decisions/2026-12-09-one-origin-site-and-api.md),
# so the build gets what the Pages workflow used to pass: the public Sentry
# DSN (docker-publish.yml build arg, empty elsewhere), the environment and the
# commit as release. No VITE_API_BASE_URL: the site calls /api on its own host.
# Source maps get debug ids here, ship only in sourcemaps-frontend and are
# stripped from the served files in frontend-dist below.
ARG COMMIT_SHA
ARG VITE_SENTRY_DSN=""
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_SENTRY_ENVIRONMENT=production \
    VITE_COMMIT_SHA=$COMMIT_SHA
RUN npm run build --workspace=packages/frontend \
    && npx --no-install sentry-cli sourcemaps inject packages/frontend/dist

FROM scratch AS sourcemaps-frontend
COPY --from=build-frontend /app/packages/frontend/dist /packages/frontend/dist

FROM build-frontend AS frontend-dist
RUN find packages/frontend/dist -name '*.map' -delete

# Production deps — slim install (no dev deps). Split per production target
# (deps-production-bot / deps-production-backend) rather than one shared stage
# copying all four packages' node_modules: production-bot only ever consumes
# root+shared+bot below, production-backend only root+shared+backend, and
# production-frontend doesn't use this stage at all (static build from
# build-frontend). The old single-stage version copied packages/backend's and
# packages/frontend's node_modules into every target unconditionally, which
# was pure waste and also the exact COPY --from step BuildKit intermittently
# failed to resolve with "failed to calculate checksum of ref ...: not found"
# on this repo's CI runners (reproduced across buildx v0.35.0/v0.36.1, with
# and without the GHA cache, alone and concurrent, disk headroom confirmed
# fine every time — never root-caused beyond "eliminate the unneeded COPY").
FROM node:${NODE_VERSION} AS deps-production-base

# build-base + python3-dev + opus-dev: @discordjs/opus falls back to a source
# build whenever its musl prebuilt is missing for the current base image
# (alpine/musl bumps rename the prebuilt — 404'd 2026-06-12, #1309). Same
# toolchain the build stage carries (L50) and the same failure class the
# frontend stage comment below documents from PR #846.
RUN apk add --no-cache build-base python3 python3-dev opus-dev && rm -rf /var/cache/apk/* && npm install -g npm@latest && npm cache clean --force

WORKDIR /app

# All four package.json files stay copied (not just the target's own) so npm
# workspace resolution below sees the same workspace graph as the original
# single-stage version — only which node_modules directories get copied (and
# therefore pruned/shipped) actually differs per target.
COPY --from=manifests /m/ ./

# Independent npm ci instead of COPY --from=installed-deps (issue #2015).
# installed-deps is concurrently extended by a second live branch
# (source-copied, via FROM inheritance) for the whole rest of this build —
# COPY --from of it while that's happening hit a BuildKit race ("failed to
# calculate checksum of ref ...: not found"), non-deterministically but at
# a very high rate on GH Actions runners, and never resolved by cache
# tuning or retries alone (#2002, #2013, #2016). Running npm ci here
# duplicates the @discordjs/opus native compile once — this stage is
# shared by both deps-production-bot and deps-production-backend below, so
# it's a one-time cost per build, not per target — but fully decouples this
# lineage from installed-deps: no more cross-stage read of a stage still
# being written to elsewhere.
RUN --mount=type=cache,id=npm,target=/root/.npm,sharing=locked \
    YOUTUBE_DL_SKIP_DOWNLOAD=1 \
    npm ci --legacy-peer-deps --no-audit --no-fund

FROM deps-production-base AS deps-production-bot
RUN npm prune --omit=dev --legacy-peer-deps
# The bot loads discord-player-youtubei with a dynamic import, so an
# undeclared transitive dep (simple-ytdl-core in 3.1.0, 2026-10-20) only
# showed up in prod logs as "YouTube extractor unavailable". Fail the build
# instead, after the prune, from the bot workspace like the runtime does.
WORKDIR /app/packages/bot
RUN node --input-type=module -e "const m = await import('discord-player-youtubei'); if (typeof m.YoutubeExtractor !== 'function') throw new Error('YoutubeExtractor export missing')"
WORKDIR /app
# Same guard as deps-production-backend below: nested workspace node_modules
# can hoist away between installs and COPY --from hard-fails on a missing dir.
RUN mkdir -p packages/shared/node_modules packages/bot/node_modules

FROM deps-production-base AS deps-production-backend
RUN npm prune --omit=dev --legacy-peer-deps
# Whether npm nests any deps under packages/backend/node_modules (vs fully
# hoisting to root) depends on the lockfile resolution and can flip between
# installs with no source change (e.g. deepmerge-ts override regen dropped
# it to zero). COPY --from of a nonexistent dir hard-fails the build, so
# guarantee the dir exists — empty is harmless, real nested deps still copy.
RUN mkdir -p packages/backend/node_modules packages/shared/node_modules

# Production stage — bot (full runtime with ffmpeg/opus/yt-dlp)
FROM base-runtime AS production-bot

ENV NODE_ENV=production \
    NPM_CONFIG_LOGLEVEL=silent

WORKDIR /app

COPY --from=deps-production-bot /app/node_modules ./node_modules
COPY --from=deps-production-bot /app/packages/shared/package*.json ./packages/shared/
COPY --from=deps-production-bot /app/packages/bot/package*.json ./packages/bot/
COPY --from=deps-production-bot /app/packages/bot/node_modules ./packages/bot/node_modules
# packages/shared's own node_modules. npm nests a dep here instead of hoisting
# it whenever another workspace pins a conflicting range (packages/frontend also
# depends on axios, so both copies nested). shared/dist imports these at
# runtime, so omitting this directory kills the container with
# ERR_MODULE_NOT_FOUND. 9 packages are nested here as of this commit, which is
# why this copies the whole directory rather than naming one dep. It comes from
# deps-production-bot, so it is already devDep-pruned.
COPY --from=deps-production-bot /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build-bot /app/packages/shared/dist ./packages/shared/dist
COPY --from=source-copied /app/packages/shared/src/generated ./packages/shared/src/generated
COPY --from=source-copied /app/packages/shared/src/generated ./packages/shared/dist/generated
COPY --from=build-bot /app/packages/bot/dist ./packages/bot/dist
COPY --from=source-copied /app/prisma ./prisma
# Bake the Prisma engines. `prisma`/`@prisma/engines` are devDeps, so the
# deps-production-bot `npm ci --omit=dev` above ships node_modules WITHOUT the
# migrate schema-engine — `prisma migrate deploy` then tries to download it at
# boot (fails for uid 1001 on a root-owned dir; needs the CDN reachable). The
# build stage's full `npm ci` already has the engines, so copy them in: no
# runtime download, no boot-time Prisma-CDN dependency. (#1734)
COPY --from=source-copied /app/node_modules/@prisma ./node_modules/@prisma

RUN mkdir -p downloads logs && \
    addgroup -g 1001 -S nodejs && \
    adduser -S bot -u 1001 -G nodejs && \
    chown -R bot:nodejs /app/downloads /app/logs /app/node_modules/@prisma && \
    chmod -R 755 /app/downloads

# Late layers, kept last so a release commit (root version bump) or a new
# COMMIT_SHA only invalidates these tiny layers, not the COPY --from layers
# above. The real root package.json carries the version the runtime reports
# (version.ts, shared environment.ts); the deps stages only see the
# normalized one from the manifests stage.
COPY package.json package-lock.json ./
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

# Nothing in the runtime image calls npm or npx: the CMD below and
# scripts/deploy*.sh run the Prisma CLI straight from node_modules/.bin
# (prisma is a production dependency). The npm bundled with the image carries
# its own copies of undici, tar, ip-address, brace-expansion and
# postcss-selector-parser that Trivy keeps flagging even on npm@latest, so the
# production stages drop npm and npx entirely. The development stage keeps
# them (it runs `npm ci` and `npm run dev`).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

USER bot

# Gateway readiness via /healthz — returns 200 when client.isReady(), 503 otherwise.
# Covers Redis reachability implicitly (the bot cannot complete login without it).
HEALTHCHECK --interval=15s --timeout=5s --start-period=45s --retries=3 \
    CMD node -e "require('http').get('http://127.0.0.1:9091/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# --max-http-header-size: youtube.com/iframe_api responses can exceed Node's
# 16 KB default (a ~13 KB connection-allowlist-report-only header), which made
# undici throw HeadersOverflowError and the YoutubeExtractor fail to activate.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy --config prisma/prisma.config.ts && exec node --max-http-header-size=65536 packages/bot/dist/index.js"]

# Production stage — backend (slim runtime, no media tools).
# Derives directly from node:${NODE_VERSION} instead of a no-op intermediate
# `base-runtime-backend` stage.
FROM node:${NODE_VERSION} AS production-backend
WORKDIR /app

ENV NODE_ENV=production \
    NPM_CONFIG_LOGLEVEL=silent

COPY --from=deps-production-backend /app/node_modules ./node_modules
COPY --from=deps-production-backend /app/packages/shared/package*.json ./packages/shared/
COPY --from=deps-production-backend /app/packages/backend/package*.json ./packages/backend/
COPY --from=deps-production-backend /app/packages/backend/node_modules ./packages/backend/node_modules
# packages/shared's own node_modules. npm nests a dep here instead of hoisting
# it whenever another workspace pins a conflicting range (packages/frontend also
# depends on axios, so both copies nested). shared/dist imports these at
# runtime, so omitting this directory kills the container with
# ERR_MODULE_NOT_FOUND. 9 packages are nested here as of this commit, which is
# why this copies the whole directory rather than naming one dep. It comes from
# deps-production-backend, so it is already devDep-pruned.
COPY --from=deps-production-backend /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build-backend /app/packages/shared/dist ./packages/shared/dist
COPY --from=source-copied /app/packages/shared/src/generated ./packages/shared/src/generated
COPY --from=source-copied /app/packages/shared/src/generated ./packages/shared/dist/generated
COPY --from=build-backend /app/packages/backend/dist ./packages/backend/dist
COPY --from=source-copied /app/prisma ./prisma
# prisma/@prisma/engines are devDeps, so deps-production-backend's `npm ci --omit=dev`
# ships node_modules WITHOUT the migrate schema-engine — `prisma migrate deploy`
# (run via this backend image, see scripts/deploy.sh) then fails to write the
# engine binary as the non-root `backend` user. The bot stage above already
# works around this by copying the build stage's full @prisma from ./node_modules
# (#1734/#1735); backend needs the same copy + chown, it just never got it.
COPY --from=source-copied /app/node_modules/@prisma ./node_modules/@prisma

# Base image openssl/zlib CVEs (see base-runtime) and no npm/npx at runtime
# (see production-bot): scripts/deploy*.sh run migrations through
# node_modules/.bin/prisma in this image.
RUN apk upgrade --no-cache libssl3 libcrypto3 zlib && \
    rm -rf /var/cache/apk/* /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx && \
    addgroup -g 1001 -S nodejs && \
    adduser -S backend -u 1001 -G nodejs && \
    chown -R backend:nodejs /app/packages/backend/dist /app/prisma /app/node_modules/@prisma

# Late layers, kept last so a release commit (root version bump) or a new
# COMMIT_SHA only invalidates these tiny layers, not the COPY --from layers
# above. The real root package.json carries the version the runtime reports
# (version.ts, shared environment.ts); the deps stages only see the
# normalized one from the manifests stage.
COPY package.json package-lock.json ./
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

USER backend

EXPOSE 3000

# Probes the public health route and requires 200. It used to hit the
# admin-only /api/toggles/global, which answered 401 (logged as a WARN
# every 30 s) and passed on any status below 500 (#2670).
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://127.0.0.1:3000/api/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))" || exit 1

CMD ["node", "packages/backend/dist/index.js"]

# Production stage — frontend (static SPA served by non-root nginx).
# Replaces the former standalone Dockerfile.frontend.
FROM nginxinc/nginx-unprivileged:1.31-alpine AS production-frontend

# Patch Alpine OS packages to current Alpine 3.21 package index versions.
# See nginx/Dockerfile for context (same base image, same CVE exposure).
USER root
RUN apk upgrade --no-cache && rm -rf /var/cache/apk/*
USER nginx

COPY --from=frontend-dist /app/packages/frontend/dist /usr/share/nginx/html
COPY nginx/frontend.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080

# nginx-unprivileged is alpine/busybox: its `sh` (ash) has no /dev/tcp (a bash
# builtin), so the previous probe could never run -> false-positive "unhealthy".
# busybox wget is present and reaches the unprivileged :8080 listener.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
