import { PassThrough } from 'node:stream'
import type { PrewarmTrack } from './prewarmDuration'

const streamViaYtDlpMock = jest.fn()
const getSpotifySourceMock = jest.fn()

const recordPrewarmSimulationMock = jest.fn()
jest.mock('./prewarmSimulation', () => ({
    PREWARM_LEAD_MS: 15_000,
    PREWARM_MAX_AGE_MS: 25_000,
    recordPrewarmSimulation: (...args: unknown[]) =>
        recordPrewarmSimulationMock(...args),
}))

const infoLogMock = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: (...a: unknown[]) => infoLogMock(...a),
}))
jest.mock('./ytdlpProcess', () => ({
    streamViaYtDlp: (...a: unknown[]) => streamViaYtDlpMock(...a),
}))
jest.mock('./spotifySourceCache', () => ({
    getSpotifySource: (...a: unknown[]) => getSpotifySourceMock(...a),
    isNegativeEntry: (e: unknown) => e === '__neg__',
}))

import {
    PREWARM_LEAD_MS,
    PREWARM_MAX_AGE_MS,
    prewarmTrackStream,
    resetPrewarmForTests,
    scheduleNextTrackPrewarm,
    streamViaYtDlpPrewarmed,
    takePrewarmedStream,
} from './nextTrackPrewarm'
import {
    beginPrewarmGeneration,
    invalidatePrewarm,
    recheckPrewarmHead,
    rememberPrewarmConsumer,
    takePrewarmConsumer,
} from './prewarmIdentity'

const YT = 'https://www.youtube.com/watch?v=abc'

function queue(next?: PrewarmTrack, guildId = 'g1') {
    return {
        guild: { id: guildId },
        tracks: { at: (i: number) => (i === 0 ? next : undefined) },
        deleted: false,
    }
}

