# Music pipeline: request, resolve, stream, autoplay

**Status:** describes `main` at `d4ab463` (2026-12-06), plus the removal of
the youtubei native stream stage (`chore/simplify-extraction`). Paths are
relative to `packages/bot/src` unless they start with `shared/`
(`packages/shared/src`).
Line numbers drift; search by function name.

## TL;DR

- `/play` resolves the query to a track (Spotify metadata first by default,
  then YouTube, then SoundCloud), adds it ahead of any autoplay picks and
  answers early.
- Audio never comes from Spotify. Every Spotify track goes through the
  **Bridge** (`handlers/player/resilientStreamBridge.ts`), which races a
  validated YouTube match via yt-dlp against SoundCloud and streams the first
  one that works.
- Each track start runs a fade, the now playing panel, a snapshot save and a
  prewarm of the next track's stream. Each finish records history, Last.fm
  scrobbles and feedback.
- When the queue runs low, **autoplay** (`replenishQueue`) collects
  candidates from Spotify, Last.fm, Deezer, taste and history, filters and
  reranks them, and queues a few.

## /play request

```mermaid
flowchart TD
    CMD["/play query provider now"] --> VC[requireVoiceChannel, DJ role]
    VC --> SP{special query?}
    SP -- server playlist --> SPL[serverPlaylistPlay]
    SP -- "dj, artist X, genre X" --> PM[playModes: set the session focus, start its first song]
    SP -- "now:true" --> NOW[executePlayAtTop: insert at 0 and skip, same path as /playskip]
    SP -- no --> PH[executePlayHandler]
    PH --> PQ[prepareQuery: expand short links, normalize URL]
    PQ --> AR{Spotify artist link?}
    AR -- yes --> SAL[spotifyArtistLink]
    AR -- no --> RUN[runPlay: now playing panel, 24/7 leave options, stream start watcher]
    RUN --> RES[resolveQueryWithFallbacks]
    RES --> A1[primary engine, Spotify search by default]
    A1 -- no result --> A2[Spotify retry once]
    A2 -- no result --> A3[YouTube search, when hosted YouTube is on]
    A3 -- no result --> A4[SoundCloud search]
    A4 -- no result --> FAIL[failed: localized error]
    A1 -. "Spotify blocked 429" .-> A3
    RES --> RR[afterSearch: exact match rerank, metadata hydration, ASMR veto]
    RR --> Q[queue the track, early queued reply]
    Q --> PRI[moveUserTrackToPriority: ahead of the first autoplay pick]
```

- Command: `functions/music/commands/play/index.ts`; handler
  `play/handlers/playHandler.ts`; chain `play/handlers/resolveProvider.ts`.
- `/play dj`, `/play artist X` and `/play genre X` are read from the query text
  (`play/playModes.ts`), because a command with subcommands cannot also be used
  on its own. They set a **session focus**
  (`services/musicRecommendation/autoplay/sessionFocus.ts`): while it is set,
  `replenishQueue` refills only from that catalog (`focusCatalog.ts`,
  `focusRefill.ts`) as autoplay picks, so requests still go first. `/stop`,
  autoplay off or another mode ends it; a restart keeps it (session snapshot).
- A YouTube link that cannot stream gets its title from oEmbed and is
  searched again on Spotify, then SoundCloud.
- Every later add (album, playlist, panel, import) also goes through
  `keepRequestsAheadOfAutoplay` (`services/musicManagement/queueEditOps.ts`).
- `postPlayBackgroundOps.ts` applies the stored autoplay preference, blends
  autoplay picks (keeps half) and turns the recap on for new guilds.

## Stream resolution (the Bridge)

