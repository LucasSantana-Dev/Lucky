-- Existing clicks and links have no protocol evidence. Leave them null.
ALTER TABLE "invite_clicks"
    ADD COLUMN IF NOT EXISTS "attemptVersion" INTEGER,
    ADD COLUMN IF NOT EXISTS "authorizedAt" TIMESTAMP(3);
