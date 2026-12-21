-- From the repo root, with an existing reader of the OAuth links (not grafana_ro):
-- { sed -n '/^\\set excluded_ids/p' scripts/music-first-gates.sql; cat scripts/acquisition-funnel.sql; } \
--   | psql -X -v cut='2027-01-05T18:00:00Z'
-- Use a recent cutoff or a snapshot: Track history expires after 30 days.
-- GETs after the first full hour of the crawler filter are a proxy for human
-- clicks, not unique visitors. /api/add and missing links have no denominator.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '1s';
SET LOCAL TIME ZONE 'UTC';

WITH params AS (
    SELECT :'cut'::timestamptz AT TIME ZONE 'UTC' AS cutoff,
           interval '10 minutes' AS link_window
),
excluded AS (
    SELECT unnest(:'excluded_ids'::text[]) AS g
    UNION SELECT "discordId" FROM guilds WHERE name ILIKE '%test%'
    UNION SELECT "guildDiscordId" FROM guild_membership_events
          WHERE "guildName" ILIKE '%test%'
),
counted_joins AS (
    SELECT g, t FROM (
        SELECT "guildDiscordId" AS g, "occurredAt" AS t,
               lag("occurredAt") OVER (PARTITION BY "guildDiscordId" ORDER BY "occurredAt") AS prev
        FROM guild_membership_events
        WHERE kind = 'JOIN'
    ) j
    WHERE prev IS NULL OR t - prev > interval '30 days'
),
clicks AS (
    SELECT id, "guildDiscordId" AS g, "occurredAt" AS clicked,
           "utmSource" AS src, "utmMedium" AS medium
    FROM invite_clicks CROSS JOIN params
    WHERE "occurredAt" >= timestamp '2026-12-20 18:00:00'
      AND "occurredAt" >= cutoff - interval '28 days' AND "occurredAt" < cutoff
      AND NOT EXISTS (SELECT 1 FROM excluded WHERE g = "guildDiscordId")
),
-- A second callback can link a second click to the same Guild. Credit one
-- click per counted JOIN. Never use an unrelated click as a fallback.
matches AS (
    SELECT j.g, j.t, chosen.id, s.source
    FROM counted_joins j CROSS JOIN params
    LEFT JOIN LATERAL (
        SELECT c.id FROM clicks c
        WHERE c.g = j.g AND c.clicked <= j.t AND c.clicked > j.t - link_window
        ORDER BY c.clicked DESC, c.id LIMIT 1
    ) chosen ON true
    LEFT JOIN guild_join_sources s ON s."guildDiscordId" = j.g
        AND s."createdAt" BETWEEN j.t - link_window AND j.t + link_window
        AND s."createdAt" < cutoff
    WHERE j.t >= cutoff - interval '28 days' AND j.t < cutoff
      AND NOT EXISTS (SELECT 1 FROM excluded WHERE g = j.g)
),
-- Keep unmatched clicks in the denominator, including unlinked GETs.
events AS (
    SELECT CASE WHEN c.id IS NULL THEN 'unmeasured' ELSE 'invite' END AS path,
           CASE WHEN c.id IS NULL THEN m.source ELSE c.src END AS src,
           c.medium, c.clicked, m.g, m.t
    FROM clicks c FULL JOIN matches m ON m.id = c.id
),
outcomes AS (
    SELECT CASE WHEN e.src IS NULL AND e.clicked IS NULL THEN 'no_source'
                WHEN src_key = 'meta' AND lower(e.medium) = 'share' THEN 'meta_share'
                WHEN src_key = 'discordbotsgg' THEN 'botsgg'
                WHEN src_key IN ('topgg','discordbotlist','botsgg','meta','landing',
                                 'github','reddit','bot','recap','dashboard') THEN src_key
                ELSE 'unknown' END AS channel,
           e.path, e.clicked, e.t,
           e.clicked <= cutoff - link_window AS closed,
           e.t <= cutoff - interval '1 hour' AS h1_eligible,
           e.t <= cutoff - interval '14 days' AS d14_eligible,
           EXISTS (SELECT 1 FROM track_history h WHERE h."guildId" = e.g
                   AND h."playedAt" BETWEEN e.t AND e.t + interval '1 hour'
                   AND h."playedAt" < cutoff) AS activated,
           EXISTS (SELECT 1 FROM track_history h WHERE h."guildId" = e.g
                   AND h."isAutoplay" IS FALSE
                   AND h."playedAt" >= e.t + interval '7 days'
                   AND h."playedAt" < e.t + interval '14 days'
                   AND h."playedAt" < cutoff) AS returned
    FROM events e CROSS JOIN params
    CROSS JOIN LATERAL (
        SELECT CASE WHEN length(e.src) <= 32
                    THEN regexp_replace(lower(e.src), '[^a-z0-9]', '', 'g') END AS src_key
    ) normalized
),
totals AS (
    SELECT channel, path,
           CASE WHEN path = 'invite' THEN count(clicked) END AS clicks,
           CASE WHEN path = 'invite' THEN count(*) FILTER (WHERE closed) END AS eligible_clicks,
           CASE WHEN path = 'invite' THEN count(t) FILTER (WHERE closed) END AS converted,
           count(t) AS joins,
           count(*) FILTER (WHERE h1_eligible) AS eligible_h1,
           count(*) FILTER (WHERE h1_eligible AND activated) AS activated_h1,
           count(*) FILTER (WHERE d14_eligible) AS eligible_d14,
           count(*) FILTER (WHERE d14_eligible AND returned) AS returned_d8_14,
           count(*) FILTER (WHERE d14_eligible AND activated AND returned) AS activated_retained
    FROM outcomes GROUP BY channel, path
)
SELECT channel, path, clicks, eligible_clicks, converted,
       round(100.0 * converted / nullif(eligible_clicks, 0), 1) AS click_join_pct,
       joins, eligible_h1, activated_h1,
       round(100.0 * activated_h1 / nullif(eligible_h1, 0), 1) AS activation_pct,
       eligible_d14, returned_d8_14,
       round(100.0 * returned_d8_14 / nullif(eligible_d14, 0), 1) AS return_pct,
       activated_retained
FROM totals ORDER BY channel, path;

ROLLBACK;
