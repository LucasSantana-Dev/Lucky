-- One-time tip that teaches a guild's listeners to steer autoplay (thumbs on
-- the player, /taste), sent once a guild passes 50 plays. Only the CHECK list
-- changes.
ALTER TABLE "activation_events" DROP CONSTRAINT IF EXISTS "activation_events_kind_check";
ALTER TABLE "activation_events" ADD CONSTRAINT "activation_events_kind_check" CHECK ("kind" IN ('onboarding_delivered', 'onboarding_failed', 'station_click', 'recap_auto_enabled', 'first_play_reminder', 'admin_feedback_prompt', 'recap_posted', 'recap_comeback_posted', 'recap_disabled', 'taste_tip'));
