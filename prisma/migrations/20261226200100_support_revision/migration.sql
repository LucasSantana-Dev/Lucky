-- Revision zero is a baseline, not a reconstructed transition.
ALTER TABLE "support_reports" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "support_report_transitions" (
    "reportId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("reportId", "revision"),
    FOREIGN KEY ("reportId") REFERENCES "support_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
