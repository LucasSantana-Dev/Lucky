-- Null keys retain independent legacy events.
ALTER TABLE "activation_events" ADD COLUMN "sessionEndKey" UUID;
CREATE UNIQUE INDEX "activation_events_sessionEndKey_key"
    ON "activation_events" ("sessionEndKey");
