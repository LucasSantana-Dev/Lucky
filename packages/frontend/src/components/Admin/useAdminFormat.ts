import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
    formatBucket,
    formatClock,
    formatCompact,
    formatDate,
    formatDateTime,
    formatDeltaPct,
    formatMs,
    formatNumber,
    formatRate,
    formatRelative,
} from '@/lib/adminFormat'

/** The admin format helpers bound to the active language. */
export function useAdminFormat() {
    const { i18n } = useTranslation()
    // The language actually loaded (en for en-GB), so numbers and dates
    // match the text around them.
    const locale = i18n.resolvedLanguage || i18n.language || 'en'
    return useMemo(
        () => ({
            locale,
            number: (v: number) => formatNumber(locale, v),
            compact: (v: number) => formatCompact(locale, v),
            rate: (v: number, digits?: number) => formatRate(locale, v, digits),
            deltaPct: (pct: number) => formatDeltaPct(locale, pct),
            ms: (v: number) => formatMs(locale, v),
            relative: (iso: string | null) => formatRelative(locale, iso),
            date: (iso: string | null) => formatDate(locale, iso),
            dateTime: (iso: string | null) => formatDateTime(locale, iso),
            clock: (iso: string | number | null) => formatClock(locale, iso),
            bucket: (iso: string, hourly: boolean) =>
                formatBucket(locale, iso, hourly),
        }),
        [locale],
    )
}
