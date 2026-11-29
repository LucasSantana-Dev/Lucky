-- Help channel posts from the support server, shown on /admin/support.
-- New table only. Idempotent (IF NOT EXISTS), per the migration gate.

CREATE TABLE IF NOT EXISTS "support_help_messages" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "threadName" TEXT,
    "authorName" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "attachmentCount" INTEGER NOT NULL DEFAULT 0,
    "postedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_help_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "support_help_messages_messageId_key" ON "support_help_messages"("messageId");
CREATE INDEX IF NOT EXISTS "support_help_messages_postedAt_idx" ON "support_help_messages"("postedAt");

-- Holds message text from people: keep it off the PostgREST/anon surface
-- like every other table since the baseline.
ALTER TABLE "public"."support_help_messages" ENABLE ROW LEVEL SECURITY;
