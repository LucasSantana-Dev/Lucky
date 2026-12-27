import {
    captureSourceAudioQuality,
    takeSourceAudioQuality,
} from './sourceAudioQuality'
import { readFile } from 'node:fs/promises'
jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }))
import { partial } from '../../../tests/utils/partial.js'
import { EventEmitter } from 'events'
import { PassThrough } from 'node:stream'

// --- mocks (declared before imports) ---
const mockStreamViaSoundCloud = jest.fn()
const mockCleanTitle = jest.fn()
const mockCleanAuthor = jest.fn()
const mockCleanSearchQuery = jest.fn()
const mockExtractSongCore = jest.fn()
const mockIsAvailable = jest.fn()
const mockDebugLog = jest.fn()
const mockInfoLog = jest.fn()
const mockWarnLog = jest.fn()
const mockAddBreadcrumb = jest.fn()
const mockCaptureMessage = jest.fn()
const mockStreamViaYtDlp = jest.fn()
const mockSearchYtDlpCandidates = jest.fn()
const mockStampFallbackStage = jest.fn()
const mockObserve = jest.fn()
const mockSpotifyCacheInc = jest.fn()
const mockRescuedInc = jest.fn()
const mockGetSpotifySource = jest.fn()
const mockSetSpotifySource = jest.fn()
const mockSetSpotifySourceNegative = jest.fn()
const mockRecordPrewarmSimulation = jest.fn()
jest.mock('./prewarmSimulation', () => ({
    PREWARM_LEAD_MS: 15_000,
    PREWARM_MAX_AGE_MS: 25_000,
    recordPrewarmSimulation: (...args: unknown[]) =>
        mockRecordPrewarmSimulation(...args),
}))

jest.mock('../../utils/monitoring/prometheus', () => ({
    playStageSeconds: { observe: (...args: unknown[]) => mockObserve(...args) },
    spotifyCacheTotal: {
        inc: (...args: unknown[]) => mockSpotifyCacheInc(...args),
    },
    playRescuedTotal: { inc: (...args: unknown[]) => mockRescuedInc(...args) },
}))

const NEGATIVE_SENTINEL = '__negative__'
jest.mock('./spotifySourceCache', () => ({
    getSpotifySource: (...args: unknown[]) => mockGetSpotifySource(...args),
    setSpotifySource: (...args: unknown[]) => mockSetSpotifySource(...args),
    setSpotifySourceNegative: (...args: unknown[]) =>
        mockSetSpotifySourceNegative(...args),
    isNegativeEntry: (v: unknown) => v === NEGATIVE_SENTINEL,
}))

// The bridge calls resolveViaSoundCloud; tests drive its stream through
// mockStreamViaSoundCloud and its match through mockSoundCloudMatch.
const mockSoundCloudMatch = jest.fn(() => ({
    id: 'https://soundcloud.com/test-artist/test-track',
    durationSec: 210,
}))
const mockStreamSoundCloudTrack = jest.fn()
jest.mock('./soundcloudMatcher', () => ({
    // The real resolver throws when nothing matches; an unconfigured mock
    // must not look like a SoundCloud hit now that SoundCloud races yt-dlp.
    resolveViaSoundCloud: async (...args: unknown[]) => {
        const stream = await mockStreamViaSoundCloud(...args)
        if (!stream) throw new Error('no SoundCloud match')
        return { stream, match: mockSoundCloudMatch() }
    },
    streamSoundCloudTrack: (...args: unknown[]) =>
        mockStreamSoundCloudTrack(...args),
}))
const mockEnsureSpotifyIsrc = jest.fn()
jest.mock('./spotifyIsrc', () => ({
    ensureSpotifyIsrc: (...args: unknown[]) => mockEnsureSpotifyIsrc(...args),
    trackIsrc: (track: { metadata?: unknown }) =>
        (track.metadata as { isrc?: string } | null)?.isrc ?? null,
}))
const mockSoundCloudSearch = jest.fn()
jest.mock('play-dl', () => ({
    search: (...args: unknown[]) => mockSoundCloudSearch(...args),
}))
jest.mock('../../utils/music/searchQueryCleaner', () => ({
    ...jest.requireActual<
        typeof import('../../utils/music/searchQueryCleaner')
    >('../../utils/music/searchQueryCleaner'),
    cleanTitle: (...args: unknown[]) => mockCleanTitle(...args),
    cleanAuthor: (...args: unknown[]) => mockCleanAuthor(...args),
    cleanSearchQuery: (...args: unknown[]) => mockCleanSearchQuery(...args),
    extractSongCore: (...args: unknown[]) => mockExtractSongCore(...args),
}))
jest.mock('../../services/musicManagement/search/providerHealth', () => ({
    providerHealthService: {
        isAvailable: (...args: unknown[]) => mockIsAvailable(...args),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => mockDebugLog(...args),
    infoLog: (...args: unknown[]) => mockInfoLog(...args),
    warnLog: (...args: unknown[]) => mockWarnLog(...args),
    errorLog: jest.fn(),
}))
jest.mock('../../utils/monitoring/sentry', () => ({
    addBreadcrumb: (...args: unknown[]) => mockAddBreadcrumb(...args),
    captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
    safeUrlOrigin: (url: unknown) => {
        if (typeof url !== 'string') return 'invalid-url'
        try {
            return new URL(url).origin
        } catch {
            return 'invalid-url'
        }
    },
    scrubUrls: (text: string) =>
        text.replace(/https?:\/\/[^\s"'<>]+/g, (m: string) => {
            try {
                return new URL(m).origin
            } catch {
                return 'invalid-url'
            }
        }),
}))
// The yt-dlp search stays the one under test here: the youtubei-first
// search has its own spec (youtubeSearch.spec.ts).
jest.mock('./youtubeSearch', () => ({
    searchYouTubeCandidates: (query: string) =>
        Promise.resolve(mockSearchYtDlpCandidates(query)).then(
            (candidates: unknown) => ({ candidates, via: 'yt-dlp' }),
        ),
}))
jest.mock('./ytdlpProcess', () => ({
    streamViaYtDlp: (...args: unknown[]) => mockStreamViaYtDlp(...args),
    searchYtDlpCandidates: (...args: unknown[]) =>
        mockSearchYtDlpCandidates(...args),
}))
const mockClearBridgeStamps = jest.fn()
jest.mock('./streamFallbackState', () => ({
    stampFallbackStage: (...args: unknown[]) => mockStampFallbackStage(...args),
    clearBridgeStamps: (...args: unknown[]) => mockClearBridgeStamps(...args),
}))
const mockIsYtDlpBlocked = jest.fn(() => false)
const mockRecordYtDlpFailure = jest.fn()
const mockRecordYtDlpSuccess = jest.fn()
jest.mock('./ytdlpBlockBreaker', () => ({
    classifyYtDlpFailure: (error: unknown) =>
        (
            jest.requireActual('./ytdlpBlockBreaker') as {
                classifyYtDlpFailure: (e: unknown) => string
            }
        ).classifyYtDlpFailure(error),
    getBreakerEpisode: () => 1,
    claimBreakerEpisodeReport: (episode: number) =>
        (
            jest.requireActual('./ytdlpBlockBreaker') as {
                claimBreakerEpisodeReport: (e: number) => boolean
            }
        ).claimBreakerEpisodeReport(episode),
    isYtDlpBlocked: () => mockIsYtDlpBlocked(),
    recordYtDlpFailure: (...args: unknown[]) => mockRecordYtDlpFailure(...args),
    recordYtDlpSuccess: () => mockRecordYtDlpSuccess(),
}))

import { isReportedBridgeExhausted } from './bridgeExhaustedError'
import {
    beginPrewarmGeneration,
    rememberPrewarmConsumer,
} from './prewarmIdentity'
import {
    resetPrewarmForTests,
    scheduleNextTrackPrewarm,
} from './nextTrackPrewarm'
import { runAsPlayProbe } from './probeContext'
import { RaceLostError } from './bridgeRace'
import {
    createResilientStream,
    streamSpotifyTrackViaBridge,
} from './resilientStreamBridge'

// Suite-wide: every test starts as a Spotify cache miss unless it says
// otherwise. clearAllMocks in the describe-level hooks keeps this default.
beforeEach(() => {
    // yt-dlp and SoundCloud race (#2871): a SoundCloud stream left over from
    // an earlier test would win against the yt-dlp stage under test.
    mockStreamViaSoundCloud.mockReset()
    mockGetSpotifySource.mockResolvedValue(null)
    mockEnsureSpotifyIsrc.mockResolvedValue(null)
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrack(
    overrides: {
        title?: string
        author?: string
        duration?: string
        url?: string
    } = {},
) {
    let metadata: unknown = null
    return {
        title: overrides.title ?? 'Test Track',
        author: overrides.author ?? 'Test Artist',
        duration: overrides.duration ?? '3:30',
        url: overrides.url ?? 'https://www.youtube.com/watch?v=abc123',
        // Mirrors discord-player's Track: metadata is a getter-only property
        // backed by private state, mutated only via setMetadata(). A direct
        // `track.metadata = x` assignment throws in real usage.
        get metadata() {
            return metadata
        },
        setMetadata(m: unknown) {
            metadata = m
        },
    }
}

const fakeStream = Object.assign(new EventEmitter(), {
    destroy: jest.fn(),
}) as any

// SoundCloud answers only after the other race arm has settled.
const soundCloudAnswersLate = (stream: unknown = fakeStream) =>
    mockStreamViaSoundCloud.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve(stream), 30)),
    )

// A search hit that passes validation for makeTrack()'s defaults.
function hit(
    overrides: Partial<{
        id: string
        title: string
        channel: string
        durationSec: number | null
    }> = {},
) {
    return {
        id: 'vid123',
        title: 'Test Track',
        channel: 'Test Artist - Topic',
        durationSec: 210,
        ...overrides,
    }
}

// The Spotify search stage lists hits, then streams the chosen video URL.
function searchStreams() {
    mockSearchYtDlpCandidates.mockResolvedValue([hit()])
    mockStreamViaYtDlp.mockResolvedValue(fakeStream)
}

// ---------------------------------------------------------------------------
// createResilientStream — fallback chain + Sentry instrumentation
// ---------------------------------------------------------------------------

