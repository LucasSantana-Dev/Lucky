/**
 * The topic for the recap's second message, picked per server.
 *
 * The recap is the one message a week the Lucky sends to every active
 * server, so the second message carries one thing, never all of them. Which
 * one depends on the server's moment, because each moment answers a
 * different ask:
 *
 * - `arriving` (the Lucky's first two weeks there): a `tip` that makes the
 *   first weeks stick.
 * - `growing` (20% more plays than the week before): the top.gg `vote` and
 *   the invite. Members who are enjoying it are the ones who recommend it.
 * - `cooling` (30% fewer plays): the latest `news`, a reason to come back.
 * - `steady` (the rest): a news item in its first week, the vote while a
 *   top.gg campaign runs, otherwise the `ideas` to vote on.
 *
 * Weeks are keyed by the recap's end (Sunday 18:00 UTC). News and campaigns
 * are dated entries below; they start and stop without a deploy.
 */

export type RecapTopic = 'news' | 'vote' | 'ideas' | 'tip' | 'feedback'

export type ServerMoment = 'arriving' | 'growing' | 'cooling' | 'steady'

export type RecapNews = {
    /** The i18n key under music.recap.news. */
    key: string
    /** First recap end that can carry it, ISO. */
    from: string
}

export type RecapPlan = {
    news: RecapNews[]
    /** top.gg campaigns: recaps ending in [from, until) ask everyone steady. */
    campaigns: Array<{ from: string; until: string }>
    /** One bounded feedback request, replacing the usual topic. */
    feedback?: { from: string; until: string }
}

/**
 * Plan agreed 2026-12-06 (thread "Traduzir e destacar os botões do recap"):
 * - 13/12: updates no longer cut the music (v2.105.0, per-server handover).
 * - 18/12 to 28/12: top.gg campaign.
 */
export const RECAP_PLAN: RecapPlan = {
    news: [{ key: 'seamlessUpdates', from: '2026-12-13T00:00:00.000Z' }],
    campaigns: [
        {
            from: '2026-12-18T00:00:00.000Z',
            until: '2026-12-29T00:00:00.000Z',
        },
    ],
    // One Sunday after the top.gg campaign, without an additional message.
    feedback: {
        from: '2027-01-03T00:00:00.000Z',
        until: '2027-01-04T00:00:00.000Z',
    },
}

const DAY_MS = 24 * 60 * 60 * 1000
/** The Lucky's first two weeks in a server. */
export const ARRIVING_DAYS = 14
/** A news item stays the reason to come back for four weeks. */
const NEWS_FRESH_DAYS = 28
/** Mirrors RECAP_MIN_PLAYS: a ratio over a near-silent week is noise. */
const QUIET_WEEK_PLAYS = 5
export const GROWING_RATIO = 1.2
export const COOLING_RATIO = 0.7

/** Where the server is, from what the recap already knows. */
export function serverMoment(input: {
    to: string
    plays: number
    previousPlays?: number
    /** When the Lucky joined the server, epoch ms. */
    joinedAt?: number | null
}): ServerMoment {
    const closes = Date.parse(input.to)
    if (
        input.joinedAt &&
        !Number.isNaN(closes) &&
        closes - input.joinedAt < ARRIVING_DAYS * DAY_MS
    ) {
        return 'arriving'
    }
    const previous = input.previousPlays
    if (previous === undefined || previous < QUIET_WEEK_PLAYS) return 'steady'
    const ratio = input.plays / previous
    if (ratio >= GROWING_RATIO) return 'growing'
    if (ratio <= COOLING_RATIO) return 'cooling'
    return 'steady'
}

/** The newest news a recap ending at `closes` can carry. */
function latestNews(
    closes: number,
    plan: RecapPlan,
    maxAgeDays: number,
): RecapNews | undefined {
    return plan.news
        .filter((n) => {
            const age = closes - Date.parse(n.from)
            return age >= 0 && age < maxAgeDays * DAY_MS
        })
        .sort((a, b) => Date.parse(b.from) - Date.parse(a.from))[0]
}

function inCampaign(closes: number, plan: RecapPlan): boolean {
    return plan.campaigns.some(
        (c) => closes >= Date.parse(c.from) && closes < Date.parse(c.until),
    )
}

/** The topic for a recap that closes at `to`, for a server at `moment`. */
export function recapTopic(
    to: string,
    hasIdeas: boolean,
    moment: ServerMoment = 'steady',
    plan: RecapPlan = RECAP_PLAN,
): { topic: RecapTopic; newsKey?: string } {
    const closes = Date.parse(to)
    const valid = !Number.isNaN(closes)
    const fallback = { topic: hasIdeas ? 'ideas' : 'vote' } as const

    if (moment === 'arriving') return { topic: 'tip' }
    if (
        valid &&
        plan.feedback &&
        closes >= Date.parse(plan.feedback.from) &&
        closes < Date.parse(plan.feedback.until)
    ) {
        return { topic: 'feedback' }
    }
    if (moment === 'growing') return { topic: 'vote' }
    if (moment === 'cooling') {
        const news = valid
            ? latestNews(closes, plan, NEWS_FRESH_DAYS)
            : undefined
        return news ? { topic: 'news', newsKey: news.key } : fallback
    }
    if (valid) {
        const fresh = latestNews(closes, plan, 7)
        if (fresh) return { topic: 'news', newsKey: fresh.key }
        if (inCampaign(closes, plan)) return { topic: 'vote' }
    }
    return fallback
}