```mermaid
flowchart TD
    T[track to stream] --> SRC{source}
    SRC -- spotify, apple music --> BR[onBeforeCreateStream: streamSpotifyTrackViaBridge]
    SRC -- youtube --> YT[youtubei extractor, createResilientStream]
    SRC -- soundcloud and others --> EXT[their extractor]
    BR --> PW{prewarmed stream for this URL?}
    YT --> PW
    PW -- yes --> PLAY[stream]
    PW -- no --> BRK{yt-dlp circuit open? 2 distinct 403 in 15 min}
    BRK -- yes --> SC
    BRK -- no --> CACHE{source cache hit by ISRC, then URL}
    CACHE -- SoundCloud match --> PLAY
    CACHE -- YouTube id or miss --> RACE[race: yt-dlp arm vs SoundCloud arm]
    RACE --> YD[yt-dlp: cached id, then search with validated pick, then broad search]
    RACE --> SC[SoundCloud: full, title only, re-upload, core title]
    YD -- first stream --> PLAY
    SC -- first stream --> PLAY
    YD -- all failed and SoundCloud missed --> EXH[BridgeExhaustedError]
```

| Piece            | File                                      | Notes                                                                                                                 |
| ---------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Extractor order  | `handlers/player/playerFactory.ts`        | Spotify (metadata only), youtubei, SoundCloud, Apple Music, Vimeo, attachments. Registered in the background at boot. |
| Dedup in flight  | `bridgeStreamsInFlight.ts`                | One stream per track at a time.                                                                                       |
| Source cache     | `spotifySourceCache.ts`, `spotifyIsrc.ts` | L1 LRU 4 h over Redis (24 h hit, 5 min miss).                                                                         |
| Race             | `bridgeRace.ts`                           | First playable stream wins.                                                                                           |
| YouTube search   | `youtubeSearch.ts`                        | youtubei fast search (2 s), then yt-dlp `ytsearch`; retries without age-gated words.                                  |
| Title validation | `youtubeSearchMatcher.ts`                 | `pickYouTubeCandidate`, threshold 0.75, version markers (remix, live); up to 3 validated picks.                       |
| yt-dlp process   | `ytdlpProcess.ts`                         | Start timeout 8 s (12 s with cookies), POT provider (`bgutil-pot`).                                                   |
| Circuit breaker  | `ytdlpBlockBreaker.ts`                    | Skips YouTube stages for 10 min after repeated 403.                                                                   |
| Exhausted        | `bridgeExhaustedError.ts`                 | Reported to Sentry; a second call in the same pass fails fast.                                                        |
| Stage stamp      | `streamFallbackState.ts`                  | SoundCloud stage for the panel footnote and `playStageSeconds`.                                                       |

## Track lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant P as discord-player
    participant H as trackEventHandlers
    participant S as services
    P->>H: playerStart
    H->>S: transition fade in, voice channel status
    H->>S: autoplay replenish if low (retry after 5 s)
    H->>S: now playing panel, Last.fm now playing
    H->>S: saveSnapshot, watchdog arm
    alt restart requested by a deploy
        H->>S: holdAtTrackStart, notice, snapshot
    else normal
        H->>S: schedule next track prewarm (10 s before the end)
    end
    H->>S: Spotify prefetch of the next track (15 s in)
    P->>H: playerFinish or playerSkip
    H->>S: Last.fm scrobble, addTrackToHistory
    H->>S: implicit like above 80 percent, recommendation outcome
    H->>S: handleQueueExhaustion
    P->>H: playerError
    H->>S: classify, stream recovery, failure notice, autoplay failure streak
