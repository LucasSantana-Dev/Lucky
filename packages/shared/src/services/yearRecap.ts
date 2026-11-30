import { getPrismaClient } from '../utils/database/prismaClient'
import type { RecapIdentity, RecapPayload } from './weeklyRecap'

/** Entries per top list in the yearly retrospective: 25 fill the card grid. */
const YEAR_TOP_N = 25

/**
 * A guild's year in music, summed from its stored `recap_weeks`. The archive
 * only started in November 2026, so `from` is the start of the first stored
 * week, not January 1: the post says which period it really covers. Each week
 * keeps up to 50 tracks and artists, so a yearly count is a lower bound for
 * entries outside a week's top 50. No user ids.
 */
export interface YearRecapPayload {
    year: number
    guildId: string
    /** Start of the first week with plays (ISO 8601). */
    from: string
    /** End of the last week counted, exclusive (ISO 8601). */
    to: string
    /** Weeks with at least one play. */
    weeks: number
    plays: number
    skips: number
    autoplayPlays: number
    listenedSeconds: number
    topTracks: Array<{ title: string; author: string; plays: number }>
    topArtists: Array<{ name: string; plays: number }>
    /**
     * Different artists in the weekly top lists: a lower bound, since each
     * week keeps only its top 50.
     */
    artistCount: number
    /** The week with the most plays, by its end boundary. */
    busiestWeek: { to: string; plays: number } | null
}

function rank<Label>(
    entries: Map<string, { label: Label; plays: number }>,
    sortKey: (label: Label) => string,
    limit: number,
): Array<{ label: Label; plays: number }> {
    return [...entries.values()]
        .sort((a, b) => {
            if (b.plays !== a.plays) return b.plays - a.plays
            const ka = sortKey(a.label)
            const kb = sortKey(b.label)
            return ka < kb ? -1 : ka > kb ? 1 : 0
        })
        .slice(0, limit)
}

/** Plays per key; `top` is the best single week, whose label is kept. */
type Tally<Label> = Map<string, { label: Label; plays: number; top: number }>

function tally<Label>(
    into: Tally<Label>,
    key: string,
    label: Label,
    plays: number,
): void {
    const entry = into.get(key)
    if (!entry) {
        into.set(key, { label, plays, top: plays })
        return
    }
    entry.plays += plays
    if (plays > entry.top) {
        entry.top = plays
        entry.label = label
    }
}

function trackId(
    track: { title: string; author: string },
    identity?: RecapIdentity,
): { key: string; title: string; author: string } {
    if (identity) return identity.track(track.title, track.author)
    return { key: JSON.stringify([track.title, track.author]), ...track }
}

function artistId(
    name: string,
    identity?: RecapIdentity,
): { key: string; name: string } {
    return identity ? identity.artist(name) : { key: name, name }
}

/**
 * Adds weekly payloads into one year. A week given twice (stored and live)
 * counts once, by its `to`. Songs and artists are merged with `identity`
 * when given, so a song ranked under two uploads in different weeks adds up;
 * a merged entry keeps the label of its most played week.
 */
export function sumRecapWeeks(
    year: number,
    guildId: string,
    weeks: RecapPayload[],
    identity?: RecapIdentity,
    topN: number = YEAR_TOP_N,
): YearRecapPayload {
    const byEnd = new Map<string, RecapPayload>()
    for (const week of weeks) {
        if (week.plays > 0 && !byEnd.has(week.to)) byEnd.set(week.to, week)
    }
    const counted = [...byEnd.values()].sort((a, b) =>
        a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
    )

    const tracks: Tally<{ title: string; author: string }> = new Map()
    const artists: Tally<string> = new Map()
    let busiestWeek: YearRecapPayload['busiestWeek'] = null
    for (const week of counted) {
        if (!busiestWeek || week.plays > busiestWeek.plays) {
            busiestWeek = { to: week.to, plays: week.plays }
        }
        // Requested lists when the week has them: autoplay repeats out.
        const lists = week.requested ?? week
        for (const t of lists.topTracks) {
            const id = trackId(t, identity)
            tally(
                tracks,
                id.key,
                { title: id.title, author: id.author },
                t.plays,
            )
        }
        for (const a of lists.topArtists) {
            const id = artistId(a.name, identity)
            tally(artists, id.key, id.name, a.plays)
        }
    }

    const sum = (pick: (week: RecapPayload) => number) =>
        counted.reduce((total, week) => total + pick(week), 0)
    const limit = Math.max(1, Math.floor(topN))
    return {
        year,
        guildId,
        from: counted[0]?.from ?? '',
        to: counted[counted.length - 1]?.to ?? '',
        weeks: counted.length,
        artistCount: artists.size,
        plays: sum((w) => w.plays),
        skips: sum((w) => w.skips),
        autoplayPlays: sum((w) => w.autoplayPlays),
        listenedSeconds: sum((w) => w.listenedSeconds),
        topTracks: rank(
            tracks,
            (l) => `${l.title}\u0000${l.author}`,
            limit,
        ).map((e) => ({ ...e.label, plays: e.plays })),
        topArtists: rank(artists, (l) => l, limit).map((e) => ({
            name: e.label,
            plays: e.plays,
        })),
        busiestWeek,
    }
}

/** Rows written before the payload was versioned, or by hand, are skipped. */
function isRecapPayload(value: unknown): value is RecapPayload {
    const v = value as Partial<RecapPayload> | null
    return (
        !!v &&
        v.schemaVersion === 1 &&
        typeof v.from === 'string' &&
        typeof v.to === 'string' &&
        typeof v.plays === 'number' &&
        Array.isArray(v.topTracks) &&
        Array.isArray(v.topArtists)
    )
}

/**
 * The guild's retrospective for `year` up to `until`: every stored week that
 * ends inside `(Jan 1 of year, until]`, plus `extra` weeks not stored yet
 * (the scheduler passes the week it just read, which the archive stores
 * after the posts).
 */
export async function getYearRecap(
    guildId: string,
    year: number,
    until: Date,
    identity?: RecapIdentity,
    extra: RecapPayload[] = [],
): Promise<YearRecapPayload> {
    const start = new Date(Date.UTC(year, 0, 1))
    const rows = await getPrismaClient().recapWeek.findMany({
        where: { guildId, weekEnd: { gt: start, lte: until } },
        orderBy: { weekEnd: 'asc' },
        select: { payload: true },
    })
    const stored = rows.flatMap((row) =>
        isRecapPayload(row.payload) ? [row.payload] : [],
    )
    const live = extra.filter(
        (week) =>
            week.to > start.toISOString() && week.to <= until.toISOString(),
    )
    return sumRecapWeeks(year, guildId, [...stored, ...live], identity)
}
