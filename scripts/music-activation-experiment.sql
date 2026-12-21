-- psql -X, with excluded_ids from scripts/music-first-gates.sql and UTC
-- start_utc / cut_utc delimiting uninterrupted activation enrollment only.
-- Run within track history retention (30 days). One eligible JOIN per Guild.
-- First recorded action uses completion timestamps. A tie is not ordered.
-- Neither command success nor a history insertion measures first audio.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL timezone='UTC';
SET LOCAL statement_timeout='8s';
SET LOCAL lock_timeout='1s';

WITH params AS (
    SELECT :'start_utc'::timestamp AS start_at, :'cut_utc'::timestamp AS cut
), excluded AS (
    SELECT unnest(:'excluded_ids'::text[]) AS g
    UNION SELECT "discordId" FROM guilds WHERE name ILIKE '%test%'
    UNION SELECT "guildDiscordId" FROM guild_membership_events WHERE "guildName" ILIKE '%test%'
),
-- BEGIN SHARED counted_joins
counted_joins AS (
    SELECT g, t FROM (
        SELECT "guildDiscordId" AS g, "occurredAt" AS t,
               lag("occurredAt") OVER (PARTITION BY "guildDiscordId" ORDER BY "occurredAt") AS prev
        FROM guild_membership_events
        WHERE kind = 'JOIN'
    ) j
    WHERE prev IS NULL OR t - prev > interval '30 days'
),
-- END SHARED counted_joins
cohort AS (
    SELECT g,t,cut,
           CASE WHEN get_byte(sha256(convert_to('activation:' || g,'UTF8')),0)<128
                THEN 'control' ELSE 'variant' END AS arm
    FROM counted_joins CROSS JOIN params
    WHERE t>=start_at AND t>cut-interval '28 days' AND t<=cut-interval '1 hour'
      -- Historical cuts can outlive the retained history. Require a complete H1.
      AND t>=now()-interval '30 days'
      AND g NOT IN (SELECT g FROM excluded)
      AND g ~ '^[1-9][0-9]{16,19}$'
      AND (length(g)<20 OR g COLLATE "C"<='18446744073709551615')
), signals AS (
    SELECT j.*, a.*, c.*,
        EXISTS (SELECT 1 FROM track_history h WHERE h."guildId"=g
            AND h."playedAt" BETWEEN t AND t+interval '1 hour' AND h."playedAt"<cut) AS history,
        EXISTS (SELECT 1 FROM guild_membership_events m WHERE m."guildDiscordId"=g
            AND m.kind='LEAVE' AND m."occurredAt" BETWEEN t AND t+interval '5 minutes') AS left_5m
    FROM cohort j
    CROSS JOIN LATERAL (
        SELECT bool_or(kind='onboarding_delivered') AS delivered,
               bool_or(kind='onboarding_delivered' AND reason='activation:'||arm) AS confirmed,
               bool_or(kind='onboarding_failed') AS failed,
               min("occurredAt") FILTER (WHERE kind='station_click') AS station,
               bool_or(kind='station_click' AND split_part(reason,':',3)='247') AS via_247,
               bool_or(kind='station_click' AND split_part(reason,':',2)='ok') AS station_ok
        FROM activation_events WHERE "guildDiscordId"=j.g
          AND "occurredAt" BETWEEN j.t-interval '5 minutes' AND j.t+interval '1 hour'
          -- GuildCreate records JOIN and delivery concurrently, not user actions.
          AND (kind IN ('onboarding_delivered','onboarding_failed') OR "occurredAt">=j.t)
          AND "occurredAt"<j.cut
    ) a
    CROSS JOIN LATERAL (
        SELECT min("occurredAt") AS play, bool_or(outcome='ok') AS play_ok
        FROM command_events WHERE "guildId"=j.g AND kind='slash' AND command='play'
          AND "occurredAt" BETWEEN j.t AND j.t+interval '1 hour' AND "occurredAt"<j.cut
    ) c
)
SELECT arm, count(*) AS entries, count(*) FILTER (WHERE delivered) AS delivered,
    count(*) FILTER (WHERE confirmed) AS arm_confirmed,
    count(*) FILTER (WHERE failed) AS delivery_failed,
    count(*) FILTER (WHERE station IS NULL AND play IS NULL) AS no_action,
    count(*) FILTER (WHERE station<play OR (station IS NOT NULL AND play IS NULL)) AS station_first,
    count(*) FILTER (WHERE play<station OR (play IS NOT NULL AND station IS NULL)) AS play_first,
    count(*) FILTER (WHERE play=station) AS tied,
    count(*) FILTER (WHERE via_247) AS clicked_247,
    count(*) FILTER (WHERE station_ok) AS station_ok,
    count(*) FILTER (WHERE play_ok) AS play_ok,
    count(*) FILTER (WHERE (play_ok OR station_ok) AND NOT history) AS ok_without_history,
    count(*) FILTER (WHERE history) AS history_1h,
    count(*) FILTER (WHERE left_5m) AS left_5m
FROM signals GROUP BY arm ORDER BY arm;
ROLLBACK;