describe('createResilientStream', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
    })

    describe('prewarm consumer identity', () => {
        beforeEach(() => {
            jest.useFakeTimers()
            resetPrewarmForTests()
        })
        afterEach(() => {
            resetPrewarmForTests()
            jest.useRealTimers()
        })

        it.each(['youtube', 'spotify'] as const)(
            'carries the actual %s Track and queue through the bridge take',
            async (source) => {
                const track = Object.assign(
                    makeTrack({
                        url:
                            source === 'spotify'
                                ? 'https://open.spotify.com/track/1'
                                : 'https://www.youtube.com/watch?v=abc123',
                    }),
                    { source },
                )
                if (source === 'spotify')
                    mockGetSpotifySource.mockResolvedValue({
                        source: 'youtube',
                        id: 'abc123',
                        method: 'ytdlp-search',
                    })
                const tracks = [track]
                const queue = {
                    guild: { id: 'g1' },
                    tracks: {
                        at: (i: number) => tracks[i],
                        toArray: () => [...tracks],
                    },
                }
                const primed = new PassThrough()
                jest.mocked(readFile).mockResolvedValueOnce(
                    'opus|128.64|48000\n',
                )
                await captureSourceAudioQuality(primed, 'temp')
                mockStreamViaYtDlp.mockResolvedValueOnce(primed)
                const generation = beginPrewarmGeneration(queue)
                jest.advanceTimersByTime(300)
                scheduleNextTrackPrewarm(
                    queue,
                    { durationMS: 20_000 },
                    generation,
                )
                await jest.advanceTimersByTimeAsync(5_000)
                tracks.shift()
                rememberPrewarmConsumer(track, queue)
                await expect(createResilientStream(track)).resolves.toBe(primed)
                expect(takeSourceAudioQuality(track)).toEqual({
                    sourceCodec: 'opus',
                    sourceBitrateKbps: 128.64,
                    sourceSampleRateHz: 48000,
                })
                expect(takeSourceAudioQuality(track).sourceCodec).toBeNull()
                expect(mockStreamViaYtDlp).toHaveBeenCalledTimes(1)
                expect(mockRecordPrewarmSimulation).toHaveBeenCalledTimes(1)
                expect(mockRecordPrewarmSimulation).toHaveBeenCalledWith(
                    expect.objectContaining({
                        identity: 'matched',
                        delayMs: 300,
                        durationMs: 20_000,
                    }),
                )
            },
        )
    })

    it('gives a song without a length the one yt-dlp reports', async () => {
        const track = Object.assign(
            makeTrack({ url: 'https://www.youtube.com/watch?v=abc123' }),
            { duration: '00:00', durationMS: 0 },
        )
        const stream = new PassThrough()
        jest.mocked(readFile).mockResolvedValueOnce('opus|128|48000|213\n')
        await captureSourceAudioQuality(stream, 'temp')
        mockStreamViaYtDlp.mockResolvedValueOnce(stream)

        await createResilientStream(track)
        await new Promise((resolve) => setImmediate(resolve))

        expect(track.duration).toBe('03:33')
    })

    describe('play stage telemetry', () => {
        const stageCalls = () =>
            mockObserve.mock.calls.map(
                (c) => c[0] as { stage: string; outcome: string },
            )

        it('observes ytdlp_url ok and bridge_total ok on success', async () => {
            mockStreamViaYtDlp.mockResolvedValue(fakeStream)
            await createResilientStream(makeTrack({ url: 'https://y/ok' }))
            expect(stageCalls()).toEqual([
                { stage: 'ytdlp_url', outcome: 'ok' },
                { stage: 'soundcloud_full', outcome: 'fail' },
                { stage: 'bridge_total', outcome: 'ok' },
            ])
            for (const call of mockObserve.mock.calls) {
                expect(typeof call[1]).toBe('number')
                expect(call[1]).toBeGreaterThanOrEqual(0)
            }
        })

        it('observes ytdlp_url fail then soundcloud ok', async () => {
            mockStreamViaYtDlp.mockRejectedValue(new Error('boom'))
            mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
            await createResilientStream(makeTrack({ url: 'https://y/fb' }))
            expect(stageCalls()).toEqual([
                { stage: 'ytdlp_url', outcome: 'fail' },
                { stage: 'soundcloud_full', outcome: 'ok' },
                { stage: 'bridge_total', outcome: 'ok' },
            ])
        })

        it('observes ytdlp_search for Spotify tracks', async () => {
            searchStreams()
            await createResilientStream(
                makeTrack({ url: 'https://open.spotify.com/track/1' }),
            )
            expect(stageCalls()).toEqual([
                { stage: 'soundcloud_full', outcome: 'fail' },
                { stage: 'ytdlp_search', outcome: 'ok' },
                { stage: 'soundcloud_title', outcome: 'fail' },
                { stage: 'bridge_total', outcome: 'ok' },
            ])
        })

        it('observes failures for every stage when all stages exhaust', async () => {
            mockExtractSongCore.mockReturnValue('Core')
            mockStreamViaYtDlp.mockRejectedValue(new Error('yt fail'))
            mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))
            await expect(
                createResilientStream(makeTrack({ url: 'https://y/dead' })),
            ).rejects.toThrow('Bridge exhausted')
            const calls = stageCalls()
            expect(calls[0]).toEqual({ stage: 'ytdlp_url', outcome: 'fail' })
            expect(calls.at(-1)).toEqual({
                stage: 'bridge_total',
                outcome: 'fail',
            })
            expect(calls.map((x) => x.stage)).toEqual([
                'ytdlp_url',
                'soundcloud_full',
                'soundcloud_title',
                'soundcloud_core',
                'bridge_total',
            ])
            expect(calls.every((x) => x.outcome === 'fail')).toBe(true)
        })

        it('adds durationMs to the exhausted warning after the core failure', async () => {
            mockExtractSongCore.mockReturnValue('Core')
            mockStreamViaYtDlp.mockRejectedValue(new Error('yt fail'))
            mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))
            await expect(
                createResilientStream(makeTrack({ url: 'https://y/core' })),
            ).rejects.toThrow('Bridge exhausted')
            const exhausted = mockWarnLog.mock.calls
                .map((c) => c[0] as { message: string; data: any })
                .find((w) => w.message === 'Bridge: all stages exhausted')
            expect(exhausted?.data.durationMs).toBeGreaterThanOrEqual(0)
            expect(typeof exhausted?.data.durationMs).toBe('number')
        })

        it('adds durationMs to the bridge success log', async () => {
            mockStreamViaYtDlp.mockResolvedValue(fakeStream)
            await createResilientStream(makeTrack({ url: 'https://y/dur' }))
            const data = mockInfoLog.mock.calls.map(
                (c) => (c[0] as { data: { durationMs: number } }).data,
            )
            expect(data).toHaveLength(1)
            expect(data[0].durationMs).toBeGreaterThanOrEqual(0)
            expect(data[0]).not.toHaveProperty('pass')
        })

        it('does not break the bridge when the histogram throws', async () => {
            mockObserve.mockImplementation(() => {
                throw new Error('metrics down')
            })
            mockStreamViaYtDlp.mockResolvedValue(fakeStream)
            await expect(
                createResilientStream(makeTrack({ url: 'https://y/safe' })),
            ).resolves.toBe(fakeStream)
            mockObserve.mockReset()
        })
    })

    it('falls back to SoundCloud when yt-dlp fails', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        const result = await createResilientStream(makeTrack())
        expect(result).toBe(fakeStream)
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
    })

    it('throws Bridge exhausted when all stages fail', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        await expect(
            createResilientStream(makeTrack({ title: 'Some Song' })),
        ).rejects.toThrow('Bridge exhausted')
        // #1500: an unplayable track is an expected outcome — WARN, not
        // error->Sentry (which produced false "regression" alerts, LUCKY-2T).
        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Bridge: all stages exhausted',
            }),
        )
    })

    it('throws immediately when cleanedTitle is empty after yt-dlp fails', async () => {
        mockCleanTitle.mockReturnValue('')
        mockCleanAuthor.mockReturnValue('')
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        await expect(
            createResilientStream(makeTrack({ title: '' })),
        ).rejects.toThrow('Bridge exhausted: no stream for empty title')
        expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
    })

    it('captures breadcrumb on successful YouTube yt-dlp URL stream', async () => {
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)
        await createResilientStream(makeTrack())
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'YouTube stream resolved via yt-dlp',
            'music.youtube-extraction',
            'info',
        )
    })

    it('captures breadcrumb, not a Sentry event, on yt-dlp URL extraction failure', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp error'))
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        await createResilientStream(makeTrack())
        // Verify breadcrumb was called for failure with redacted URL (origin only)
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'YouTube extraction failed via yt-dlp URL',
            'music.youtube-extraction',
            'warning',
            expect.objectContaining({
                url: 'https://www.youtube.com', // redacted to origin
            }),
        )
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    it('scrubs a tokenized URL out of the yt-dlp error before it reaches Sentry', async () => {
        mockStreamViaYtDlp.mockRejectedValue(
            new Error(
                'ERROR: unable to download https://rr3---sn-abc.googlevideo.com/videoplayback?sig=SECRETTOKEN&expire=1',
            ),
        )
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        await createResilientStream(makeTrack())

        const bcCall = mockAddBreadcrumb.mock.calls.find(
            (c) => c[0] === 'YouTube extraction failed via yt-dlp URL',
        )
        expect(
            String((bcCall?.[3] as { error?: string })?.error),
        ).not.toContain('SECRETTOKEN')
    })

    it('captures breadcrumb on successful YouTube search stream for Spotify source', async () => {
        searchStreams()
        const track = makeTrack({
            url: 'https://open.spotify.com/track/123',
        })
        mockCleanSearchQuery.mockReturnValue('song name')
        await createResilientStream(track)
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'YouTube search stream resolved for Spotify source',
            'music.youtube-extraction',
            'info',
        )
    })

    it('captures breadcrumb, not a Sentry event, on YouTube search extraction failure for Spotify', async () => {
        mockSearchYtDlpCandidates.mockRejectedValue(new Error('yt-dlp error'))
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        const track = makeTrack({
            url: 'https://open.spotify.com/track/123',
        })
        mockCleanSearchQuery.mockReturnValue('song name')
        await createResilientStream(track)
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'YouTube extraction failed via search',
            'music.youtube-extraction',
            'warning',
            expect.any(Object),
        )
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    it('captures breadcrumb when SoundCloud circuit is open', async () => {
        mockIsAvailable.mockReturnValue(false)
        mockCleanTitle.mockReturnValue('Track Name')
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        await expect(createResilientStream(makeTrack())).rejects.toThrow(
            'Bridge exhausted',
        )
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'SoundCloud circuit open, skipping fallback',
            'music.youtube-extraction',
            'warning',
        )
    })

    it('captures exactly one message on exhausted all-fallback stages (with parentheticals)', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        mockCleanTitle.mockReturnValue('Song (Official) Mix')
        await expect(
            createResilientStream(makeTrack({ title: 'Song (Official) Mix' })),
        ).rejects.toThrow('Bridge exhausted')
        expect(mockCaptureMessage).toHaveBeenCalledWith(
            'YouTube extraction exhausted all fallback stages',
            'warning',
            expect.any(Object),
            expect.objectContaining({
                category: 'music.youtube-extraction',
                stage: 'all-exhausted',
                failure_class: 'other',
            }),
            ['youtube-extraction-exhausted', 'other'],
        )
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
    })

    it('captures exactly one message on exhausted all-fallback stages (no parentheticals)', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        mockCleanTitle.mockReturnValue('Simple Song Name')
        await expect(
            createResilientStream(makeTrack({ title: 'Simple Song Name' })),
        ).rejects.toThrow('Bridge exhausted')
        expect(mockCaptureMessage).toHaveBeenCalledWith(
            'YouTube extraction exhausted all fallback stages',
            'warning',
            expect.any(Object),
            expect.objectContaining({
                category: 'music.youtube-extraction',
                stage: 'all-exhausted',
                failure_class: 'other',
            }),
            ['youtube-extraction-exhausted', 'other'],
        )
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
    })
})

