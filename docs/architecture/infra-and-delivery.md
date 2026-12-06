# Infrastructure, data and delivery

**Status:** describes `main` at `e0a415a` (2026-12-06). Compose line numbers
drift; search by service name.

## TL;DR

- Production is one Docker Compose project on a home server (`lucky`),
  exposed only through nginx on port 8080 and a Cloudflare tunnel.
- Images are built on every push to `main` and tagged with the 7-char SHA.
  A **release** (release-please) triggers `deploy.yml`, which calls a webhook
  on the server; `scripts/deploy.sh` does the rest and posts a commit status.
- Data lives in Postgres 18 (Prisma) and Redis 8 (cache, pub/sub, BullMQ).
- Observability: Sentry (errors and logs), Prometheus plus Alertmanager,
  Loki via Alloy, Grafana, healthchecks.io heartbeats.

## Runtime topology

```mermaid
flowchart LR
    U[Discord users] <--> DG[Discord gateway and voice]
    W[Browser] --> CF[Cloudflare tunnel]
    W -.-> CFP[Cloudflare Pages: frontend copy]
    CF --> NG[nginx :8080]
    subgraph host [Compose project lucky, network lucky-network]
        NG -- "/api, /invite, /webhooks, /community" --> BE[backend :3000]
        NG -- "/" --> FE[frontend :8080]
        NG -- "/webhook/" --> WH[webhook :9000]
        BOT[bot :9091 metrics] <--> DG
        BOT --> PG[(postgres)]
        BOT --> RD[(redis)]
        BE --> PG
        BE --> RD
        BOT --> RN[render :8080]
        BE --> RN
        BOT --> POT[bgutil-pot :4416]
        WH -- "docker.sock: recreates containers" --> DE[Docker engine]
    end
    BOT <-- "music:* pub/sub" --> RD
```

| Service                                                                                      | Limits                    | Notes                                                                                                |
| -------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `postgres`                                                                                   | 1 GB, 1 CPU               | `pg_isready`; also on `lucky-db-ro` for read-only Grafana.                                           |
| `redis`                                                                                      | 512 MB                    | AOF on, `maxmemory 256mb`, `allkeys-lru`.                                                            |
| `bot` (`lucky-bot`)                                                                          | 1 GB, **2 CPU**, 256 pids | yt-dlp per track start needs the CPU. Healthcheck `/healthz` (start 45 s). `stop_grace_period: 30s`. |
| `backend`                                                                                    | 512 MB                    | `/api/health`.                                                                                       |
| `frontend`                                                                                   | 128 MB                    | Static build behind nginx.                                                                           |
| `nginx`                                                                                      | 128 MB                    | **Only host port.** Upstreams in `nginx/upstream-active.conf`.                                       |
| `render`                                                                                     | 128 MB, read-only fs      | Rust sidecar (`packages/render`) for recap, portrait and playlist images.                            |
| `webhook`                                                                                    | 384 MB                    | Runs `deploy/hooks.json`; mounts the repo and `docker.sock`. 128 MB caused an OOM on 2.88.0.         |
| `bgutil-pot`                                                                                 | 256 MB                    | YouTube PO token provider for yt-dlp.                                                                |
| `cloudflared`                                                                                | profile `tunnel`          | Config `config-lucky.yml` lives on the host, not in the repo.                                        |
| Prometheus, Grafana, Loki, Alloy, Alertmanager, node-exporter, cAdvisor, docker-socket-proxy | profile `observability`   | No host ports.                                                                                       |

Other compose files: `docker-compose.staging.yml` (own stack with blue/green
backend and frontend, label `staging` on a PR deploys it) and
`docker-compose.dev.yml` (local).

## Delivery pipeline

```mermaid
sequenceDiagram
    autonumber
    participant PR as Pull request
    participant CI as GitHub Actions
    participant GH as ghcr.io
    participant RP as release-please
    participant DY as deploy.yml
    participant WH as webhook on host
    participant DS as deploy.sh
    PR->>CI: ci.yml, No AI footer, migration gate, destructive interaction gate
    PR->>PR: squash merge to main
    CI->>GH: docker-publish: bot, backend, frontend, nginx, render as :sha
    RP->>RP: release PR accumulates merged changes
    Note over RP: deploys are batched: the owner merges the release PR at a quiet time
    RP->>DY: release published
    DY->>GH: wait for images, Sentry release
    DY->>WH: POST /webhook/deploy with secret and SHA
    WH->>DS: deploy-wrapper.sh detaches deploy.sh
    DS->>DS: lock, resolve image tag, checkout, pull
    DS->>DS: postgres and redis up, prisma migrate deploy, status and relation guards
    DS->>DS: bot drain decision, roll out (bot through a standby handover), tunnel restart, health checks
    alt healthy
        DS->>DS: write .deploy-last-good-sha, launch drain watcher if deferred
    else unhealthy
        DS->>DS: attempt_rollback to last good SHA
    end
    DS-->>DY: GitHub commit status
    DY->>DY: OAuth smoke tests, wait for homelab status
```

Details:

- PR checks (`ci.yml`): lint, type-check, shared exports, nginx route parity,
  locale parity, docs coverage, tests for shared (with a DB), backend, bot,
  frontend, YouTube smoke, madge on the bot, Rust fmt/clippy/test, Docker
  build matrix, the migration gate ("Migrations apply on Postgres 18"), doc links
  and promtool rules (path-filtered), all jobs of `ci.yml`. Plus `ai-footer.yml`,
  `destructive-interaction-gate.yml`, path-filtered e2e and bundle size.
- `deploy.yml` also runs on manual dispatch with `rollback_sha`,
  `force_bot_restart` and `allow_deploy_unverified_oauth`.
