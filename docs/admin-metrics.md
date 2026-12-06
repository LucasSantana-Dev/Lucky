# Admin metrics

Read-only endpoints behind the admin panel (`/api/admin/*`). Wire types:
`packages/shared/src/constants/adminMetrics.ts`. Code:
`packages/backend/src/services/adminMetrics/`. The shared definitions (what is
an active guild, which guilds are excluded, how joins are counted) come from
`scripts/music-first-gates.sql` and the Grafana dashboards
(`observability/grafana/build_dashboards.py`); change them there first.

## Query and caching

- `period`: `24h | 7d | 14d | 30d` (default `7d`). `scope`: `external | all`
  (default `external`). Anything else is a 400.
- The window is rolling: `[now - period, now)`. `previous` is the same-length
  window right before it.
- Series buckets are UTC hours for `24h`, UTC days otherwise, zero-filled. The
  first bucket is partial (the window starts mid-bucket).
- Each (endpoint, period, scope[, guild]) result is cached in memory for 60 s.
  Responses carry `Cache-Control: no-store`.
- Retention: `track_history` keeps 30 days (see `docs/DATA_RETENTION.md`), so
  periods stop at 30d and "ever played" means "in the last 30 days". For the
  `30d` period the previous window is entirely older than the data, so
  `previous` is `null` for every play-based KPI (plays, requestedPlays,
  requesters, playingServers, activeServers, skipRate, autoplayShare). Command
  and join/leave KPIs keep a number. `command_events` and `activation_events` keep 180 days.

## Scope

`external` drops: `INTERNAL_GUILD_IDS` (default Job and Palacio do Lolo), the
support guild (`SUPPORT_GUILD_ID`), Top.gg Verification Center, Discord Bots,
Anotacoes, and any guild whose name contains "test" (case-insensitive, from
`guilds.name` or `guild_membership_events.guildName`), exactly as the gates SQL.
`command_events` rows without a guild count only in `all`. Rows in `/servers`
carry `internal: true` for these guilds.

## Metrics

| Metric | Definition | Source |
|---|---|---|
| plays | rows in the window (autoplay included) | `track_history` |
| requestedPlays | plays with `isAutoplay = false` | `track_history` |
| requesters | distinct `playedBy` of non-autoplay plays | `track_history` |
| skipRate | skipped plays / plays | `track_history.skipped` |
| autoplayShare | autoplay plays / plays | `track_history.isAutoplay` |
| playingServers | distinct guilds with a play | `track_history` |
| activeServers (WAG) | distinct guilds with a play or a command | `track_history` union `command_events` |
| newServers / joins | counted JOIN events: a JOIN does not count if the same guild had a JOIN in the 30 days before it | `guild_membership_events` |
| leftServers | LEAVE events | `guild_membership_events` |
| commands | rows in the window | `command_events` |
| commandErrorRate | `outcome = 'error'` / commands | `command_events` |
| commandP95Ms, p50Ms, p95Ms | `percentile_cont` of `latencyMs` | `command_events` |
| userErrors, denied | `outcome` `user_error`, `denied` | `command_events` |
| lastErrorClass / lastErrorAt | latest `error` row of the command | `command_events` |
| errorClasses | top 20 (errorClass, command) by count, class not null | `command_events` |
| totalServers | in-scope guilds with `leftAt` null | `guilds` |
| supportNew | reports with status `new` (not scoped) | `support_reports` |
| recentLeaves | last 5 leaves in the window, with plays still on record | `guild_membership_events`, `track_history` |
| atRisk | up to 5 `at_risk` guilds, oldest last play first | see health |
| failingCommands | top 5 commands by `error` count in the window | `command_events` |

`previous` for every KPI is computed on the previous window. Rates are 0..1,
durations ms, times ISO. A rate is 0 when its denominator is 0, so an empty
window reads 0%, not missing.

### Guild health

Relative to now, not to the window; the same states as the Grafana panel
"Adocao por servidor". `last play` and play days come from `track_history`.

| State | Rule |
|---|---|
| left | `guilds.leftAt` is set |
| new | joined less than 7 days ago and never played |
| never_played | joined 7 to 30 days ago and never played |
| testing | last play under 7 days ago, on fewer than 3 distinct days in the last 30 |
| active | last play under 7 days ago, on 3 or more distinct days in the last 30 |
| at_risk | last play 7 to 14 days ago |
| dormant | last play 14 to 30 days ago |
| inactive | last play 30 or more days ago, or no play on record for a guild that joined 30 or more days ago (or with an unknown join date) |

Boundaries are exclusive on the older side (exactly 7 days is `at_risk`).
`track_history` keeps 30 days, so "no play on record" only proves "never
played" for a guild younger than 30 days. An older one may have played before
the cut and reads `inactive`, as Grafana's `inativo` does.

### Acquisition

- clicks: `invite_clicks` in the window (not scoped). Sources use `utmSource`,
  `direct` when null.
- joins: counted JOIN events in the window, scoped. Source from
  `guild_join_sources.source`, `unknown` when missing.
- firstPlay: joins whose guild played within 7 days of the join. Recent joins
  have had less time to convert, so the ratio to `joins` reads low for short
  periods.
- returned: joins whose guild played on 2 or more distinct days since the join.
- leaveReasons: `activation_events` kind `guild_left`, bucketed by the
  `last=<reason>` part of `h=..;plays=..;last=..` (how the last session ended).
- sessionEndReasons: kind `session_ended`, bucketed by the prefix before `:`.

### Guild detail

In `external` scope an excluded guild is a 404. Top 10 tracks (title, author) and requesters, the guild's command rows, a
timeline of up to 50 events (membership, activation, support reports; newest
first) and a flat subset of `guild_settings` (no secrets; role and channel ids
are reduced to flags).

### System

Backend version (`npm_package_version`, else `COMMIT_SHA`), release
(`SENTRY_RELEASE` or `COMMIT_SHA`), uptime, Node version, `NODE_ENV`, checks
(postgres `SELECT 1`, redis, live snapshot present), snapshot age from
`OPS_LIVE_SESSIONS_KEY`, the configured error source name and global toggle
counts. No secrets or other env values.

## Access

Maintainer and support come from roles in the Lucky support guild
(`SUPPORT_GUILD_ID`), developer from user ids; the highest
wins. A "Contributor" role gives no access.

| Role | Source | Access |
|---|---|---|
| developer | `DEVELOPER_USER_IDS` | everything, including writes |
| maintainer | role in `ADMIN_MAINTAINER_ROLES` (default `Maintainer`) | read-only: `/overview`, `/operations`, `/servers`, `/servers/:guildId`, `/commands`, `/acquisition`, `/system`, support reports, global toggles (GET) |
| support | role in `ADMIN_SUPPORT_ROLES` (default `Support`) | read-only: `/overview`, `/operations`, `/servers`, `/servers/:guildId`, support reports |

- Each env entry is a role id or a role name (case-insensitive exact match,
  comma separated). Names are resolved from `GET /guilds/:id/roles` (cached 10
  min); the member's roles from `GET /guilds/:id/members/:user` (cached 5 min,
  negatives too, 30 s after a Discord failure, which fails closed).
- `GET /api/auth/status` returns `adminRole` (`developer | maintainer |
  support | null`) next to `isDeveloper`.
- Read-only tiers are limited to GET and HEAD at the gate itself, so a write
  route is unreachable for them even if it is listed by mistake.
- `/api/admin/guilds` and every write stay developer-only.