describe('Sentry events per play', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('Test Track Test Artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
    })

    it('sends no Sentry event when yt-dlp fails but SoundCloud succeeds', async () => {
        mockStreamViaYtDlp.mockRejectedValue(
            new Error('ERROR: HTTP Error 403: Forbidden'),
        )
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        await createResilientStream(makeTrack())
        expect(mockCaptureMessage).not.toHaveBeenCalled()
    })

    it('does not carry the failure class of a previous play on the same track', async () => {
        const track = makeTrack()
        mockStreamViaYtDlp.mockRejectedValueOnce(
            new Error('ERROR: HTTP Error 403: Forbidden'),
        )
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        await expect(createResilientStream(track)).rejects.toThrow(
            'Bridge exhausted',
        )
        mockCaptureMessage.mockClear()
        mockStreamViaYtDlp.mockRejectedValueOnce(
            new Error('yt-dlp exited without output'),
        )
        await expect(createResilientStream(track)).rejects.toThrow(
            'Bridge exhausted',
        )
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
        expect(mockCaptureMessage.mock.calls[0][4]).toEqual([
            'youtube-extraction-exhausted',
            'empty',
        ])
    })

    it('does not list yt-dlp as tried when the track has no URL', async () => {
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        await expect(
            createResilientStream(makeTrack({ url: '' })),
        ).rejects.toThrow('Bridge exhausted')
        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        const tags = mockCaptureMessage.mock.calls[0][3] as {
            stages_tried: string
            failure_class: string
        }
        expect(tags.failure_class).toBe('none')
        expect(tags.stages_tried).not.toMatch(/(^|,)yt-dlp(,|$)/)
        expect(tags.stages_tried).toContain('yt-dlp-not-attempted')
    })

    it('marks the thrown error as reported only when the exhausted event was sent', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        const reported = await createResilientStream(makeTrack()).catch(
            (e) => e,
        )
        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
        expect(isReportedBridgeExhausted(reported)).toBe(true)

        mockCaptureMessage.mockClear()
        mockCleanTitle.mockReturnValue('')
        const emptyTitle = await createResilientStream(makeTrack()).catch(
            (e) => e,
        )
        expect(mockCaptureMessage).not.toHaveBeenCalled()
        expect(isReportedBridgeExhausted(emptyTitle)).toBe(false)

        mockCleanTitle.mockReturnValue('Test Track')
        mockIsAvailable.mockReturnValue(false)
        const circuitOpen = await createResilientStream(makeTrack()).catch(
            (e) => e,
        )
        expect(mockCaptureMessage).not.toHaveBeenCalled()
        expect(isReportedBridgeExhausted(circuitOpen)).toBe(false)
    })

    it.each([
        ['ERROR: HTTP Error 403: Forbidden', 'forbidden'],
        ['yt-dlp exited without output', 'empty'],
        ['yt-dlp timed out after 10s', 'timeout'],
    ])(
        'sends exactly one event fingerprinted by the first failure (%s)',
        async (message, failureClass) => {
            mockStreamViaYtDlp.mockRejectedValue(new Error(message))
            mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
            await expect(createResilientStream(makeTrack())).rejects.toThrow(
                'Bridge exhausted',
            )
            expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
            expect(mockCaptureMessage).toHaveBeenCalledWith(
                'YouTube extraction exhausted all fallback stages',
                'warning',
                expect.any(Object),
                expect.objectContaining({
                    failure_class: failureClass,
                    stages_tried: expect.stringContaining('yt-dlp-url'),
                }),
                ['youtube-extraction-exhausted', failureClass],
            )
        },
    )
})

// ---------------------------------------------------------------------------
// fallback stage stamping — surfaces the resolved stage to the user (#1769)
// ---------------------------------------------------------------------------

describe('fallback stage stamping', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
    })

    it('does not stamp metadata when the primary yt-dlp URL stage resolves', async () => {
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)
        const track = makeTrack()
        await createResilientStream(track)
        expect(mockStampFallbackStage).not.toHaveBeenCalled()
    })

    it('does not stamp metadata when the yt-dlp search stage resolves a Spotify track', async () => {
        searchStreams()
        const track = makeTrack({ url: 'https://open.spotify.com/track/123' })
        mockCleanSearchQuery.mockReturnValue('song name')
        await createResilientStream(track)
        expect(mockStampFallbackStage).not.toHaveBeenCalled()
    })

    it('stamps soundcloud-full when the full SoundCloud search resolves', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        const track = makeTrack()
        await createResilientStream(track)
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            track,
            'soundcloud-full',
        )
    })

    it('stamps soundcloud-title when only the title-only search resolves', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(new Error('no results'))
            .mockResolvedValueOnce(fakeStream)
        const track = makeTrack()
        await createResilientStream(track)
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            track,
            'soundcloud-title',
        )
        // #2140: the primary-stage failure must be visible in prod (LOG_LEVEL=2
        // suppresses debugLog), so it is logged at warnLog, not debugLog.
        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Bridge: SoundCloud primary search failed, retrying with title only',
            }),
        )
    })

    it('requires the artist uploader on every SoundCloud stage', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(new Error('no validated match'))
            .mockResolvedValueOnce(fakeStream)
        mockCleanTitle.mockReturnValue('Flashing Lights')
        mockCleanAuthor.mockReturnValue('Kanye West')
        mockCleanSearchQuery.mockReturnValue('Flashing Lights Kanye West')
        const track = makeTrack({
            title: 'Flashing Lights',
            author: 'Kanye West',
            duration: '03:58',
        })

        await createResilientStream(track)

        // Raced against yt-dlp: someone else's upload may not stand in.
        const strict = {
            expectedArtists: ['Kanye West'],
            sourceTitle: 'Flashing Lights',
            allowReupload: false,
        }
        expect(mockStreamViaSoundCloud).toHaveBeenNthCalledWith(
            1,
            'Flashing Lights Kanye West',
            '03:58',
            strict,
        )
        expect(mockStreamViaSoundCloud).toHaveBeenNthCalledWith(
            2,
            'Flashing Lights',
            '03:58',
            strict,
        )
    })

    // 2026-12-05: a fan upload of "Queen - Bohemian Rhapsody" won the race
    // and played under the Spotify card. A re-upload is now a last resort.
    it('tries a turned-down re-upload only after YouTube failed', async () => {
        const reuploadMiss = Object.assign(
            new Error('SoundCloud: no validated match'),
            {
                name: 'SoundCloudNoMatchError',
                rejected: [
                    { name: 'Queen - Bohemian Rhapsody', reupload: true },
                ],
            },
        )
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(reuploadMiss)
            .mockRejectedValueOnce(reuploadMiss)
            .mockResolvedValueOnce(fakeStream)
        mockSoundCloudMatch.mockReturnValueOnce(
            partial({
                id: 'https://soundcloud.com/fan/bohemian',
                reupload: true,
            }),
        )
        mockCleanTitle.mockReturnValue('Bohemian Rhapsody')
        mockCleanAuthor.mockReturnValue('Queen')
        mockCleanSearchQuery.mockReturnValue('Bohemian Rhapsody Queen')
        const track = makeTrack({
            title: 'Bohemian Rhapsody',
            author: 'Queen',
            duration: '05:54',
            url: 'https://open.spotify.com/track/abc',
        })

        await expect(createResilientStream(track)).resolves.toBe(fakeStream)

        const flags = mockStreamViaSoundCloud.mock.calls.map(
            ([, , options]) =>
                (options as { allowReupload?: boolean }).allowReupload,
        )
        expect(flags).toEqual([false, false, true])
        // A last-resort upload is not remembered for later plays.
        expect(mockSetSpotifySource).not.toHaveBeenCalledWith(
            'https://open.spotify.com/track/abc',
            expect.objectContaining({ source: 'soundcloud' }),
            expect.anything(),
        )
    })

    it('skips the second pass when no re-upload was turned down', async () => {
        const miss = Object.assign(
            new Error('SoundCloud: no validated match'),
            { name: 'SoundCloudNoMatchError', rejected: [{ name: 'x' }] },
        )
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(miss)
        mockCleanTitle.mockReturnValue('Flashing Lights')
        mockCleanAuthor.mockReturnValue('Kanye West')
        mockCleanSearchQuery.mockReturnValue('Flashing Lights Kanye West')
        const track = makeTrack({
            title: 'Flashing Lights',
            author: 'Kanye West',
            duration: '03:58',
        })

        await expect(createResilientStream(track)).rejects.toThrow(
            'Bridge exhausted',
        )

        const flags = mockStreamViaSoundCloud.mock.calls.map(
            ([, , options]) =>
                (options as { allowReupload?: boolean }).allowReupload,
        )
        // Full and title searches in the race, then the core-title stage.
        expect(flags).toEqual([false, false, undefined])
    })

    it('stamps soundcloud-core when only the core-title search resolves', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(new Error('no results'))
            .mockRejectedValueOnce(new Error('no results'))
            .mockResolvedValueOnce(fakeStream)
        mockCleanTitle.mockReturnValue('Song (Official) Mix')
        const track = makeTrack({ title: 'Song (Official) Mix' })
        await createResilientStream(track)
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            track,
            'soundcloud-core',
        )
        // #2140: the title-only-stage failure must also be visible in prod.
        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Bridge: title-only SoundCloud failed, retrying without parentheticals',
            }),
        )
    })

    // #3275: a stage that searched fine but matched nothing is an expected
    // miss. It logs at debug, and the candidates reach the one warn that
    // matters, the exhausted line, only when the play fails.
    it('logs expected SoundCloud misses at debug and reports them once', async () => {
        const miss = (rejected: unknown[]) =>
            Object.assign(new Error('SoundCloud: no validated match'), {
                name: 'SoundCloudNoMatchError',
                rejected,
            })
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(miss([{ name: 'full' }]))
            .mockRejectedValueOnce(miss([{ name: 'title' }]))
            .mockRejectedValueOnce(miss([{ name: 'core' }]))
        mockCleanTitle.mockReturnValue('Song (Official) Mix')
        const track = makeTrack({ title: 'Song (Official) Mix' })

        await expect(createResilientStream(track)).rejects.toThrow(
            'Bridge exhausted',
        )

        const warned = mockWarnLog.mock.calls.map(
            ([entry]) => (entry as { message: string }).message,
        )
        expect(warned).not.toContain(
            'Bridge: SoundCloud primary search failed, retrying with title only',
        )
        expect(warned).not.toContain(
            'Bridge: title-only SoundCloud failed, retrying without parentheticals',
        )
        expect(mockDebugLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Bridge: SoundCloud primary search failed, retrying with title only',
            }),
        )
        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Bridge: all stages exhausted',
                data: expect.objectContaining({
                    soundCloudRejected: {
                        'soundcloud-full': [{ name: 'full' }],
                        'soundcloud-title': [{ name: 'title' }],
                        'soundcloud-core': [{ name: 'core' }],
                    },
                }),
            }),
        )
    })

    it('forgets the previous play misses when the same track plays again', async () => {
        const miss = Object.assign(
            new Error('SoundCloud: no validated match'),
            {
                name: 'SoundCloudNoMatchError',
                rejected: [{ name: 'old' }],
            },
        )
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockCleanTitle.mockReturnValue('Song (Official) Mix')
        const track = makeTrack({ title: 'Song (Official) Mix' })
        mockStreamViaSoundCloud.mockRejectedValue(miss)
        await expect(createResilientStream(track)).rejects.toThrow(
            /^Bridge exhausted: no stream for "Song \(Official\) Mix"/,
        )

        mockWarnLog.mockClear()
        mockStreamViaSoundCloud.mockRejectedValue(new Error('socket hang up'))
        await expect(createResilientStream(track)).rejects.toThrow(
            /^Bridge exhausted: no stream for "Song \(Official\) Mix"/,
        )

        const exhausted = mockWarnLog.mock.calls
            .map(([entry]) => entry as { message: string; data?: object })
            .filter((entry) => entry.message === 'Bridge: all stages exhausted')
        expect(exhausted.length).toBeGreaterThan(0)
        for (const entry of exhausted) {
            expect(entry.data).toEqual(
                expect.objectContaining({ soundCloudRejected: undefined }),
            )
        }
    })

    // #2142: the stage used to be gated on "title has a parenthetical to
    // strip", so titles like "Michael Jackson - Human Nature" never got a
    // third attempt. It must now run whenever stage 2 fails, broadening via
    // extractSongCore instead of being skipped outright.
    it('runs the core stage for a title with no parenthetical/suffix', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(new Error('no results'))
            .mockRejectedValueOnce(new Error('no results'))
            .mockResolvedValueOnce(fakeStream)
        mockCleanTitle.mockReturnValue('Michael Jackson - Human Nature')
        mockExtractSongCore.mockReturnValue('Human Nature')
        const track = makeTrack({ title: 'Michael Jackson - Human Nature' })

        await createResilientStream(track)

        expect(mockStreamViaSoundCloud).toHaveBeenNthCalledWith(
            3,
            'Human Nature',
            track.duration,
            // A channel author ("Test Artist") may not be the artist, so the
            // name in front of "Artist - Song" is accepted too.
            {
                expectedArtists: ['Test Artist', 'Michael Jackson'],
                sourceTitle: track.title,
            },
        )
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            track,
            'soundcloud-core',
        )
    })

    describe('identical full and title SoundCloud queries', () => {
        beforeEach(() => {
            const cleaner = jest.requireActual<
                typeof import('../../utils/music/searchQueryCleaner')
            >('../../utils/music/searchQueryCleaner')
            mockCleanTitle.mockImplementation(cleaner.cleanTitle)
            mockCleanAuthor.mockImplementation(cleaner.cleanAuthor)
            mockCleanSearchQuery.mockImplementation(cleaner.cleanSearchQuery)
            mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        })

        describe('real SoundCloud matcher', () => {
            const matcher = jest.requireActual<
                typeof import('./soundcloudMatcher')
            >('./soundcloudMatcher')
            const mocked = jest.requireMock<
                typeof import('./soundcloudMatcher')
            >('./soundcloudMatcher')
            const uploads = ['a', 'b'].map((id) => ({
                name: 'Test Track',
                durationInSec: 210,
                url: 'https://example.test/' + id,
                permalink: 'https://example.test/' + id,
            }))
            beforeEach(() => {
                jest.spyOn(mocked, 'resolveViaSoundCloud').mockImplementation(
                    matcher.resolveViaSoundCloud,
                )
            })
            afterEach(() => {
                jest.restoreAllMocks()
                mockStreamViaYtDlp.mockReset()
                matcher.__resetSoundCloudRefreshStateForTests()
            })

            it('uses the title fallback to select B once streaming excludes A', async () => {
                mockSoundCloudSearch.mockResolvedValue(uploads)
                mockStreamViaYtDlp
                    .mockRejectedValueOnce(new Error('DRM protected'))
                    .mockResolvedValueOnce(fakeStream)
                await expect(
                    createResilientStream(makeTrack({ author: '', url: '' })),
                ).resolves.toBe(fakeStream)
                expect(mockSoundCloudSearch.mock.calls.map(([q]) => q)).toEqual(
                    ['Test Track', 'Test Track'],
                )
                expect(
                    mockStreamViaYtDlp.mock.calls.map(([url]) => url),
                ).toEqual(uploads.map((u) => u.permalink))
                expect(mockStampFallbackStage).toHaveBeenCalledWith(
                    expect.anything(),
                    'soundcloud-title',
                )
            })

            it('stops after one search when every result is already protected', async () => {
                mockSoundCloudSearch.mockResolvedValue(
                    uploads.map((upload) => ({
                        ...upload,
                        formats: [
                            { format: { protocol: 'cbc-encrypted-hls' } },
                        ],
                    })),
                )
                await expect(
                    createResilientStream(makeTrack({ author: '', url: '' })),
                ).rejects.toThrow('Bridge exhausted')
                expect(mockSoundCloudSearch).toHaveBeenCalledTimes(1)
                expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
            })
        })

        it.each(['SoundCloudNoMatchError', 'SoundCloudDrmError'])(
            'skips the duplicate after %s without reporting a title attempt',
            async (name) => {
                mockStreamViaSoundCloud.mockRejectedValue(
                    Object.assign(new Error('miss'), {
                        name,
                        reason: 'all-protected',
                    }),
                )
                await expect(
                    createResilientStream(makeTrack({ author: 'VEVO' })),
                ).rejects.toThrow('Bridge exhausted')
                expect(
                    mockStreamViaSoundCloud.mock.calls.map(([query]) => query),
                ).toEqual(['Test Track'])
                expect(
                    mockObserve.mock.calls.map(([labels]) => labels.stage),
                ).not.toContain('soundcloud_title')
                expect(mockCaptureMessage.mock.calls[0][3].stages_tried).toBe(
                    'yt-dlp-url,soundcloud-full',
                )
            },
        )

        it('still recovers after a transient error on the same query', async () => {
            mockStreamViaSoundCloud
                .mockRejectedValueOnce(new Error('network'))
                .mockResolvedValueOnce(fakeStream)
            await expect(
                createResilientStream(makeTrack({ author: '' })),
            ).resolves.toBe(fakeStream)
            expect(
                mockStreamViaSoundCloud.mock.calls.map(([query]) => query),
            ).toEqual(['Test Track', 'Test Track'])
        })

        it('allows the same query when the upload policy changes', async () => {
            mockStreamViaSoundCloud
                .mockRejectedValueOnce(
                    Object.assign(new Error('miss'), {
                        name: 'SoundCloudNoMatchError',
                        rejected: [{ reupload: true }],
                    }),
                )
                .mockResolvedValueOnce(fakeStream)
            await expect(
                createResilientStream(makeTrack({ author: '' })),
            ).resolves.toBe(fakeStream)
            expect(
                mockStreamViaSoundCloud.mock.calls.map(
                    ([, , options]) => options.allowReupload,
                ),
            ).toEqual([false, true])
        })
    })

    it('skips the core stage when the broadened query is byte-identical to one already tried', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))
        mockCleanTitle.mockReturnValue('Simple Song Name')
        // No separator to extract a core from — nothing new to try.
        mockExtractSongCore.mockReturnValue(null)
        const track = makeTrack({ title: 'Simple Song Name' })

        await expect(createResilientStream(track)).rejects.toThrow(
            'Bridge exhausted',
        )

        // Only the two prior stages (full + title-only) were attempted.
        expect(mockStreamViaSoundCloud).toHaveBeenCalledTimes(2)
    })

    it('preserves existing track metadata when stamping the fallback stage', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
        const track = makeTrack()
        track.setMetadata({ isAutoplay: true })
        await createResilientStream(track)
        // Verify stampFallbackStage was called, which will update metadata
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            track,
            'soundcloud-full',
        )
    })
})

