# Database

**TL;DR:** one Postgres database, 70 tables, about 28 MB in production
(2026-12-07). Prisma owns the schema (`prisma/schema.prisma`) and the
migrations (`prisma/migrations/`). Music history and autoplay telemetry are
most of the bytes; 32 tables belong to the server management suite, which is
switched off and will be dropped after 2027-01-17. Every table has an owner
in code, a purge rule for departed guilds and a line in the
[dictionary](#table-dictionary): CI checks the first two
(`npm run verify:prisma-schema`) and the third
([keeping this page true](#keeping-this-page-true)).

**Status:** describes `main` after #3644 (indexes), #3646 (schema guard) and
#3647 (dead tables dropped). Production numbers: `pg_stat_user_tables` read
on 2026-12-07.

Related: [infra-and-delivery.md#data-layer](infra-and-delivery.md#data-layer)
(Redis keys, where migrations run),
[database migrations guide](../guides/database-migrations.md),
[decisions/2026-07-16-idempotent-migrations.md](../../decisions/2026-07-16-idempotent-migrations.md),
[decisions/2026-06-04-guild-fk-target-and-cascade.md](../../decisions/2026-06-04-guild-fk-target-and-cascade.md).

## Domains

```mermaid
flowchart LR
    subgraph core [Core]
        G[guilds]
        GS[guild_settings]
        FT[feature toggles]
        U[users]
        S[sessions]
    end
    subgraph music [Music]
        TH[track_history]
        SNAP[music_session_snapshots]
        REC[recommendations]
        TASTE[taste: feedback, artist prefs, liked]
        LINKS[lastfm_links, spotify_links]
    end
    subgraph recap [Recap and badges]
        RW[recap_weeks]
        DJ[dj_week_awards]
        ACH[user_achievements]
    end
    subgraph growth [Growth and analytics]
        EV[activation, command, membership events]
        ACQ[invite_clicks, guild_join_sources]
        VOTE[topgg votes, idea_votes]
        DM[dormant_dms, removal_surveys]
    end
    subgraph support [Support]
        SR[support_reports, user_feedback]
    end
    subgraph mgmt [Management suite: off, drop after 17/01]
        MOD[moderation, automod, logs]
        ROLES[roles, levels, giveaways, reminders]
        TW[twitch, batch jobs, automation]
    end
    G --> GS & FT & SNAP & RW & MOD & ROLES & TW
    TH -. read by .-> RW & DJ & ACH & REC
    U --> TASTE
```

Guild-scoped rows point to `guilds.discordId` (the Discord snowflake) and
cascade on delete. Analytics tables keep the guild id **without** a foreign
key on purpose, so their rows outlive the guild row.

### Music

```mermaid
erDiagram
    guilds ||--o{ track_history : "plays"
    guilds ||--o| music_session_snapshots : "saved queue"
    guilds ||--o{ named_queues : "saved by name"
    guilds ||--o| guild_counters : "autoplay counters"
    guilds ||--o{ recommendations : "autoplay picks"
    users ||--o{ user_track_feedbacks : "thumbs up/down"
    track_history {
        string guildId
        string trackId
        string playedBy
        datetime playedAt
        bool isAutoplay
        bool skipped
    }
    recommendations {
        string guildId
        string trackId
        enum source
        bool isAccepted
        bool isRejected
        datetime createdAt
    }
```

`track_history` keeps 30 days (`TRACK_HISTORY_RETENTION_DAYS`); anything
that must last longer is copied out first: `recap_weeks` (one row per guild
per week), `dj_week_awards`, `user_achievements`.

### Growth

```mermaid
erDiagram
    invite_clicks }o--o| guild_join_sources : "same utm source"
    guild_join_sources ||--|| guilds : "how it arrived"
    guild_membership_events }o--|| guilds : "join and leave log"
    activation_events }o--|| guilds : "funnel steps"
    command_events }o--|| guilds : "one per command"
```

None of these has a foreign key: they are the record of guilds that left.

## Table dictionary

Columns: **Rows** and **Size** are production on 2026-12-07 (size includes
indexes). **On guild leave** is the rule in `DatabaseService.ts` for guilds
gone past the grace period: _purge_ (in `GUILD_PURGE_TARGETS`) or _keep_ (in
`GUILD_PURGE_KEPT_TABLES`, with the reason). **Retention** is the daily
`cleanupOldData` sweep, `dataRetentionScheduler.ts`.

### Core

| Table                    | What it holds                                                 | Written by                                    | Rows | Size  | On guild leave | Retention             |
| ------------------------ | ------------------------------------------------------------- | --------------------------------------------- | ---- | ----- | -------------- | --------------------- |
| `guilds`                 | One row per guild the bot has been in; `leftAt` when it left  | `guildMembershipService.ts`                   | 30   | 96 kB | keep           | none                  |
| `guild_settings`         | Per-guild settings (recap, autoplay, language, DJ role, fade) | panel `routes/guildSettings.ts`, bot commands | 45   | 80 kB | purge          | none                  |
| `guild_feature_toggles`  | Per-guild flag overrides                                      | `FeatureToggleService.ts`                     | 0    | 64 kB | purge          | none                  |
| `global_feature_toggles` | Global flag overrides from `/admin/flags`                     | `FeatureToggleService.ts`                     | 2    | 48 kB | n/a            | none                  |
| `guild_role_grants`      | Panel RBAC: which roles reach which panel areas               | `GuildRoleAccessService.ts`                   | 6    | 64 kB | purge          | none                  |
| `users`                  | Parent row for `user_track_feedbacks`; nothing reads it       | `feedbackService.ts`                          | 17   | 48 kB | n/a            | none                  |
| `sessions`               | Panel login sessions (express-session)                        | `prismaSessionStore.ts`                       | 28   | 88 kB | n/a            | on expiry             |
| `rate_limits`            | `/feedback` rate limit windows                                | `DatabaseService.ts`                          | 0    | 64 kB | n/a            | when `resetAt` passes |
| `guild_subscriptions`    | Premium state per guild (autoplay gate)                       | `PremiumService.ts`                           | 0    | 48 kB | keep           | none                  |

### Music

| Table                     | What it holds                                      | Written by                   | Rows  | Size   | On guild leave | Retention              |
| ------------------------- | -------------------------------------------------- | ---------------------------- | ----- | ------ | -------------- | ---------------------- |
| `play_requests`           | Explicit requests and first linked playerStart     | `playRequestEvidence.ts`     | n/a   | n/a    | purge          | 180 days               |
| `track_history`           | Every track played                                 | `TrackHistoryService.ts`     | 5 075 | 3.3 MB | purge          | 30 days                |
| `recommendations`         | Every autoplay pick and what happened to it        | `recommendationTelemetry.ts` | 8 965 | 7.3 MB | purge          | 180 days               |
| `music_session_snapshots` | Live queue of each guild, restored after a restart | `sessionSnapshots.ts`        | 14    | 256 kB | purge          | replaced in place      |
| `named_queues`            | Queues saved by name                               | `namedSessions.ts`           | 0     | 32 kB  | purge          | none                   |
| `guild_counters`          | Autoplay and repeat counters                       | `GuildSettingsService.ts`    | 52    | 80 kB  | purge          | none                   |
| `user_track_feedbacks`    | 👍/👎 per track, 30-day TTL                        | `feedbackService.ts`         | 171   | 184 kB | purge          | lazy, per user on read |
| `user_artist_preferences` | "More of / less of" an artist                      | `feedbackService.ts`         | 28    | 104 kB | purge          | none                   |
| `liked_tracks`            | `/like` list, the same in every guild              | `likedTracks.ts`             | 3     | 64 kB  | n/a            | none                   |
| `lastfm_links`            | Last.fm session key per user                       | `LastFmLinkService`          | 1     | 48 kB  | n/a            | on unlink              |
| `spotify_links`           | Spotify tokens per user                            | `SpotifyLinkService`         | 0     | 24 kB  | n/a            | on unlink              |

### Recap and badges

| Table                                             | What it holds                                                 | Written by                             | Rows | Size       | On guild leave | Retention     |
| ------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------- | ---- | ---------- | -------------- | ------------- |
| `recap_weeks`                                     | One week of a guild's listening, for the yearly retrospective | `recapArchive.ts`                      | 60   | 344 kB     | purge          | kept for good |
| `dj_week_awards`                                  | Top requester of each recap week; counts toward the DJ badge  | `achievementService.ts`                | 34   | 64 kB      | keep           | kept for good |
| `user_achievements`                               | Badges, earned once                                           | `achievementService.ts`                | 6    | 64 kB      | keep           | kept for good |
| `weekly_digest_snapshots`                         | Member count per weekly digest                                | `WeeklyDigestService.ts`               | 6    | 48 kB      | purge          | none          |
| `rss_feed_subscriptions`, `rss_discovered_guides` | RSS feeds posted to a channel and the items already posted    | `RssBridgeService.ts`                  | 0    | 24 kB each | purge, n/a     | none          |
| `scheduled_event_notifications`                   | Discord scheduled event reminders                             | `ScheduledEventNotificationService.ts` | 0    | 48 kB      | purge          | none          |

### Growth and analytics

| Table                              | What it holds                                | Written by                       | Rows  | Size      | On guild leave | Retention                  |
| ---------------------------------- | -------------------------------------------- | -------------------------------- | ----- | --------- | -------------- | -------------------------- |
| `command_events`                   | One row per command handled                  | `commandEventBuffer.ts`          | 3 935 | 1.5 MB    | keep           | 180 days                   |
| `activation_events`                | Funnel steps (onboarding, recap, mix, DMs)   | many, `kind` CHECK in migrations | 152   | 96 kB     | keep           | 180 days, `taste_tip` kept |
| `guild_membership_events`          | Join and leave log                           | `guildMembershipService.ts`      | 43    | 144 kB    | keep           | none                       |
| `guild_join_sources`               | Where a guild add came from                  | `guildJoinSourceService.ts`      | 26    | 48 kB     | keep           | none                       |
| `invite_clicks`                    | Registered `/invite` and `/api/add` attempts         | backend `routes/invite.ts`       | 92    | 96 kB     | keep           | 180 days                   |
| `topgg_votes`, `topgg_vote_events` | Vote streak per user, and each vote          | backend `routes/webhooks.ts`     | 5, 11 | 48, 64 kB | n/a            | events 400 days            |
| `idea_votes`                       | Votes on support-server ideas from the recap | `ideaVote.ts`                    | 0     | 32 kB     | keep           | none                       |
| `dormant_dms`                      | The one DM to a quiet guild's top requester  | `dormantDm.ts`                   | 3     | 48 kB     | keep           | kept for good              |
| `removal_surveys`                  | The DM to an owner who removed the bot       | `removalSurvey.ts`               | 0     | 32 kB     | keep           | none                       |

### Support

| Table                        | What it holds                                        | Written by                 | Rows | Size   | On guild leave | Retention                   |
| ---------------------------- | ---------------------------------------------------- | -------------------------- | ---- | ------ | -------------- | --------------------------- |
| `support_reports`            | Error reports from the panel, screenshot up to 5 MB  | `SupportReportService.ts`  | 6    | 128 kB | keep           | rows deleted after 180 days |
| `support_report_transitions` | Report revision, previous and next status, timestamp | `SupportReportService.ts`  | n/a  | n/a    | keep           | cascades on report deletion |
| `user_feedback`              | `/feedback` and the fix notice                       | `feedbackService.ts`       | 5    | 80 kB  | keep           | 180 days                    |
| `support_sessions`           | Support tickets (management suite)                   | `SupportSessionService.ts` | 0    | 96 kB  | purge          | none                        |

The current state and revision live on `support_reports`. Existing reports
start at revision zero with their original status. The history begins at
the first explicit change after migration. A conditional update and its
transition share a transaction. A stale revision returns a conflict even
if the report has since returned to the same status. History has no actor,
reporter, message or image fields and is not included in inbox responses.

### Management suite (off behind `MANAGEMENT_SUITE`, drop after 2027-01-17)

All guild-scoped, all purged on guild leave, all empty or nearly empty in
production. Plan: `plans/2026-12-07-remocao-gestao.md` in the project files.

| Area                | Tables                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Moderation and logs | `moderation_cases`, `moderation_settings`, `automod_settings`, `mod_digest_config`, `server_logs` (30-day retention), `log_settings` |
| Roles               | `reaction_role_messages`, `reaction_role_mappings`, `role_groups`, `role_exclusions`, `auto_roles`                                   |
| Community           | `level_configs`, `member_xp`, `level_rewards`, `member_birthdays`, `afk_statuses`, `reminders`, `giveaways`, `giveaway_entries`      |
| Messages            | `embed_templates`, `auto_messages`, `channel_cleanup_configs`                                                                        |
| Twitch              | `twitch_notifications`, `twitch_follower_roles`, `twitch_follower_links`, `twitch_subscriber_roles`                                  |
| Automation and jobs | `guild_automation_manifests`, `guild_automation_runs`, `guild_automation_drifts`, `batch_jobs`, `batch_job_items`                    |

## Indexes

Rules the schema follows since #3644:

- No index that is a left prefix of a unique or another index on the same
  table: Postgres uses the longer one.
- An index exists for a query that runs, named in the migration comment.
  `pg_stat_user_indexes.idx_scan = 0` over weeks means drop it.
- Partial indexes and CHECK constraints live only in migrations (Prisma
  cannot express them). The one partial index:
  `support_sessions_one_open_per_user`.

Hot paths: `track_history (guildId, playedAt)` for recap and stats,
`(playedAt)` for the cross-guild range scans (retention, admin metrics,
dormant DMs), `(playedBy, playedAt)` for personal stats;
`recommendations (guildId, trackId, createdAt)` for the outcome lookup at
every track end.

## Conventions

- Table names are snake_case through `@@map`; columns are camelCase, so raw
  SQL quotes them (`"playedAt"`).
- Discord ids are `String`. The guild id column is `guildId`, except
  `guildDiscordId` on `invite_clicks` and `guild_join_sources`.
- Primary keys are cuid strings, except `activation_events`,
  `rss_discovered_guides` and `weekly_digest_snapshots` (autoincrement) and
  natural keys (`dormant_dms.userId`, `guild_join_sources.guildDiscordId`,
  `sessions.sid`).
- Status columns are `String` plus a CHECK in the migration, not Prisma enums
  (`activation_events.kind`, `dormant_dms.status`, `removal_surveys.status`).
- Migrations are append-only and idempotent (`IF EXISTS`, `IF NOT EXISTS`);
  the Migration Gate applies the full chain on Postgres 18 and re-applies the
  new one.

## Known gaps

Measured, not fixed yet; each needs a product call:

- Write-only columns: all of `users`; `recommendations` title, author,
  thumbnail, signals, reason, confidence, skipReason; `command_events` kind,
  subcommand, shardId; `invite_clicks` UTM medium, campaign, content and
  referrer; `track_history` source and isPlaylist.

## Querying production

Read-only, from the Mac, output on the Desktop:

```sh
ssh luk-server@server-do-luk 'docker exec -i lucky-postgres psql -U discordbot -d discordbot' <<'SQL' | tee ~/Desktop/lucky-query.txt
SELECT relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid))
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
SQL
```

Grafana reads through the `analytics` schema views only
([decisions/2026-09-26-lucky-owned-observability-stack.md](../../decisions/2026-09-26-lucky-owned-observability-stack.md)).

## Keeping this page true

- A PR that adds or drops a table adds or removes its dictionary row here;
  `npm run verify:prisma-schema` fails when a table is missing from this
  page.
- Move the `Status` line forward and refresh the production numbers when a
  migration lands.
