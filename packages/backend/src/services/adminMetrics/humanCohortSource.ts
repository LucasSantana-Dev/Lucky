import type { Db } from './db'
import {
    summarizeHumanCohortV2,
    type FirstInstallation,
    type RequestEvidence,
} from './humanCohortV2'

/** Independent confirmation of first installation and continuous membership
 * and request/start evidence. Intervals must exclude outages and purged data.
 * No current producer certifies this. Never infer it from presence of rows.
 */
export type VerifiedCoverage = {
    firstInstalledAt: Date
    intervals: readonly { from: Date; until: Date }[]
}

/** Independent, exhaustive first installations for exactly [from,to) after
 * exclusions, including departures. Pass transiently in the same snapshot.
 * No producer yet. Leave null until membership continuity and first dates
 * are independently verified, including across outages. Never derive this
 * from the reader's rows, individual coverage, counters or a live cache.
 */
export type PopulationCertificate = {
    from: Date
    to: Date
    excluded: readonly string[]
    firstInstallations: ReadonlyMap<string, Date>
}

type CohortQuery = {
    population: PopulationCertificate | null
    from: Date
    to: Date
    asOf: Date
    /** External scope exclusions only. Never restrict to currently active Guilds. */
    excluded: string[]
    coverage?: ReadonlyMap<string, VerifiedCoverage>
}

// Only explicit paths instrumented by playRequestEvidence.ts.
const sources = new Set([
    'play',
    'search',
    'artist',
    'album',
    'web_play',
    'web_import',
    'playskip',
    'playtop',
    'play_mode',
    'server_playlist',
])

function continuousCoverage(
    first: number,
    proof?: VerifiedCoverage,
): FirstInstallation['coverage'] {
    if (proof?.firstInstalledAt.getTime() !== first) return null
    let until = first
    for (const span of [...proof.intervals].sort(
        (a, b) => a.from.getTime() - b.from.getTime(),
    )) {
        if (!(span.from.getTime() <= until)) break
        until = Math.max(until, span.until.getTime())
    }
    return until > first ? { from: first, until } : null
}

type Episode = FirstInstallation & { requests: RequestEvidence[] }

function episodeAt(
    firstInstalledAt: number,
    proof?: VerifiedCoverage,
): Episode {
    return {
        firstInstalledAt,
        firstLeftAt: null,
        firstRejoinedAt: null,
        coverage: continuousCoverage(firstInstalledAt, proof),
        requests: [],
    }
}

// Proof can establish a missing population member, never a playable episode.
// Only a matching membership event can unlock request evidence.
function includeMissingJoins(
    firstEventAt: ReadonlyMap<string, number>,
    episodes: Map<string, Episode>,
    query: CohortQuery,
) {
    const { coverage, excluded, from, to, asOf } = query
    if (!coverage) return false
    let populationConflict = false
    const ignored = new Set(excluded)
    for (const [id, { firstInstalledAt }] of coverage) {
        if (
            ignored.has(id) ||
            !(
                firstInstalledAt >= from &&
                firstInstalledAt < to &&
                firstInstalledAt < asOf
            )
        )
            continue
        const observed = episodes.get(id)
        const time = firstInstalledAt.getTime()
        // An earlier JOIN or LEAVE proves membership before this claim.
        // Flag the conflict separately, never count a rejoin as acquisition.
        const earliest = firstEventAt.get(id)
        if (earliest !== undefined && earliest < time) {
            populationConflict = true
            continue
        }
        // A later JOIN may be a reinstallation after a lost first JOIN.
        if (!observed || time < observed.firstInstalledAt)
            episodes.set(id, episodeAt(time))
    }
    return populationConflict
}

