-- Weekly recap experiment, Guilds with a Track in their first hour (H1).
-- Provide experiment_start (first full retention-only rollout) and cut as UTC
-- timestamps. Only use uninterrupted retention runs. From the repository root:
-- { sed -n '/^\\set excluded_ids/p' scripts/music-first-gates.sql
--   cat scripts/music-retention-experiment.sql
-- } | psql -X -v ON_ERROR_STOP=1 -v experiment_start="$START" -v cut="$CUT"
-- Save the aggregate at each cut. Track history expires after 30 days.
-- The 28-day lookback matches music-first-gates.sql. Do not sum overlapping cuts.
-- Use mature_joins for the H1, five-minute leave and official D8 guardrails.
-- D8 includes any Track or command from day 8 up to the exclusive cut.
-- Use eligible (H1) for manual returns, recap coverage and opt-out rates,
-- including Guilds with no recorded recap in that denominator.
-- assigned_recap counts confirmed deliveries matching the allocated arm.
-- Only the variant carries the replay hint. Missing telemetry looks like no send.
-- D2-7 is exploratory since a recap may arrive after a return. D8-14 is primary.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL timezone = 'UTC';
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '1s';

WITH params AS (
    SELECT :'experiment_start'::timestamptz::timestamp AS started,
           :'cut'::timestamptz::timestamp AS cutoff
),
excluded AS (
    SELECT unnest(:'excluded_ids'::text[]) AS g
    UNION SELECT "discordId" FROM guilds WHERE name ILIKE '%test%'
    UNION SELECT "guildDiscordId" FROM guild_membership_events
          WHERE "guildName" ILIKE '%test%'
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
mature AS (
    -- Match musicExperimentArm before considering delivery or opt-out.
    SELECT g, t,
           CASE WHEN get_byte(sha256(convert_to('retention:' || g, 'UTF8')), 0) < 128
                THEN 'control' ELSE 'variant' END AS arm,
           EXISTS (
               SELECT 1 FROM track_history h WHERE h."guildId" = g
               AND h."playedAt" BETWEEN t AND t + interval '1 hour'
           ) AS heard_1h,
           EXISTS (
               SELECT 1 FROM guild_membership_events m
               WHERE m."guildDiscordId" = g AND m.kind = 'LEAVE'
                 AND m."occurredAt" BETWEEN t AND t + interval '5 minutes'
           ) AS left_5m,
           EXISTS (
               SELECT 1 FROM track_history h WHERE h."guildId" = g
               AND h."playedAt" >= t + interval '7 days' AND h."playedAt" < cutoff
           ) OR EXISTS (
               SELECT 1 FROM command_events c WHERE c."guildId" = g
               AND c."occurredAt" >= t + interval '7 days' AND c."occurredAt" < cutoff
           ) AS active_d8
    FROM counted_joins CROSS JOIN params
    WHERE t >= started AND t > cutoff - interval '28 days'
      AND t <= cutoff - interval '14 days'
      AND g ~ '^[1-9][0-9]{16,19}$'
      AND (length(g) < 20 OR g COLLATE "C" <= '18446744073709551615')
      AND g NOT IN (SELECT g FROM excluded)
),
outcomes AS (
    SELECT e.arm, e.g, returns.early, returns.late,
           events.weekly, events.assigned, events.opt_out,
           events.assigned < e.t + interval '7 days' AS before_d8
    FROM mature e
    CROSS JOIN LATERAL (
        SELECT bool_or(h."playedAt" < e.t + interval '7 days') AS early,
               bool_or(h."playedAt" >= e.t + interval '7 days') AS late
        FROM track_history h
        WHERE h."guildId" = e.g AND h."isAutoplay" IS FALSE
          AND h."playedAt" >= e.t + interval '1 day'
          AND h."playedAt" < e.t + interval '14 days'
    ) returns
    CROSS JOIN LATERAL (
        SELECT bool_or(a.kind = 'recap_posted' AND a.reason IN
                    ('week', 'week:retention:control', 'week:retention:variant')) AS weekly,
               min(a."occurredAt") FILTER (WHERE a.kind = 'recap_posted'
                   AND a.reason = 'week:retention:' || e.arm) AS assigned,
               bool_or(a.kind = 'recap_disabled' AND a.reason IN
                    ('command', 'card', 'dashboard')) AS opt_out
        FROM activation_events a
        WHERE a."guildDiscordId" = e.g AND a."occurredAt" >= e.t
          AND a."occurredAt" < e.t + interval '14 days'
    ) events
    WHERE e.heard_1h
)
SELECT arm, count(m.g) AS mature_joins,
       count(*) FILTER (WHERE m.heard_1h) AS heard_1h,
       count(*) FILTER (WHERE m.left_5m) AS left_5m,
       count(*) FILTER (WHERE m.active_d8) AS active_d8,
       count(o.g) AS eligible,
       count(*) FILTER (WHERE early) AS manual_d2_7,
       count(*) FILTER (WHERE late) AS manual_d8_14,
       count(*) FILTER (WHERE weekly) AS weekly_recap,
       count(o.g) FILTER (WHERE weekly IS NOT TRUE) AS no_weekly_recap,
       count(assigned) AS assigned_recap,
       count(*) FILTER (WHERE before_d8) AS assigned_before_d8,
       count(*) FILTER (WHERE opt_out) AS opt_out
FROM (VALUES ('control'), ('variant')) arms(arm)
LEFT JOIN mature m USING (arm)
LEFT JOIN outcomes o USING (arm, g)
GROUP BY arm ORDER BY arm;
ROLLBACK;
