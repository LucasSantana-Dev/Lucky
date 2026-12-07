/** "m:ss", or "h:mm:ss" from one hour, for a time in milliseconds. */
export function formatPlaybackTime(ms: number): string {
    const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0
    const hours = Math.floor(total / 3600)
    const mins = Math.floor((total % 3600) / 60)
    const secs = (total % 60).toString().padStart(2, '0')
    return hours > 0
        ? `${hours}:${mins.toString().padStart(2, '0')}:${secs}`
        : `${mins}:${secs}`
}
