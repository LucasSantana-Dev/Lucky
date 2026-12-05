import { getPrismaClient } from '../utils/database/prismaClient'

const TOP_N = 5
const CARD_TOP_N = 25
/**
 * How many raw groups to read. With an identity every group is read: a song
 * split across uploads can sit far below the raw top N and still win once
 * added up. Track history keeps 30 days, so a guild's groups stay bounded.
 */
function groupTake(
    identity: RecapIdentity | undefined,
    n: number,
): number | undefined {
    return identity ? undefined : n
}

/**
 * Says which stored rows are the same song or artist. History keeps the raw
 * title and author of each upload, so without one "Song (Official Video)" by
 * "A" and "Song" by "A - Topic" are ranked as two songs. The bot passes its
 * normalizer; the label of a merged entry comes from its most played upload.
 */
export interface RecapIdentity {
    track(
        title: string,
        author: string,
    ): { key: string; title: string; author: string }
    artist(author: string): { key: string; name: string }
}

type Merged<Row, Label> = { label: Label; plays: number; rows: Row[] }

/**
 * Adds up rows with the same key, ranked by plays then `sortKey`. `rows`
 * arrive most played first, so each entry is labelled by its top upload.
 */
function mergeRanked<Row extends { _count: { _all: number } }, Label>(
    rows: Row[],
    identify: (row: Row) => { key: string; label: Label },
    sortKey: (label: Label) => string,
    limit: number,
): Array<Merged<Row, Label>> {
    const byKey = new Map<string, Merged<Row, Label>>()
    for (const row of rows) {
        const { key, label } = identify(row)
        const entry = byKey.get(key)
        if (entry) {
            entry.plays += row._count._all
            entry.rows.push(row)
        } else {
            byKey.set(key, { label, plays: row._count._all, rows: [row] })
        }
    }
    return [...byKey.values()]
        .sort((a, b) => {
            if (b.plays !== a.plays) return b.plays - a.plays
            const ka = sortKey(a.label)
            const kb = sortKey(b.label)
            return ka < kb ? -1 : ka > kb ? 1 : 0
        })
        .slice(0, limit)
}

function trackSortKey(label: { title: string; author: string }): string {
    return `${label.title}\u0000${label.author}`
}

function mergeTracks<
    Row extends { title: string; author: string; _count: { _all: number } },
>(rows: Row[], identity: RecapIdentity, limit: number) {
    return mergeRanked(
        rows,
        (row) => {
            const { key, title, author } = identity.track(row.title, row.author)
            return { key, label: { title, author } }
        },
        trackSortKey,
        limit,
    )
}

/**
 * What a guild listened to over one window. Versioned because it is also the
 * request body of the `lucky-render` card service
 * (decisions/2026-10-07-lucky-render-rust-sidecar.md). No user ids.
 */
export interface RecapPayload {
    schemaVersion: 1
    guildId: string
    /** Window start, inclusive (ISO 8601). */
    from: string
    /** Window end, exclusive (ISO 8601). */
    to: string
    plays: number
    skips: number
    autoplayPlays: number
    /** Sum of recorded play durations; plays without a duration add 0. */
    listenedSeconds: number
    topTracks: Array<{ title: string; author: string; plays: number }>
    topArtists: Array<{ name: string; plays: number }>
    /**
     * The same top lists without autoplay picks: what members asked for.
     * Only the weekly archive stores it, for the yearly retrospective, so an
     * autoplay loop of the same songs cannot top the year.
     */
    requested?: {
        topTracks: Array<{ title: string; author: string; plays: number }>
        topArtists: Array<{ name: string; plays: number }>
    }
}

/**
 * Aggregates a guild's track history over `[from, to)` in SQL. It reads the
 * table directly instead of going through TrackHistoryService's read helpers,
 * which expire rows after 7 days and cap reads at 100 rows (#2678).
 */
