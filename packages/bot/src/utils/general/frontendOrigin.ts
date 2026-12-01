/** Origin of the dashboard from `WEBAPP_FRONTEND_URL`, or null when unset. */
export function getFrontendOrigin(): string | null {
    // May hold several origins, comma separated: the first is the primary.
    const raw = process.env.WEBAPP_FRONTEND_URL?.split(',')[0]?.trim()
    if (!raw) return null
    try {
        const url = new URL(raw)
        return url.protocol === 'https:' || url.protocol === 'http:'
            ? url.origin
            : null
    } catch {
        return null
    }
}
