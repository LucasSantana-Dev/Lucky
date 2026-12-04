-- Profile achievements: badges a member earned, and the DJ of each recap week.
CREATE TABLE IF NOT EXISTS "user_achievements" (
    "id" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "guildId" TEXT,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_achievements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_achievements_discordUserId_key_key" ON "user_achievements"("discordUserId", "key");
CREATE INDEX IF NOT EXISTS "user_achievements_discordUserId_idx" ON "user_achievements"("discordUserId");

CREATE TABLE IF NOT EXISTS "dj_week_awards" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "weekEnd" TIMESTAMP(3) NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "requests" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dj_week_awards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "dj_week_awards_guildId_weekEnd_key" ON "dj_week_awards"("guildId", "weekEnd");
CREATE INDEX IF NOT EXISTS "dj_week_awards_discordUserId_idx" ON "dj_week_awards"("discordUserId");
