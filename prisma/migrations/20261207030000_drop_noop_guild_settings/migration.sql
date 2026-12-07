-- Drop nine guild_settings columns the dashboard saved but the bot never read:
-- no command, handler or service decided anything from them, so every save was a no-op.
-- IF EXISTS keeps it idempotent; their CHECK constraints go with the columns.
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "defaultVolume";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "maxQueueSize";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "repeatMode";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "shuffleEnabled";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "prefix";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "embedColor";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "allowPlaylists";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "allowSpotify";
ALTER TABLE "guild_settings" DROP COLUMN IF EXISTS "commandCooldown";
