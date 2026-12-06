# Deploy without a pause: drain, restore and handover

**Status:** describes `main` at `e0a415a` (2026-12-06). Sections marked
**PLANNED** describe work that is open or not started; treat them as design,
not behavior.

**Goal (owner, 2026-12-06):** the smallest possible silence for people
listening when a new bot version rolls out. Target pause 7 to 8 s, 10 s at
most. Servers early in their experience must not hear the swap at all.

## TL;DR

1. `scripts/deploy.sh` rolls out every service. If the bot needs a recreate
   and someone is listening, it **defers** the bot and starts a detached
   watcher (`scripts/deploy/bot-drain.sh`).
2. The watcher sends the bot **SIGUSR2** once. The bot then **holds** each
   session at the start of its next track (`restartDrain.ts`), saves it, and
   posts a short "new version coming" note (`restartNotice.ts`).
3. Held sessions stop counting in `lucky_bot_active_listener_sessions`. When
   the gauge reads `0` (or after the 4 min grace), the watcher recreates the
   bot under the deploy lock.
4. The old bot saves every queue on SIGTERM. The new bot **prewarms** the
   saved tracks' streams before login (#3577) and **restores sessions first**
   on `clientReady` (#3576), before command registration, Twitch and RSS.
5. Since #3578 the bot also computes a **swap plan** (blocking, protected,
   cuttable). It is only logged and exported as metrics: the deploy does not
   wait on it yet.

## Components

