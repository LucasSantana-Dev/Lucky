-- Weekly recap archive: one row per guild and recap week, kept after the
-- 30-day track history sweep so a yearly retrospective has data.
-- Additive only: one new table, its indexes and its foreign key.
-- Idempotent (IF NOT EXISTS), per the migration gate.

-- CreateTable
CREATE TABLE IF NOT EXISTS "recap_weeks" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "weekEnd" TIMESTAMP(3) NOT NULL,
    "plays" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recap_weeks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "recap_weeks_guildId_weekEnd_key" ON "recap_weeks"("guildId", "weekEnd");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "recap_weeks_weekEnd_idx" ON "recap_weeks"("weekEnd");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'recap_weeks_guildId_fkey'
          AND conrelid = 'public.recap_weeks'::regclass
    ) THEN
        ALTER TABLE "recap_weeks" ADD CONSTRAINT "recap_weeks_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "guilds"("discordId") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Enable RLS (default-deny, no policies; matches the other tables)
ALTER TABLE "public"."recap_weeks" ENABLE ROW LEVEL SECURITY;
