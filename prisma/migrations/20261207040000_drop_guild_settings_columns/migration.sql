-- Contract step of #3649. That PR stopped reading and writing these nine
-- guild_settings columns; the bot never read them. This runs only in a lot
-- after #3649 is live, so no running process still selects them.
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
