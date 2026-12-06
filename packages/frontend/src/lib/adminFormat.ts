/**
 * Number, time and change helpers for the admin panel. Pure functions that
 * take the locale, so tests can pin it; components use useAdminFormat().
 */

export type DeltaDirection = 'up' | 'down' | 'flat' | 'new'
export type DeltaTone = 'good' | 'bad' | 'neutral'

export type Delta = {
    direction: DeltaDirection
    /** Relative change in percent; null when there is no previous value. */
    pct: number | null
    tone: DeltaTone
}

/**
 * Change of a metric against the window before it. `polarity` says which
 * way is good: 'up' for plays, 'down' for error rate or response time,
 * 'none' for numbers that are neither good nor bad (autoplay share).
 */
export function computeDelta(
    value: number,
    previous: number,
    polarity: 'up' | 'down' | 'none' = 'up',
): Delta {
    if (previous === 0) {
        if (value === 0) return { direction: 'flat', pct: 0, tone: 'neutral' }
        let tone: DeltaTone = 'neutral'
        if (polarity === 'up') tone = 'good'
        else if (polarity === 'down') tone = 'bad'
        return { direction: 'new', pct: null, tone }
    }
    const pct = ((value - previous) / Math.abs(previous)) * 100
    // Under half a percent reads as "no change" to a person.
    if (Math.abs(pct) < 0.5)
        return { direction: 'flat', pct: 0, tone: 'neutral' }
    const direction: DeltaDirection = pct > 0 ? 'up' : 'down'
    let tone: DeltaTone = 'neutral'
    if (polarity !== 'none') tone = direction === polarity ? 'good' : 'bad'
    return { direction, pct, tone }
}

export function formatNumber(locale: string, value: number): string {
    return new Intl.NumberFormat(locale).format(value)
}

export function formatCompact(locale: string, value: number): string {
    return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: 1,
    }).format(value)
}

/** A 0..1 rate as a percent: 0.0234 -> "2,3%" in pt-BR. */
export function formatRate(locale: string, rate: number, digits = 1): string {
    return new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: digits,
        minimumFractionDigits: 0,
    }).format(rate)
}

/** A change in percent, signed: 12.3 -> "+12%". */
export function formatDeltaPct(locale: string, pct: number): string {
    return new Intl.NumberFormat(locale, {
        style: 'percent',
        maximumFractionDigits: Math.abs(pct) < 10 ? 1 : 0,
        signDisplay: 'exceptZero',
    }).format(pct / 100)
}

/** Milliseconds as "850 ms" or "1,2 s". */
export function formatMs(locale: string, ms: number): string {
    if (ms < 1000) {
        return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(ms)} ms`
    }
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(ms / 1000)} s`
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 365 * 24 * 3600],
    ['month', 30 * 24 * 3600],
    ['week', 7 * 24 * 3600],
    ['day', 24 * 3600],
    ['hour', 3600],
    ['minute', 60],
    ['second', 1],
]

/** "há 3 dias" / "3 days ago" relative to `now`. */
export function formatRelative(
    locale: string,
    iso: string | null,
    now: number = Date.now(),
): string | null {
    if (!iso) return null
    const at = new Date(iso).getTime()
    if (Number.isNaN(at)) return null
    const diffSeconds = Math.round((at - now) / 1000)
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    for (const [unit, seconds] of RELATIVE_UNITS) {
        if (Math.abs(diffSeconds) >= seconds || unit === 'second') {
            return rtf.format(Math.round(diffSeconds / seconds), unit)
        }
    }
    return null
}

export function formatDate(locale: string, iso: string | null): string | null {
    if (!iso) return null
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return null
    return d.toLocaleDateString(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    })
}

export function formatDateTime(
    locale: string,
    iso: string | null,
): string | null {
    if (!iso) return null
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return null
    return d.toLocaleString(locale, {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    })
}

export function formatClock(
    locale: string,
    iso: string | number | null,
): string {
    if (iso === null) return ''
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
}

/** Short bucket label for a chart axis: hour for 24h, day otherwise. */
export function formatBucket(
    locale: string,
    iso: string,
    hourly: boolean,
): string {
    const d = new Date(iso)
    return hourly
        ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })
}

/** Seconds as "3 d 4 h" / "5 h 12 min" / "42 min". */
export function splitDuration(totalSeconds: number): {
    days: number
    hours: number
    minutes: number
} {
    const s = Math.max(0, Math.floor(totalSeconds))
    return {
        days: Math.floor(s / 86400),
        hours: Math.floor((s % 86400) / 3600),
        minutes: Math.floor((s % 3600) / 60),
    }
}

// eslint-disable-next-line no-control-regex
const FORMULA_START = /^(?:[\t\r]|[\s\x00-\x1f]*[=+\-@])/

/** Escapes one CSV cell (RFC 4180): quotes when needed, doubles quotes. */
export function csvCell(
    value: string | number | boolean | null | undefined,
): string {
    if (value === null || value === undefined) return ''
    const text = String(value)
    // Leading = + - @ (also after spaces or control characters, which some
    // importers trim) or a leading tab or carriage return would run as a
    // formula in a spreadsheet (OWASP CSV injection).
    const safe =
        typeof value === 'string' && FORMULA_START.test(text)
            ? `'${text}`
            : text
    return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(
    header: string[],
    rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
    return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')
}