// ---------------------------------------------------------------------------
// yt-dlp block breaker (#2653)
// ---------------------------------------------------------------------------

describe('yt-dlp block breaker wiring (#2653)', () => {
    const spotifyTrack = () =>
        makeTrack({ url: 'https://open.spotify.com/track/123' })

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
    })

    it('skips the yt-dlp search stage while blocked and goes straight to SoundCloud', async () => {
        mockIsYtDlpBlocked.mockReturnValueOnce(true)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
    })

    it('skips the yt-dlp URL stage while blocked', async () => {
        mockIsYtDlpBlocked.mockReturnValueOnce(true)

        await createResilientStream(makeTrack())

        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
    })

    it('records a yt-dlp failure with its error', async () => {
        const error = new Error('HTTP Error 403: Forbidden')
        mockSearchYtDlpCandidates.mockRejectedValueOnce(error)

        await createResilientStream(spotifyTrack())

        // A search failure has no video id yet, so the track URL keys it.
        expect(mockRecordYtDlpFailure).toHaveBeenCalledWith(
            error,
            expect.any(Number),
            expect.any(Object),
            'https://open.spotify.com/track/123',
        )
        expect(mockRecordYtDlpSuccess).not.toHaveBeenCalled()
    })

    it('records a yt-dlp success so the breaker closes', async () => {
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        await createResilientStream(makeTrack())

        expect(mockRecordYtDlpSuccess).toHaveBeenCalled()
        expect(mockRecordYtDlpFailure).not.toHaveBeenCalled()
    })
})

// ---------------------------------------------------------------------------
// Spotify source cache
// ---------------------------------------------------------------------------

