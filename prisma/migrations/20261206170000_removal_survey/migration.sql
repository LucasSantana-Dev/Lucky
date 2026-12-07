-- DM to the owner of a guild that removed the bot, asking why
-- (removalSurvey.ts). One row per person and guild, written before the send.
CREATE TABLE IF NOT EXISTS "removal_surveys" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "guildName" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "comment" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    CONSTRAINT "removal_surveys_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "removal_surveys_userId_guildId_key" ON "removal_surveys"("userId", "guildId");
CREATE INDEX IF NOT EXISTS "removal_surveys_userId_sentAt_idx" ON "removal_surveys"("userId", "sentAt");

-- The survey and its answer, per guild.
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled', 'taste_tip', 'session_ended', 'guild_left', 'dormant_dm_sent', 'dormant_dm_action', 'removal_survey_sent', 'removal_survey_answer'));
