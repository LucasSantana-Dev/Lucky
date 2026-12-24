import { readFile } from 'node:fs/promises'
import { registry } from '../../utils/monitoring/prometheus'

// The bot shares a cgroup with yt-dlp and ffmpeg. Node RSS misses their
// memory, and memory.current alone includes reclaimable file cache.
export async function probeMemory() {
    const read = (file: string) =>
        readFile('/sys/fs/cgroup/memory.' + file, 'utf8')
    try {
        const [current, max, stat, swap] = await Promise.all([
            read('current'),
            read('max'),
            read('stat'),
            read('swap.current').catch(() => undefined),
        ])
        const limitBytes = Number(max)
        const inactive = Number(/^inactive_file\s+(\d+)$/m.exec(stat)?.[1])
        const workingSetBytes = Number(current) - inactive
        if (
            !Number.isFinite(limitBytes) ||
            limitBytes <= 0 ||
            !Number.isFinite(workingSetBytes) ||
            workingSetBytes < 0
        )
            return undefined
        return {
            workingSetBytes,
            limitBytes,
            swapBytes: swap === undefined ? undefined : Number(swap),
        }
    } catch {
        // No cgroup v2 or unreadable counters: keep the normal schedule.
        return undefined
    }
}

// Reuse the process histogram. This includes concurrent work, so it measures
// overlap with GC and cannot attribute a collection to the probe itself.
export async function processGcSeconds() {
    try {
        const metric = await registry
            .getSingleMetric('nodejs_gc_duration_seconds')
            ?.get()
        return metric?.values.reduce(
            (sum, row) =>
                'metricName' in row &&
                row.metricName === 'nodejs_gc_duration_seconds_sum'
                    ? sum + row.value
                    : sum,
            0,
        )
    } catch {
        return undefined
    }
}
