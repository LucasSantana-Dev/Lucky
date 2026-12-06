# Bot runtime: startup, interactions, shutdown

**Status:** describes `main` at `ead7772` (2026-12-06). Paths are relative to
`packages/bot/src` unless they start with `packages/` or `scripts/`.

## TL;DR

- One Node process (`index.ts`) owns the Discord gateway, the discord-player
  `Player`, every scheduler and a metrics server on `METRICS_PORT` (9091).
- Signals are registered before the first `await`: SIGTERM and SIGINT shut
  down gracefully, SIGUSR2 asks for a restart between songs, SIGWINCH asks
  a deploy standby to take over or, on the active bot, starts moving each
  guild to a ready standby at its next track
  ([deploy-handover.md](deploy-handover.md#flow-2b-per-guild-handover)).
- On a deploy a second bot process boots as a **standby** when another bot
  holds the Redis lease `lucky:bot:active:<CLIENT_ID>`
  (`services/handover/activeLease.ts`): it logs in and loads the Player and
  commands, but registers no event or voice handlers and skips the ready work
  until it takes over.
- Every interaction goes through `handlers/eventHandler.ts`
  (`handleInteractionCreate`), which routes autocomplete, buttons, context
  menus, the help select and slash commands. Slash commands pass two gates
  (feature toggle, bot permissions) in `handlers/commandsHandler.ts`.
- The web panel never talks to the bot over HTTP: it goes through Redis
  pub/sub (`music:command`, `music:state`, `music:result`), see
  [web-panel.md](web-panel.md).

## Startup

```mermaid
sequenceDiagram
    autonumber
    participant P as index.ts main
    participant I as initializer.ts
    participant C as clientHandler/service.ts
    participant D as Discord
    P->>P: exit diagnostics, Spotify gate, signal handlers
    P->>P: await ensureEnvironment, Sentry
    P->>I: await initializeBot
    I->>I: command event buffer, await Redis services
    I->>I: await claimActiveLease (active or standby)
    I-->>I: prewarmSnapshotStreams (not awaited, active only)
    I->>I: await provider health
    I->>C: await createDiscordClient (intents, command timing on REST)
    I->>I: await createPlayerWithHandlers
    Note over I: extractors register in the background (extractorReadiness).<br/>Watchdog orphan monitor, live sessions publisher, snapshot autosave start
    I->>I: await setupCommands (load functions/*/commands)
    I->>I: handleEvents (register Discord listeners)
    I->>C: await startClient
    C->>D: login
    D-->>C: clientReady
    C-->>C: restoreSessionsOnStartup (first, not awaited)
    C->>D: await PUT application commands (global, then guild-only sets)
    C->>C: await Twitch, await RSS bridge, start schedulers
    C-->>I: ready resolved
    I->>I: metrics server, await web music handler, weekly digest, heartbeat
```

A second `clientReady` listener in `handlers/eventHandler.ts` fires and
forgets: `syncGuildsOnReady`, `ensureHelpPanel`, `notifyFixedFeedbackAuthors`,
`postReleaseUpdate` (the per-release post in the support server),
`startBatchJobWorker` and an hourly follower role sync.

A standby (see [deploy-handover.md](deploy-handover.md#flow-2-standby-handover))
follows the same order with three differences: the Player is built without
the client voice handlers and without the watchdog, autosave and live
session publisher; `handleEvents` is deferred to `onActivation`; and on
`clientReady` it resolves the ready promise but awaits `whenActive()` before
`runReady`. On SIGWINCH it takes the lease, the activation hooks register the
handlers and prewarm the saved streams, and `runReady` restores the sessions.

While it waits, the standby also subscribes to
`lucky:handover:guild:<CLIENT_ID>` and writes the presence key
`lucky:bot:standby:<CLIENT_ID>` (15 s TTL) (`guildReceiver.ts`,
`standbyPresence.ts`). Each guild id the old bot publishes is restored right
away on the standby, which answers interactions only for those guilds until
it is fully active; the startup sweep at activation skips guilds already
playing ([Flow 2b](deploy-handover.md#flow-2b-per-guild-handover)).

If Redis is down at boot the bot logs a warning and runs degraded (and
claims active without a lease). If
`initializeBot` fails, `main().catch` flushes Sentry and exits 1 so the
container restart policy can bring it back.

### Schedulers started on ready

Each one starts in its own `try/catch` in `clientHandler/service.ts`: mod
digest, birthday, recap (weekly recap and yearly retrospective), first play
reminder, play probe (only with a Player), reminder, support session,
giveaway, top.gg stats (every 30 min, also writes member reach to Redis),
directory stats, channel purge, data retention, Criativaria live.

## Interaction routing

```mermaid
flowchart TD
    IC[InteractionCreate] --> H[handleInteractionCreate: correlation id, Sentry scope, log context]
    H --> R{runInteraction}
    R -- autocomplete --> AC[handleAutocomplete: play/search, album, taste, liked, session]
    R -- button --> BT[routeButtonInteraction by customId prefix, fallback reaction roles]
    R -- message context menu --> CM[executeContextMenu]
    R -- help select --> HS[handleHelpCategorySelect]
    R -- chat input --> CE[handleCommandExecution]
    CE --> EX[commandsHandler.executeCommand]
    EX --> SP[spam detector: alert only, never blocks]
    SP --> G1{feature toggle for the category}
    G1 -- off --> NO[localized refusal]
    G1 -- on --> G2{bot has the command's botPermissions}
    G2 -- no --> NO
    G2 -- yes --> RUN[command.execute]
    RUN --> REC[recordCommandEvent: outcome, Command timing log]
    BT --> REC
    HS --> REC
    REC --> BUF[commandEventBuffer: createMany at 100 rows or every 10 s]
```

- **Modals** have no central route: features call `awaitModalSubmit` on
  their own (feedback, support inbox, `vaga`).
- **Errors** in a command go to Sentry and the user gets a localized error
  with a "Report this" button (`replyExecutionError`).
- **Language** is resolved per handler through
  `i18n/translatorForInteraction.ts`: guild setting (cached), then the
  guild's `preferredLocale`. Locales: en, pt-BR, es.
- **Command timing**: `utils/monitoring/commandTiming.ts` watches REST
  responses for `/interactions/{id}/callback` to measure the first answer;
  one `Command timing` log per command (`totalMs`, `receiveDelayMs`,
  `firstResponseMs`, `gateMs`).
- Music command replies are cleaned up later (`scheduleMusicReplyCleanup`).

## Shutdown

`gracefulShutdown` (idempotent) suppresses leave notices, then
`initializer.shutdown()` runs in this order:

1. Stop presence, web music handler and every scheduler, Twitch.
2. `await stopBatchJobWorker()`.
3. Stop RSS, watchdog monitors, live sessions publisher, snapshot autosave.
4. `await saveMusicSnapshots()`, capped at 5 s, then
   `musicSessionSnapshotService.freeze()`: the voice teardown below would
   otherwise save each queue again at position 0.
5. `client.removeAllListeners()`, `await client.destroy()`.
6. `await releaseActiveLease()`, last, so a waiting standby never joins a
   call this bot is still leaving.
7. Flush the command event buffer, stop the metrics server.
8. `flushSentry(3000)`, `exit(0)`.

Compose gives the bot `stop_grace_period: 30s`.

## Background services

| Service                 | Where                                  | What                                                                                                                                      |
| ----------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Metrics server          | `utils/monitoring/metricsServer.ts`    | `/metrics` (Prometheus) and `/healthz` (503 until the client is ready).                                                                   |
| Batch job worker        | `workers/batchJobWorker.ts`            | BullMQ queue `batch-jobs`; progress in Redis `job:<id>:progress` (300 s TTL) and the database. Executors in `functions/moderation/batch`. |
| Web music handler       | `handlers/webMusic/index.ts`           | Subscribes `music:command`, publishes `music:result` and `music:state`.                                                                   |
| Live sessions publisher | started by the Player                  | Writes live sessions to Redis every 60 s for the admin panel.                                                                             |
| Watchdog                | `services/musicManagement/watchdog.ts` | Orphan session monitor every 60 s. `startPeriodicScan` exists but has no caller.                                                          |
| Now playing panel       | `handlers/player/nowPlayingDisplay.ts` | Per-guild message registry driven by track events.                                                                                        |
| Heartbeat               | `@lucky/shared` `startHeartbeat`       | Uptime ping, separate URL from the backend.                                                                                               |

## Layer boundaries

| Folder                                      | Holds                                                                                                                                                                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`, `bot/start/`                    | Process entry, signals, lifecycle orchestration.                                                                                                                                                                                                           |
| `bot/clientStore.ts`                        | The client singleton (`getStoredClient`).                                                                                                                                                                                                                  |
| `handlers/`                                 | Discord adapters: `eventHandler` (router), `commandsHandler` (dispatch and gates), `clientHandler` (client, login, ready), `player/` (factory, extractors, stream bridge, track events), `webMusic/` (Redis bridge), `message/`, member, audit, reactions. |
| `functions/<category>/`                     | Slash commands, button handlers, context menus, batch executors. Categories: general, music, automod, management, moderation.                                                                                                                              |
| `services/`                                 | Domain logic: musicManagement, musicRecommendation, recap, onboarding, topgg, handover (deploy standby lease) and more.                                                                                                                                    |
| `utils/`                                    | Schedulers, monitoring (metrics, timing, command events), command loader.                                                                                                                                                                                  |
| `twitch/`, `spotify/`, `deezer/`, `lastfm/` | External API clients.                                                                                                                                                                                                                                      |
| `i18n/`, `locales/`                         | Translation.                                                                                                                                                                                                                                               |
| `@lucky/shared`                             | Prisma, Redis, feature toggles, logging, Sentry, Spotify gate, music control channels.                                                                                                                                                                     |

Add a slash command under `functions/<category>/commands/`; the loader reads
the directory at boot (`utils/command/getCommandsFromDirectory.ts`). See also
the [command loading](overview.md#command-loading-bot) section.
