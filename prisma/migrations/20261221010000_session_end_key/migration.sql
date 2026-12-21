-- Null keys retain independent legacy events.
ALTER TABLE "activation_events" ADD COLUMN IF NOT EXISTS "sessionEndKey" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "activation_events_sessionEndKey_key"
    ON "activation_events" ("sessionEndKey");