export async function getWeeklyRecap(
    guildId: string,
    from: Date,
    to: Date,
    identity?: RecapIdentity,
    /** Entries per top list: 5 for the post, more for the weekly archive. */
    topN: number = TOP_N,
    /** Rank only plays members asked for: autoplay picks are left out. */
    options: { requestedOnly?: boolean } = {},
): Promise<RecapPayload> {
    const recap = await aggregateRecap(
        { guildId },
        from,
        to,
        identity,
        topN,
        options,
    )
    return { schemaVersion: 1, guildId, ...recap }
}

/**
 * Who a scope's plays belong to: one guild, or one member's own requests in
 * every guild (the personal portrait) or, with `inGuild`, in one guild (the
 * yearly retrospective's personal card). A member scope never includes autoplay
 * picks: those were not asked for by anyone.
 */
type HistoryScope =
    | { guildId: string }
    | { playedBy: string; inGuild?: string }

function scopeWhere(scope: HistoryScope, from: Date, to: Date) {
    const playedAt = { gte: from, lt: to }
    return 'guildId' in scope
        ? { guildId: scope.guildId, playedAt }
        : {
              playedBy: scope.playedBy,
              isAutoplay: false,
              playedAt,
              ...(scope.inGuild ? { guildId: scope.inGuild } : {}),
          }
}

/**
 * One member's own requests over `[from, to)`, in every guild or only in
 * `inGuild`, ranked like a
 * guild recap. `autoplayPlays` is always 0. No guild id: the caller adds the
 * one it renders for.
 */
export async function getMemberRecap(
    userId: string,
    from: Date,
    to: Date,
    identity?: RecapIdentity,
    topN: number = TOP_N,
    /** Only the requests made in this guild (the yearly "mine" card). */
    inGuild?: string,
): Promise<Omit<RecapPayload, 'schemaVersion' | 'guildId'>> {
    return aggregateRecap(
        { playedBy: userId, inGuild },
        from,
        to,
        identity,
        topN,
    )
}

async function aggregateRecap(
    scope: HistoryScope,
    from: Date,
    to: Date,
    identity: RecapIdentity | undefined,
    topN: number,
    options: { requestedOnly?: boolean } = {},
): Promise<Omit<RecapPayload, 'schemaVersion' | 'guildId'>> {
    // A negative take reads from the end of the ordering: keep it 1 or more.
    topN = Math.max(1, Math.floor(topN))
    const prisma = getPrismaClient()
    const where = scopeWhere(scope, from, to)
    // Totals count every start; the top lists rank only what was not skipped,
    // so a track skipped four times cannot top the week (#2690).
    const listened = {
        ...where,
        skipped: false,
        ...(options.requestedOnly ? { isAutoplay: false } : {}),
    }

    const [totals, skips, autoplayPlays, tracks, artists] = await Promise.all([
        prisma.trackHistory.aggregate({
            where,
            _count: { _all: true },
            _sum: { playDuration: true },
        }),
        prisma.trackHistory.count({ where: { ...where, skipped: true } }),
        // A member scope holds requests only: no autoplay picks to count.
        'guildId' in scope
            ? prisma.trackHistory.count({
                  where: { ...where, isAutoplay: true },
              })
            : 0,
        prisma.trackHistory.groupBy({
            by: ['title', 'author'],
            where: listened,
            _count: { _all: true },
            orderBy: [
                { _count: { title: 'desc' } },
                { title: 'asc' },
                { author: 'asc' },
            ],
            take: groupTake(identity, topN),
        }),
        prisma.trackHistory.groupBy({
            by: ['author'],
            where: listened,
            _count: { _all: true },
            orderBy: [{ _count: { author: 'desc' } }, { author: 'asc' }],
            take: groupTake(identity, topN),
        }),
    ])

    const topTracks = identity
        ? mergeTracks(tracks, identity, topN).map((entry) => ({
              ...entry.label,
              plays: entry.plays,
          }))
        : tracks.map((t) => ({
              title: t.title,
              author: t.author,
              plays: t._count._all,
          }))
    const topArtists = identity
        ? mergeRanked(
              artists,
              (row) => {
                  const { key, name } = identity.artist(row.author)
                  return { key, label: name }
              },
              (name) => name,
              topN,
          ).map((entry) => ({ name: entry.label, plays: entry.plays }))
        : artists.map((a) => ({ name: a.author, plays: a._count._all }))

    return {
        from: from.toISOString(),
        to: to.toISOString(),
        plays: totals._count._all,
        skips,
        autoplayPlays,
        listenedSeconds: totals._sum.playDuration ?? 0,
        topTracks,
        topArtists,
    }
}