describe('Spotify source cache', () => {
    const spotifyUrl = 'https://open.spotify.com/track/abc'
    const cachedYtUrl = 'https://www.youtube.com/watch?v=cached99'
    const cachedYt = {
        source: 'youtube',
        id: 'cached99',
        method: 'ytdlp-search',
    }
    const spotifyTrack = () => makeTrack({ url: spotifyUrl })

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
    })

    it('streams the cached YouTube URL directly on a cache hit, skipping search', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockStreamViaYtDlp).toHaveBeenCalledWith(cachedYtUrl)
        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockSpotifyCacheInc).toHaveBeenCalledWith({ result: 'hit' })
    })

    it('falls through to search when the cached URL stream fails', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp
            .mockRejectedValueOnce(new Error('stale'))
            .mockResolvedValueOnce(fakeStream)
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(1)
        // The stale key is overwritten by the fresh hit, not left behind.
        expect(mockSetSpotifySource).toHaveBeenCalledTimes(1)
        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            spotifyUrl,
            {
                source: 'youtube',
                id: 'vid123',
                matchedDurationSec: 210,
                method: 'ytdlp-search',
            },
            null,
        )
        expect(mockSetSpotifySourceNegative).not.toHaveBeenCalled()
    })

    it('records a stale cached URL failure like the normal path', async () => {
        const error = new Error('HTTP Error 403: Forbidden')
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp
            .mockRejectedValueOnce(error)
            .mockResolvedValueOnce(fakeStream)
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])

        await createResilientStream(spotifyTrack())

        // Keyed on the cached YouTube id yt-dlp was given, not the Spotify URL.
        expect(mockRecordYtDlpFailure).toHaveBeenCalledWith(
            error,
            expect.any(Number),
            expect.any(Object),
            'cached99',
        )
        expect(mockAddBreadcrumb).toHaveBeenCalledWith(
            'YouTube extraction failed via cached Spotify source',
            'music.youtube-extraction',
            'warning',
            expect.objectContaining({ error: 'HTTP Error 403: Forbidden' }),
        )
    })

    it('keeps the cached-URL failure class for the exhausted event', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockRejectedValueOnce(
            new Error('HTTP Error 403: Forbidden'),
        )
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(createResilientStream(spotifyTrack())).rejects.toThrow(
            'Bridge exhausted',
        )

        expect(mockCaptureMessage).toHaveBeenCalledWith(
            'YouTube extraction exhausted all fallback stages',
            'warning',
            expect.any(Object),
            expect.objectContaining({ failure_class: 'forbidden' }),
            ['youtube-extraction-exhausted', 'forbidden'],
        )
    })

    it('observes a cache hit under the ytdlp_search stage', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        await createResilientStream(spotifyTrack())

        expect(mockObserve.mock.calls.map((c) => c[0])).toEqual([
            { stage: 'ytdlp_search', outcome: 'ok' },
            { stage: 'soundcloud_full', outcome: 'fail' },
            { stage: 'bridge_total', outcome: 'ok' },
        ])
        expect(mockRecordYtDlpSuccess).toHaveBeenCalledTimes(1)
    })

    it('observes a failed cache hit as a ytdlp_search failure', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp
            .mockRejectedValueOnce(new Error('stale'))
            .mockResolvedValueOnce(fakeStream)
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])

        await createResilientStream(spotifyTrack())

        expect(mockObserve.mock.calls.map((c) => c[0])).toEqual([
            { stage: 'ytdlp_search', outcome: 'fail' },
            { stage: 'soundcloud_full', outcome: 'fail' },
            { stage: 'soundcloud_title', outcome: 'fail' },
            { stage: 'ytdlp_search', outcome: 'ok' },
            { stage: 'bridge_total', outcome: 'ok' },
        ])
    })

    it('writes a negative entry when the stale URL, the fresh search and every SoundCloud arm fail', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockRejectedValueOnce(new Error('stale'))
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(createResilientStream(spotifyTrack())).rejects.toThrow(
            'Bridge exhausted',
        )

        expect(mockSetSpotifySourceNegative).toHaveBeenCalledTimes(1)
        expect(mockSetSpotifySourceNegative).toHaveBeenCalledWith(
            spotifyUrl,
            null,
        )
    })

    it('does not start a fresh yt-dlp search once SoundCloud has won while the cached match fails', async () => {
        let failCached!: (error: Error) => void
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockReturnValueOnce(
            new Promise((_resolve, reject) => {
                failCached = reject
            }),
        )
        mockSearchYtDlpCandidates.mockResolvedValue([hit()])
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        await expect(createResilientStream(spotifyTrack())).resolves.toBe(
            fakeStream,
        )
        failCached(new Error('stale'))
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockSetSpotifySourceNegative).not.toHaveBeenCalled()
    })

    it('skips the negative entry when SoundCloud wins the race after a failed yt-dlp arm', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockRejectedValueOnce(new Error('stale'))
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        // SoundCloud answered, so the track is playable: no negative entry.
        expect(mockSetSpotifySourceNegative).not.toHaveBeenCalled()
        // The SoundCloud match that played is cached instead.
        expect(mockSetSpotifySource).toHaveBeenCalledTimes(1)
        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            spotifyUrl,
            expect.objectContaining({ source: 'soundcloud' }),
            null,
        )
    })

    it('does not write a negative entry on a plain cache miss that finds nothing', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        await createResilientStream(spotifyTrack())

        expect(mockSetSpotifySourceNegative).not.toHaveBeenCalled()
    })

    it('skips the fresh search and keeps the entry when the kill switch rejects the cached URL', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
        mockStreamViaYtDlp.mockRejectedValueOnce(
            new Error('yt-dlp: YouTube disabled (HOSTED_YOUTUBE_ENABLED)'),
        )
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockSetSpotifySource).not.toHaveBeenCalled()
        expect(mockSetSpotifySourceNegative).not.toHaveBeenCalled()
        expect(mockStreamViaSoundCloud).toHaveBeenCalledTimes(1)
    })

    it('skips yt-dlp and goes to SoundCloud on a negative cache entry', async () => {
        mockGetSpotifySource.mockResolvedValueOnce(NEGATIVE_SENTINEL)
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        expect(mockSpotifyCacheInc).toHaveBeenCalledWith({ result: 'negative' })
    })

    it('stores the resolved YouTube URL in the cache after a successful search', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit({ id: 'vid123' })])
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        await createResilientStream(spotifyTrack())

        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            spotifyUrl,
            {
                source: 'youtube',
                id: 'vid123',
                matchedDurationSec: 210,
                method: 'ytdlp-search',
            },
            null,
        )
    })

    it('plays the next validated hit when the pick is no longer available', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([
            hit({ id: 'gone1' }),
            hit({ id: 'alive2', channel: 'Some Uploader' }),
        ])
        mockStreamViaYtDlp
            .mockRejectedValueOnce(
                new Error(
                    'yt-dlp exited with code 1 - ERROR: [youtube] gone1: This video is not available',
                ),
            )
            .mockResolvedValueOnce(fakeStream)

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockStreamViaYtDlp).toHaveBeenNthCalledWith(
            2,
            'https://www.youtube.com/watch?v=alive2',
        )
        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            spotifyUrl,
            expect.objectContaining({ id: 'alive2', method: 'ytdlp-search' }),
            null,
        )
    })

    it('plays the next validated hit when the pick asks to confirm age', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([
            hit({ id: 'gated1' }),
            hit({ id: 'open2', channel: 'Some Uploader' }),
        ])
        mockStreamViaYtDlp
            .mockRejectedValueOnce(
                new Error(
                    'yt-dlp exited with code 1 - ERROR: [youtube] gated1: Sign in to confirm your age. This video may be inappropriate for some users.',
                ),
            )
            .mockResolvedValueOnce(fakeStream)

        await expect(createResilientStream(spotifyTrack())).resolves.toBe(
            fakeStream,
        )
        expect(mockStreamViaYtDlp).toHaveBeenNthCalledWith(
            2,
            'https://www.youtube.com/watch?v=open2',
        )
    })

    it('does not walk the hit list on a 403, which blocks every video alike', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([
            hit({ id: 'first' }),
            hit({ id: 'second', channel: 'Some Uploader' }),
        ])
        mockStreamViaYtDlp.mockRejectedValueOnce(
            new Error('HTTP Error 403: Forbidden'),
        )
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

        await createResilientStream(spotifyTrack())

        expect(mockStreamViaYtDlp).toHaveBeenCalledTimes(1)
    })

    it('caches the SoundCloud match when the search finds no candidate', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([])
        mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)
        mockIsAvailable.mockReturnValue(true)

        await createResilientStream(spotifyTrack())

        expect(mockSetSpotifySource).toHaveBeenCalledTimes(1)
        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            spotifyUrl,
            {
                source: 'soundcloud',
                id: 'https://soundcloud.com/test-artist/test-track',
                matchedDurationSec: 210,
                method: 'soundcloud-full',
            },
            null,
        )
    })

    it('increments the miss counter on a cache miss', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        await createResilientStream(spotifyTrack())

        expect(mockSpotifyCacheInc).toHaveBeenCalledWith({ result: 'miss' })
    })

    describe('ISRC and SoundCloud entries', () => {
        const isrc = 'USRC17607839'
        const cachedSc = {
            source: 'soundcloud',
            id: 'https://soundcloud.com/artist/song',
            matchedDurationSec: 210,
            method: 'soundcloud-title',
        }

        it('keys the cache read and the SoundCloud write with the ISRC', async () => {
            mockEnsureSpotifyIsrc.mockImplementation(async (track) => {
                track.setMetadata({ isrc })
                return isrc
            })
            mockSearchYtDlpCandidates.mockResolvedValue([])
            mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

            await createResilientStream(spotifyTrack())

            expect(mockGetSpotifySource).toHaveBeenCalledWith(spotifyUrl, isrc)
            expect(mockSetSpotifySource).toHaveBeenCalledWith(
                spotifyUrl,
                expect.objectContaining({ source: 'soundcloud' }),
                isrc,
            )
        })

        it('reads the URL key when the ISRC lookup throws', async () => {
            mockEnsureSpotifyIsrc.mockRejectedValueOnce(new Error('boom'))
            searchStreams()

            const result = await createResilientStream(spotifyTrack())

            expect(result).toBe(fakeStream)
            expect(mockGetSpotifySource).toHaveBeenCalledWith(spotifyUrl, null)
        })

        it('replays a cached SoundCloud match without any YouTube stage', async () => {
            mockGetSpotifySource.mockResolvedValueOnce(cachedSc)
            mockStreamSoundCloudTrack.mockResolvedValueOnce(fakeStream)

            const result = await createResilientStream(spotifyTrack())

            expect(result).toBe(fakeStream)
            expect(mockStreamSoundCloudTrack).toHaveBeenCalledWith(cachedSc.id)
            expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
            expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
            expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
            expect(mockStampFallbackStage).toHaveBeenCalledWith(
                expect.anything(),
                'soundcloud-title',
            )
            expect(mockSpotifyCacheInc).toHaveBeenCalledWith({ result: 'hit' })
            expect(mockSetSpotifySource).not.toHaveBeenCalled()
        })

        it('replays a cached SoundCloud match while yt-dlp is blocked', async () => {
            mockIsYtDlpBlocked.mockReturnValue(true)
            mockGetSpotifySource.mockResolvedValueOnce(cachedSc)
            mockStreamSoundCloudTrack.mockResolvedValueOnce(fakeStream)

            try {
                const result = await createResilientStream(spotifyTrack())

                expect(result).toBe(fakeStream)
                expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
            } finally {
                mockIsYtDlpBlocked.mockReturnValue(false)
            }
        })

        it('resolves fresh and replaces the entry when the cached SoundCloud match fails', async () => {
            mockGetSpotifySource.mockResolvedValueOnce(cachedSc)
            mockStreamSoundCloudTrack.mockRejectedValueOnce(new Error('gone'))
            mockSearchYtDlpCandidates.mockResolvedValueOnce([
                hit({ id: 'vid123' }),
            ])
            mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

            const result = await createResilientStream(spotifyTrack())

            expect(result).toBe(fakeStream)
            expect(mockSetSpotifySource).toHaveBeenCalledWith(
                spotifyUrl,
                expect.objectContaining({ source: 'youtube', id: 'vid123' }),
                null,
            )
        })

        it('writes the negative entry under the ISRC when a stale match and the search both fail', async () => {
            mockEnsureSpotifyIsrc.mockImplementation(async (track) => {
                track.setMetadata({ isrc })
                return isrc
            })
            mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
            mockStreamViaYtDlp.mockRejectedValue(new Error('Video unavailable'))
            mockSearchYtDlpCandidates.mockResolvedValue([])
            // Both race arms fail (full + title search); only the core search plays.
            mockExtractSongCore.mockReturnValue('Core')
            mockStreamViaSoundCloud
                .mockRejectedValueOnce(new Error('sc full'))
                .mockRejectedValueOnce(new Error('sc title'))
                .mockResolvedValueOnce(fakeStream)

            await createResilientStream(spotifyTrack())

            expect(mockSetSpotifySourceNegative).toHaveBeenCalledWith(
                spotifyUrl,
                isrc,
            )
        })

        it('keeps a cached YouTube match it could not try while yt-dlp is blocked', async () => {
            mockIsYtDlpBlocked.mockReturnValue(true)
            mockGetSpotifySource.mockResolvedValueOnce(cachedYt)
            mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

            try {
                const result = await createResilientStream(spotifyTrack())

                expect(result).toBe(fakeStream)
                expect(mockSetSpotifySource).not.toHaveBeenCalled()
            } finally {
                mockIsYtDlpBlocked.mockReturnValue(false)
            }
        })

        it('caches the SoundCloud match on a miss while yt-dlp is blocked', async () => {
            mockIsYtDlpBlocked.mockReturnValue(true)
            mockStreamViaSoundCloud.mockResolvedValueOnce(fakeStream)

            try {
                await createResilientStream(spotifyTrack())

                expect(mockSetSpotifySource).toHaveBeenCalledWith(
                    spotifyUrl,
                    expect.objectContaining({ source: 'soundcloud' }),
                    null,
                )
            } finally {
                mockIsYtDlpBlocked.mockReturnValue(false)
            }
        })
    })
})

