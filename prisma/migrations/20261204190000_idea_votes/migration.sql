-- Votes on the support server's ideas forum, cast from the weekly recap.
CREATE TABLE IF NOT EXISTS "idea_votes" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "guildId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idea_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "idea_votes_ideaId_discordUserId_key" ON "idea_votes"("ideaId", "discordUserId");
CREATE INDEX IF NOT EXISTS "idea_votes_ideaId_idx" ON "idea_votes"("ideaId");

ALTER TABLE "public"."idea_votes" ENABLE ROW LEVEL SECURITY;
