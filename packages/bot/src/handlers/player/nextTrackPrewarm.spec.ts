import { PassThrough } from 'node:stream'

const streamViaYtDlpMock = jest.fn()
const getSpotifySourceMock = jest.fn()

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
} from './nextTrackPrewarm'

const YT = 'https://www.youtube.com/watch?v=abc'

function queue(next?: { url?: string; source?: string }, guildId = 'g1') {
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

        it('logs a track with no usable duration', () => {
            scheduleNextTrackPrewarm(queue({ url: YT }), { durationMS: 0 })
            expect(reasons()).toEqual(['unknown-or-short-duration'])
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