// ---------------------------------------------------------------------------
// Broad YouTube search retry on an empty result (LUCKY-79)
// ---------------------------------------------------------------------------

describe('empty YouTube search retry', () => {
    const spotifyTrack = () =>
        makeTrack({ url: 'https://open.spotify.com/track/123' })
    const found = (title: string) => [
        hit({ title, channel: 'Nerissima - Topic' }),
    ]

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Tempo (Latrelle, Promessa)')
        mockCleanAuthor.mockReturnValue('Nerissima, Serp & Friend')
        mockCleanSearchQuery.mockImplementation(
            (t: unknown, a: unknown) => `${t} ${a}`,
        )
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
        // SoundCloud finds nothing, so the yt-dlp arm decides these cases.
        mockStreamViaSoundCloud.mockResolvedValue(null)
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)
    })

    it('retries once without the suffix and credits, then streams via yt-dlp', async () => {
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('Tempo'))

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(2)
        expect(mockSearchYtDlpCandidates.mock.calls[0][0]).toMatch(
            / official audio$/,
        )
        expect(mockSearchYtDlpCandidates.mock.calls[1][0]).toBe(
            'Tempo Nerissima',
        )
        const observed = mockObserve.mock.calls.map((c) => c[0])
        expect(observed).toEqual(
            expect.arrayContaining([
                { stage: 'ytdlp_search', outcome: 'fail' },
                { stage: 'ytdlp_search_broad', outcome: 'ok' },
            ]),
        )
        expect(observed.at(-1)).toEqual({
            stage: 'bridge_total',
            outcome: 'ok',
        })
    })

    it('caches the broad search hit for the Spotify track', async () => {
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                hit({
                    id: 'broad77',
                    title: 'Tempo',
                    channel: 'Nerissima - Topic',
                }),
            ])

        await createResilientStream(spotifyTrack())

        expect(mockSetSpotifySource).toHaveBeenCalledTimes(1)
        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            'https://open.spotify.com/track/123',
            {
                source: 'youtube',
                id: 'broad77',
                matchedDurationSec: 210,
                method: 'ytdlp-search-broad',
            },
            null,
        )
    })

    it('caches the broad hit after a validated search that rejected every candidate', async () => {
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([hit({ title: 'Something Else Entirely' })])
            .mockResolvedValueOnce([
                hit({
                    id: 'broad88',
                    title: 'Tempo',
                    channel: 'Nerissima - Topic',
                }),
            ])

        await createResilientStream(spotifyTrack())

        expect(mockSetSpotifySource).toHaveBeenCalledWith(
            'https://open.spotify.com/track/123',
            {
                source: 'youtube',
                id: 'broad88',
                matchedDurationSec: 210,
                method: 'ytdlp-search-broad',
            },
            null,
        )
    })

    it('caches no YouTube match when the broad retry is empty too', async () => {
        soundCloudAnswersLate()
        mockSearchYtDlpCandidates.mockResolvedValue([])

        await createResilientStream(spotifyTrack())

        const cachedSources = mockSetSpotifySource.mock.calls.map(
            (call) => (call[1] as { source: string }).source,
        )
        expect(cachedSources).not.toContain('youtube')
    })

    it('falls back to SoundCloud when the broad retry is empty too', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([])
        soundCloudAnswersLate()

        const result = await createResilientStream(spotifyTrack())

        expect(result).toBe(fakeStream)
        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(2)
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
        expect(mockObserve.mock.calls.map((c) => c[0].stage)).toEqual([
            'ytdlp_search',
            'ytdlp_search_broad',
            'soundcloud_full',
            'bridge_total',
        ])
    })

    it('keeps a lead artist whose name contains & or a leading x', async () => {
        mockCleanTitle.mockReturnValue('The Boxer')
        mockCleanAuthor.mockReturnValue('Simon & Garfunkel')
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('The Boxer'))
        await createResilientStream(spotifyTrack())
        expect(mockSearchYtDlpCandidates.mock.calls[1][0]).toBe(
            'The Boxer Simon & Garfunkel',
        )

        mockCleanAuthor.mockReturnValue('X Ambassadors')
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('The Boxer'))
        await createResilientStream(spotifyTrack())
        expect(mockSearchYtDlpCandidates.mock.calls[3][0]).toBe(
            'The Boxer X Ambassadors',
        )
    })

    it.each([
        ['Nerissima, Serp', 'Nerissima'],
        ['  Nerissima  ; Serp', 'Nerissima'],
        ['Nerissima feat. Serp', 'Nerissima'],
        ['Nerissima ft Serp', 'Nerissima'],
        ['  Simon & Garfunkel  ', 'Simon & Garfunkel'],
        ['X Ambassadors', 'X Ambassadors'],
    ])('uses the lead artist of %j', async (author, lead) => {
        mockCleanTitle.mockReturnValue('Song')
        mockCleanAuthor.mockReturnValue(author)
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('Song'))
        await createResilientStream(spotifyTrack())
        expect(mockSearchYtDlpCandidates.mock.calls[1][0]).toBe(`Song ${lead}`)
    })

    // #3276: "Duvet - Acoustic" by bôa (5:14, prod 2026-11-22). cleanTitle
    // drops the version suffix, so in prod both searches found only the
    // original (3:24 to 3:33) and the play failed. Here the primary search
    // returns that original, and the broad one, now asking for "acoustic",
    // returns "bôa - Duvet (Acoustic)".
    it('puts the version the Spotify title asks for back into the broad query', async () => {
        mockCleanTitle.mockReturnValue('Duvet')
        mockCleanAuthor.mockReturnValue('bôa')
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([
                hit({
                    title: 'Bôa - Duvet (Official Video)',
                    durationSec: 213,
                }),
            ])
            .mockResolvedValueOnce([
                hit({ title: 'bôa - Duvet (Acoustic)', durationSec: 315 }),
            ])
        const track = makeTrack({
            title: 'Duvet - Acoustic',
            author: 'bôa',
            duration: '05:14',
            url: 'https://open.spotify.com/track/0wlsgzAk1LaO8MMoXxpz7W',
        })

        await expect(createResilientStream(track)).resolves.toBe(fakeStream)
        expect(mockSearchYtDlpCandidates.mock.calls[1][0]).toBe(
            'Duvet bôa acoustic',
        )
    })

    it('adds no version word when the Spotify title asks for none', async () => {
        mockCleanTitle.mockReturnValue('Song')
        mockCleanAuthor.mockReturnValue('Artist')
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('Song'))
        await createResilientStream(spotifyTrack())
        expect(mockSearchYtDlpCandidates.mock.calls[1][0]).toBe('Song Artist')
    })

    it('logs the empty search as a retry, not a SoundCloud fallback', async () => {
        const lateStream = Object.assign(new EventEmitter(), {
            destroy: jest.fn(),
        }) as any
        soundCloudAnswersLate(lateStream)
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(found('Tempo'))
        const winner = await createResilientStream(spotifyTrack())
        await new Promise((resolve) => setTimeout(resolve, 60))
        expect(winner).toBe(fakeStream)
        expect(fakeStream.destroy).not.toHaveBeenCalled()
        expect(lateStream.destroy).toHaveBeenCalledTimes(1)
        const messages = mockWarnLog.mock.calls.map(
            (c) => (c[0] as { message: string }).message,
        )
        expect(messages).toEqual([
            expect.stringContaining('retrying with a broader query'),
        ])
    })

    it('keeps the first failure class and lists the broad stage when exhausted', async () => {
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))
        mockSearchYtDlpCandidates
            .mockResolvedValueOnce([])
            .mockRejectedValueOnce(new Error('HTTP Error 403: Forbidden'))

        await expect(createResilientStream(spotifyTrack())).rejects.toThrow(
            'Bridge exhausted',
        )

        expect(mockCaptureMessage).toHaveBeenCalledTimes(1)
        expect(mockCaptureMessage).toHaveBeenCalledWith(
            'YouTube extraction exhausted all fallback stages',
            'warning',
            expect.any(Object),
            expect.objectContaining({
                failure_class: 'empty',
                stages_tried: expect.stringContaining(
                    'yt-dlp-search,yt-dlp-search-broad',
                ),
            }),
            ['youtube-extraction-exhausted', 'empty'],
        )
    })

    it('does not retry on a 403', async () => {
        soundCloudAnswersLate()
        mockSearchYtDlpCandidates.mockRejectedValue(
            new Error('HTTP Error 403: Forbidden'),
        )

        await createResilientStream(spotifyTrack())

        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(1)
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
    })
})

// ---------------------------------------------------------------------------
// Once-per-track guarantee (#2740)
// ---------------------------------------------------------------------------

describe('bridge runs once per track', () => {
    // discord-player runs generic stream + fallback stream for one track inside
    // one extractors.context.provide() scope; the extractor exposes it through
    // `ext.context.getContext()`.
    const makeExt = (scope: object | null) => ({
        context: { getContext: () => scope },
    })

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt fail'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))
    })

    const stageCount = (stage: string) =>
        mockObserve.mock.calls.filter(
            (c) => (c[0] as { stage: string }).stage === stage,
        ).length

    it('fails fast on the second call of an exhausted pass', async () => {
        const ext = makeExt({ id: 'pass-1' })

        await expect(createResilientStream(makeTrack(), ext)).rejects.toThrow(
            'Bridge exhausted',
        )
        const ytCalls = mockStreamViaYtDlp.mock.calls.length
        const scCalls = mockStreamViaSoundCloud.mock.calls.length
        expect(ytCalls).toBeGreaterThan(0)

        await expect(
            createResilientStream(makeTrack({ title: 'Searched Hit' }), ext),
        ).rejects.toThrow('Bridge exhausted')

        expect(mockStreamViaYtDlp).toHaveBeenCalledTimes(ytCalls)
        expect(mockStreamViaSoundCloud).toHaveBeenCalledTimes(scCalls)
        // One bridge_total observation per track, not per call.
        expect(stageCount('bridge_total')).toBe(1)
    })

    it('keeps the reported marker on the fail-fast second call', async () => {
        const ext = makeExt({ id: 'pass-marker' })
        const first = await createResilientStream(makeTrack(), ext).catch(
            (e) => e,
        )
        const second = await createResilientStream(
            makeTrack({ title: 'Searched Hit' }),
            ext,
        ).catch((e) => e)
        expect(isReportedBridgeExhausted(first)).toBe(true)
        expect(isReportedBridgeExhausted(second)).toBe(true)
    })

    it('lets the fallback hit with a different URL try yt-dlp once', async () => {
        const ext = makeExt({ id: 'pass-rescue' })
        await expect(
            createResilientStream(
                makeTrack({ url: 'https://youtube.com/watch?v=blocked' }),
                ext,
            ),
        ).rejects.toThrow('Bridge exhausted')
        mockObserve.mockClear()
        mockStreamViaYtDlp.mockClear()
        mockSearchYtDlpCandidates.mockClear()
        mockStreamViaSoundCloud.mockClear()

        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)
        await expect(
            createResilientStream(
                makeTrack({ url: 'https://youtube.com/watch?v=other' }),
                ext,
            ),
        ).resolves.toBe(fakeStream)

        expect(mockStreamViaYtDlp).toHaveBeenCalledWith(
            'https://youtube.com/watch?v=other',
        )
        expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
        expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
        expect(
            mockObserve.mock.calls.map(
                (c) => (c[0] as { stage: string }).stage,
            ),
        ).toEqual(['ytdlp_url'])
        // The pass already counted bridge_total fail; this rescue offsets it
        // in the failed-play alert (#3079 review).
        expect(mockRescuedInc).toHaveBeenCalledTimes(1)
    })

    it('fails fast when the different-URL attempt also fails', async () => {
        const ext = makeExt({ id: 'pass-rescue-fail' })
        await expect(
            createResilientStream(
                makeTrack({ url: 'https://youtube.com/watch?v=a' }),
                ext,
            ),
        ).rejects.toThrow('Bridge exhausted')
        mockStreamViaYtDlp.mockClear()
        mockStreamViaSoundCloud.mockClear()
        mockObserve.mockClear()

        await expect(
            createResilientStream(
                makeTrack({ url: 'https://youtube.com/watch?v=b' }),
                ext,
            ),
        ).rejects.toThrow('Bridge exhausted')

        expect(mockStreamViaYtDlp).toHaveBeenCalledTimes(1)
        expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
        expect(stageCount('bridge_total')).toBe(0)
        expect(mockRescuedInc).not.toHaveBeenCalled()
    })

    it('does not leak the exhausted state into a new play', async () => {
        await expect(
            createResilientStream(makeTrack(), makeExt({ id: 'pass-1' })),
        ).rejects.toThrow('Bridge exhausted')

        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)
        await expect(
            createResilientStream(makeTrack(), makeExt({ id: 'pass-2' })),
        ).resolves.toBe(fakeStream)
    })

    it('does not block a pass that succeeded', async () => {
        const ext = makeExt({ id: 'pass-ok' })
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)
        await createResilientStream(makeTrack(), ext)

        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)
        await expect(createResilientStream(makeTrack(), ext)).resolves.toBe(
            fakeStream,
        )
    })

    it('never guards calls without a pass scope', async () => {
        for (const ext of [undefined, makeExt(null), {}]) {
            mockStreamViaYtDlp.mockClear()
            await expect(
                createResilientStream(makeTrack(), ext),
            ).rejects.toThrow('Bridge exhausted')
            await expect(
                createResilientStream(makeTrack(), ext),
            ).rejects.toThrow('Bridge exhausted')
            expect(mockStreamViaYtDlp).toHaveBeenCalledTimes(2)
        }
    })
})

