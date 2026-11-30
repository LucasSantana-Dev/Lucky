-- Recap delivery per guild: weekly/yearly recap posted, comeback card posted,
-- and the recap turned off (reason: card, dashboard, command, or a channel
-- the scheduler could not use). Read against track_history to see which
-- guilds played again after hearing from Lucky. Only the CHECK list changes.
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled'));