const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('nextTrackPrewarm', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        resetPrewarmForTests()
    })
    afterEach(() => {
        resetPrewarmForTests()
        jest.useRealTimers()
    })

    it('starts the next YouTube track PREWARM_LEAD_MS before the current ends and hands that stream over', async () => {
        const prewarmed = new PassThrough()
        streamViaYtDlpMock.mockResolvedValueOnce(prewarmed)
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 60_000 })

        jest.advanceTimersByTime(60_000 - PREWARM_LEAD_MS - 1)
        expect(streamViaYtDlpMock).not.toHaveBeenCalled()
        jest.advanceTimersByTime(1)
        await flush()
        expect(streamViaYtDlpMock).toHaveBeenCalledWith(YT)

        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(prewarmed)
        expect(streamViaYtDlpMock).toHaveBeenCalledTimes(1)
    })

    it('prewarmTrackStream starts a known track now and the bridge takes it', async () => {
        const prewarmed = new PassThrough()
        streamViaYtDlpMock.mockResolvedValueOnce(prewarmed)

        await expect(
            prewarmTrackStream('g1', { url: YT, source: 'youtube' }),
        ).resolves.toBe(true)
        expect(streamViaYtDlpMock).toHaveBeenCalledWith(YT)

        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(prewarmed)
        expect(streamViaYtDlpMock).toHaveBeenCalledTimes(1)
    })

    it('prewarmTrackStream starts nothing for a track with no YouTube source', async () => {
        await expect(
            prewarmTrackStream('g1', {
                url: 'https://soundcloud.com/a/b',
                source: 'soundcloud',
            }),
        ).resolves.toBe(false)
        expect(streamViaYtDlpMock).not.toHaveBeenCalled()
    })

    it('hands a prewarmed stream out once only', async () => {
        const fresh = new PassThrough()
        streamViaYtDlpMock
            .mockResolvedValueOnce(new PassThrough())
            .mockResolvedValueOnce(fresh)
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        jest.advanceTimersByTime(20_000)
        await flush()

        await streamViaYtDlpPrewarmed(YT)
        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(fresh)
    })

    it('spawns a fresh yt-dlp for a different URL', async () => {
        const fresh = new PassThrough()
        streamViaYtDlpMock
            .mockResolvedValueOnce(new PassThrough())
            .mockResolvedValueOnce(fresh)
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        jest.advanceTimersByTime(20_000)
        await flush()

        const other = 'https://www.youtube.com/watch?v=other'
        await expect(streamViaYtDlpPrewarmed(other)).resolves.toBe(fresh)
        expect(streamViaYtDlpMock).toHaveBeenLastCalledWith(other)
    })

    it('ignores a prewarm older than PREWARM_MAX_AGE_MS', async () => {
        const fresh = new PassThrough()
        streamViaYtDlpMock
            .mockResolvedValueOnce(new PassThrough())
            .mockResolvedValueOnce(fresh)
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        jest.advanceTimersByTime(20_000)
        await flush()

        jest.advanceTimersByTime(PREWARM_MAX_AGE_MS + 1)
        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(fresh)
    })

    it('falls back to a fresh yt-dlp when the prewarm failed or its stream closed', async () => {
        const fresh = new PassThrough()
        const closed = new PassThrough()
        closed.destroy()
        streamViaYtDlpMock
            .mockRejectedValueOnce(new Error('botcheck'))
            .mockResolvedValueOnce(fresh)
            .mockResolvedValueOnce(closed)
            .mockResolvedValueOnce(fresh)
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        jest.advanceTimersByTime(20_000)
        await flush()
        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(fresh)

        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        jest.advanceTimersByTime(20_000)
        await flush()
        await expect(streamViaYtDlpPrewarmed(YT)).resolves.toBe(fresh)
    })

    it('a new track start replaces the pending prewarm', async () => {
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 20_000 })
        scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 60_000 })

        jest.advanceTimersByTime(20_000)
        await flush()
        expect(streamViaYtDlpMock).not.toHaveBeenCalled()
    })

    it('does nothing for a short or unknown duration, no next track, or a deleted queue', async () => {
        scheduleNextTrackPrewarm(queue({ url: YT }), {
            durationMS: PREWARM_LEAD_MS,
        })
        scheduleNextTrackPrewarm(queue({ url: YT }, 'g2'), {})
        scheduleNextTrackPrewarm(queue(undefined, 'g3'), { durationMS: 20_000 })
        const gone = queue({ url: YT }, 'g4')
        scheduleNextTrackPrewarm(gone, { durationMS: 20_000 })
        gone.deleted = true

        jest.advanceTimersByTime(60_000)
        await flush()
        expect(streamViaYtDlpMock).not.toHaveBeenCalled()
    })

    it('uses the cached YouTube match of a Spotify track and skips anything else', async () => {
        streamViaYtDlpMock.mockResolvedValue(new PassThrough())
        getSpotifySourceMock
            .mockResolvedValueOnce({ source: 'youtube', id: 'vid1' })
            .mockResolvedValueOnce('__neg__')
        const spotify = 'https://open.spotify.com/track/1'
        scheduleNextTrackPrewarm(queue({ url: spotify, source: 'spotify' }), {
            durationMS: 20_000,
        })
        scheduleNextTrackPrewarm(
            queue({ url: spotify, source: 'spotify' }, 'g2'),
            { durationMS: 20_000 },
        )
        scheduleNextTrackPrewarm(
            queue({ url: 'https://soundcloud.com/a/b' }, 'g3'),
            { durationMS: 20_000 },
        )

        jest.advanceTimersByTime(20_000)
        await flush()
        expect(streamViaYtDlpMock).toHaveBeenCalledTimes(1)
        expect(streamViaYtDlpMock.mock.calls[0][0]).toContain('vid1')
    })

    describe('requested playlist transitions', () => {
        const playlist = { type: 'playlist' }
        const spotify = {
            source: 'spotify',
            playlist,
            metadata: { isPlaylist: true, source: { duration_ms: 60_000 } },
            durationMS: 0,
        }
        const next = { ...spotify, url: 'https://open.spotify.com/track/next' }

        it('keeps primary timing and tags a matched playlist wait separately', async () => {
            const q = queue(next)
            getSpotifySourceMock.mockResolvedValueOnce({
                source: 'youtube',
                id: 'abc',
            })
            streamViaYtDlpMock.mockResolvedValueOnce(new PassThrough())
            scheduleNextTrackPrewarm(
                q,
                { ...spotify, durationMS: 20_000 },
                beginPrewarmGeneration(q),
            )
            jest.advanceTimersByTime(5_000)
            await flush()
            rememberPrewarmConsumer(next, q)
            await takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(next))
            expect(infoLogMock).toHaveBeenCalledWith({
                message: 'Prewarm: next track stream was ready',
                data: expect.objectContaining({
                    durationSource: 'track',
                    playlist: true,
                    identity: 'matched',
                    waitedMs: 0,
                }),
            })
        })

        it('prepares the same playlist from Spotify milliseconds with the existing lead and identity', async () => {
            const q = queue(next)
            const stream = new PassThrough()
            getSpotifySourceMock.mockResolvedValueOnce({
                source: 'youtube',
                id: 'abc',
            })
            streamViaYtDlpMock.mockResolvedValueOnce(stream)
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            jest.advanceTimersByTime(44_999)
            expect(getSpotifySourceMock).not.toHaveBeenCalled()
            jest.advanceTimersByTime(1)
            await flush()
            expect(getSpotifySourceMock).toHaveBeenCalledTimes(1)
            expect(getSpotifySourceMock).toHaveBeenCalledWith(next.url)
            rememberPrewarmConsumer(next, q)
            await expect(
                takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(next)),
            ).resolves.toBe(stream)
            expect(recordPrewarmSimulationMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    durationMs: 60_000,
                    identity: 'matched',
                }),
            )
            expect(infoLogMock).toHaveBeenCalledWith({
                message: 'Prewarm: next track stream was ready',
                data: expect.objectContaining({
                    durationSource: 'spotify-metadata',
                    identity: 'matched',
                    waitedMs: 0,
                }),
            })
        })

        it('counts only the expected requested Track as continued, even without prewarm', () => {
            let head = next
            const q = { ...queue(), tracks: { at: () => head } }
            const missing = { ...spotify, metadata: { isPlaylist: true } }
            scheduleNextTrackPrewarm(q, missing, beginPrewarmGeneration(q))
            head = { ...next }
            scheduleNextTrackPrewarm(q, next, beginPrewarmGeneration(q))
            scheduleNextTrackPrewarm(
                q,
                { ...next, playlist: { ...playlist } },
                beginPrewarmGeneration(q),
            )
            const transitions = infoLogMock.mock.calls
                .map(([entry]) => entry)
                .filter(
                    (entry) => entry.message === 'Prewarm: playlist transition',
                )
                .map((entry) => entry.data)
            expect(transitions).toEqual([
                { outcome: 'expected', durationSource: 'unknown' },
                { outcome: 'continued', durationSource: 'unknown' },
                { outcome: 'expected', durationSource: 'spotify-metadata' },
                { outcome: 'changed', durationSource: 'spotify-metadata' },
            ])
        })

        it('ignores a late schedule from an older playerStart without canceling the new timer', async () => {
            const q = queue(next)
            const old = beginPrewarmGeneration(q)
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            scheduleNextTrackPrewarm(q, { durationMS: 0 }, old)
            jest.advanceTimersByTime(45_000)
            await flush()
            expect(getSpotifySourceMock).toHaveBeenCalledWith(next.url)
        })

        it('leaves short, ambiguous, automatic and unrelated transitions unscheduled', () => {
            const automatic = {
                ...spotify,
                metadata: { ...spotify.metadata, isAutoplay: true },
            }
            let index = 0
            for (const [current, target] of [
                [{ ...spotify, durationMS: 10_000 }, next],
                [{ ...spotify, live: true }, next],
                [spotify, { ...next, live: true }],
                [automatic, next],
                [spotify, automatic],
                [spotify, { ...next, requestedBy: { bot: true } }],
                [spotify, { ...next, playlist: { ...playlist } }],
                [spotify, { ...next, metadata: {} }],
                [{ ...spotify, source: 'youtube' }, next],
                [
                    {
                        ...spotify,
                        metadata: {
                            isPlaylist: true,
                            source: { duration: 60_000 },
                        },
                    },
                    next,
                ],
                ...['60000', 1.5, -1, 0, NaN, Infinity, 2 ** 32].map(
                    (duration_ms) =>
                        [
                            {
                                ...spotify,
                                metadata: {
                                    isPlaylist: true,
                                    source: { duration_ms },
                                },
                            },
                            next,
                        ] as const,
                ),
            ] as const) {
                const q = queue(target, String(index++))
                scheduleNextTrackPrewarm(q, current, beginPrewarmGeneration(q))
            }
            expect(jest.getTimerCount()).toBe(0)
            expect(getSpotifySourceMock).not.toHaveBeenCalled()
        })

        it('abandons a recovered timer when the head changes away and back', async () => {
            let head = next
            const q = { ...queue(), tracks: { at: () => head } }
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            head = { ...next, playlist: { ...playlist } }
            recheckPrewarmHead(q)
            head = next
            recheckPrewarmHead(q)
            jest.advanceTimersByTime(45_000)
            await flush()
            expect(getSpotifySourceMock).not.toHaveBeenCalled()
        })

        it('drops a recovered target replaced during source resolution', async () => {
            let head = next
            const q = { ...queue(), tracks: { at: () => head } }
            getSpotifySourceMock.mockImplementationOnce(async () => {
                head = { ...next, playlist: { ...playlist } }
                return { source: 'youtube', id: 'abc' }
            })
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            jest.advanceTimersByTime(45_000)
            await flush()
            expect(getSpotifySourceMock).toHaveBeenCalledWith(next.url)
            expect(streamViaYtDlpMock).not.toHaveBeenCalled()
        })

        it('reserves the recovered stream for the original playlist occurrence', async () => {
            const q = queue(next)
            const stream = new PassThrough()
            getSpotifySourceMock.mockResolvedValueOnce({
                source: 'youtube',
                id: 'abc',
            })
            streamViaYtDlpMock.mockResolvedValueOnce(stream)
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            jest.advanceTimersByTime(45_000)
            await flush()
            const other = { ...next, playlist: { ...playlist } }
            rememberPrewarmConsumer(other, q)
            expect(
                takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(other)),
            ).toBeNull()
            rememberPrewarmConsumer(next, q)
            await expect(
                takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(next)),
            ).resolves.toBe(stream)
        })

        it('does not hand a recovered stream to a Track moved to another playlist', async () => {
            const moved = { ...next }
            const q = queue(moved)
            getSpotifySourceMock.mockResolvedValueOnce({
                source: 'youtube',
                id: 'abc',
            })
            streamViaYtDlpMock.mockResolvedValueOnce(new PassThrough())
            scheduleNextTrackPrewarm(q, spotify, beginPrewarmGeneration(q))
            jest.advanceTimersByTime(45_000)
            await flush()
            expect(streamViaYtDlpMock).toHaveBeenCalledWith(YT)
            moved.playlist = { ...playlist }
            rememberPrewarmConsumer(moved, q)
            expect(
                takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(moved)),
            ).toBeNull()
        })

        it('does not infer a full duration for a resumed playlist', async () => {
            const q = queue(next)
            const generation = beginPrewarmGeneration(q)
            generation.resumed = true
            scheduleNextTrackPrewarm(q, spotify, generation)
            jest.advanceTimersByTime(60_000)
            await flush()
            expect(getSpotifySourceMock).not.toHaveBeenCalled()
        })
    })

    describe('why a prewarm did not help', () => {
        const reasons = () =>
            infoLogMock.mock.calls
                .map(([entry]) => entry)
                .filter((e) => e.message === 'Prewarm: skipped the next track')
                .map((e) => e.data.reason)

        it('logs no-next-track when the queue is empty at the lead time', async () => {
            scheduleNextTrackPrewarm(queue(undefined), { durationMS: 60_000 })
            jest.advanceTimersByTime(60_000)
            await flush()
            expect(reasons()).toEqual(['no-next-track'])
        })

        it('logs no-youtube-url with the next track source and host', async () => {
            scheduleNextTrackPrewarm(
                queue({
                    url: 'https://soundcloud.com/a/b',
                    source: 'soundcloud',
                }),
                { durationMS: 60_000 },
            )
            jest.advanceTimersByTime(60_000)
            await flush()
            const skipped = infoLogMock.mock.calls
                .map(([entry]) => entry)
                .find((e) => e.data?.reason === 'no-youtube-url')
            expect(skipped.data).toMatchObject({
                source: 'soundcloud',
                host: 'soundcloud.com',
            })
        })

        it('separates missing, short, live and invalid durations without scheduling a timer', () => {
            const q = queue({ url: YT })
            for (const track of [
                {},
                { durationMS: 0 },
                { durationMS: PREWARM_LEAD_MS },
                { durationMS: 1 },
                { durationMS: 0, live: true },
                { durationMS: -1 },
                { durationMS: NaN },
                { durationMS: Infinity },
                { durationMS: 2 ** 32 },
            ]) {
                scheduleNextTrackPrewarm(q, track)
            }
            expect(reasons()).toEqual([
                'unknown-duration',
                'unknown-duration',
                'short-duration',
                'short-duration',
                'live-track',
                'invalid-duration',
                'invalid-duration',
                'invalid-duration',
                'invalid-duration',
            ])
            expect(jest.getTimerCount()).toBe(0)
        })

        it('reports a prewarmed stream that the next start did not take', async () => {
            streamViaYtDlpMock.mockResolvedValueOnce(new PassThrough())
            scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 60_000 })
            jest.advanceTimersByTime(60_000)
            await flush()
            scheduleNextTrackPrewarm(queue(undefined), {
                url: 'https://www.youtube.com/watch?v=other',
                durationMS: 60_000,
            })
            const untaken = infoLogMock.mock.calls
                .map(([entry]) => entry)
                .find((e) => e.message === 'Prewarm: stream was not used')
            expect(untaken.data).toMatchObject({
                sameUrl: false,
                startedHost: 'www.youtube.com',
            })
        })

        it('says nothing about a prewarm the bridge took', async () => {
            streamViaYtDlpMock.mockResolvedValueOnce(new PassThrough())
            scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 60_000 })
            jest.advanceTimersByTime(60_000)
            await flush()
            await streamViaYtDlpPrewarmed(YT)
            scheduleNextTrackPrewarm(queue(undefined), {
                url: YT,
                durationMS: 60_000,
            })
            expect(
                infoLogMock.mock.calls.some(
                    ([e]) => e.message === 'Prewarm: stream was not used',
                ),
            ).toBe(false)
        })
    })
})