describe('streamSpotifyTrackViaBridge', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockIsAvailable.mockReturnValue(true)
    })

    const spotify = () => ({
        ...makeTrack({ url: 'https://open.spotify.com/track/abc' }),
        source: 'spotify' as const,
    })

    it('sends Spotify tracks straight to the bridge', async () => {
        mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])
        mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

        await expect(streamSpotifyTrackViaBridge(spotify())).resolves.toBe(
            fakeStream,
        )

        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(1)
        expect(mockObserve).toHaveBeenCalledWith(
            { stage: 'bridge_total', outcome: 'ok' },
            expect.any(Number),
        )
    })

    it('rejects when the bridge is exhausted so the track is skipped', async () => {
        mockSearchYtDlpCandidates.mockRejectedValue(new Error('yt fail'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(streamSpotifyTrackViaBridge(spotify())).rejects.toThrow(
            'Bridge exhausted',
        )
    })

    describe('Apple Music tracks', () => {
        const url = 'https://music.apple.com/us/song/hello/1544494722'
        const appleMusic = () => ({
            ...makeTrack({ url }),
            source: 'apple_music' as const,
        })

        it('streams the validated hit, not the first one', async () => {
            mockSearchYtDlpCandidates.mockResolvedValueOnce([
                hit({ id: 'other', title: 'Another Song', channel: 'Someone' }),
                hit({ id: 'right' }),
            ])
            mockStreamViaYtDlp.mockResolvedValue(fakeStream)

            await expect(
                streamSpotifyTrackViaBridge(appleMusic()),
            ).resolves.toBe(fakeStream)

            expect(
                mockStreamViaYtDlp.mock.calls.map(([asked]) => asked),
            ).toEqual(['https://www.youtube.com/watch?v=right'])
        })

        // cleanTitle drops "(Acoustic)". Without it the first search returned a
        // live take within the length limit, and the broad search never ran.
        it('asks the first search for the version in the title', async () => {
            mockCleanTitle.mockReturnValue('Creep')
            mockCleanAuthor.mockReturnValue('Radiohead')
            mockCleanSearchQuery.mockReturnValue('Creep Radiohead')
            mockSearchYtDlpCandidates.mockResolvedValueOnce([
                hit({ title: 'Creep (Acoustic)', channel: 'Radiohead' }),
            ])
            mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

            await streamSpotifyTrackViaBridge({
                ...appleMusic(),
                title: 'Creep (Acoustic)',
                author: 'Radiohead',
            })

            expect(
                mockSearchYtDlpCandidates.mock.calls.map(([query]) => query),
            ).toEqual(['Creep Radiohead acoustic official audio'])
        })

        it('remembers where the track was found', async () => {
            mockSearchYtDlpCandidates.mockResolvedValueOnce([hit()])
            mockStreamViaYtDlp.mockResolvedValueOnce(fakeStream)

            await streamSpotifyTrackViaBridge(appleMusic())

            expect(mockSetSpotifySource).toHaveBeenCalledWith(
                url,
                expect.objectContaining({ source: 'youtube', id: 'vid123' }),
                null,
            )
        })

        it('rejects when nothing passes validation', async () => {
            mockSearchYtDlpCandidates.mockResolvedValue([
                hit({ title: 'Another Song', channel: 'Someone' }),
            ])
            mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

            await expect(
                streamSpotifyTrackViaBridge(appleMusic()),
            ).rejects.toThrow('Bridge exhausted')

            expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        })
    })

    it.each(['youtube', 'soundcloud', 'arbitrary'] as const)(
        'leaves %s tracks to the normal extractor chain',
        async (source) => {
            await expect(
                streamSpotifyTrackViaBridge(
                    partial({
                        ...makeTrack(),
                        source,
                    }),
                ),
            ).resolves.toBeNull()

            expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
            expect(mockSearchYtDlpCandidates).not.toHaveBeenCalled()
            expect(mockObserve).not.toHaveBeenCalled()
        },
    )
})

// ---------------------------------------------------------------------------
// Validated YouTube search hit for Spotify tracks
// ---------------------------------------------------------------------------

describe('YouTube search hit validation', () => {
    const spotifyTrack = (title = 'Test Track') =>
        makeTrack({ title, url: 'https://open.spotify.com/track/123' })
    const streamedUrls = () => mockStreamViaYtDlp.mock.calls.map((c) => c[0])

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockImplementation((t: unknown) => t)
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockImplementation(
            (t: unknown, a: unknown) => `${t} ${a}`,
        )
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)
        mockStreamViaSoundCloud.mockResolvedValue(fakeStream)
    })

    it('skips a radio channel rip and streams the next valid hit', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'radio1', channel: 'Musicolor Radio' }),
            hit({ id: 'ok1', channel: 'Some Uploader' }),
        ])

        await expect(createResilientStream(spotifyTrack())).resolves.toBe(
            fakeStream,
        )

        expect(streamedUrls()).toEqual(['https://www.youtube.com/watch?v=ok1'])
    })

    it('prefers the Topic channel over an earlier valid upload', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({
                id: 'upload1',
                title: 'Test Artist - Test Track',
                channel: 'Fan Uploads',
            }),
            hit({ id: 'topic1', channel: 'Test Artist - Topic' }),
        ])

        await createResilientStream(spotifyTrack())

        expect(streamedUrls()).toEqual([
            'https://www.youtube.com/watch?v=topic1',
        ])
    })

    it('logs the chosen video id, channel, duration and score', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([hit({ id: 'topic1' })])

        await createResilientStream(spotifyTrack())

        expect(mockInfoLog).toHaveBeenCalledWith({
            message:
                'Bridge: streamed via yt-dlp YouTube search (Spotify source)',
            data: expect.objectContaining({
                videoId: 'topic1',
                channel: 'Test Artist - Topic',
                videoDurationSec: 210,
                score: expect.any(Number),
            }),
        })
    })

    it('rejects a live version the Spotify title does not ask for', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'live1', title: 'Test Track (Ao Vivo)' }),
            hit({ id: 'studio1' }),
        ])

        await createResilientStream(spotifyTrack())

        expect(streamedUrls()).toEqual([
            'https://www.youtube.com/watch?v=studio1',
        ])
    })

    it('accepts a live version when the Spotify title is live too', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'live1', title: 'Test Track (Ao Vivo)' }),
        ])

        await createResilientStream(spotifyTrack('Test Track (Ao Vivo)'))

        expect(streamedUrls()).toEqual([
            'https://www.youtube.com/watch?v=live1',
        ])
    })

    it('rejects hits whose duration is far from the Spotify duration', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'long1', durationSec: 263 }),
            hit({ id: 'nodur', durationSec: null }),
        ])

        await createResilientStream(spotifyTrack())

        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        expect(mockStreamViaSoundCloud).toHaveBeenCalled()
    })

    it('falls through to the broad search, then SoundCloud, logging the rejected hits', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'radio1', channel: 'Musicolor Radio' }),
            hit({ id: 'other1', title: 'Another Song' }),
        ])
        // SoundCloud answers after the yt-dlp arm has settled.
        mockStreamViaSoundCloud.mockImplementation(
            () =>
                new Promise((resolve) =>
                    setTimeout(() => resolve(fakeStream), 30),
                ),
        )

        await expect(createResilientStream(spotifyTrack())).resolves.toBe(
            fakeStream,
        )

        expect(mockSearchYtDlpCandidates).toHaveBeenCalledTimes(2)
        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
        expect(mockRecordYtDlpFailure).not.toHaveBeenCalled()
        expect(mockObserve.mock.calls.map((c) => c[0])).toEqual([
            { stage: 'ytdlp_search', outcome: 'fail' },
            { stage: 'ytdlp_search_broad', outcome: 'fail' },
            { stage: 'soundcloud_full', outcome: 'ok' },
            { stage: 'bridge_total', outcome: 'ok' },
        ])
        const noMatch = mockWarnLog.mock.calls.find((c) =>
            (c[0] as { message: string }).message.startsWith(
                'Bridge: no validated YouTube search hit',
            ),
        )
        expect(
            (noMatch?.[0] as { data: { rejected: unknown } }).data.rejected,
        ).toEqual([
            expect.objectContaining({ id: 'radio1', reason: 'channel' }),
            expect.objectContaining({ id: 'other1', reason: 'title' }),
        ])
    })

    it('fingerprints the exhausted event as no_match', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([
            hit({ id: 'long1', durationSec: 400 }),
        ])
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(createResilientStream(spotifyTrack())).rejects.toThrow(
            'Bridge exhausted',
        )

        expect(mockCaptureMessage.mock.calls[0][4]).toEqual([
            'youtube-extraction-exhausted',
            'no_match',
        ])
    })
})

