# Sentry monitoring

Lucky already initializes Sentry from the shared monitoring layer, and the bot now passes bot-specific identity so issues are easier to group.

Required environment variable:

- `SENTRY_DSN`: project DSN from Sentry project settings

Optional environment variables:

- `SENTRY_ENABLED`: set to `false` to disable Sentry even outside development
- `SENTRY_ENVIRONMENT`: overrides the environment reported to Sentry
- `SENTRY_RELEASE`: release or commit identifier for deploy tracking
- `SENTRY_SERVER_NAME`: hostname or instance name shown in Sentry
- `SENTRY_APP_NAME`: top-level app tag, defaults to the caller-provided app name when set
- `SENTRY_SERVICE_NAME`: service tag, useful when backend and bot share the same org/project
- `SENTRY_TRACES_SAMPLE_RATE`: override performance trace sampling (`/metrics`, `/healthz` and `/api/health` are never traced)

Docker and host wiring:

- `docker-compose.yml` forwards the supported `SENTRY_*` variables into the production `bot` and `backend` containers.
- `docker-compose.dev.yml` forwards the same variables for local parity, but now defaults `SENTRY_ENABLED=false` so local runs do not imply Sentry is active.
- On the homelab host, add the variables to `/home/luk-server/Lucky/.env` alongside the other compose secrets before restarting the bot.

Example:

```env
SENTRY_DSN=...
SENTRY_ENABLED=true
SENTRY_ENVIRONMENT=production
SENTRY_RELEASE=lucky-bot@<git-sha>
SENTRY_SERVER_NAME=<host-name>
SENTRY_APP_NAME=lucky
SENTRY_SERVICE_NAME=bot
```

Behavior:

- **Development**: no events are sent
- `isSentryEnabled()` short-circuits when `NODE_ENV === 'development'`, so simply forwarding `SENTRY_*` variables into the dev compose stack does not enable local event delivery by itself
- **Production/staging**: errors, breadcrumbs, and configured performance telemetry are sent when `SENTRY_DSN` is configured
- **Fatal shutdowns**: Lucky now flushes pending Sentry events before process exit on startup failures and shared fatal error handlers

Bot-specific tags:

- `app: lucky`
- `service: bot`
- `runtime: discord-bot`

One-time verification:

```bash
npm run sentry:test --workspace=packages/bot
```

For the production container after deploy, use the built script instead:

```bash
docker-compose exec bot npm run sentry:test:dist --workspace=packages/bot
```

The script emits a warning-level message with `trigger=manual-sentry-test` and waits for Sentry to flush before exiting. Use it once to confirm the project wiring, then rotate the DSN if it was exposed in screenshots, logs, or shell history.

## Extraction failure fingerprinting (#2876)

Player errors (`player-error` group, any provider) whose message matches a
yt-dlp failure class are fingerprinted by `['player-error', provider, failure_class]`,
where `failure_class` is one of `forbidden | botcheck | empty | timeout`. Player
errors that match none of these (`other`) keep Sentry's default grouping, so a new
distinct bug still opens its own issue.

The `youtube-extraction-exhausted` message event is fingerprinted by
`['youtube-extraction-exhausted', failure_class]`, where `failure_class` is the
first YouTube failure of the play: `forbidden | botcheck | empty | timeout | other`
(yt-dlp classes), `no_match` (search returned only rejected candidates),
`breaker_open` (yt-dlp skipped because the 403 breaker is open), or `none` (no
YouTube failure was recorded).

This keeps each root cause in a single Sentry issue across redeploys, instead of
creating a new group with every code change or stage-list update.

### Resolving extraction-failure issues

Only resolve a `player-error` or `youtube-extraction-exhausted` issue when the
underlying fix has been **deployed to production**. Use **"Resolve in current release"**
after the deploy, so Sentry re-opens the issue automatically if the same failure
class reappears on that release or a later one.

Do not resolve `forbidden` or `botcheck` classes in response to a temporary
quiet period; they re-appear whenever YouTube access-denial resumes.

## Release markers and heartbeat

From the observability remediation plan ([`decisions/2026-05-30-observability-remediation-strategy.md`](../../decisions/2026-05-30-observability-remediation-strategy.md)). Metric alerts live in [`observability/`](../../observability/README.md). Both pieces below are no-op until their secrets or URLs are set.

### Deploy-success detection (Sentry releases + frontend source maps)

**Wired in this repo:** `deploy.yml` creates + finalizes a Sentry release keyed on the
deployed commit SHA (the same value the app already tags via `SENTRY_RELEASE`/`COMMIT_SHA`);
`packages/frontend/vite.config.ts` uploads source maps via `@sentry/vite-plugin`.

**Manual steps (one-time):**

1. Create a Sentry **internal integration / auth token** with `project:releases` +
   `org:read` scope (org `lucas-santana-gm`, project `lucky`).
2. Add it as a secret named `SENTRY_AUTH_TOKEN`:
    - **GitHub Actions** → repo Settings ▸ Secrets and variables ▸ Actions (drives the
      `deploy.yml` release markers).
    - **Vercel** → project env, Production scope (drives frontend source-map upload at
      `vite build`).
3. (Optional) Override org/project via repo **variables** `SENTRY_ORG` / `SENTRY_PROJECT`;
   defaults are `lucas-santana-gm` / `lucky`.

Until the token exists, the `Sentry release: create/finalize` steps are skipped
(`if: env.SENTRY_AUTH_TOKEN != ''`) and the Vite plugin is not added: builds are
byte-identical to today.

**What it buys:** Sentry attributes errors to a release and can flag "release deployed
but events stopped": the class of failure that hid the v2.15.x silent-deploy incident.

### Liveness heartbeat

**Wired in this repo:** bot and backend call `startHeartbeat()` (shared module
`packages/shared/src/utils/monitoring/heartbeat.ts`). Each posts to the configured
monitor on startup and every `HEARTBEAT_INTERVAL_MS` (default 60s), with the running
version in the ping body. No-op when no URL is set. The bot passes an `isReady`
gate so a disconnected gateway goes silent instead of pinging (issue #2390).

**Runtime env vars** (set in the deployed `.env`: `.env.example` is intentionally not
edited here as it is treated as secret-bearing):

| Var                           | Purpose                                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `HEARTBEAT_PING_URL`          | On-box Healthchecks ping URL. Catches "service died, box alive".                                                            |
| `HEARTBEAT_PING_URL_EXTERNAL` | **Off-box** monitor (healthchecks.io free / UptimeRobot). Catches a full homelab reboot that also kills the on-box monitor. |
| `HEARTBEAT_INTERVAL_MS`       | Ping interval (default `60000`). Keep below the monitor's period+grace.                                                     |

**Manual steps:**

1. Create two checks (one per service, or one shared) on the **on-box** Healthchecks
   instance; set period ≈ 60s and grace ≈ 30-60s; route the check's alert to Discord.
2. Create one **off-box** check (healthchecks.io free tier or UptimeRobot) and set its
   URL as `HEARTBEAT_PING_URL_EXTERNAL`.
3. Add the URLs to the bot/backend runtime env.

---

Dashboard: https://sentry.io/organizations/your-org/projects/

For SDK usage and configuration, see [Sentry Node.js docs](https://docs.sentry.io/platforms/node/).
