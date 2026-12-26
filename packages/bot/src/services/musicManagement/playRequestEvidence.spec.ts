import type { Track, SearchResult } from 'discord-player'
import { getPrismaClient } from '@lucky/shared/utils'
import {
    beginRequest,
    bindResult,
    bindTracks,
    pendingRequest,
    observeStart,
    restoreRequest,
    copyRequest,
} from './playRequestEvidence'

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: jest.fn(),
    warnLog: jest.fn(),
}))
const write = jest.fn()
const track = (isAutoplay = false) =>
    ({ metadata: { isAutoplay } }) as unknown as Track
beforeEach(() => {
    write.mockReset().mockResolvedValue(1)
    jest.mocked(getPrismaClient).mockReturnValue({
        $executeRaw: write,
    } as never)
})

it('separates admission from start and deduplicates playlist Tracks and loops', async () => {
    const owner = {}
    const a = track(),
        b = track()
    beginRequest(owner, 'g', 'play', 100)
    bindTracks(owner, [a, b])
    const request = pendingRequest(a)
    expect(request).toEqual({
        key: expect.any(String),
        source: 'play',
        requestedAt: 100,
    })
    expect(write).toHaveBeenCalledWith(
        expect.any(Array),
        request?.key,
        'g',
        'play',
        new Date(100),
        null,
    )
    await observeStart('g', b, false, 300)
    await observeStart('g', a, false, 400)
    await observeStart('g', b, false, 500)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(
        expect.any(Array),
        request?.key,
        'g',
        'play',
        new Date(100),
        new Date(300),
    )
})

it('carries the same key across fallback, recovery and a JSON queue snapshot', async () => {
    const owner = {}
    const a = track(),
        b = track(),
        c = track(),
        restored = track()
    beginRequest(owner, 'g', 'web_play', 120)
    bindTracks(owner, [a])
    bindTracks(owner, [b])
    copyRequest(b, c)
    const snapshot = JSON.parse(JSON.stringify(pendingRequest(c)))
    restoreRequest('g', restored, snapshot)
    expect(pendingRequest(restored)).toEqual(pendingRequest(a))
    await observeStart('g', restored, false, 410)
    expect(write).toHaveBeenLastCalledWith(
        expect.any(Array),
        pendingRequest(a)?.key,
        'g',
        'web_play',
        new Date(120),
        new Date(410),
    )
})

it('rejects autoplay, resume, another Guild, early or unbound starts', async () => {
    const owner = {}
    beginRequest(owner, 'g', 'artist', 100)
    const a = track(true),
        b = track(),
        c = track()
    bindTracks(owner, [a, b, c])
    await observeStart('g', a, false, 300)
    await observeStart('g', b, true, 300)
    await observeStart('g', b, false, 310)
    await observeStart('other', c, false, 300)
    await observeStart('g', c, false, 50)
    await observeStart('g', track(), false, 300)
    expect(write).toHaveBeenCalledTimes(1)
})

it('isolates storage failures from playback', async () => {
    write.mockRejectedValue(new Error('offline'))
    const owner = {},
        a = track()
    beginRequest(owner, 'g', 'play', 100)
    bindTracks(owner, [a])
    await expect(observeStart('g', a, false, 310)).resolves.toBeUndefined()
    expect(write).toHaveBeenCalledTimes(2)
})

it('links only the selected hit or the actual playlist supplied to the queue', () => {
    const owner = {}
    beginRequest(owner, 'g', 'play', 100)
    const chosen = track()
    const ignored = track()
    const album = track()
    const last = track()
    bindResult(owner, { tracks: [chosen, ignored] } as SearchResult)
    bindResult(owner, {
        tracks: [ignored],
        playlist: { tracks: [album, last] },
    } as SearchResult)
    expect(pendingRequest(chosen)).toBeDefined()
    expect(pendingRequest(ignored)).toBeUndefined()
    expect(pendingRequest(album)).toEqual(pendingRequest(chosen))
    expect(pendingRequest(last)).toEqual(pendingRequest(chosen))
})
