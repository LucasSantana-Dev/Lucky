# Lucky Architecture

**Flows with diagrams:** [docs/architecture/](README.md) (bot runtime, music pipeline, web panel, infra and delivery, deploy without a pause).

**Quick reference:** [Package structure](#package-structure) · [Where to add code](#package-layouts) · [Command loading (bot)](#command-loading-bot) · [Data layer](#data-layer-prisma-redis) · [Building](#building) · [Dependencies](../guides/dependencies.md)

## Overview

Lucky is structured as a modular monolith with clear separation of concerns across multiple packages. **Production runs only `packages/bot` (Discord bot) and `packages/backend` (Express API).** There is no root `src/` entry point; all runtime code lives in packages.

## Entry points

| Package      | Entry file                              | Role                                                                          |
| ------------ | --------------------------------------- | ----------------------------------------------------------------------------- |
| **bot**      | `packages/bot/src/index.ts`             | Ensures env, error handlers, Sentry; then `initializeBot()` from `bot/start`. |
| **backend**  | `packages/backend/src/index.ts`         | Ensures env, error handlers, Sentry; then `startWebApp()` from `server.ts`.   |
| **frontend** | `packages/frontend/src/main.tsx` (Vite) | React app entry.                                                              |
| **shared**   | No process entry                        | Consumed by bot and backend via `@lucky/shared`.                              |

## Stack decisions

- **Backend**: Express (Node.js). NestJS is not used; the existing Express API in `packages/backend` is sufficient and avoids the extra structure and migration cost of NestJS.
- **Database**: PostgreSQL with Prisma (schema in repo root; shared client via `@lucky/shared`). Supabase is not used for the bot or backend; Prisma + Postgres keeps one source of truth and avoids splitting data between Supabase and the bot. Supabase can be considered later only if a separate product (e.g. a Next.js app with its own auth/RLS) needs it.

## Package Structure

```
packages/
├── shared/      # Shared code (config, services, utils, types)
├── bot/         # Discord bot application
├── backend/     # Express API server
└── frontend/    # React web application
```

## Package Dependencies

- **shared**: No dependencies on other packages (base package). Single source for database (Prisma), Redis, feature toggles, reaction roles, Twitch notifications, track history, guild settings.
- **bot**: Depends on `@lucky/shared` only. Commands and music logic live in `packages/bot`; add new commands there.
- **backend**: Depends on `@lucky/shared` only. API routes and auth live in `packages/backend`; add new API routes there.
- **frontend**: Independent (React application)

## Communication

- **Bot ↔ Backend**: HTTP API calls (when needed)
- **Frontend ↔ Backend**: HTTP API via Nginx proxy
- **All ↔ Database/Redis**: Direct access via shared services

## Nginx Routing

The nginx container listens on port 80 and proxies to backend and frontend. In docker-compose, nginx is exposed as **8080** on the host so the app is available at `http://localhost:8080`.

- **`/api`** and **`/api/*`** → Backend (backend:3000)
- **`/`** (everything else) → Frontend (frontend:80)

Config: `nginx/nginx.conf`.

## Deployment & hosting

Production serves through **three independent layers**, each with its own config file. Editing the wrong one is a common mistake (fixing the `/invite` redirect took three PRs - #1889, #1893, #1895 - before landing in the file that actually served that host).

| host                          | served by                                                                                                           | config                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `lucky.lucassantana.tech`     | **Cloudflare Pages**, project `lucky-webapp` (`.github/workflows/deploy-frontend-cf.yml`, after the release deploy) | `packages/frontend/public/_redirects`, `_headers` |
| `lucky-api.lucassantana.tech` | Cloudflare Tunnel → homelab nginx                                                                                   | `nginx/nginx.conf`                                |
| self-hosted `docker compose`  | the same nginx image, serving frontend + API together                                                               | `nginx/nginx.conf`                                |
| preview deploys               | Vercel (legacy; production migrated off on 2026-06-25)                                                              | `vercel.json`                                     |

**How to tell which layer answered a request.** All three allow the Cloudflare beacon (`https://static.cloudflareinsights.com`) in `script-src`, so compare `report-uri` instead: `_headers` uses the absolute `https://lucky-api.lucassantana.tech/api/security/csp-report`, nginx and helmet the relative `/api/security/csp-report`. On `lucky-api`, nginx sets the CSP only in `location /` (the SPA); `/api/*` responses carry helmet's.

```bash
curl -sD - -o /dev/null https://lucky.lucassantana.tech/ | grep -i content-security-policy
```

**`nginx.conf` only proxies `/api` as a rule** (plus the explicit `/invite`, `/webhook/`, `/webhooks/` location blocks). Anything else falls through to the SPA - a new public path served by the backend needs its own `location` block.

**`_redirects` is evaluated top to bottom**, and the `/* /index.html 200` catch-all swallows any rule placed below it.

## Docker Services

| Service      | Role                                                 |
| ------------ | ---------------------------------------------------- |
| **postgres** | PostgreSQL database                                  |
| **redis**    | Redis cache                                          |
| **bot**      | Discord bot (uses shared, Prisma, Redis)             |
| **backend**  | Express API (port 3000; uses shared, Prisma, Redis)  |
| **frontend** | React app served by Nginx (port 80 inside container) |
| **nginx**    | Reverse proxy (port 80; host 8080)                   |

Only **nginx** is exposed on the host (port 8080). Build targets: `production-bot`, `production-backend`, `development` (bot). Logging: json-file with max-size 10m, max-file 3. See [docker.md](../guides/docker.md).

## Development

Each package can be developed independently:

- `npm run dev:bot` - Start bot in watch mode
- `npm run dev:backend` - Start backend in watch mode
- `npm run dev:frontend` - Start frontend dev server

## Project structure and conventions

### Root layout

- **packages/** – All runtime code (shared, bot, backend, frontend).
- **prisma/** – Schema and migrations (single source of truth; shared via `@lucky/shared`).
- **docs/** – Setup guides, architecture, and feature docs.
- **scripts/** – Shell scripts (discord-bot.sh, setup-database.sh, etc.).
- **cloudflared/** – Tunnel config example (see [cloudflare-tunnel.md](../guides/cloudflare-tunnel.md)).
- **nginx/** – Nginx config for production proxy.
- No root `src/`; entry points are in each package.

### Package layouts

| Package      | Layout                                                                                                                                 | Where to add                                                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **shared**   | `src/config/`, `src/services/`, `src/types/`, `src/utils/`                                                                             | New config in config/; new services in services/; shared types in types/; composables and helpers in utils/.                                                   |
| **bot**      | `src/functions/{automod,general,management,moderation,music}/commands/`, `src/handlers/`, `src/utils/`, `src/services/`, `src/events/` | New slash command: add file under `functions/<category>/commands/` or folder + re-export (see command loading below). Handlers, utils, and services by domain. |
| **backend**  | `src/routes/`, `src/services/`, `src/middleware/`                                                                                      | New API: route in routes/, logic in services/.                                                                                                                 |
| **frontend** | `src/components/`, `src/pages/`, `src/hooks/`, `src/stores/`, `src/services/`                                                          | New page in pages/; shared UI in components/; API client in services/.                                                                                         |

### Command loading (bot)

Commands are loaded by scanning **top-level** `.ts`/`.js` files in each `functions/<category>/commands/` directory. So:

- **Single-file command**: Add `commands/foo.ts` that exports a Command (default or named `command`). It is loaded automatically.
- **Multi-file command**: Use a folder (e.g. `commands/queue/`) with an `index.ts` that exports the Command. Add a **re-export file** `commands/queue.ts` that does `export { default } from './queue/index'` so the loader sees a top-level `queue.ts` and loads it.

Keep one re-export per folder command; name the re-export file to match the command name (e.g. `queue.ts` for the queue command).

### Principles for maintainability

1. **Consistency over perfection** – Follow the same pattern in each area (e.g. all music commands either single-file or folder + re-export). Document the rule; don’t mix styles without reason.
2. **Shallow where possible** – Prefer flat or one level of nesting for new code. Deeper trees (e.g. `play/`, `queue/`) exist where the feature needs many files; don’t add layers (e.g. extra “domain” folders) unless there’s a clear benefit.
3. **One place for cross-cutting concerns** – DB, Redis, config, and shared types live in `@lucky/shared`. Bot-only helpers stay in `packages/bot/src/utils/` or under the feature.
4. **Avoid big restructures** – Prefer small, incremental improvements when touching code. Don’t rename large trees or split packages for structure alone.
5. **Path aliases** – `packages/bot/tsconfig.json` already has `@/*` → `./src/*`, so you can use `@/utils/...`, `@/handlers/...` etc. Use them in new code if you prefer; migrate old relative imports gradually.

### What not to do

- Don’t move Prisma into a package; the schema at repo root is the single source of truth.
- Don’t add extra abstraction layers (e.g. “domain”, “application”) unless a concrete problem (e.g. testing, reuse) requires it.
- Don’t create one-off scripts or throwaway docs; keep scripts and docs long-term useful (see project rules).

### Internal layer boundaries (bot package)

`packages/bot/src/` has two boundaries that are documented conventions, not lint-enforced rules (decision below):

- **`handlers/` vs `functions/`** — `handlers/` is global bot lifecycle infra (player events, button/context-menu routing); `functions/` is feature command code, organized by category (`music/`, `moderation/`, etc.). The intended direction is `functions/` may call into `handlers/`, not the reverse — a handler routing to feature code (e.g. `handlers/musicButtonHandler.ts` calling into `functions/music/...`) is the layer inversion to avoid. An architecture audit (2026-08-10) found this already violated in both directions; tracked in [#1961](https://github.com/LucasSantana-Dev/Lucky/issues/1961).
- **`utils/` vs `services/`** — `utils/` is for pure, stateless helper functions. Anything holding mutable state, running a timer/interval, or making a DB/external-API call is a service and belongs in `services/`, not `utils/`. The same audit found stateful classes (e.g. `MusicWatchdogService` in `utils/music/watchdog.ts`, `BirthdayScheduler` in `utils/general/birthdayScheduler.ts`, autoplay orchestration with Spotify calls in `utils/music/autoplay/`) that read as utilities but aren't; tracked in [#1968](https://github.com/LucasSantana-Dev/Lucky/issues/1968).

**Current decision (2026-08-10, after researching module-boundary tooling and debating the tradeoffs — see #1961 and #1968 for the discussion):** don't add a lint dependency for this yet. Both violations are acyclic (CI's `madge` cycle check doesn't catch them) and not currently blocking development. Adding enforcement tooling _while_ onboarding external contributors was judged higher-friction than the debt itself at this repo's change velocity. Plan, in order:

1. Document the rule here (this section) + gate the two boundaries via `.github/CODEOWNERS` as an interim, review-based check.
2. Physically move the stateful code flagged in #1968 out of `utils/` into `services/` (no tooling needed for this step).
3. After external contributors have been onboarded for a while, check whether either boundary is actually getting violated in practice.
4. Only if it is: add an ESLint `no-restricted-imports` rule for the specific violated direction, as a warning first. A dedicated architecture-linter package was evaluated and rejected — see #1961 for the reasoning.

If you're touching either boundary and unsure which side something belongs on, ask in the PR rather than guessing — that's cheaper than the tooling for now.

### Repo checklist (matches this doc)

- No `src/` at repo root; all runtime code under `packages/`.
- Prisma schema and migrations in `prisma/` at repo root; client used via `@lucky/shared`.
- Bot commands: single-file under `functions/<category>/commands/*.ts` or folder + re-export (e.g. `queue.ts` → `queue/index.ts`).
- Backend API: routes in `packages/backend/src/routes/`, logic in `services/`.
- Nginx: `location /api` → backend:3000, `location /` → frontend:80.

## Data layer (Prisma, Redis)

- **Prisma**: Schema and migrations in `prisma/` at repo root; client from `@lucky/shared`. Used for guild settings, track history, feature toggles, and app data.
- **Redis**: Used by shared for session storage (backend), track history, guild settings cache, and rate limiting. Configure via `REDIS_URL`; see `.env.example`.

## Monitoring (Sentry)

Set `SENTRY_DSN` to enable error tracking and performance monitoring. Sentry is disabled when `NODE_ENV=development`. See [sentry-monitoring.md](../operations/sentry.md) for env vars and dashboard.

## Troubleshooting

- **YouTube parser errors** (e.g. `InnertubeError: CompositeVideoPrimaryInfo not found`): YouTube.js can lag behind YouTube API changes. The bot uses fallback search and retries; if errors persist, update `youtubei.js` / `discord-player-youtubei` or check upstream issues.

## Dependencies

See [dependencies.md](../guides/dependencies.md) for the full dependency overview: what each package uses, what is reliable and non-deprecated, and how to upgrade without over-engineering.

## Building

Build all packages:

```bash
npm run build
```

Build individual packages:

```bash
npm run build:shared
npm run build:bot
npm run build:backend
npm run build:frontend
```
