# Deploy without a pause: standby handover, drain and restore

**Status:** describes `main` at `ead7772` (2026-12-06), which includes the
per-guild handover (#3616).

**Goal (owner, 2026-12-06):** the smallest possible silence for people
listening when a new bot version rolls out. Target pause 7 to 8 s, 10 s at
most. Servers early in their experience must not hear the swap at all.

## TL;DR

1. `scripts/deploy.sh` rolls out every service. When the bot needs a new
   image and the running bot reports `lucky_bot_handover_supported 1`, it is
   **not recreated in place**: a second replica boots next to it on the new
   image as a **standby** (logged in, Player and extractors loaded, nothing
   registered), the old bot is stopped, and the standby is told to take over
   with **SIGWINCH** (#3579, #3580). Listeners hear a voice join instead of a
   whole boot.
2. Who is active is decided by a Redis lease, `lucky:bot:active:<CLIENT_ID>`
   (15 s TTL, renewed every 5 s). The old bot releases it as the **last** step
   of its shutdown, after it saved the sessions and closed the gateway.
3. When the swap happens follows the **swap priority rule**
   (`swapPlan.ts`, wired into `bot-drain.sh`): a server in its first session
   defers the swap up to 45 min, a protected session holds the old bot until
   its track is about to end (up to 30 min), everything else swaps at once. A
   forced restart (the hotfix path) skips both waits.
4. The shutdown save is **frozen** before the voice teardown
   (`sessionSnapshots.ts` `freeze`, #3595), so a track cut mid-play resumes
   at its position on the new bot instead of from 0:00.
5. Bots that cannot hand over (an older image, no Redis lease,
   `BOT_HANDOVER_ENABLED=false`, or swap gauges that read `-1`) keep the
   older path: defer while people listen, hold each session at its next track
   with SIGUSR2, then recreate in place ([Flow 5](#flow-5-fallback-restart-between-songs-sigusr2-hold)).
6. With a ready standby and an old bot that reports
   `lucky_bot_guild_handover_supported 1`, the deploy sends the old bot
   SIGWINCH and each guild moves to the standby at **its own next track
   boundary** (#3616, [Flow 2b](#flow-2b-per-guild-handover)). The deploy
   waits for `lucky_bot_guild_handover_pending` to read 0 (480 s cap), then
   stops the old bot. Effective from the deploy after release 2.105.0.

## Components

| Piece               | File                                                                        | Role                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Deploy orchestrator | `scripts/deploy.sh`                                                         | Pull, migrate, guard, decide, roll out (handover or in place), health, rollback.                                                           |
| Drain and handover  | `scripts/deploy/bot-drain.sh`                                               | `bot_drain_decide`, `bot_swap_decide`, `bot_handover`, `bot_handover_run`, `bot_guild_handover_wait`, `bot_settle_name`, detached watcher. |
| Active lease        | `packages/bot/src/services/handover/activeLease.ts`                         | `claimActiveLease`, `requestActivation`, `whenActive`, `onActivation`, `releaseActiveLease`.                                               |
| Handover state      | `packages/bot/src/services/handover/handoverState.ts`                       | `isStandby`, `holdsActiveLease`; import-free so the metrics module can read them.                                                          |
| Per-guild, old bot  | `packages/bot/src/services/handover/guildHandover.ts`                       | `startGuildMigration`, idle sweep, `handOverAtTrackStart`, `handOverGuild` (save, delete, leave, publish).                                 |
| Per-guild, standby  | `packages/bot/src/services/handover/guildReceiver.ts`, `standbyPresence.ts` | Subscribes to the guild channel, writes the standby presence key, restores each received guild.                                            |
| Per-guild state     | `packages/bot/src/services/handover/guildHandoverState.ts`                  | Handed-out, in-flight and received guilds; `ownsGuild` gates interactions, voice handlers, watchdog and snapshots.                         |
| Signal handlers     | `packages/bot/src/index.ts`                                                 | SIGTERM/SIGINT shut down, SIGUSR2 holds at the next track, SIGWINCH: standby takes over, active bot moves guilds; all before any `await`.  |
| Standby boot        | `packages/bot/src/bot/start/initializer.ts`                                 | Standby builds the Player without voice handlers, defers event handlers and player services to `onActivation`.                             |
| Standby ready gate  | `packages/bot/src/handlers/clientHandler/service.ts`                        | On `clientReady` a standby logs in, then waits for `whenActive()` before `runReady` (restore, commands, schedulers).                       |
| Handover metrics    | `packages/bot/src/utils/monitoring/prometheus.ts`                           | `lucky_bot_handover_supported`, `lucky_bot_standby`, swap gauges, listener gauge.                                                          |
| Swap plan           | `packages/bot/src/services/musicManagement/swapPlan.ts`, `swapPlanFacts.ts` | Pure tier rule plus facts from `track_history`; feeds the two swap gauges.                                                                 |
| Snapshot            | `packages/bot/src/services/musicRecommendation/sessionSnapshots.ts`         | Postgres snapshot of each queue; `freeze()` ignores every save after the shutdown save.                                                    |
| Shutdown save       | `packages/bot/src/bot/start/initializer.ts` (`shutdown`)                    | `saveMusicSnapshots`, `freeze`, `client.destroy`, then `releaseActiveLease`.                                                               |
| Boot prewarm        | `packages/bot/src/services/musicManagement/startupStreamPrewarm.ts`         | Starts yt-dlp for up to 3 saved current tracks; on a standby it runs at activation.                                                        |
| Restore             | `packages/bot/src/services/musicManagement/sessionStartupRestore.ts`        | Rejoin voice, re-queue at the saved position. Snapshots older than 30 min are skipped.                                                     |
| Hold at boundary    | `packages/bot/src/services/musicManagement/restartDrain.ts`                 | Fallback path only: SIGUSR2 hold, `HOLD_GRACE_MS` (4 min), `RELEASE_MS` (10 min).                                                          |
| Notice              | `packages/bot/src/services/musicManagement/restartNotice.ts`                | Fallback path only: one "new version coming" note per listening session.                                                                   |
| Compose service     | `docker-compose.yml` (`bot`)                                                | No `container_name`, so a second replica can run; the deploy renames the survivor to `lucky-bot`.                                          |
| Log shipping        | homelab promtail and Sentry                                                 | A replica logs under its own container name (`lucky-bot-N`) in Loki; Sentry tags it by release and server name.                            |

## Flow 1: deploy decides how and when the bot changes

```mermaid
flowchart TD
    A[deploy.sh: migrations and guards done] --> B{bot needs a new image?}
    B -- no --> R[roll out other services]
    B -- yes --> C[bot_drain_cancel: stop an older watcher]
    C --> D{lucky-bot healthy?}
    D -- no --> X[recreate in place now]
    D -- yes --> E[bot_drain_decide with schema state]
    E --> F{DEPLOY_FORCE_BOT_RESTART?}
    F -- yes --> NOW[swap now]
    F -- no --> H{schema changed?}
    H -- no --> HS{handover supported and swap gauges readable?}
    HS -- yes --> SW[bot_swap_decide: priority rule, Flow 3]
    HS -- no --> L[listener wait: Flow 5]
    H -- yes --> NOW
    SW -- swap --> NOW
    SW -- defer --> DEF[defer, watcher retries]
    L -- defer --> DEF
    L -- recreate --> NOW
    NOW --> HO{handover supported?}
    HO -- yes --> HAND[bot_handover: Flow 2]
    HO -- no --> X
    DEF --> R
    HAND --> R
    X --> R
    R --> S{deploy healthy?}
    S -- yes, bot deferred --> W[launch detached bot_drain_watch]
    S -- no --> RB[attempt_rollback, clear the drain]
```

Rules worth knowing:

- `lucky_bot_handover_supported` reads `1` only while the running bot holds
  the Redis lease. Without it a standby would take over on its own, so the
  deploy never starts one next to such a bot.
- A schema change never waits for listeners or for the blocking tier: the
  migrations already ran and an old bot must not keep running on a new
  schema. It still goes through the handover when supported, and the
  handover still holds for protected sessions mid-track (see
  [Flow 3](#flow-3-swap-priority-rule)).
- `DEPLOY_FORCE_BOT_RESTART` comes from the deploy workflow input
  `force_bot_restart` (the hotfix lever) and is also set on every
  `rollback_sha` run. It skips both swap waits but still uses the standby.
- The deploy itself never holds for a protected track: it defers and the
  detached watcher runs the handover, which then waits for the track end.
- `BOT_HANDOVER_ENABLED=false` on the deploy host makes
  `bot_handover_supported` false: every bot change is an in-place recreate.
- Inside the handover, once the standby is ready, an old bot with
  `lucky_bot_guild_handover_supported 1` moves guild by guild
  ([Flow 2b](#flow-2b-per-guild-handover)) instead of waiting on the
  protected-track gate; `BOT_GUILD_HANDOVER_ENABLED=false` turns that off.

## Flow 2: standby handover

```mermaid
sequenceDiagram
    autonumber
    participant D as deploy.sh / bot-drain.sh
    participant Old as old bot (lucky-bot)
    participant R as Redis lease
    participant N as standby (lucky-bot-N)
    participant DC as Discord
    Old->>R: holds lucky:bot:active:CLIENT_ID, 15 s TTL, renewed every 5 s
    D->>Old: read lucky_bot_handover_supported = 1
    D->>N: compose up --no-recreate --scale bot=2 on IMAGE_TAG
    N->>R: claimActiveLease: SET NX fails, holder is another host
    N->>N: standby: Player without voice handlers, commands loaded, no event handlers
    N->>DC: login, clientReady, then wait for whenActive()
    loop until healthy and lucky_bot_standby = 1 (max 150 s)
        D->>N: read health and lucky_bot_standby
    end
    opt protected session mid-track (bot_handover_wait_protected, max 30 min)
        D->>Old: poll lucky_bot_swap_protected_mid_track_sessions every 5 s
    end
    D->>Old: docker stop -t 30 (SIGTERM)
    Old->>Old: saveMusicSnapshots, then freeze snapshots
    Old->>DC: client.destroy: leave voice, close gateway
    Old->>R: releaseActiveLease (last step)
    Old-->>D: exited
    D->>N: docker kill -s WINCH
    N->>N: requestActivation, poll the lease every 250 ms (max 20 s)
    N->>R: SET NX succeeds
    N->>N: onActivation: voice handlers, player services, event handlers, prewarm
    N->>DC: runReady: restoreSessionsOnStartup first, then commands, schedulers
    loop until lucky_bot_standby = 0 (max 40 s)
        D->>N: read lucky_bot_standby
    end
    D->>D: docker rm old container, bot_settle_name renames lucky-bot-N to lucky-bot
```

What the standby does and does not do while it waits:

- It logs in and loads extractors and commands, so the expensive part of a
  boot is done before the old bot stops.
- It does **not** register the client voice handlers
  (`setupClientVoiceHandlers`, which include the kick detection): seeing the
  old bot leave its call (same Discord user) would delete the snapshot that is
  about to be restored.
- It does not start the watchdog, snapshot autosave or live session
  publisher, does not register Discord event handlers, and does not run the
  ready work (restore, command registration, Twitch, RSS, schedulers).
  `onActivation` hooks run synchronously at takeover, before `whenActive()`
  resolves, so restored sessions have their handlers from the first event.
- It skips the boot prewarm: the saved tracks are stale until the old bot
  stops. The prewarm runs inside the activation instead.

How the lease decides (`activeLease.ts`):

| Case at boot or during the wait                                  | Result                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| Lease free                                                       | Active at once (`lease_free`).                                        |
| Lease held by the same container (docker restart keeps hostname) | Releases it and takes it (`same_container`).                          |
| Redis unreachable or erroring at boot                            | Active at once, without the lease (behaves as before the handover).   |
| Lease held by another bot                                        | Standby.                                                              |
| Standby, SIGWINCH, lease released                                | Takes it within 250 ms (`lease_released`).                            |
| Standby, SIGWINCH, lease still renewed after 20 s                | Stays standby and logs a warning: the old bot did not stop.           |
| Standby, SIGWINCH, Redis fails until the 20 s deadline           | Takes over without the lease.                                         |
| Standby, no SIGWINCH, lease free for 12 s (old bot crashed)      | Takes over on its own (`lease_vacant`).                               |
| Active bot, renewal fails                                        | Stays active; `lucky_bot_handover_supported` reads 0 until it renews. |

## Flow 3: swap priority rule

The bot computes a plan per session (`swapPlan.ts`) and exports two gauges.
The deploy reads them in `bot_swap_decide` and `bot_handover_wait_protected`.

```mermaid
flowchart TD
    S[session with a current track] --> A{owner's server or nobody in the call?}
    A -- yes --> CUT[cuttable: swap now]
    A -- no --> B{earlier UTC days with a requested track = 0?}
    B -- yes --> BLK[blocking: defer the swap, max 45 min from first deferral]
    B -- no --> C{current track asked for by a person?}
    C -- no --> CUT
    C -- yes --> D{2nd or 3rd session, or back after 30 days?}
    D -- yes --> PRO[protected: standby boots, old bot stops when under 60 s left, max 30 min]
    D -- no --> CUT
```

| Gauge                                                              | Deploy reaction                                                                                                 | Cap (knob)                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `lucky_bot_swap_blocking_sessions` above 0                         | Defer; the watcher polls every 15 s.                                                                            | 45 min from the first deferral (`BOT_SWAP_BLOCKING_WAIT_SECONDS`)        |
| `lucky_bot_swap_protected_mid_track_sessions` above 0, no blocking | Deploy defers; the watcher starts the handover, the ready standby waits until the gauge is 0, polled every 5 s. | 30 min from the first protected wait (`BOT_SWAP_PROTECTED_WAIT_SECONDS`) |
| Both 0                                                             | Swap at once.                                                                                                   |                                                                          |
| Either `-1` or unreadable                                          | Fall back to the listener wait and SIGUSR2 hold (Flow 5).                                                       | 4 h                                                                      |

- Facts come from `track_history` (30 day retention), cached 10 min per
  guild. A server back after more than 30 days reads as a first session:
  blocking, the strict side of the rule.
- A forced restart (`force_bot_restart`, rollback) skips both waits.
- Inside the handover, a protected count the old bot cannot give is waited
  on like a protected track, up to the same cap; a stopped old bot has
  nothing to protect.
- A cut track resumes at its saved position: the shutdown save is the last
  one written (Flow 4).

## Flow 4: shutdown order on the old bot

`initializer.shutdown()`, as the old bot runs it on `docker stop`:

1. Stop presence, web music handler, schedulers, Twitch, batch worker, RSS,
   watchdog monitors, live sessions publisher and snapshot autosave.
2. `await saveMusicSnapshots()` (bounded).
3. `musicSessionSnapshotService.freeze()`. From here every `saveSnapshot`
   returns `null`. Without it, `client.destroy()` tears down every voice
   connection and the `connectionDestroyed`/`disconnect` handlers would save
   each queue again with no audio resource: position 0, so the new bot would
   replay the track from the top.
4. `client.removeAllListeners()`, `await client.destroy()`.
5. `await releaseActiveLease()`: last, so the standby never joins a call this
   bot is still leaving.
6. Flush the command event buffer, stop the metrics server, flush Sentry,
   exit.

## Flow 5: fallback, restart between songs (SIGUSR2 hold)

Used when the running bot cannot hand over, or its swap gauges read `-1`. The
deploy then defers while `lucky_bot_active_listener_sessions` is above 0 and
asks the bot, once, to hold each session at its next track.

```mermaid
sequenceDiagram
    autonumber
    participant W as bot-drain watcher
    participant Old as old bot
    participant DB as Postgres snapshot
    participant Ch as guild text channel
    participant New as new bot
    W->>Old: docker kill -s USR2 (only if lucky_bot_restart_drain_supported = 1)
    Old->>Old: requestRestartAtBoundary, start 10 min release timer
    Old->>Ch: restart notice "new version coming", one per listening session
    loop each playerStart while requested
        Old->>Old: holdAtTrackStart: pause at 0:00
        Old->>DB: saveSnapshot, held saved as playing
    end
    loop every 5 s once signaled
        W->>Old: read lucky_bot_active_listener_sessions
    end
    Note over Old: held sessions do not count. After 4 min grace the gauge reads 0
    W->>W: gauge is 0, take the deploy lock
    W->>Old: recreate (handover if supported, else compose up in place)
    Old->>DB: saveMusicSnapshots, freeze
    New->>New: prewarm saved streams, login, restore sessions first
    New->>Ch: edit notice to "back", delete after 30 s
    W->>New: wait healthy up to 180 s, else roll back to the previous image
```

- An unreadable gauge means **recreate** during a deploy but **skip one poll**
  inside the watcher (until the cap).
- The signal is not repeated for 11 min (`BOT_BOUNDARY_RESIGNAL_SECONDS`).
  If no restart comes within `RELEASE_MS` (10 min), the old bot resumes every
  held session and deletes the notices.
- The cap is 4 h from the first deferral (`BOT_DRAIN_TIMEOUT_SECONDS`).

What a freshly started bot does first, in order (`initializer.ts`,
`clientHandler/service.ts`, #3576, #3577): Redis services, lease claim,
boot prewarm (active bots only), provider health, Discord client, Player,
commands, login, then `restoreSessionsOnStartup()` first on `clientReady`,
waiting for extractors at most 8 s. Measured on 2.101.0 before #3576 and
#3577: 18 s total pause; the handover removes the container swap and the
boot from that path.

## Flow 2b: per-guild handover

Since #3616 (2026-12-06), a ready standby is not woken by one cut for every
server. Each guild moves from the old bot to the standby at **its own next
track boundary**, so no track is cut. Design: project file
`design/2026-12-06-troca-por-servidor.md` (Portuguese).

It runs inside `bot_handover_run`, after the standby is ready, when the old
bot reports `lucky_bot_guild_handover_supported 1` and neither a forced
restart nor a schema change asked for an urgent swap. It only takes effect
from the deploy **after** the release that ships it (2.105.0): the old bot
must already have the migration code.

```mermaid
sequenceDiagram
    autonumber
    participant D as deploy.sh / bot-drain.sh
    participant Old as old bot (lucky-bot)
    participant R as Redis
    participant N as standby (lucky-bot-N)
    participant DC as Discord
    N->>R: subscribe lucky:handover:guild:CLIENT_ID
    N->>R: presence key lucky:bot:standby:CLIENT_ID, 15 s TTL, renewed every 5 s
    D->>Old: read lucky_bot_guild_handover_supported = 1
    D->>Old: docker kill -s WINCH
    Old->>R: standby key present: enter migration mode
    alt queue not playing (nothing queued, paused, held, nobody in the call)
        Old->>Old: idle sweep every 3 s hands it over
    else queue playing
        Old->>Old: at next playerStart: pause first, before anything else reacts
    end
    Old->>Old: saveSnapshot (saved as playing), mark guild handed over
    Old->>DC: queue.delete without leave notice
    Old->>Old: wait until the bot left the call (max 2 s)
    Old->>R: publish guildId (3 attempts, 500 ms apart)
    R-->>N: guildId
    N->>N: own the guild, prewarm, wait for extractors (max 8 s), restore that snapshot
    N->>DC: rejoin voice and play, answer interactions for received guilds only
    loop every 3 s, max BOT_GUILD_HANDOVER_WAIT_SECONDS (480 s)
        D->>Old: read lucky_bot_guild_handover_pending
    end
    D->>Old: docker stop -t 30 (as in Flow 2)
    D->>N: docker kill -s WINCH: full activation, the startup sweep skips guilds already playing
    D->>D: standby 0, rename to lucky-bot
```

The deploy side (`bot_guild_handover_wait` in `bot-drain.sh`):

- It sends **SIGWINCH** to the old bot, not SIGUSR2. Without a standby key
  the old bot then does nothing and the music goes on; SIGUSR2 still means
  only the classic hold at the next track (Flow 5).
- `lucky_bot_guild_handover_pending` reads the queues not yet handed over
  (a guild counts until its id is published), `-1` outside migration mode
  and `-2` when the queues cannot be read.
- Pending `0`: every guild moved, stop the old bot without the
  protected-track gate. At the 480 s cap the old bot is stopped anyway: a
  long track still playing is cut and resumes at its saved position (Flow 4).
  An unreadable gauge on a stopped old bot also counts as done.
- Pending `-1` before the bot entered the migration for 15 s
  (`BOT_GUILD_HANDOVER_ENTER_SECONDS`), `-1` after it had entered (it left
  the migration), or a failed signal: return code `3`, the **classic path**,
  protected-track gate included.
- The standby stopped while guilds moved: the standby is removed and the bot
  is recreated in place; the moved guilds come back from their snapshots.
- The old bot does not stop after a per-guild wait: the standby is removed
  and the old bot gets `docker restart -t 30`, so it restores every saved
  session, the guilds it had handed over included.
- `DEPLOY_FORCE_BOT_RESTART` and a schema change skip this wait (and the
  protected gate) and swap at once.
- The blocking tier (Flow 3) still defers the deploy before any standby
  boots; per-guild only replaces the protected-track wait.

The old bot side (`guildHandover.ts`, `guildHandoverState.ts`):

- A guild is published only **after the bot left the voice call**. If it is
  still in the call after 2 s, the guild is taken back (restored on the old
  bot) and tried again at the track after.
- A snapshot save that fails keeps the guild on the old bot and resumes it;
  the next track start tries again.
- If every publish attempt reaches no subscriber (the standby is gone), the
  guild is taken back and the migration ends; the deploy then reads `-1` and
  takes the classic path.
- For a handed-over guild the old bot does not save or delete its snapshot,
  ignores its interactions (one that arrives mid-move gets a "moving" reply),
  web commands, voice state and kick handling, and the watchdog and orphan
  monitor leave it alone.

The standby side (`guildReceiver.ts`, `standbyPresence.ts`):

- At standby boot it subscribes to `lucky:handover:guild:<CLIENT_ID>`, then
  writes `lucky:bot:standby:<CLIENT_ID>` (15 s TTL, renewed every 5 s). The
  old bot migrates only while that key exists, so a standby that died stops
  counting within 15 s. Without Redis the standby only takes over whole.
- The first guild received registers the client voice handlers and the
  session keepers (watchdog, autosave) early; the web music handler answers
  only received guilds.
- A restore that fails leaves the snapshot; the startup sweep at the full
  activation retries it. Malformed guild ids are ignored.

## Knobs

Set on the deploy host (webhook environment) unless noted.

| Variable                           | Default | Effect                                                                        |
| ---------------------------------- | ------- | ----------------------------------------------------------------------------- |
| `BOT_HANDOVER_ENABLED`             | on      | `false`, `0` or `no`: never start a standby, always recreate in place.        |
| `BOT_HANDOVER_READY_SECONDS`       | `150`   | Time the standby has to be healthy and report `lucky_bot_standby 1`.          |
| `BOT_HANDOVER_TAKEOVER_SECONDS`    | `40`    | Time it has to report `lucky_bot_standby 0` after SIGWINCH.                   |
| `BOT_HANDOVER_POLL_SECONDS`        | `2`     | Poll during the handover.                                                     |
| `BOT_GUILD_HANDOVER_ENABLED`       | on      | `false`, `0` or `no`: no per-guild move, stop the old bot as in Flow 2.       |
| `BOT_GUILD_HANDOVER_WAIT_SECONDS`  | `480`   | Longest wait for every guild to move to the standby.                          |
| `BOT_GUILD_HANDOVER_POLL_SECONDS`  | `3`     | Poll of `lucky_bot_guild_handover_pending`.                                   |
| `BOT_GUILD_HANDOVER_ENTER_SECONDS` | `15`    | Time the old bot has to enter migration mode after SIGWINCH.                  |
| `BOT_SWAP_BLOCKING_WAIT_SECONDS`   | `2700`  | Blocking tier cap (45 min) from the first deferral.                           |
| `BOT_SWAP_PROTECTED_WAIT_SECONDS`  | `1800`  | Protected tier cap (30 min).                                                  |
| `BOT_SWAP_POLL_SECONDS`            | `15`    | Watcher poll while waiting by the priority rule.                              |
| `BOT_SWAP_GATE_POLL_SECONDS`       | `5`     | Poll while the ready standby waits for a protected track end.                 |
| `DEPLOY_FORCE_BOT_RESTART`         | unset   | Swap now, skipping every wait (workflow `force_bot_restart`, `rollback_sha`). |
| `BOT_DRAIN_TIMEOUT_SECONDS`        | `14400` | Listener wait cap (fallback path).                                            |
| `BOT_DRAIN_POLL_SECONDS`           | `60`    | Watcher poll before the SIGUSR2 signal (fallback path).                       |
| `BOT_DRAIN_BOUNDARY_POLL_SECONDS`  | `5`     | Watcher poll after the signal (fallback path).                                |
| `BOT_DRAIN_HEALTH_SECONDS`         | `180`   | Time an in-place recreated bot has to turn healthy.                           |
| `BOT_DRAIN_BOUNDARY_RESTART`       | on      | `false` never sends SIGUSR2, only waits for empty rooms.                      |
| `MUSIC_SESSION_RESTORE_ENABLED`    | on      | Bot env. `false` disables restore and boot prewarm.                           |

## Metrics

| Metric                                        | Meaning                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `lucky_bot_handover_supported`                | `1` while this bot holds the Redis lease, so a standby can wait on it.           |
| `lucky_bot_standby`                           | `1` while this process waits as a standby, `0` once active.                      |
| `lucky_bot_guild_handover_supported`          | Always `1` on a bot that moves guilds one by one on SIGWINCH.                    |
| `lucky_bot_guild_handover_pending`            | Queues not yet handed to the standby; `-1` outside a migration, `-2` unreadable. |
| `lucky_bot_swap_blocking_sessions`            | Sessions in the blocking tier; `-1` when unreadable.                             |
| `lucky_bot_swap_protected_mid_track_sessions` | Protected sessions more than 60 s from their track end; `-1` when unreadable.    |
| `lucky_bot_active_listener_sessions`          | Fallback path: sessions with a listener, held sessions excluded.                 |
| `lucky_bot_restart_drain_supported`           | Fallback path: the bot handles SIGUSR2.                                          |

Prometheus scrapes `lucky-bot:9091`, so it sees the standby only after the
rename. The deploy reads every gauge with `docker exec <container> node`
against `127.0.0.1:9091/metrics`.

## Runbook: verify, roll back, disable

### Verify a handover

Sentry logs, in order, filtered to the deploy window
(`message:"*Handover*"`):

```text
Handover: another bot is active; waiting as standby     (new bot, at boot)
Handover: standby logged in, waiting to take over       (new bot, clientReady)
Handover: activation requested                          (new bot, SIGWINCH)
Handover: standby took over as the active bot           (new bot, reason lease_released)
Startup session sweep: found N snapshot(s)
Started playing                                         (restored track, per guild)
```

With the per-guild handover these come first (`message:"*andover*"`):

```text
Handover: standby ready to take guilds one by one       (new bot, at boot)
Guild handover: standby present, moving each guild at its next track   (old bot)
Guild handover: guild handed to the standby             (old bot, per guild)
Handover: guild received                                (new bot, per guild)
Handover: guild restored                                (new bot, per guild)
Startup session sweep: guild already handed over and playing, skipping
```

Deploy log: `Bot handover: asked the old bot to move each server at its next
track`, then `every server moved to the standby` (or `still on the old bot
after 8 min; stopping it`, or `swapping as before` for the classic path).

- The old bot's `Handover: released the active lease` usually does **not**
  reach Sentry: the process exits before the log is flushed. Its absence is
  not a failure. The new bot's `reason` in `took over` tells you how it got
  the lease: `lease_released` is the normal path, `lease_vacant` means it
  took a lease nobody renewed for 12 s (crash or plain recreate),
  `activation_wait_over_redis_error` means Redis failed during the takeover.
- Warnings worth a look:
    - `Handover: the lease is still held after the wait; staying standby`:
      the old bot did not stop.
    - `Handover: another bot holds the active lease; staying active`: two
      active bots for a moment.
- Webhook container log `/tmp/lucky-bot-drain.log` (watcher) and the deploy
  log, in order:

    ```text
    Bot handover: standby <id> starting on <tag>
    Bot handover: standby ready; stopping the old bot
    Bot handover: new bot on <tag> took over
    Bot container lucky-bot-N renamed to lucky-bot
    ```

- On the host: `docker ps --filter name=lucky-bot` shows one container named
  `lucky-bot` on the new image. A leftover `lucky-bot-N` means the rename
  failed (Discord notice "Bot Rename Failed"); `docker rename` it by hand.
- Pause per guild: compare the old bot's last `Started playing` before the
  stop with the restored `Started playing` of the same guild.

### Roll back or recover

| Situation                                            | What already happened                                                               | What to do                                                                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Standby never ready (150 s) or stopped while waiting | Standby removed, nothing changed; the bot is recreated in place.                    | Nothing; check the standby's boot errors in Sentry.                                                                                    |
| Old bot did not stop                                 | Standby removed, Discord "Bot Handover Failed".                                     | Inspect the old container; the next deploy retries.                                                                                    |
| Old bot did not stop after a per-guild move          | Standby removed, old bot `docker restart -t 30`, so it restores the moved guilds.   | Check the moved guilds play again; the next deploy retries.                                                                            |
| Standby stopped during a per-guild move              | Standby removed; the bot is recreated in place and restores every snapshot.         | Nothing; check the standby's errors in Sentry.                                                                                         |
| Standby did not take over in 40 s                    | Standby removed, old container started again (Discord "Bot Handover Failed").       | From a deploy: the bot is then recreated in place on the new image. From the watcher: the old bot keeps running until the next deploy. |
| Watcher in-place recreate unhealthy for 180 s        | Previous image re-tagged `drain-rollback` and started.                              | Fix forward or deploy a known good SHA.                                                                                                |
| Deploy health checks fail                            | `attempt_rollback` recreates every service, the bot in place, on the last good SHA. | Nothing; investigate the failed SHA.                                                                                                   |
| New version is bad but healthy                       |                                                                                     | Run the Deploy workflow with `rollback_sha`; it forces the bot swap without waits.                                                     |

### Disable

- Per-guild move only: set `BOT_GUILD_HANDOVER_ENABLED=false` in the webhook
  environment and restart the webhook container. The handover then stops the
  old bot after the protected-track gate, as in Flow 2.
- Handover only: set `BOT_HANDOVER_ENABLED=false` in the webhook environment
  and restart the webhook container. Deploys then recreate in place with the
  listener wait and SIGUSR2 hold (Flow 5).
- Skip the waits for one deploy: run the Deploy workflow with
  `force_bot_restart` (the hotfix path).
- A stuck deferral: the next deploy cancels the old watcher and decides again;
  the state files are `.deploy-bot-deferred-since` and
  `.deploy-bot-protected-since` under the deploy dir.

## Failure modes

| Case                                       | What happens                                                                                                                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis unreachable when the standby boots   | The new replica claims active without a lease while the old bot still runs, so it never reports `lucky_bot_standby 1`. The deploy removes it after 150 s and recreates in place; for that window both bots are active. |
| Old bot crashes while a standby waits      | Lease expires (15 s), standby takes it after 12 s vacant and becomes active.                                                                                                                                           |
| Two replicas left running                  | `bot_settle_name` renames only when exactly one replica runs; remove the stale one by hand.                                                                                                                            |
| Long track during a per-guild move         | After 480 s the old bot is stopped mid-track; the track resumes at its saved position on the standby.                                                                                                                  |
| Old bot still in the call after a handover | The guild is taken back on the old bot and tried again at its next track.                                                                                                                                              |
| Long protected track                       | After 30 min the old bot is stopped mid-track; the track resumes at its saved position.                                                                                                                                |
| Snapshot older than 30 min                 | Not restored (`stale_snapshot`).                                                                                                                                                                                       |
| Extractors slow                            | The standby already loaded them; on an in-place boot the restore waits at most 8 s.                                                                                                                                    |

## Related

- [CI/CD](../operations/ci-cd.md): deploy pipeline and secrets.
- [Hotfix runbook](../operations/runbooks/hotfix.md).
- [Bot runtime](bot-runtime.md): startup and shutdown order.
- Debate behind the tiers: project file
  `reports/2026-12-06-prioridade-troca-deploy.md`.