export interface RecapCardTrack {
    title: string
    author: string
    plays: number
    /** Most recent thumbnail URL in the window; null for rows written before thumbnails were stored. */
    thumbnail: string | null
}

/**
 * Up to 25 top tracks for the `lucky-render` collage (#2693), ranked exactly
 * like the embed's list. Thumbnails come from one extra query, not one per
 * track.
 */
export async function getRecapCardTracks(
    guildId: string,
    from: Date,
    to: Date,
    identity?: RecapIdentity,
    /** Tracks returned: 25 for the weekly grid, more to find covers. */
    limit: number = CARD_TOP_N,
): Promise<RecapCardTrack[]> {
    return cardTracks({ guildId }, from, to, identity, limit)
}

/** A member's own top requests with covers, for the personal portrait. */
export async function getMemberCardTracks(
    userId: string,
    from: Date,
    to: Date,
    identity?: RecapIdentity,
    limit: number = CARD_TOP_N,
    /** Only the requests made in this guild. */
    inGuild?: string,
): Promise<RecapCardTrack[]> {
    return cardTracks({ playedBy: userId, inGuild }, from, to, identity, limit)
}

async function cardTracks(
    scope: HistoryScope,
    from: Date,
    to: Date,
    identity: RecapIdentity | undefined,
    limit: number,
): Promise<RecapCardTrack[]> {
    limit = Math.max(1, Math.floor(limit))
    const prisma = getPrismaClient()
    const where = scopeWhere(scope, from, to)

    const rows = await prisma.trackHistory.groupBy({
        by: ['title', 'author'],
        where: { ...where, skipped: false },
        _count: { _all: true },
        orderBy: [
            { _count: { title: 'desc' } },
            { title: 'asc' },
            { author: 'asc' },
        ],
        take: groupTake(identity, limit),
    })
    if (rows.length === 0) return []

    // Without an identity each raw row is its own entry, as before.
    const tracks = identity
        ? mergeTracks(rows, identity, limit)
        : rows.map((row) => ({
              label: { title: row.title, author: row.author },
              plays: row._count._all,
              rows: [row],
          }))

    const thumbs = await prisma.trackHistory.findMany({
        where: {
            ...where,
            // A play that counts toward the ranking, not a skipped start.
            skipped: false,
            thumbnail: { not: null },
            OR: tracks.flatMap((t) =>
                t.rows.map((row) => ({ title: row.title, author: row.author })),
            ),
        },
        orderBy: { playedAt: 'desc' },
        distinct: ['title', 'author'],
        select: { title: true, author: true, thumbnail: true },
    })
    // Keyed by a JSON pair: a delimiter join would let "a|b"+"c" collide
    // with "a"+"b|c".
    const key = (title: string, author: string) =>
        JSON.stringify([title, author])
    // Rows come newest first: a raw pair's index is how recent its cover is,
    // and a merged entry takes the newest cover among its uploads.
    const newest = new Map<string, { at: number; thumbnail: string | null }>()
    thumbs.forEach((r, at) => {
        const k = key(r.title, r.author)
        if (!newest.has(k)) newest.set(k, { at, thumbnail: r.thumbnail })
    })
    const cover = (members: Array<{ title: string; author: string }>) => {
        let best: { at: number; thumbnail: string | null } | undefined
        for (const m of members) {
            const found = newest.get(key(m.title, m.author))
            if (found && (!best || found.at < best.at)) best = found
        }
        return best?.thumbnail ?? null
    }

    return tracks.map((t) => ({
        title: t.label.title,
        author: t.label.author,
        plays: t.plays,
        thumbnail: cover(t.rows),
    }))
}
