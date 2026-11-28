-- Fix notices for feedback authors: an opt-in user id, the channel the
-- feedback came from, and the fixed/notified lifecycle. Additive only.
-- Idempotent (IF NOT EXISTS), per the migration gate.

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "FeedbackStatus" AS ENUM ('open', 'fixed', 'notified');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "notifyUserId" TEXT;
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "notifyChannelId" TEXT;
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "status" "FeedbackStatus" NOT NULL DEFAULT 'open';
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "fixedAt" TIMESTAMP(3);
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "fixedOnVersion" TEXT;
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "notifiedAt" TIMESTAMP(3);
ALTER TABLE "user_feedback" ADD COLUMN IF NOT EXISTS "notifiedVersion" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "user_feedback_status_idx" ON "user_feedback"("status");

-- The table now can hold Discord user ids (opt-in): keep it out of the
-- PostgREST/anon surface like every other table since the baseline.
ALTER TABLE "public"."user_feedback" ENABLE ROW LEVEL SECURITY;
