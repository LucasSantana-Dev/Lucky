-- Expand the allowed states atomically. Keep both legacy states and all rows.
ALTER TABLE "support_reports"
    DROP CONSTRAINT "support_reports_status_check",
    ADD CONSTRAINT "support_reports_status_check"
    CHECK ("status" IN ('new', 'read', 'triaged', 'backlog', 'resolved', 'promoted', 'dismissed'));
