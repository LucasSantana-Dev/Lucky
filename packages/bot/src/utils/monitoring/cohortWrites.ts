import { Counter } from '@prometheus-io/client'

// Registered by prometheus.ts. Keep the writers independent of scrape-time
// collectors, which import player and handover services.
export const cohortWrites = new Counter<'stage' | 'outcome'>({
    name: 'lucky_bot_cohort_writes_total',
    help: 'Settled membership transactions and PlayRequest writes by stage and outcome. Unchanged means SQL affected no rows. Counts write attempts, not unique events or coverage.',
    labelNames: ['stage', 'outcome'],
    registers: [],
})

export function countCohortWrite(
    stage: 'join' | 'leave' | 'request' | 'start',
    outcome: 'written' | 'unchanged' | 'failed',
): void {
    try {
        cohortWrites.inc({ stage, outcome })
    } catch {
        // A metrics failure must never change a write outcome or playback.
    }
}