- `deploy-frontend-cf.yml` publishes the frontend to Cloudflare Pages after a
  deploy.
- How the bot is swapped (standby handover over a Redis lease, each server
  moved at its own track end, the swap priority rule, the SIGUSR2 fallback):
  [deploy-handover.md](deploy-handover.md). Full deploy reference:
  [ci-cd.md](../operations/ci-cd.md). Release batching: [release-cadence.md](../operations/release-cadence.md).

## Data layer

Prisma schema: `prisma/schema.prisma`, client generated into
`packages/shared/src/generated/prisma`. Guild-scoped models point to
`Guild.discordId` with cascade delete. Event tables (`ActivationEvent`,
`InviteClick`, `CommandEvent`, `TopggVote`) are keyed by IDs without foreign
keys.

| Domain                    | Models                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Identity and auth         | `User`, `UserPreferences`, `Session`, `LastFmLink`, `SpotifyLink`                                                      |
| Guild and settings        | `Guild`, `GuildSettings`, `GuildFeatureToggle`, `GlobalFeatureToggle`, `GuildSubscription`                             |
| Music sessions            | `GuildSession`, `NamedQueue`, `MusicSessionSnapshot` (one per guild), `GuildCounter`                                   |
| History and taste         | `TrackHistory` (30 day retention), `LikedTrack`, `UserArtistPreference`, `UserTrackFeedback`, `Recommendation`         |
| Recap                     | `RecapWeek`, `WeeklyDigestSnapshot`, `DjWeekAward`, `UserAchievement`                                                  |
| Growth                    | `GuildJoinSource`, `InviteClick`, `ActivationEvent`, `GuildMembershipEvent`, `CommandEvent`                            |
| Votes                     | `IdeaVote`, `TopggVote`, `TopggVoteEvent`                                                                              |
| Moderation and automation | `ModerationCase`, `AutoModSettings`, `GuildAutomationManifest/Run/Drift`, `GuildRoleGrant`, `BatchJob`, `BatchJobItem` |
| Community                 | reaction roles, levels, starboard, auto messages, custom commands, logs, birthdays, reminders, giveaways               |
| Integrations              | Twitch notifications and roles, RSS subscriptions, scheduled events                                                    |
| Support                   | `SupportSession`, `SupportReport`, `UserFeedback`                                                                      |

Migrations run in `deploy.sh` before the rollout; a schema change always
recreates the bot. Guide: [database-migrations.md](../guides/database-migrations.md).

### Redis

| Key or channel                                                   | Writer                        | Reader           |
| ---------------------------------------------------------------- | ----------------------------- | ---------------- |
| `music:command` (pub/sub)                                        | backend                       | bot              |
| `music:result`, `music:state` (pub/sub), `music:state:<guildId>` | bot                           | backend          |
| `twitch:refresh` (pub/sub)                                       | backend                       | bot              |
| `bot:stats:totalMembers`                                         | bot                           | backend `/stats` |
| `bot:ops:liveSessions`                                           | bot (every 60 s)              | backend admin    |
| `spotify:blockedUntil`, `spotify:resp:v1:<digest>`               | Spotify gate (both)           | both             |
| `lucky:spotify_src:*`, `lucky:spotify_isrc:*`                    | bot                           | bot              |
| `server_playlist_offer:<guild>`                                  | bot                           | bot              |
| `job:<id>:progress`, BullMQ `batch-jobs`                         | bot                           | bot, backend     |
| `webapp:session:*`                                               | backend                       | backend          |
| `lucky:bot:active:<CLIENT_ID>`                                   | deploy handover lease (#3579) | bot              |
| `lucky:bot:standby:<CLIENT_ID>` (15 s TTL)                       | standby presence (#3616)      | old bot          |
| `lucky:handover:guild:<CLIENT_ID>` (pub/sub)                     | old bot, per guild (#3616)    | standby          |

Key definitions: `packages/shared/src/services/music/types.ts`,
`packages/shared/src/constants/`, `packages/shared/src/utils/spotify/`.

## Observability

| Signal          | Source                                                                          | Where to read                                                                                                               |
| --------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Errors and logs | Sentry SDK, shared init in `packages/shared/src/utils/monitoring/sentry.ts`     | Sentry issues and logs (`message:"*...*"` queries).                                                                         |
| Metrics         | bot `:9091/metrics`, backend `:3000/metrics`, render                            | Prometheus (`observability/prometheus/prometheus.yml`, 30 s). A homelab Prometheus also scrapes through `lucky-monitoring`. |
| Alerts          | `observability/prometheus/rules/` (validated by the `promtool` job in `ci.yml`) | Alertmanager: email; Watchdog to an off-box dead man's switch.                                                              |
| Container logs  | Alloy (allowlist: bot, backend, render)                                         | Loki, 30 days.                                                                                                              |
| Dashboards      | `observability/grafana/dashboards/`                                             | inicio, erros, logs, negocio, produto, sistema.                                                                             |
| Uptime          | `packages/shared/src/utils/monitoring/heartbeat.ts`                             | healthchecks.io; the bot pings only while ready.                                                                            |

Bot metrics used by the deploy: `lucky_bot_active_listener_sessions`,
`lucky_bot_restart_drain_supported`, `lucky_bot_handover_supported`,
`lucky_bot_standby`, `lucky_bot_swap_blocking_sessions`,
`lucky_bot_swap_protected_mid_track_sessions`,
`lucky_bot_guild_handover_supported`, `lucky_bot_guild_handover_pending`.

More: [observability.md](../operations/observability.md),
[sentry-monitoring.md](../operations/sentry.md), [logging.md](../guides/logging.md).
