-- Drop the tables no code reads or writes (docs/architecture/database.md).
-- Owner decision 2026-12-07, after a row count on production: 5 rows in
-- total, the newest from 2026-07-03. Back them up before the deploy that
-- carries this migration (pg_dump line in the PR description).
-- Idempotent per decisions/2026-07-16-idempotent-migrations.md: dropping a
-- table drops its own indexes and its foreign keys to guilds and users.

DROP TABLE IF EXISTS "user_preferences";
DROP TABLE IF EXISTS "guild_sessions";
DROP TABLE IF EXISTS "custom_commands";
DROP TABLE IF EXISTS "starboard_entries";
DROP TABLE IF EXISTS "starboard_configs";
DROP TABLE IF EXISTS "starboard_dm_sents";
DROP TABLE IF EXISTS "stripe_webhook_events";
DROP TABLE IF EXISTS "live_boards";
DROP TABLE IF EXISTS "guild_forum_threads";

-- Left over from before the migration history (created by `db push`);
-- never in schema.prisma, 0 rows in production.
DROP TABLE IF EXISTS "user_sessions";