```

- Lifecycle events (`handlers/player/lifecycleHandlers.ts`): `connection`
  restores a snapshot with a deadline; `connectionDestroyed`, `disconnect`
  and `emptyChannel` save a snapshot unless the stop was intentional;
  `emptyQueue` refills from autoplay or the last played tracks.
- Voice kick detection (same file): when the bot itself leaves, marks an
  intentional stop, ends the session and deletes the snapshot. This is why a
  standby bot must not register it (see
  [deploy-handover.md](deploy-handover.md)).
- Watchdog (`services/musicManagement/watchdog.ts`): recovery actions
  `rejoin`, `requeue_current`, `play_next`; orphan monitor every 60 s.
- Snapshots (`services/musicRecommendation/sessionSnapshots.ts`): Postgres
  `music_session_snapshots`, autosave every 30 s, max age 30 min, restored on
  startup by `sessionStartupRestore.ts`.
- Session end reasons (`services/musicManagement/sessionEndReason.ts`):
  `stop`, `stop_web`, `leave`, `disconnected`, `empty_channel`, `queue_end`,
  `autoplay_ran_dry`, `idle`, `voice_connect_failed`, `recovery_failed`,
  `restart`, `unknown`. External guilds also write an `activation_events`
  row `session_ended`.
- Transition fade (`transitionFade.ts`): 1.5 s in, 3 s out. Off per guild
  with `/effects fade enabled:false`, off globally with
  `TRANSITION_FADE_ENABLED=false`.

## Autoplay

```mermaid
flowchart TD
    TR[queue low or empty] --> RQ[replenishQueue, 30 s deadline]
    RQ --> GT[gates: autoplay mode, failure streak]
    GT --> FB[feedback and history: likes, dislikes, artist prefer and block for up to 10 members]
    FB --> EXC[exclusions: recent URLs, keys, artists]
    EXC --> ANC[anchor seeds: only requested or kept tracks steer]
    ANC --> COL[collect candidates]
    COL --> C1[Spotify seed search]
    COL --> C2[Last.fm similar tracks, Deezer artist radio when under 5]
    COL --> C3[related artists]
    COL --> C4[taste profile and the call's Spotify taste]
    COL --> C5[Last.fm loved, top, recent, tags]
    COL --> C6[history replay, 15 play cooldown]
    COL --> C7[station fallback, last resort]
    C1 & C2 & C3 & C4 & C5 & C6 & C7 --> SC[score and veto: live versions, covers, EDM mixes, cross-locale]
    SC --> DIV[diversity: max 2 per artist, 3 per source]
    DIV --> ENQ[enqueue, mark as autoplay, record why it played]
```

- Entry: `services/musicRecommendation/autoplay/replenisher.ts`.
- Votes: the panel 👍/👎 (`handlers/musicButtonHandler.ts`) and the web
  `track_vote` (`handlers/webMusic/tasteHandlers.ts`) both write
  `user_track_feedbacks` through `recommendationFeedbackService`.
- "Why it played": `queueMarkers.ts` records the pick, `whyPlayed.ts` builds
  the line shown by `nowPlayingDisplay.ts`.

## External services and their guards

| Service    | Guard                                                                  | Notes                                                                                                                                                                                                             |
| ---------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spotify    | `shared/utils/spotify/spotifyGate.ts` wraps `fetch` in bot and backend | 30 s window, cap 40 (15 low priority); a real 429 stores `spotify:blockedUntil` in Redis for both processes; responses cached in Redis (search 12 h, catalog 24 h); identical calls share one request in process. |
| YouTube    | circuit breaker, POT provider, cookies retry                           | Audio via yt-dlp only; youtubei.js only searches.                                                                                                                                                                 |
| SoundCloud | race arm and fallback                                                  | Re-uploads only in the later fallback passes.                                                                                                                                                                     |
| Last.fm    | read pause on 429 (2 min) and 403 (15 min)                             | Scrobbles for the requester and every linked listener in the call; requires Pro since 2026-12-01.                                                                                                                 |
| Deezer     | in-memory cache, kill switch                                           | Artist radio tops up autoplay. Terms forbid monetizing without an agreement.                                                                                                                                      |
| Lyrics     | LRCLIB, then lyrics.ovh                                                | `shared/services/LyricsService.ts`.                                                                                                                                                                               |

## History and stats

- `track_history` via `shared/services/TrackHistoryService.ts`, written on
  finish, skip and mid-track delete (`addTrackToHistory`). Feeds stats,
  recaps, taste and the deploy swap plan.
- `activation_events` via `shared/services/activationEvents.ts`; kinds in
  `shared/constants/invite.ts`.
- Related docs: [YouTube extraction decisions](../../decisions/README.md),
  [lastfm.md](../guides/lastfm.md).