| Piece               | File                                                                        | Role                                                                                          |
| ------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Deploy orchestrator | `scripts/deploy.sh`                                                         | Pull, migrate, guard, roll out, health, rollback. Calls the drain right before the rollout.   |
| Drain               | `scripts/deploy/bot-drain.sh`                                               | Decide recreate vs defer, signal SIGUSR2, watch, recreate, roll back the bot image.           |
| Signal handler      | `packages/bot/src/index.ts`                                                 | `SIGUSR2` registered before any `await` (Node's default for SIGUSR2 is to exit).              |
| Hold at boundary    | `packages/bot/src/services/musicManagement/restartDrain.ts`                 | Request state, held sessions, `HOLD_GRACE_MS` (4 min), `RELEASE_MS` (10 min).                 |
| Hold trigger        | `packages/bot/src/handlers/player/trackEventHandlers.ts`                    | On `playerStart`, `holdAtTrackStart()` pauses and saves the session.                          |
| Listener gauge      | `packages/bot/src/utils/monitoring/prometheus.ts`                           | `lucky_bot_active_listener_sessions` excludes held sessions; reads `0` after the grace.       |
| Notice              | `packages/bot/src/services/musicManagement/restartNotice.ts`                | One chat message per listening session; new bot edits it to "back" and deletes it after 30 s. |
| Snapshot            | `packages/bot/src/services/musicRecommendation/sessionSnapshots.ts`         | Postgres snapshot of each queue; a held session is saved as playing, not paused.              |
| Shutdown save       | `packages/bot/src/bot/start/initializer.ts` (`saveMusicSnapshots`)          | SIGTERM awaits every save, bounded, before the client is destroyed.                           |
| Boot prewarm        | `packages/bot/src/services/musicManagement/startupStreamPrewarm.ts`         | Starts yt-dlp for up to 3 saved current tracks before the Discord login.                      |
| Restore first       | `packages/bot/src/handlers/clientHandler/service.ts`                        | `restoreSessionsOnStartup` runs first in `clientReady`, not awaited by the rest.              |
| Extractor wait      | `packages/bot/src/handlers/player/extractorReadiness.ts`                    | Restore waits for extractor registration, capped at 8 s.                                      |
| Restore             | `packages/bot/src/services/musicManagement/sessionStartupRestore.ts`        | Rejoin voice, re-queue, settle the notice. Snapshots older than 30 min are skipped.           |
| Swap plan           | `packages/bot/src/services/musicManagement/swapPlan.ts`, `swapPlanFacts.ts` | Pure tier rule plus facts from `track_history`; log `Swap plan`, two gauges.                  |

## Flow 1: deploy decides recreate or defer

```mermaid
flowchart TD
    A[deploy.sh: migrations and guards done] --> B{bot needs a recreate?}
    B -- no --> R[roll out other services]
    B -- yes --> C[bot_drain_cancel: stop an older watcher]
    C --> D{lucky-bot healthy?}
    D -- no --> X[recreate now]
    D -- yes --> E[bot_drain_decide with schema state]
    E --> F{DEPLOY_FORCE_BOT_RESTART?}
    F -- yes --> X
    F -- no --> G{listener gauge readable?}
    G -- no --> X
    G -- "0" --> X
    G -- "above 0" --> H{Prisma schema changed?}
    H -- yes --> X
    H -- no --> I{deferred longer than 4 h?}
    I -- yes --> X
    I -- no --> J[defer: keep the running bot]
    J --> K[bot_request_boundary_restart: SIGUSR2 once]
    K --> R
    X --> R
    R --> S{deploy healthy?}
    S -- yes, bot deferred --> W[launch detached bot_drain_watch]
    S -- no --> RB[attempt_rollback, clear the drain]
```

Rules worth knowing:

- An unreadable gauge means **recreate** during a deploy, but **skip one poll**
  inside the watcher (until the cap). A docker hiccup never cuts a session.
- A schema change always recreates: the migrations already ran, and an old
  bot must not keep running on a new schema.
- SIGUSR2 is sent only when `/metrics` shows
  `lucky_bot_restart_drain_supported 1`. An older bot would exit on it.
- The signal is not repeated for 11 min (`BOT_BOUNDARY_RESIGNAL_SECONDS`,
  just over the bot's 10 min `RELEASE_MS`).

## Flow 2: restart between songs

```mermaid
sequenceDiagram
    autonumber
    participant W as bot-drain watcher
    participant Old as old bot
    participant DB as Postgres snapshot
    participant Ch as guild text channel
    participant New as new bot
    W->>Old: docker kill -s USR2
    Old->>Old: requestRestartAtBoundary, start 10 min release timer
    Old->>Ch: restart notice "new version coming", one per listening session
    Old->>Old: startSwapPlanLog every 30 s
    loop each playerStart while requested
        Old->>Old: holdAtTrackStart: pause at 0:00
        Old->>DB: saveSnapshot, held saved as playing
    end
    loop every 5 s once signaled
        W->>Old: read lucky_bot_active_listener_sessions
    end
    Note over Old: held sessions do not count. After 4 min grace the gauge reads 0
    W->>W: gauge is 0, take the deploy lock
    W->>Old: docker compose up -d --no-deps bot, SIGTERM
    Old->>DB: saveMusicSnapshots, bounded
    Old-->>W: exit
    W->>New: start container
    New->>New: prewarm saved streams before login
    New->>New: login, clientReady
    New->>DB: restoreSessionsOnStartup first
    New->>Ch: edit notice to "back", delete after 30 s
    W->>New: wait healthy up to 180 s, else roll back to previous image
```

If no restart comes within `RELEASE_MS` (watcher died, a new deploy cancelled
it), the old bot resumes every held session, deletes the notices
(`onRestartReleased`) and stops the swap plan log.

## Flow 3: what the new bot does first

Ordered as in `initializer.ts` and `clientHandler/service.ts` after #3576 and
#3577:

1. Redis services.
2. `prewarmSnapshotStreams()` fire-and-forget: reads up to 50 snapshot rows in
   batches of 5, starts yt-dlp for up to 3 current tracks younger than 30 min.
3. Provider health, Discord client, Player (extractors register in the
   background), commands loaded.
4. Login. On `clientReady`, `restoreSessionsOnStartup()` starts **first** and
   waits for extractors (max 8 s). Slash command `rest.put`, Twitch and RSS
   run after it without blocking it.

Measured on 2.101.0 (before #3576 and #3577), Palácio do Loló, 18 s total:

| Segment                                                            | Time  |
| ------------------------------------------------------------------ | ----- |
| Container swap and Node until Sentry init                          | 6.3 s |
| Boot until login                                                   | 3.9 s |
| Login until restore started (commands 2.7 s, Twitch, RSS in front) | 3.8 s |
| Voice join and yt-dlp                                              | 3.4 s |

#3576 removes most of the third segment and #3577 most of the fourth. Measure
again on the next deploy with the Sentry log timestamps of
`Restart drain: session held at a track boundary` and the restored
`Started playing` of the same guild.

## Flow 4: swap priority tiers (logged only)

```mermaid
flowchart TD
    S[session with a current track] --> A{owner's server or nobody in the call?}
    A -- yes --> CUT[cuttable: swap now]
    A -- no --> B{earlier UTC days with a requested track = 0?}
    B -- yes --> BLK[blocking: wait for the session to end, max 45 min]
    B -- no --> C{current track asked for by a person?}
    C -- no --> CUT
    C -- yes --> D{2nd or 3rd session, or back after 30 days?}
    D -- yes --> PRO[protected: wait until under 60 s left, max 30 min]
    D -- no --> CUT
```

- Facts come from `track_history` (30 day retention), cached 10 min per
  guild. A server back after more than 30 days reads as a first session:
  blocking, the strict side of the rule.
- `planSwap(sessions, now, waitingSinceMs)` returns `ready`, a `reason`
  (`no_priority_sessions`, `protected_at_boundary`, `blocking_session`,
  `protected_mid_track`, `blocking_wait_over`, `protected_wait_over`) and
  `waitingFor`.
- Exported as `lucky_bot_swap_blocking_sessions` and
  `lucky_bot_swap_protected_mid_track_sessions` (`-1` when unreadable).
- **Nothing waits on it yet.** Wiring the 45/30 min waits into
  `bot-drain.sh`, with `--hotfix` overriding, is **PLANNED**.

## PLANNED: standby bot (PR #3579 open, deploy side not started)

Owner decision 2026-12-06: ship the standby bot in the same batch, then a
per-server swap in the batch after.

```mermaid
sequenceDiagram
    autonumber
    participant D as deploy.sh
    participant Old as active bot
    participant R as Redis lease
    participant N as standby bot
    Old->>R: holds lucky:bot:active:CLIENT_ID, 15 s TTL, renewed every 5 s
    D->>N: start second replica on the new image
    N->>R: lease taken: enter standby
    N->>N: login, Player, extractors, commands. No events, voice handlers, ready work
    D->>D: wait until no blocking session (PLANNED wiring)
    D->>Old: docker stop: save snapshots, close gateway, release lease
    D->>N: SIGWINCH, take over
    N->>R: lease free: acquire
    N->>N: register voice handlers and events, run ready work, restore sessions
    Note over D,N: rollback = docker start the old container
```

Design points already decided:

- The standby never registers the Player's own voice handlers
  (`setupVoiceKickDetection`): seeing the old bot leave the call (same user)
  would delete the snapshot about to be restored.
- It takes over only on an explicit SIGWINCH plus a free lease, or when the
  lease stays free for 12 s (a crashed active bot never strands it).
- Metrics `lucky_bot_handover_supported` and `lucky_bot_standby`.
- Deploy side still to build: drop `container_name`, `--scale bot=2
--no-recreate`, stop old, SIGWINCH, rename to `lucky-bot`, Prometheus target
  `bot:9091` to `lucky-bot:9091`, anchored Alloy regex.
- Expected pause 3 to 6 s.

**PLANNED next:** per-server swap. Each guild moves from the old bot to the
new one at the end of its own track, with a per-guild owner key in Redis so
two bots never answer the same guild.

## Knobs

| Variable                          | Default | Effect                                             |
| --------------------------------- | ------- | -------------------------------------------------- |
| `DEPLOY_FORCE_BOT_RESTART`        | unset   | Recreate now (manual run `force_bot_restart`).     |
| `BOT_DRAIN_TIMEOUT_SECONDS`       | `14400` | Cap from the first deferral.                       |
| `BOT_DRAIN_POLL_SECONDS`          | `60`    | Watcher poll before the signal.                    |
| `BOT_DRAIN_BOUNDARY_POLL_SECONDS` | `5`     | Watcher poll after the signal.                     |
| `BOT_DRAIN_HEALTH_SECONDS`        | `180`   | Time a recreated bot has to turn healthy.          |
| `BOT_DRAIN_BOUNDARY_RESTART`      | on      | `false` never signals, only waits for empty rooms. |
| `MUSIC_SESSION_RESTORE_ENABLED`   | on      | `false` disables restore and boot prewarm.         |

## How to verify a deploy

```text
# Sentry logs, in order, per guild
Restart drain: requested, holding each session at its next track
Restart notice: telling listeners a new version is coming
Swap plan                                   (every 30 s while requested)
Restart drain: session held at a track boundary
Startup prewarm: started N saved track stream(s)
Startup session sweep: found N snapshot(s)
Started playing                             (restored track)
```

- Webhook container log: `/tmp/lucky-bot-drain.log`.
- State files under the deploy dir: `.deploy-bot-deferred-since`,
  `.deploy-bot-boundary-signaled`.
- Before a manual deploy, check listeners with Sentry logs
  `message:"*Added track to history*"` and `message:"*Command timing*"` in the
  last 30 min, not only `Started playing`.

## Failure modes

| Case                                  | What happens                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------- |
| Watcher dies after SIGUSR2            | Bot resumes held sessions after 10 min, deletes notices.                                      |
| Long track elsewhere                  | After 4 min grace the gauge reads 0; the rest are cut mid-track and resume at their position. |
| New bot unhealthy                     | Drain re-tags the previous image ID as `drain-rollback` and starts it; Discord notify.        |
| Compose fails before touching the bot | Deferral kept, retried each poll until the cap.                                               |
| Extractors slow at boot               | Restore waits at most 8 s, then plays with what is registered.                                |
| Snapshot older than 30 min            | Not restored (`stale_snapshot`).                                                              |

## Related

- [CI/CD](../operations/ci-cd.md): deploy pipeline and secrets.
- [Hotfix runbook](../operations/runbooks/hotfix.md).
- Debate behind the tiers: project file
  `reports/2026-12-06-prioridade-troca-deploy.md`.
