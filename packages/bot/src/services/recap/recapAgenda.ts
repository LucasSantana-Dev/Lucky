/**
 * The topic of the week for the recap's second message.
 *
 * The recap is the one message a week the Lucky sends to every active
 * server, so the second message carries one thing the Lucky needs to say
 * that week, chosen by the calendar, never all of them at once:
 *
 * - `news`: a change people notice while listening (one line, one link).
 * - `vote`: the top.gg ask, in the weeks a top.gg campaign runs, when votes
 *   lift the ranking that the paid placement points at.
 * - `ideas`: the ideas to vote on, the default when the forum has any open.
 *
 * Weeks are keyed by the recap's end (Sunday 18:00 UTC). A new topic is a
 * new entry here; it shows on that Sunday and then stops without a deploy.
 */

export type RecapTopic = 'news' | 'vote' | 'ideas'

export type RecapAgendaEntry = {
    /** First recap end that carries it (inclusive), ISO. */
    from: string
    /** Recaps ending at or after this no longer carry it, ISO. */
    until: string
    topic: RecapTopic
    /** For `news`: the i18n key under music.recap.news. */
    newsKey?: string
}

/**
 * Plan agreed 2026-12-06 (thread "Traduzir e destacar os botões do recap"):
 * - 13/12: news. Updates no longer cut the music (v2.105.0, per-server
 *   handover). Most servers get the year retrospective that Sunday instead.
 * - 20/12: vote, while the top.gg campaign runs (18/12 to 28/12).
 * - Other weeks: ideas, or vote when the forum has nothing open.
 */
export const RECAP_AGENDA: RecapAgendaEntry[] = [
    {
        from: '2026-12-13T00:00:00.000Z',
        until: '2026-12-14T00:00:00.000Z',
        topic: 'news',
        newsKey: 'seamlessUpdates',
    },
    {
        from: '2026-12-20T00:00:00.000Z',
        until: '2026-12-21T00:00:00.000Z',
        topic: 'vote',
    },
]

/** The topic for a recap that closes at `to`. */
export function recapTopic(
    to: string,
    hasIdeas: boolean,
    agenda: RecapAgendaEntry[] = RECAP_AGENDA,
): { topic: RecapTopic; newsKey?: string } {
    const closes = Date.parse(to)
    const entry = Number.isNaN(closes)
        ? undefined
        : agenda.find(
              (e) =>
                  closes >= Date.parse(e.from) && closes < Date.parse(e.until),
          )
    if (entry?.topic === 'news' && entry.newsKey) {
        return { topic: 'news', newsKey: entry.newsKey }
    }
    if (entry?.topic === 'vote') return { topic: 'vote' }
    if (entry?.topic === 'ideas' && hasIdeas) return { topic: 'ideas' }
    return { topic: hasIdeas ? 'ideas' : 'vote' }
}
