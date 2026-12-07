-- Link an invite click to the guild it added: the OAuth callback reads the
-- click id from `state` and fills this in. Nullable, no backfill.
ALTER TABLE "invite_clicks" ADD COLUMN IF NOT EXISTS "guildDiscordId" TEXT;
CREATE INDEX IF NOT EXISTS "invite_clicks_guildDiscordId_idx" ON "invite_clicks"("guildDiscordId");
