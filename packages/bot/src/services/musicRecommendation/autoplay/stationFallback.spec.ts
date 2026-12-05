import type { GuildQueue, Track } from 'discord-player'

const searchLastFmQueryMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    infoLog: jest.fn(),
}))

jest.mock('./lastFmSeeder', () => ({
    searchLastFmQuery: (...args: unknown[]) => searchLastFmQueryMock(...args),
}))

import {
    STATION_FALLBACK_QUERIES,
    resolveStationFallback,
} from './stationFallback'
import { REPLAY_COOLDOWN_PLAYS } from './persistentHistoryReplay'
import { normalizeTrackKey } from '../../../utils/music/trackNormalization'

function song(title: string, overrides: Partial<Track> = {}): Track {
    return {
        title,
        author: `${title} Artist`,
        url: `https://soundcloud.com/x/${title.toLowerCase().replace(/ /g, '-')}`,
        durationMS: 3 * 60_000,
        ...overrides,
    } as Track
}

function queueWith(queued: Track[] = []): GuildQueue {
    return {
        guild: { id: 'station-guild' },
        tracks: { toArray: () => queued },
        history: { tracks: { toArray: () => [] } },
    } as unknown as GuildQueue
}

// The real accept filter is what keeps repeats out, so the mock applies it
// the way searchLastFmQuery does.
function searchReturns(byQuery: Record<string, Track[]>): void {
    searchLastFmQueryMock.mockImplementation(
        async (
            _queue: GuildQueue,
            query: string,
            _requestedBy: unknown,
            _budget: unknown,
            accept?: (t: Track) => boolean,
        ) => (byQuery[query] ?? []).filter((t) => !accept || accept(t)),
    )
}

describe('resolveStationFallback', () => {
    beforeEach(() => {
        searchLastFmQueryMock.mockReset()
    })

    it('returns new songs when the session has no history at all', async () => {
        const current = song('Now Playing')
        const fresh = [song('Fresh One'), song('Fresh Two')]
        searchReturns({ [STATION_FALLBACK_QUERIES[0] as string]: fresh })

        const picks = await resolveStationFallback(queueWith(), current, {
            sessionHistory: [],
            limit: 2,
            requestedBy: null,
            attempt: 0,
        })

        expect(picks.map((t) => t.title)).toEqual(['Fresh One', 'Fresh Two'])
    })

    it('never returns the current, a queued or a recently played song', async () => {
        const current = song('Now Playing')
        const queued = song('Queued')
        const recent = Array.from({ length: REPLAY_COOLDOWN_PLAYS }, (_, i) =>
            song(`Recent ${i}`),
        )
        const fresh = song('Fresh')
        searchReturns({
            [STATION_FALLBACK_QUERIES[0] as string]: [
                current,
                queued,
                ...recent,
                fresh,
            ],
        })

        const picks = await resolveStationFallback(
            queueWith([queued]),
            current,
            { sessionHistory: recent, limit: 5, requestedBy: null, attempt: 0 },
        )

        expect(picks.map((t) => t.title)).toEqual(['Fresh'])
    })

    it('skips mixes and clips, then tries the next station query', async () => {
        const [first, second] = STATION_FALLBACK_QUERIES as string[]
        searchReturns({
            [first as string]: [
                song('Hour Long Mix', { durationMS: 60 * 60_000 }),
                song('Short Clip', { durationMS: 20_000 }),
            ],
            [second as string]: [song('Real Song')],
        })

        const picks = await resolveStationFallback(
            queueWith(),
            song('Now Playing'),
            { sessionHistory: [], limit: 2, requestedBy: null, attempt: 0 },
        )

        expect(picks.map((t) => t.title)).toEqual(['Real Song'])
    })

    it('rotates the first query with the attempt number', async () => {
        searchReturns({})

        await resolveStationFallback(queueWith(), song('Now'), {
            sessionHistory: [],
            limit: 2,
            requestedBy: null,
            attempt: 1,
        })

        expect(searchLastFmQueryMock.mock.calls[0][1]).toBe(
            STATION_FALLBACK_QUERIES[1],
        )
    })

    it('returns nothing when the search outlives its budget', async () => {
        searchLastFmQueryMock.mockImplementation(
            () => new Promise(() => undefined),
        )

        const picks = await resolveStationFallback(queueWith(), song('Now'), {
            sessionHistory: [],
            limit: 2,
            requestedBy: null,
            attempt: 0,
            timeoutMs: 10,
        })

        expect(picks).toEqual([])
    })

    it('drops songs by a blocked artist and songs the room rejected', async () => {
        const blocked = song('Blocked', { author: 'Banned Band' })
        const disliked = song('Disliked')
        const fine = song('Fine')
        searchReturns({
            [STATION_FALLBACK_QUERIES[0] as string]: [blocked, disliked, fine],
        })

        const picks = await resolveStationFallback(queueWith(), song('Now'), {
            sessionHistory: [],
            limit: 3,
            requestedBy: null,
            attempt: 0,
            blockedArtistKeys: new Set(['bannedband']),
            implicitDislikeKeys: new Set([
                normalizeTrackKey(disliked.title, disliked.author),
            ]),
        })

        expect(picks.map((t) => t.title)).toEqual(['Fine'])
    })

    it('starts no further search once the budget ran out', async () => {
        let finishFirst: (tracks: Track[]) => void = () => undefined
        searchLastFmQueryMock.mockImplementationOnce(
            () =>
                new Promise<Track[]>((resolve) => {
                    finishFirst = resolve
                }),
        )
        searchLastFmQueryMock.mockResolvedValue([song('Too Late')])

        const picks = await resolveStationFallback(queueWith(), song('Now'), {
            sessionHistory: [],
            limit: 2,
            requestedBy: null,
            attempt: 0,
            timeoutMs: 10,
        })
        finishFirst([])
        await new Promise((resolve) => setImmediate(resolve))

        expect(picks).toEqual([])
        expect(searchLastFmQueryMock).toHaveBeenCalledTimes(1)
    })

    it('returns nothing when the search throws', async () => {
        searchLastFmQueryMock.mockRejectedValue(new Error('down'))

        const picks = await resolveStationFallback(queueWith(), song('Now'), {
            sessionHistory: [],
            limit: 2,
            requestedBy: null,
            attempt: 0,
        })

        expect(picks).toEqual([])
    })
})
