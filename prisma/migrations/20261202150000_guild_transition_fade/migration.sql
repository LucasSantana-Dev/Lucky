-- Smooth track transitions (fade in and out) for every server, with a
-- per-server off switch (/effects fade).
ALTER TABLE "guild_settings" ADD COLUMN IF NOT EXISTS "transitionFade" BOOLEAN NOT NULL DEFAULT true;