describe('prewarm shadow occurrence identity', () => {
    const target = { url: YT, source: 'youtube' }
    const track = { durationMS: 20_000 }
    let head: typeof target | undefined
    let tail: (typeof target)[]
    let q: ReturnType<typeof makeQueue>
    function makeQueue() {
        return {
            guild: { id: 'shadow-guild' },
            tracks: {
                at: () => head,
                toArray: () => (head ? [head, ...tail] : tail),
            },
            deleted: false,
        }
    }
    async function prepare() {
        const generation = beginPrewarmGeneration(q)
        jest.advanceTimersByTime(300)
        scheduleNextTrackPrewarm(q, track, generation)
        jest.advanceTimersByTime(5_000)
        await flush()
    }
    function consume(actual: typeof target, queue = q) {
        rememberPrewarmConsumer(actual, queue)
        return takePrewarmedStream(YT, Date.now(), takePrewarmConsumer(actual))
    }
    function sample(identity: string) {
        expect(recordPrewarmSimulationMock).toHaveBeenCalledTimes(1)
        expect(recordPrewarmSimulationMock).toHaveBeenCalledWith(
            expect.objectContaining({
                identity,
                delayMs: 300,
                durationMs: 20_000,
            }),
        )
    }
    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        resetPrewarmForTests()
        head = target
        tail = []
        q = makeQueue()
        streamViaYtDlpMock.mockResolvedValue(new PassThrough())
    })
    afterEach(() => {
        resetPrewarmForTests()
        jest.useRealTimers()
    })
    it('classifies another Track instance with the same URL', async () => {
        await prepare()
        await consume({ ...target })
        sample('occurrence_mismatch')
    })
    it('classifies another queue with the same URL even with the same guild', async () => {
        await prepare()
        await consume(target, makeQueue())
        sample('queue_mismatch')
    })
    it('takes the entry exactly once when two takes start concurrently', async () => {
        await prepare()
        rememberPrewarmConsumer(target, q)
        const consumer = takePrewarmConsumer(target)
        const first = takePrewarmedStream(YT, Date.now(), consumer)
        expect(takePrewarmedStream(YT, Date.now(), consumer)).toBeNull()
        await first
        sample('matched')
    })
    it('does not credit time before the target was added to the head', async () => {
        head = undefined
        const generation = beginPrewarmGeneration(q)
        jest.advanceTimersByTime(300)
        scheduleNextTrackPrewarm(q, track, generation)
        jest.advanceTimersByTime(4_900)
        head = target
        recheckPrewarmHead(q)
        jest.advanceTimersByTime(100)
        await flush()
        await consume(target)
        sample('matched')
        expect(recordPrewarmSimulationMock).toHaveBeenCalledWith(
            expect.objectContaining({ headStableMs: 100 }),
        )
    })
    it('resets stable time when the head changes away and back before the timer', async () => {
        const generation = beginPrewarmGeneration(q)
        jest.advanceTimersByTime(300)
        scheduleNextTrackPrewarm(q, track, generation)
        jest.advanceTimersByTime(4_800)
        head = { ...target }
        recheckPrewarmHead(q)
        jest.advanceTimersByTime(150)
        head = target
        recheckPrewarmHead(q)
        jest.advanceTimersByTime(50)
        await flush()
        await consume(target)
        sample('matched')
        expect(recordPrewarmSimulationMock).toHaveBeenCalledWith(
            expect.objectContaining({ headStableMs: 50 }),
        )
    })
    it('marks a still-pending first take ambiguous when another hook arrives', async () => {
        let resolve!: (value: PassThrough) => void
        streamViaYtDlpMock.mockReturnValueOnce(
            new Promise((done) => {
                resolve = done
            }),
        )
        await prepare()
        const pending = consume(target)
        rememberPrewarmConsumer(target, q)
        takePrewarmConsumer(target)
        resolve(new PassThrough())
        await pending
        sample('ambiguous')
    })
    it('marks duplicate stream hooks for one occurrence ambiguous', async () => {
        await prepare()
        rememberPrewarmConsumer(target, q)
        await consume(target)
        sample('ambiguous')
    })
    it('marks repeated occurrences of the same Track instance ambiguous after removal of the first', async () => {
        tail = [target, { ...target }]
        await prepare()
        tail.shift()
        recheckPrewarmHead(q)
        head = tail.shift()
        await consume(target)
        sample('ambiguous')
    })
    it('remembers ambiguity when a duplicate is added and then removed', async () => {
        await prepare()
        tail = [target]
        recheckPrewarmHead(q)
        tail = []
        recheckPrewarmHead(q)
        head = undefined
        await consume(target)
        sample('ambiguous')
    })
    it('allows normal dispatch before onBeforeCreateStream observes the Track', async () => {
        await prepare()
        head = undefined
        await consume(target)
        sample('matched')
    })
    it('invalidates a target whose head moved away and then back', async () => {
        await prepare()
        head = { ...target }
        recheckPrewarmHead(q)
        head = target
        recheckPrewarmHead(q)
        await consume(target)
        sample('stale_generation')
    })
    it('revalidates the target after an asynchronous Spotify cache lookup', async () => {
        const spotify = {
            url: 'https://open.spotify.com/track/id',
            source: 'spotify',
        }
        head = spotify
        let resolve!: (value: unknown) => void
        getSpotifySourceMock.mockReturnValueOnce(
            new Promise((done) => {
                resolve = done
            }),
        )
        await prepare()
        head = target
        resolve({ source: 'youtube', id: 'abc' })
        await flush()
        head = spotify
        await consume(spotify)
        sample('stale_generation')
    })
    it('marks an earlier generation stale upon cancellation', async () => {
        await prepare()
        invalidatePrewarm(q)
        await consume(target)
        sample('stale_generation')
    })
    it('marks a stream stale if a cancellation arrives while the take waits', async () => {
        let resolve!: (value: PassThrough) => void
        streamViaYtDlpMock.mockReturnValueOnce(
            new Promise((done) => {
                resolve = done
            }),
        )
        await prepare()
        const pending = consume(target)
        invalidatePrewarm(q)
        resolve(new PassThrough())
        await pending
        sample('stale_generation')
    })
    it('marks an earlier play stale when another starts', async () => {
        await prepare()
        beginPrewarmGeneration(q)
        await consume(target)
        sample('stale_generation')
    })
    it('does not emit a sample if the taken stream has closed', async () => {
        const closed = new PassThrough()
        closed.destroy()
        streamViaYtDlpMock.mockResolvedValueOnce(closed)
        await prepare()
        await expect(consume(target)).rejects.toThrow('prewarmed stream closed')
        expect(recordPrewarmSimulationMock).not.toHaveBeenCalled()
    })
})
