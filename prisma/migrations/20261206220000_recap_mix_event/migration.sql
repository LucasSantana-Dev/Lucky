-- The recap mix by step: armed outside voice, started on the join, played
-- on the click, cancelled (recapMixButton.ts).
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled', 'taste_tip', 'session_ended', 'guild_left', 'dormant_dm_sent', 'dormant_dm_action', 'removal_survey_sent', 'removal_survey_answer', 'recap_mix'));
