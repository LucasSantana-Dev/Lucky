-- Index cleanup (docs/architecture/database.md#indexes).
-- Idempotent per decisions/2026-07-16-idempotent-migrations.md.

-- Left prefixes of a unique index on the same table: the unique serves the
-- same lookups, so these only cost writes and disk.
DROP INDEX IF EXISTS "guild_feature_toggles_guildId_idx";
DROP INDEX IF EXISTS "guild_subscriptions_guildId_idx";
DROP INDEX IF EXISTS "idea_votes_ideaId_idx";
DROP INDEX IF EXISTS "named_queues_guildId_idx";
DROP INDEX IF EXISTS "support_reports_status_idx";
DROP INDEX IF EXISTS "user_achievements_discordUserId_idx";
DROP INDEX IF EXISTS "user_artist_preferences_discordUserId_guildId_idx";
DROP INDEX IF EXISTS "user_track_feedbacks_discordUserId_guildId_idx";

-- No query filters track_history by trackId alone (it is only grouped
-- inside a guildId + playedAt filter), and it is the busiest insert table.
DROP INDEX IF EXISTS "track_history_trackId_idx";

-- No query filters recommendations by guildId + discordUserId + trackId.
-- The per-track outcome lookup (recommendationTelemetry.ts) filters by
-- guildId + trackId and takes the newest row.
DROP INDEX IF EXISTS "recommendations_guildId_discordUserId_trackId_idx";
CREATE INDEX IF NOT EXISTS "recommendations_guildId_trackId_createdAt_idx" ON "recommendations"("guildId", "trackId", "createdAt");

-- Range scans on playedAt across all guilds: the daily 30-day retention
-- delete, admin metrics, dormant-guild DMs and achievements.
CREATE INDEX IF NOT EXISTS "track_history_playedAt_idx" ON "track_history"("playedAt");
