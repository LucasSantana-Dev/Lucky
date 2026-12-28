import { PassThrough } from 'node:stream'
import { streamSpotifyTrackViaBridge } from './resilientStreamBridge'
import { pickYouTubeCandidate } from './youtubeSearchMatcher'
import { prefetchSpotifyTrack } from './spotifyPrefetch'
import { getSpotifySource, setSpotifySource } from './spotifySourceCache'
import {
    scheduleNextTrackPrewarm,
    resetPrewarmForTests,
} from './nextTrackPrewarm'

const mockGet = jest.fn()
const mockSet = jest.fn()
const mockSearch = jest.fn()
const mockStream = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    redisClient: {
        get: (key: string) => mockGet(key),
        set: (...args: unknown[]) => mockSet(...args),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    errorLog: jest.fn(),
}))
jest.mock('./youtubeSearch', () => ({
    searchYouTubeCandidates: () => mockSearch(),
}))
jest.mock('./ytdlpProcess', () => ({
    streamViaYtDlp: (url: string) => mockStream(url),
}))
jest.mock('./soundcloudMatcher', () => ({
    resolveViaSoundCloud: async () => {
        throw new Error('no match')
    },
}))
jest.mock('../../services/musicManagement/search/providerHealth', () => ({
    providerHealthService: { isAvailable: () => true },
}))
jest.mock('../../utils/monitoring/sentry', () => ({
    addBreadcrumb: jest.fn(),
    captureMessage: jest.fn(),
    safeUrlOrigin: jest.fn(),
    scrubUrls: jest.fn(),
}))
jest.mock('./ytdlpBlockBreaker', () => ({
    isYtDlpBlocked: () => false,
    classifyYtDlpFailure: () => 'other',
    recordYtDlpFailure: jest.fn(),
    recordYtDlpSuccess: jest.fn(),
}))

const url = 'https://open.spotify.com/track/4VZ6LDOzrd1S5vVidB2WlI'
const isrc = 'ZZABC2600001'
const track = () => ({
    source: 'spotify' as const,
    url,
    title: 'Makka',
    author: 'Yuyoyuppe',
    sourceTitle: 'Makka',
    duration: '2:49',
    metadata: { isrc },
    setMetadata: jest.fn(),
})
const wrong = {
    id: 'tKuDuzjtseg',
    title: 'fakemink, Ecco2k & Mechatok - MAKKA [Lyrics / AMV]',
    channel: 'Biteki びてき',
    durationSec: 181,
}
const right = {
    id: 'correct',
    title: 'Makka',
    channel: 'Yuyoyuppe - Topic',
    durationSec: 169,
}
const poisoned = {
    source: 'youtube' as const,
    id: wrong.id,
    matchedDurationSec: 181,
    method: 'prefetch-ytdlp-search',
}

beforeEach(() => {
    jest.resetAllMocks()
    mockGet.mockResolvedValue(null)
    mockSet.mockResolvedValue(undefined)
    mockSearch.mockResolvedValue({ candidates: [wrong], via: 'yt-dlp' })
    mockStream.mockImplementation(async () => new PassThrough())
})

it('keeps conflicting credits out of ranked and both last resorts', () => {
    for (const candidate of [
        wrong,
        { ...wrong, durationSec: 169 },
        { ...wrong, channel: right.channel, durationSec: 198 },
    ]) {
        const { pick, ranked, rejected } = pickYouTubeCandidate(track(), [
            candidate,
        ])
        expect(pick).toBeNull()
        expect(ranked).toEqual([])
        expect(rejected[0].reason).toBe('artist')
    }
})

it('does not prefetch the different recording', async () => {
    await prefetchSpotifyTrack(track())
    expect(mockSearch).toHaveBeenCalledTimes(1)
    expect(mockSet).not.toHaveBeenCalled()
})

it('never streams the conflicting runner-up after the correct upload fails', async () => {
    mockSearch.mockResolvedValue({ candidates: [wrong, right], via: 'yt-dlp' })
    mockStream.mockImplementation(async (u: string) => {
        if (u.endsWith(right.id)) throw new Error('Video unavailable')
        return new PassThrough()
    })
    await expect(streamSpotifyTrackViaBridge(track())).rejects.toThrow(
        'Bridge exhausted',
    )
    expect(mockStream).toHaveBeenCalledWith(expect.stringContaining(right.id))
    expect(mockStream).not.toHaveBeenCalledWith(
        expect.stringContaining(wrong.id),
    )
    expect(mockSet).not.toHaveBeenCalled()
})

it('bypasses a URL hit on Redis and L1 without a negative write', async () => {
    const shared = url + '?si=share'
    mockGet.mockResolvedValue(JSON.stringify(poisoned))
    const first = await getSpotifySource(shared)
    const second = await getSpotifySource(shared)
    expect([first, second]).toEqual([null, null])
    expect(mockSet).not.toHaveBeenCalled()
})

it('rechecks the ISRC and URL in L1 before prewarm and playback', async () => {
    jest.useFakeTimers()
    try {
        const next = track()
        await setSpotifySource(url, poisoned, isrc)
        mockSet.mockClear()
        scheduleNextTrackPrewarm(
            { guild: { id: 'fixture' }, tracks: { at: () => next } },
            { durationMS: 20000 },
        )
        await jest.advanceTimersByTimeAsync(20000)
        expect(mockSearch).toHaveBeenCalled()
        expect(mockStream).not.toHaveBeenCalled()
        await expect(streamSpotifyTrackViaBridge(next)).rejects.toThrow(
            'Bridge exhausted',
        )
        expect(mockStream).not.toHaveBeenCalled()
        expect(mockSet).not.toHaveBeenCalled()
        await setSpotifySource(url, { ...poisoned, id: right.id })
        expect(await getSpotifySource(url, isrc)).toMatchObject({
            id: right.id,
        })
        const other = 'https://open.spotify.com/track/other'
        await setSpotifySource(other, poisoned)
        expect(await getSpotifySource(other)).toEqual(poisoned)
    } finally {
        resetPrewarmForTests()
        jest.useRealTimers()
    }
})

it('does not turn an artist conflict into a negative when replacing a stale hit', async () => {
    const stale = {
        ...track(),
        url: url + '?edition=stale',
        metadata: { isrc: 'ZZABC2600002' },
    }
    await setSpotifySource(
        stale.url,
        { ...poisoned, id: 'unavailable' },
        stale.metadata.isrc,
    )
    mockSet.mockClear()
    mockStream.mockRejectedValue(new Error('Video unavailable'))
    await expect(streamSpotifyTrackViaBridge(stale)).rejects.toThrow(
        'Bridge exhausted',
    )
    expect(mockSearch).toHaveBeenCalled()
    expect(mockSet).not.toHaveBeenCalled()
})
