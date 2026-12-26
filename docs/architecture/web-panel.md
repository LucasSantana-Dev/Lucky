# Backend and web panel: requests, auth, live music control

**Status:** describes `main` at `8b7f995` (2026-12-06). Paths are relative to
`packages/` unless noted.

## TL;DR

- `backend` is an Express API behind nginx. It serves `/api`, `/invite`,
  `/webhooks` and, in production, can also serve the built SPA.
- Login is Discord OAuth2. The cookie session is stored in Postgres; the
  Discord tokens live in Redis (`webapp:session:<sid>`), encrypted.
- Guild pages are authorized per module (`none`, `view`, `manage`) from the
  member's Discord permissions and the guild's RBAC.
- The panel controls music through the backend, which talks to the bot over
  Redis pub/sub. Live state reaches the browser through SSE.

## Request pipeline

```mermaid
flowchart TD
    REQ[request from nginx] --> HM[helmet with CSP, report to /api/security/csp-report]
    HM --> CO[CORS with credentials, allowlisted origins]
    CO --> RL[requestId, request logger, metrics]
    RL --> JS[express.json, raw body kept for /webhooks/topgg-votes]
    JS --> CK[cookieParser, express-session]
    CK --> PUB{public route?}
    PUB -- yes --> P1["/invite, /api/add, health, /metrics, stats, /webhooks/topgg-votes, /api/internal/*"]
    PUB -- no --> AL[apiLimiter on /api/]
    AL --> ADM{/api/admin?}
    ADM -- yes --> RA[requireAuth plus requireAdminViewer: developer, maintainer or support]
    ADM -- no --> GG{guild module route?}
    GG -- yes --> GA[requireAuth plus requireGuildModuleAccess module, mode]
    GG -- no --> RS[route modules: auth, music, lastfm, spotify, recap, portrait, lyrics, ...]
    GA --> RS
    RS --> EH[errorHandler]
```

- Entry: `backend/src/index.ts` → `bootstrap.ts` (env, error handlers,
  Spotify gate at low priority, Sentry, heartbeat, required relation check,
  Redis connect that only warns on failure) → `server.ts`.
- Middleware: `backend/src/middleware/index.ts`. Routes:
  `backend/src/routes/index.ts`.
- No CSRF token: protection is the CORS origin check, JSON-only bodies,
  POST-only logout and state cookies on OAuth links (ADR
  `decisions/2026-06-05-csrf-posture.md`).
- Limiters (`middleware/rateLimit.ts`): `apiLimiter` (1 min window),
  `authLimiter` (15 min), `writeLimiter` (30 per min), `supportLimiter` (1 h).

## Login

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant BE as backend
    participant D as Discord OAuth
    participant PG as Postgres
    participant RD as Redis
    B->>BE: GET /api/auth/discord
    BE->>BE: oauthState (32 random bytes) in the session
    BE-->>B: 302 to Discord, scope identify guilds
    B->>D: authorize
    D-->>B: 302 /api/auth/callback?code&state
    B->>BE: callback
    BE->>BE: timing-safe state check
    BE->>D: exchange code for tokens
    BE->>RD: webapp:session:sid, encrypted tokens and user
    BE->>PG: express-session row, cookie sessionId
    BE-->>B: 302 /?authenticated=true
```

- Cookie `sessionId`: httpOnly, `secure` and `sameSite=none` in production,
  7 days, rolling. Store: `PrismaSessionStore` inside `ResilientSessionStore`
  (falls back to the in-memory store if Postgres fails).
- Tokens: `services/SessionService.ts`, cipher `sessionTokenCipher.ts`
  (`SESSION_TOKEN_KEY`); falls back to `.data/sessions.json` if Redis is down.
- `requireAuth` (`middleware/auth.ts`) loads the session and sets `req.user`.
- Guild access (`middleware/guildAccess.ts`, `GuildAccessService`): owner,
  ADMINISTRATOR or MANAGE_GUILD is admin. Others need the bot in the guild,
  then `GuildRoleAccessService.resolveEffectiveAccess` maps roles to module
  access. Mode `auto`: GET needs `view`, writes need `manage`.

## Bot invite and OAuth attribution

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant BE as backend
    participant D as Discord
    participant PG as Postgres
    B->>BE: GET /invite?utm_source=topgg or /api/add?source=landing
    BE->>BE: clickId (9 random bytes)
    BE->>PG: insert invite_clicks (wait up to 300 ms)
    BE-->>B: Discord bot add URL, state src.source.clickId or src.source.untracked
    B->>D: add the bot to a server
    D-->>B: 302 /api/auth/callback with add state
    B->>BE: callback (add flow, no session)
    BE->>D: exchange code, guild id from the token response
    BE->>PG: claim matching unused click within 30 minutes
    opt One row claimed
        BE->>PG: upsert guildJoinSource (first source wins)
    end
    BE-->>B: 302 /?added=1&guild=ID (landing confirms and links to the server)
```

Failed writes, timeouts and crawlers use the untracked marker. Legacy
source-only callbacks still redirect without credit. A late insert may count
as a click but its ID never reaches the browser. The claim checks the exact
state and stored source. It is independent of dashboard login CSRF checks.
A link label cannot prove the referring site or a membership JOIN.

The Grafana click series includes both routes starting at the deployment of
PR #3975. Earlier windows cover only `/invite`. There is no backfill.
Compare periods with the same coverage.

