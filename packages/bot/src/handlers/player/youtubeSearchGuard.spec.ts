const warnLogMock = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    infoLog: jest.fn(),
    debugLog: jest.fn(),
}))
const renewMock = jest.fn()
jest.mock('./youtubeiSearch', () => ({
    renewYoutubeSession: () => renewMock(),
}))

import { QueryType } from 'discord-player'
import type { BaseExtractor } from 'discord-player'
import {
    YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
    guardYoutubeSearch,
} from './youtubeSearchGuard'
import {
    YOUTUBE_FIRST_CHECK_MS,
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
        renewMock.mockReset().mockResolvedValue(undefined)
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

    it('stops asking after three silent searches until a check in the background is answered', async () => {
        const handle = jest.fn(never)
        const extractor = guarded(handle)
        for (let i = 0; i < 3; i++) await hang(extractor)
        expect(isYoutubeSearchStalled()).toBe(true)

        await expect(extractor.handle('song', text)).rejects.toThrow(
            'not asked',
        )
        expect(handle).toHaveBeenCalledTimes(3)

        // Still blocked on the first check: people keep skipping YouTube.
        await jest.advanceTimersByTimeAsync(
            YOUTUBE_FIRST_CHECK_MS + YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
        )
        expect(handle).toHaveBeenCalledTimes(4)
        expect(handle).toHaveBeenLastCalledWith('song', text)
        expect(isYoutubeSearchStalled()).toBe(true)

        handle.mockResolvedValue(answer as never)
        await jest.advanceTimersByTimeAsync(YOUTUBE_STALL_COOLDOWN_MS)
        expect(handle).toHaveBeenCalledTimes(5)
        expect(isYoutubeSearchStalled()).toBe(false)
        await expect(extractor.handle('song', text)).resolves.toBe(answer)

        // Nothing left running once YouTube is back.
        expect(jest.getTimerCount()).toBe(0)
    })

    it('checks as a new visitor, and still checks when it cannot be one', async () => {
        const order: string[] = []
        renewMock.mockImplementation(async () => void order.push('renew'))
        const handle = jest.fn(() => {
            order.push('search')
            return never()
        })
        const extractor = guarded(handle)
        for (let i = 0; i < 3; i++) await hang(extractor)
        expect(renewMock).not.toHaveBeenCalled()

        order.length = 0
        await jest.advanceTimersByTimeAsync(
            YOUTUBE_FIRST_CHECK_MS + YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
        )
        expect(order).toEqual(['renew', 'search'])

        // Refused, then silent: the search is asked either way.
        renewMock.mockRejectedValue(new Error('403'))
        await jest.advanceTimersByTimeAsync(
            YOUTUBE_STALL_COOLDOWN_MS + YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
        )
        expect(handle).toHaveBeenCalledTimes(5)
        renewMock.mockImplementation(never)
        handle.mockResolvedValue(answer as never)
        await jest.advanceTimersByTimeAsync(
            YOUTUBE_STALL_COOLDOWN_MS + YOUTUBE_EXTRACTOR_SEARCH_TIMEOUT_MS,
        )
        expect(handle).toHaveBeenCalledTimes(6)
        expect(isYoutubeSearchStalled()).toBe(false)
    })

    it('counts a quick 403 as a block, and any other error as an answer', async () => {
        const refuse = (status: number) =>
            new Error(`Request to x failed with status code ${status}`)
        const handle = jest.fn().mockRejectedValue(refuse(500))
        const extractor = guarded(handle)
        const ask = () => extractor.handle('song', text).catch(() => undefined)
        for (let i = 0; i < 3; i++) await ask()
        expect(isYoutubeSearchStalled()).toBe(false)

        handle.mockRejectedValue(refuse(403))
        for (let i = 0; i < 3; i++) await ask()
        expect(isYoutubeSearchStalled()).toBe(true)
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
        // Three searches, two links and the first check in the background.
        expect(handle).toHaveBeenCalledTimes(6)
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
