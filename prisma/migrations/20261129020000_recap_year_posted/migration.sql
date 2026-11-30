-- Yearly retrospective: the last year whose "Lucky em <year>" post went out
-- to the guild's recap channel, so each guild gets it at most once a year.
-- Additive column, null for every existing guild. Idempotent (IF NOT EXISTS).
ALTER TABLE "guild_settings" ADD COLUMN IF NOT EXISTS "recapYearPostedFor" INTEGER;