describe('YouTube failure goes straight to SoundCloud', () => {
    const youtubeTrack = () =>
        makeTrack({ url: 'https://www.youtube.com/watch?v=abcdefghijk' })
    const exhaustedStages = () =>
        (
            mockWarnLog.mock.calls.find(
                (c) =>
                    (c[0] as { message: string }).message ===
                    'Bridge: all stages exhausted',
            )?.[0] as { data: { stages: string[] } }
        ).data.stages

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
        mockStreamViaYtDlp.mockRejectedValue(
            new Error("Sign in to confirm you're not a bot"),
        )
        mockSearchYtDlpCandidates.mockRejectedValue(
            new Error("Sign in to confirm you're not a bot"),
        )
    })

    it('plays the SoundCloud core search after yt-dlp and the race searches fail', async () => {
        mockExtractSongCore.mockReturnValue('Core')
        mockStreamViaSoundCloud
            .mockRejectedValueOnce(new Error('sc full'))
            .mockRejectedValueOnce(new Error('sc title'))
            .mockResolvedValueOnce(fakeStream)

        await expect(createResilientStream(youtubeTrack())).resolves.toBe(
            fakeStream,
        )
        expect(mockStampFallbackStage).toHaveBeenCalledWith(
            expect.anything(),
            'soundcloud-core',
        )
    })

    it('lists only yt-dlp and SoundCloud stages when all exhaust', async () => {
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(createResilientStream(youtubeTrack())).rejects.toThrow(
            'Bridge exhausted',
        )
        expect(exhaustedStages()).toEqual([
            'yt-dlp-url',
            'soundcloud-full',
            'soundcloud-title',
        ])
    })

    it('clears the previous play stamps before resolving', async () => {
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)
        const track = youtubeTrack()

        await createResilientStream(track)

        expect(mockClearBridgeStamps).toHaveBeenCalledWith(track)
    })
})

describe('createResilientStream inside a synthetic play probe (#2920)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
    })

    it('still returns the stream but observes no play stage', async () => {
        mockStreamViaYtDlp.mockResolvedValue(fakeStream)

        const result = await runAsPlayProbe(() =>
            createResilientStream(makeTrack({ url: 'https://y/ok' })),
        )

        expect(result).toBe(fakeStream)
        expect(mockObserve).not.toHaveBeenCalled()
    })

    it('throws on exhaustion without a Sentry event or the exhausted log line', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt-dlp failed'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('no results'))

        await expect(
            runAsPlayProbe(() =>
                createResilientStream(makeTrack({ title: 'Some Song' })),
            ),
        ).rejects.toThrow('Bridge exhausted')

        expect(mockCaptureMessage).not.toHaveBeenCalled()
        expect(mockWarnLog).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Bridge: all stages exhausted',
            }),
        )
        expect(mockObserve).not.toHaveBeenCalled()
    })
})

describe('yt-dlp and SoundCloud race (#2871)', () => {
    const track = () => makeTrack({ url: 'https://y/race' })
    const stageCalls = () =>
        mockObserve.mock.calls.map(
            (c) => c[0] as { stage: string; outcome: string },
        )
    const makeStream = () =>
        Object.assign(new EventEmitter(), { destroy: jest.fn() }) as any
    const defer = () => {
        let resolve!: (value: unknown) => void
        let reject!: (error: unknown) => void
        const promise = new Promise((res, rej) => {
            resolve = res
            reject = rej
        })
        return { promise, resolve, reject }
    }
    const flush = () => new Promise((resolve) => setImmediate(resolve))
    let unhandled: unknown[]
    const onUnhandled = (reason: unknown) => unhandled.push(reason)

    beforeEach(() => {
        jest.clearAllMocks()
        mockStreamViaYtDlp.mockReset()
        mockStreamViaSoundCloud.mockReset()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
        unhandled = []
        process.on('unhandledRejection', onUnhandled)
    })

    afterEach(() => {
        process.off('unhandledRejection', onUnhandled)
    })

    it('uses SoundCloud when it answers first and destroys the late yt-dlp stream', async () => {
        const yt = defer()
        const sc = makeStream()
        const ytStream = makeStream()
        mockStreamViaYtDlp.mockReturnValue(yt.promise)
        mockStreamViaSoundCloud.mockResolvedValue(sc)

        await expect(createResilientStream(track())).resolves.toBe(sc)
        expect(ytStream.destroy).not.toHaveBeenCalled()

        yt.resolve(ytStream)
        await flush()

        expect(ytStream.destroy).toHaveBeenCalledTimes(1)
        expect(sc.destroy).not.toHaveBeenCalled()
        expect(unhandled).toEqual([])
    })

    it('does not count a yt-dlp stopped by the race as a yt-dlp failure', async () => {
        const yt = defer()
        const sc = makeStream()
        mockStreamViaYtDlp.mockReturnValue(yt.promise)
        mockStreamViaSoundCloud.mockResolvedValue(sc)

        await expect(createResilientStream(track())).resolves.toBe(sc)
        yt.reject(new RaceLostError())
        await flush()

        expect(mockRecordYtDlpFailure).not.toHaveBeenCalled()
        expect(stageCalls()).not.toContainEqual({
            stage: 'ytdlp_url',
            outcome: 'fail',
        })
        expect(mockWarnLog).not.toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Bridge: yt-dlp failed, falling back to SoundCloud',
            }),
        )
        expect(unhandled).toEqual([])
    })

    it('does not count a SoundCloud stopped by the race as a SoundCloud miss', async () => {
        const sc = defer()
        const ytStream = makeStream()
        mockStreamViaYtDlp.mockResolvedValue(ytStream)
        mockStreamViaSoundCloud.mockReturnValue(sc.promise)

        await expect(createResilientStream(track())).resolves.toBe(ytStream)
        sc.reject(new RaceLostError())
        await flush()

        expect(stageCalls()).not.toContainEqual({
            stage: 'soundcloud_full',
            outcome: 'fail',
        })
        expect(mockWarnLog).not.toHaveBeenCalled()
        expect(unhandled).toEqual([])
    })

    it('uses yt-dlp when it answers first and destroys the late SoundCloud stream', async () => {
        const sc = defer()
        const scStream = makeStream()
        const ytStream = makeStream()
        mockStreamViaYtDlp.mockResolvedValue(ytStream)
        mockStreamViaSoundCloud.mockReturnValue(sc.promise)

        await expect(createResilientStream(track())).resolves.toBe(ytStream)

        sc.resolve(scStream)
        await flush()

        expect(scStream.destroy).toHaveBeenCalledTimes(1)
        expect(ytStream.destroy).not.toHaveBeenCalled()
        expect(unhandled).toEqual([])
    })

    it('still awaits and uses SoundCloud when yt-dlp fails first', async () => {
        const sc = defer()
        const scStream = makeStream()
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt fail'))
        mockStreamViaSoundCloud.mockReturnValue(sc.promise)

        const result = createResilientStream(track())
        await flush()
        sc.resolve(scStream)

        await expect(result).resolves.toBe(scStream)
        expect(mockRecordYtDlpFailure).toHaveBeenCalledTimes(1)
        expect(stageCalls()).toEqual([
            { stage: 'ytdlp_url', outcome: 'fail' },
            { stage: 'soundcloud_full', outcome: 'ok' },
            { stage: 'bridge_total', outcome: 'ok' },
        ])
    })

    it('still awaits and uses yt-dlp when SoundCloud fails first', async () => {
        const yt = defer()
        const ytStream = makeStream()
        mockStreamViaYtDlp.mockReturnValue(yt.promise)
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        const result = createResilientStream(track())
        await flush()
        yt.resolve(ytStream)

        await expect(result).resolves.toBe(ytStream)
        expect(mockRecordYtDlpSuccess).toHaveBeenCalledTimes(1)
        expect(mockRecordYtDlpFailure).not.toHaveBeenCalled()
        expect(stageCalls()).toEqual([
            { stage: 'soundcloud_full', outcome: 'fail' },
            { stage: 'soundcloud_title', outcome: 'fail' },
            { stage: 'ytdlp_url', outcome: 'ok' },
            { stage: 'bridge_total', outcome: 'ok' },
        ])
    })

    it('falls through to the exhausted path when both arms fail', async () => {
        mockStreamViaYtDlp.mockRejectedValue(new Error('yt fail'))
        mockStreamViaSoundCloud.mockRejectedValue(new Error('sc fail'))

        await expect(createResilientStream(track())).rejects.toThrow(
            'Bridge exhausted',
        )

        expect(mockRecordYtDlpFailure).toHaveBeenCalledTimes(1)
        expect(stageCalls().at(-1)).toEqual({
            stage: 'bridge_total',
            outcome: 'fail',
        })
        expect(unhandled).toEqual([])
    })

    it('does not leak an unhandled rejection when the loser fails late', async () => {
        const yt = defer()
        const sc = makeStream()
        mockStreamViaYtDlp.mockReturnValue(yt.promise)
        mockStreamViaSoundCloud.mockResolvedValue(sc)

        await expect(createResilientStream(track())).resolves.toBe(sc)
        yt.reject(new Error('late yt failure'))
        await flush()
        await flush()

        expect(unhandled).toEqual([])
    })

    it('skips the race while yt-dlp is blocked', async () => {
        const sc = makeStream()
        mockStreamViaSoundCloud.mockResolvedValue(sc)
        mockIsYtDlpBlocked.mockReturnValue(true)

        await expect(createResilientStream(track())).resolves.toBe(sc)
        expect(mockStreamViaYtDlp).not.toHaveBeenCalled()
    })
})

// 2026-12-22: autoplay picked the artist's own SoundCloud upload, which is DRM
// protected, and the play ended as "all stages exhausted" without ever asking
// YouTube, where the same song streams.
describe('a SoundCloud upload that cannot be streamed', () => {
    const scUrl = 'https://soundcloud.com/test-artist/test-track'
    const scTrack = () => makeTrack({ url: scUrl })
    const drm = new Error('ERROR: [soundcloud] 1: This video is DRM protected')

    beforeEach(() => {
        jest.clearAllMocks()
        mockCleanTitle.mockReturnValue('Test Track')
        mockCleanAuthor.mockReturnValue('Test Artist')
        mockCleanSearchQuery.mockReturnValue('test track test artist')
        mockExtractSongCore.mockReturnValue(null)
        mockIsAvailable.mockReturnValue(true)
        mockIsYtDlpBlocked.mockReturnValue(false)
        mockStreamViaYtDlp.mockImplementation((url: string) =>
            url === scUrl ? Promise.reject(drm) : Promise.resolve(fakeStream),
        )
    })

    it('plays the validated YouTube match before any SoundCloud re-upload', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([hit()])
        mockStreamViaSoundCloud.mockResolvedValue({ reupload: true })

        await expect(createResilientStream(scTrack())).resolves.toBe(fakeStream)

        expect(mockStreamViaYtDlp).toHaveBeenLastCalledWith(
            expect.stringContaining('vid123'),
        )
        expect(mockStreamViaSoundCloud).not.toHaveBeenCalled()
    })

    it('still falls back to SoundCloud when YouTube has no match', async () => {
        const reupload = { reupload: true }
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockResolvedValue(reupload)

        await expect(createResilientStream(scTrack())).resolves.toBe(reupload)
    })

    it('reports the YouTube searches among the stages tried', async () => {
        mockSearchYtDlpCandidates.mockResolvedValue([])
        mockStreamViaSoundCloud.mockResolvedValue(null)

        await expect(createResilientStream(scTrack())).rejects.toThrow(
            'Bridge exhausted',
        )
        expect(mockCaptureMessage.mock.calls[0][3]).toMatchObject({
            stages_tried: expect.stringContaining(
                'yt-dlp-url,yt-dlp-search,yt-dlp-search-broad,soundcloud-full',
            ),
        })
    })
})
