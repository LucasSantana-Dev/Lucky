-- Churn signals per guild: why each music session ended (session_ended) and
-- the guild leave with how long it stayed and how much it played
-- (guild_left). Only the CHECK list changes.
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled', 'taste_tip', 'session_ended', 'guild_left'));