The v1 panel counts registrations by `occurredAt` and successful claims by
`authorizedAt` independently. Both require `attemptVersion = 1`. A timeout can
leave a registered attempt. An authorization can refer to an earlier window.
The callback writes the guild and timestamp together only on a fresh unused
v1 row. Old clients can leave a guild without that timestamp. Those links do
not count as validated authorizations. Unversioned and other versions appear
only in the separate coverage count. No redirect delivery rate is available.

## Live music control

```mermaid
sequenceDiagram
    autonumber
    participant UI as Panel (useMusicPlayer)
    participant BE as backend routes/music
    participant RD as Redis
    participant BOT as bot handlers/webMusic
    UI->>BE: GET /api/guilds/:id/music/stream (EventSource, SSE)
    BE->>RD: subscribe music:state (once, initMusicSSEBridge)
    UI->>BE: POST play / skip / vote / import
    BE->>BE: requireGuildModuleAccess, 503 if the bridge is unhealthy
    BE->>RD: publish music:command with a command id
    RD->>BOT: command
    BOT->>BOT: djGate.mayControlMusic, dispatch handler
    BOT->>RD: publish music:result (same id)
    RD->>BE: result resolves the waiting request (import waits 30 s)
    BE-->>UI: HTTP response
    BOT->>RD: publish music:state and setex music:state:guildId
    Note over BOT: on playerStart, playerFinish, audioTracksAdd, and every 30 s while active
    RD->>BE: state
    BE-->>UI: SSE event
```

- Channel constants and the service: `shared/src/services/music/types.ts`,
  `MusicControlService.ts`.
- Command types: play, pause, resume, skip, previous, stop, volume, shuffle,
  repeat, queue_move, queue_remove, queue_clear, import_playlist, seek,
  get_state, stay_connected, recap_channel, recap_off, track_vote.
- Backend: `backend/src/routes/music/` (`playbackRoutes`, `queueRoutes`,
  `voteRoutes`, `stateRoutes` with a per-user SSE cap, `autoplayRoutes`).
- Bot: `bot/src/handlers/webMusic/` (`commandHandlers`, `queueHandlers`,
  `settingsHandlers`, `tasteHandlers`, `mappers.buildQueueState`).
- Frontend: `frontend/src/services/musicApi.ts`, `hooks/useMusicPlayer.ts`
  (stops reconnecting after repeated failures, treated as an expired session).

## Integrations owned by the backend

| Integration   | Entry                               | Notes                                                                                                                                                   |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| top.gg votes  | `POST /webhooks/topgg-votes`        | v1 HMAC over the raw body or legacy token; writes `topggVote` and `topggVoteEvent`. The bot asks `GET /api/internal/votes/:userId` with `x-notify-key`. |
| Twitch        | `routes/twitch.ts`                  | CRUD for notifications; publishes `twitch:refresh`. The bot owns the EventSub WebSocket (`bot/src/twitch/`).                                            |
| Last.fm link  | `/api/lastfm/connect`, `/callback`  | State cookie bound to the Discord id, constant-time check.                                                                                              |
| Spotify link  | `/api/spotify/connect`, `/callback` | Same pattern.                                                                                                                                           |
| Lyrics        | `GET /api/lyrics`                   | `shared/src/services/LyricsService.ts`: LRCLIB, then lyrics.ovh.                                                                                        |
| Artist photos | `GET /api/artists/photos`           | Spotify API through the gate, cached; null without Spotify.                                                                                             |
| Portrait      | `GET /api/me/portrait`              | Render sidecar; header `X-Portrait-Unlocked-Until`.                                                                                                     |

### Render sidecar

`packages/render` (Rust, axum): `POST /render/recap` returns a JPEG for a
recap card or a `hero`, `sound` or `playlist` variant. Client:
`shared/src/services/render/recapRenderClient.ts` (`RENDER_URL`, 2 s
timeout, 3 MB cap). Used by the bot (weekly recap, monthly and yearly cards,
server playlist cover) and the backend (portrait). Payload schema:
`packages/render/schema/recap.schema.json`.

## Admin panel endpoints

`/api/admin/*` (`routes/admin.ts`, `services/adminMetrics/`) serves read-only
metrics built from Postgres (overview, servers, server detail, commands,
acquisition, system) next to the live operations view. Access has three tiers:
developer (user ids in `DEVELOPER_USER_IDS`), and maintainer and support
(roles in the support server); only developers can write. Definitions and the access table are in
[admin-metrics.md](../admin-metrics.md).

## Frontend

- Vite, React 19, react-router 7, TanStack Query 5, zustand 5, axios,
  i18next (en, pt-BR, es; fallback en; `lucky-language` in localStorage).
- `App.tsx`: lazy pages. Public: terms, privacy, docs, changelog, support,
  add, `/l/:source`. Signed in: overview, servers, music (player, week,
  history, artists, portrait), lyrics, integrations, moderation and server
  management modules, admin.
- Module routes sit behind `RouteModuleGuard` (`lib/rbac.ts`).
- State: zustand stores for auth, guild and feature flags; server data via
  react-query hooks over `services/*Api.ts` and the axios client
  `services/api.ts` (`withCredentials`).
- More: [web-panel-setup.md](../guides/web-panel-setup.md),
  [discord-oauth.md](../guides/discord-oauth.md).