function matchesPopulation(
    query: CohortQuery,
    episodes: ReadonlyMap<string, Episode>,
) {
    const { population, from, to, asOf, excluded } = query
    if (!population || !(from < to && to <= asOf)) return false
    const ignored = new Set(excluded)
    const expected = population.firstInstallations
    return (
        population.from.getTime() === from.getTime() &&
        population.to.getTime() === to.getTime() &&
        ignored.size === new Set(population.excluded).size &&
        population.excluded.every((id) => ignored.has(id)) &&
        expected.size === episodes.size &&
        [...episodes].every(
            ([id, episode]) =>
                expected.get(id)?.getTime() === episode.firstInstalledAt,
        )
    )
}

type Reader = Pick<Db, 'guildMembershipEvent' | 'playRequest'>

async function firstEpisodes(db: Reader, query: CohortQuery) {
    const { from, to, asOf, excluded, coverage } = query
    // A pre-window JOIN rules out a new acquisition after reinstallation.
    const events = await db.guildMembershipEvent.findMany({
        where: {
            guildDiscordId: { notIn: excluded },
            occurredAt: { lt: asOf },
        },
        orderBy: [
            { guildDiscordId: 'asc' },
            { occurredAt: 'asc' },
            { kind: 'asc' },
        ],
        select: { guildDiscordId: true, occurredAt: true, kind: true },
    })
    const firstEventAt = new Map<string, number>()
    const episodes = new Map<string, Episode>()
    for (const { guildDiscordId: id, kind, occurredAt } of events) {
        const time = occurredAt.getTime()
        if (!firstEventAt.has(id)) {
            firstEventAt.set(id, time)
            // A leading LEAVE also proves this Guild was installed earlier.
            if (kind === 'JOIN' && occurredAt >= from && occurredAt < to) {
                episodes.set(id, episodeAt(time, coverage?.get(id)))
            }
            continue
        }
        const episode = episodes.get(id)
        if (!episode) continue
        if (kind === 'LEAVE') {
            episode.firstLeftAt ??= time
            if (time === episode.firstInstalledAt) episode.coverage = null
        } else if (time !== episode.firstInstalledAt) {
            episode.firstRejoinedAt ??= time
        }
    }
    const populationConflict = includeMissingJoins(
        firstEventAt,
        episodes,
        query,
    )
    return { episodes, populationConflict }
}

/** Read only first installations in [from,to). Return counts, never Guild or
 * request keys. Supply a single database snapshot when wiring a reader.
 */
export async function readHumanCohortV2(db: Reader, query: CohortQuery) {
    const { from, to, asOf } = query
    const { episodes, populationConflict } = await firstEpisodes(db, query)
    if (!matchesPopulation(query, episodes)) {
        return summarizeHumanCohortV2([], asOf.getTime()).map(() => ({
            populationUnavailable: true,
            mature: null,
            unavailable: null,
            activated: null,
            successes: null,
        }))
    }
    if (populationConflict) {
        // Counts of unavailable members refer only to the observed cohort.
        // Contradictions outside its denominator invalidate the whole read.
        return summarizeHumanCohortV2(
            [...episodes.values()],
            asOf.getTime(),
        ).map((row) => ({
            ...row,
            populationConflict: true,
            activated: null,
            successes: null,
        }))
    }
    const cutoff = new Date(
        Math.min(asOf.getTime(), to.getTime() + 28 * 86_400_000),
    )
    const keys = [...episodes]
        .filter(([, e]) => e.coverage !== null)
        .map(([id]) => id)
    if (keys.length) {
        const requests = await db.playRequest.findMany({
            where: {
                guildId: { in: keys },
                requestedAt: { gte: from, lt: cutoff },
            },
            select: {
                guildId: true,
                requestKey: true,
                source: true,
                requestedAt: true,
                firstStartedAt: true,
            },
        })
        for (const row of requests) {
            episodes.get(row.guildId)?.requests.push({
                key: row.requestKey,
                origin: sources.has(row.source) ? 'human' : 'unknown',
                requestedAt: row.requestedAt.getTime(),
                startedAt: row.firstStartedAt?.getTime() ?? null,
            })
        }
    }
    return summarizeHumanCohortV2([...episodes.values()], asOf.getTime())
}
