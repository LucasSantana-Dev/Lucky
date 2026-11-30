import type { TFunction } from 'i18next'
import type { RecapPayload } from '@lucky/shared/services'

/**
 * One "news of the week" line on the weekly recap, the only in-guild message
 * that already goes out on a schedule. Announcing a feature here keeps to the
 * growth rule (decisions/2026-06-18-in-bot-growth.md): no DMs and no extra
 * message in the server, just one line on a post that was going out anyway.
 *
 * Time-boxed by the week the recap closes, so it shows on one Sunday and then
 * stops without a deploy. A new announcement is a new entry here.
 */
export const RECAP_NEWS = {
    /** i18n key under music.recap; `{{url}}` is the web player link. */
    key: 'music.recap.newsPanel',
    /** First recap end that carries it (inclusive). */
    from: Date.parse('2026-11-30T00:00:00.000Z'),
    /** Recaps ending at or after this no longer carry it. */
    until: Date.parse('2026-12-07T00:00:00.000Z'),
} as const

/** Origin of the dashboard from `WEBAPP_FRONTEND_URL`, or null when unset. */
export function getFrontendOrigin(): string | null {
    const raw = process.env.WEBAPP_FRONTEND_URL?.trim()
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

/**
 * The news line for a recap closing at `recap.to`, or null outside the
 * announcement week or when there is no dashboard to link to (forks).
 */
export function recapNewsLine(
    recap: Pick<RecapPayload, 'to'>,
    t: TFunction,
    origin: string | null = getFrontendOrigin(),
): string | null {
    if (!origin) return null
    const closes = Date.parse(recap.to)
    if (Number.isNaN(closes)) return null
    if (closes < RECAP_NEWS.from || closes >= RECAP_NEWS.until) return null
    return t(RECAP_NEWS.key, { url: `${origin}/music` })
}
