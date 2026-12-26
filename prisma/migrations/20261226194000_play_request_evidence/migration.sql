CREATE TABLE IF NOT EXISTS "play_requests" (
    "requestKey" UUID PRIMARY KEY,
    "guildId" TEXT NOT NULL REFERENCES "guilds"("discordId") ON DELETE CASCADE ON UPDATE CASCADE,
    "source" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "firstStartedAt" TIMESTAMP(3),
    CONSTRAINT "play_requests_start_order" CHECK ("firstStartedAt" >= "requestedAt")
);

CREATE INDEX IF NOT EXISTS "play_requests_guildId_requestedAt_idx" ON "play_requests"("guildId", "requestedAt");
