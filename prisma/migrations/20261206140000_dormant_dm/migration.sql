-- One-time DM to the top requester of a guild that went quiet (dormantDm.ts),
-- keyed by user so a person is never written to twice.
CREATE TABLE IF NOT EXISTS "dormant_dms" (
    "userId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "optedOutAt" TIMESTAMP(3),
    CONSTRAINT "dormant_dms_pkey" PRIMARY KEY ("userId")
);
CREATE INDEX IF NOT EXISTS "dormant_dms_guildId_sentAt_idx" ON "dormant_dms"("guildId", "sentAt");

-- The DM and what the person did with it, per guild.
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled', 'taste_tip', 'session_ended', 'guild_left', 'dormant_dm_sent', 'dormant_dm_action'));
