-- The music portrait reads one member's requests across every server.
CREATE INDEX IF NOT EXISTS "track_history_playedBy_playedAt_idx" ON "track_history"("playedBy", "playedAt");
