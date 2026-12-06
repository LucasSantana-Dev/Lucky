/**
 * The bot writes reasons for churn analysis in two shapes:
 * - guild_left: `h=12;plays=40;last=empty_channel` (how its last session ended)
 * - session_ended: `<reason>` or `<reason>:<detail>`
 * Both are reduced to one short bucket so the counts group.
 */
export function bucketLeaveReason(raw: string | null | undefined): string {
    if (!raw) return 'unknown'
    const last = /(?:^|;)last=([^;]*)/.exec(raw)
    if (last) return last[1] || 'unknown'
    return bucketSessionEndReason(raw)
}

export function bucketSessionEndReason(raw: string | null | undefined): string {
    if (!raw) return 'unknown'
    const prefix = raw.split(':')[0].trim()
    return prefix || 'unknown'
}

export function countBuckets(
    rows: Array<{ reason: string | null; count: number }>,
    bucket: (raw: string | null) => string,
): Array<{ reason: string; count: number }> {
    const totals = new Map<string, number>()
    for (const row of rows) {
        const key = bucket(row.reason)
        totals.set(key, (totals.get(key) ?? 0) + row.count)
    }
    return [...totals.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
}
