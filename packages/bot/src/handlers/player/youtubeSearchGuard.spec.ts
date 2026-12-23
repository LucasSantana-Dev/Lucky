const warnLogMock = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    debugLog: jest.fn(),
}))

import { QueryType } from 'discord-player'
import type { BaseExtractor } from 'discord-player'
import {
    YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
    guardYoutubeSearch,
} from './youtubeSearchGuard'
import {
    YOUTUBE_STALL_COOLDOWN_MS,
    isYoutubeSearchStalled,
    resetYoutubeSearchBreakerForTests,
} from '../../services/musicRecommendation/autoplay/youtubeSearchBreaker'

const answer = { playlist: null, tracks: [] }
const text = { type: QueryType.YOUTUBE_SEARCH } as never
const never = () => new Promise<never>(() => undefined)

function guarded(handle: jest.Mock): BaseExtractor {
    const extractor = { handle } as unknown as BaseExtractor
    guardYoutubeSearch(extractor)
    return extractor
}

/** Runs one search that YouTube never answers, up to the ceiling. */
async function hang(extractor: BaseExtractor): Promise<unknown> {
    const ending = extractor.handle('song', text).catch((e: unknown) => e)
    await jest.advanceTimersByTimeAsync(YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS)
    return ending
}

describe('guardYoutubeSearch', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        warnLogMock.mockClear()
        resetYoutubeSearchBreakerForTests()
    })
    afterEach(() => jest.useRealTimers())

    it('returns a search that answers in time', async () => {
        const handle = jest.fn().mockResolvedValue(answer)
        await expect(guarded(handle).handle('song', text)).resolves.toBe(answer)
        expect(handle).toHaveBeenCalledWith('song', text)
    })

    it('gives up on a silent search instead of waiting for it', async () => {
        const error = await hang(guarded(jest.fn(never)))
        expect(String(error)).toContain('timed out')
    })

    it('stops asking after three silent searches, and asks again later', async () => {
        const handle = jest.fn(never)
        const extractor = guarded(handle)
        for (let i = 0; i < 3; i++) await hang(extractor)
        expect(isYoutubeSearchStalled()).toBe(true)

        await expect(extractor.handle('song', text)).rejects.toThrow(
            'not asked',
        )
        expect(handle).toHaveBeenCalledTimes(3)

        await jest.advanceTimersByTimeAsync(YOUTUBE_STALL_COOLDOWN_MS)
        handle.mockResolvedValueOnce(answer as never)
        await expect(extractor.handle('song', text)).resolves.toBe(answer)
    })

    it('never cuts or skips a link', async () => {
        const handle = jest.fn(never)
        const extractor = guarded(handle)
        for (let i = 0; i < 3; i++) await hang(extractor)

        let settled = false
        const track = (p: Promise<unknown>) =>
            void p.then(
                () => (settled = true),
                () => (settled = true),
            )
        track(extractor.handle('https://youtu.be/x', text))
        track(
            extractor.handle('PL1', {
                type: QueryType.YOUTUBE_PLAYLIST,
            } as never),
        )
        await jest.advanceTimersByTimeAsync(
            YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS * 5,
        )
        expect(handle).toHaveBeenCalledTimes(5)
        expect(settled).toBe(false)
    })

    it('logs why a search given up on ended', async () => {
        let fail: (error: Error) => void = () => undefined
        const extractor = guarded(
            jest.fn(() => new Promise<never>((_, reject) => (fail = reject))),
        )
        await hang(extractor)
        await jest.advanceTimersByTimeAsync(6_000)
        fail(
            Object.assign(new TypeError('fetch failed'), {
                cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
            }),
        )
        await jest.advanceTimersByTimeAsync(0)
        expect(warnLogMock).toHaveBeenCalledWith({
            message: 'YouTube search: a search given up on has ended',
            data: {
                outcome: 'failed',
                ms: 10_000,
                error: 'TypeError: fetch failed',
                code: 'UND_ERR_CONNECT_TIMEOUT',
            },
        })
    })
})
