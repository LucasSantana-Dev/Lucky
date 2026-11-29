-- The support inbox also holds messages from the support server's help
-- channel (surface 'discord') and mirrors every /feedback submission.
ALTER TABLE "support_reports" DROP CONSTRAINT "support_reports_surface_check";
ALTER TABLE "support_reports"
    ADD CONSTRAINT "support_reports_surface_check"
    CHECK ("surface" IN ('bot', 'web', 'discord'));

-- Backfill /feedback submissions made before the mirror existed. The
-- submission key matches the one the bot writes, so nothing is duplicated.
INSERT INTO "support_reports"
    ("id", "createdAt", "context", "guildId", "surface", "errorCategory",
     "correlationId", "status", "submissionKey")
SELECT
    'fb_' || f."id",
    f."createdAt",
    LEFT(f."text", 4000),
    f."guildId",
    'bot',
    'feedback:' || f."category"::text,
    f."context" ->> 'sentryEventId',
    CASE WHEN f."status"::text = 'open' THEN 'new' ELSE 'triaged' END,
    'feedback:' || f."id"
FROM "user_feedback" f
ON CONFLICT ("submissionKey") DO NOTHING;
