import { partial } from '../../../../../../tests/utils/partial.js'
import { QueryType } from 'discord-player'
import type { VoiceChannel } from 'discord.js'

const mockObserve = jest.fn()
jest.mock('../../../../../utils/monitoring/prometheus', () => ({
    playStageSeconds: { observe: (...args: unknown[]) => mockObserve(...args) },
}))

const warnLogMock = jest.fn()
const infoLogMock = jest.fn()
const addBreadcrumbMock = jest.fn()
const isSpotifyBlockedMock = jest.fn<boolean, []>()
const awaitHydrationMock = jest.fn<Promise<void>, []>()
const spotifyBlockRemainingSecondsMock = jest.fn<number, []>()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: warnLogMock,
    infoLog: infoLogMock,
    debugLog: jest.fn(),
}))

jest.mock('../../../../../handlers/player/spotifyApiFailureLog', () => ({
    awaitSpotifyBlockHydration: () => awaitHydrationMock(),
    isSpotifyBlocked: () => isSpotifyBlockedMock(),
    spotifyBlockRemainingSeconds: () => spotifyBlockRemainingSecondsMock(),
}))

jest.mock('@lucky/shared/utils/monitoring', () => ({
    addBreadcrumb: addBreadcrumbMock,
}))

import {
    resolveQueryWithFallbacks,
    emitPlayResolutionTelemetry,
    preferExactMatch,
} from './resolveProvider'

describe('resolveQueryWithFallbacks', () => {
    let mockPlayer: any
    let mockVoiceChannel: any
    let mockPlayOptions: any

    beforeEach(() => {
        jest.clearAllMocks()
        isSpotifyBlockedMock.mockReturnValue(false)
        awaitHydrationMock.mockResolvedValue(undefined)
        spotifyBlockRemainingSecondsMock.mockReturnValue(0)

        mockVoiceChannel = {
            id: 'vc-1',
            members: new Map(),
        } as unknown as VoiceChannel

        mockPlayOptions = {
            searchEngine: QueryType.AUTO,
        }

        mockPlayer = {
            play: jest.fn(),
        }
    })

    describe('primary resolution success', () => {
        it('should resolve successfully on primary attempt', async () => {
            const mockTrack = { title: 'Test Song' }
            mockPlayer.play.mockResolvedValue(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.AUTO,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('primary')
            expect(telemetry.requestedProvider).toBe('default')
            expect(telemetry.latencyMs).toBeGreaterThanOrEqual(0)
            expect(telemetry.errorClass).toBeUndefined()
        })
    })

    describe('request made while the next track is still loading', () => {
        // Prod, guild "Job", 2026-11-16: /play "im tired zendaya" arrived
        // while the autoplay pick "Chamyto Freestyle 2" was current but its
        // stream still resolving. discord-player's play() appends the request
        // and calls node.play() because isPlaying() is false, which
        // dispatched the next autoplay pick ahead of the request.
        it('keeps play() from dispatching the track queued behind the loading one', async () => {
            const dispatch = jest.fn(async () => undefined)
            const queue = {
                currentTrack: { title: 'Chamyto Freestyle 2' },
                isPlaying: () => false,
                node: { play: dispatch },
            }
            mockVoiceChannel.guild = { id: 'guild-job' }
            mockPlayer.nodes = { get: jest.fn(() => queue) }
            mockPlayer.play.mockImplementation(async () => {
                await queue.node.play()
                return { title: "Rue's I'm Tired (with Zendaya)" }
            })

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'im tired zendaya',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(mockPlayer.nodes.get).toHaveBeenCalledWith('guild-job')
            expect(dispatch).not.toHaveBeenCalled()
            expect(queue.node.play).toBe(dispatch)
        })

        it('still starts a queue that has nothing current', async () => {
            const dispatch = jest.fn(async () => undefined)
            const queue = {
                currentTrack: null,
                isPlaying: () => false,
                node: { play: dispatch },
            }
            mockVoiceChannel.guild = { id: 'guild-job' }
            mockPlayer.nodes = { get: jest.fn(() => queue) }
            mockPlayer.play.mockImplementation(async () => {
                await queue.node.play()
                return { title: 'Minto pra quem perguntar' }
            })

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'minto pra quem perguntar',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(dispatch).toHaveBeenCalledTimes(1)
        })
    })

    describe('Spotify blocked by a 429 (#2971)', () => {
        beforeEach(() => {
            isSpotifyBlockedMock.mockReturnValue(true)
            spotifyBlockRemainingSecondsMock.mockReturnValue(540)
        })

        it('loads the persisted block before deciding (#2971)', async () => {
            isSpotifyBlockedMock.mockReturnValue(false)
            awaitHydrationMock.mockImplementation(async () => {
                isSpotifyBlockedMock.mockReturnValue(true)
            })
            mockPlayer.play.mockResolvedValueOnce({ title: 'Test Song' })

            const { telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(awaitHydrationMock).toHaveBeenCalledTimes(1)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
            expect(mockPlayer.play).toHaveBeenCalledTimes(1)
        })

        it('skips the Spotify arm and its retry, going straight to YouTube', async () => {
            const mockTrack = { title: 'Test Song' }
            mockPlayer.play.mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
            expect(mockPlayer.play).toHaveBeenCalledTimes(1)
            expect(mockPlayer.play).toHaveBeenCalledWith(
                mockVoiceChannel,
                'test query',
                expect.objectContaining({
                    searchEngine: QueryType.YOUTUBE_SEARCH,
                }),
            )
        })

        it('logs one info line with the remaining seconds and no primary warn', async () => {
            mockPlayer.play.mockResolvedValueOnce({ title: 'Test Song' })

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(infoLogMock).toHaveBeenCalledTimes(1)
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Spotify blocked, skipping primary search',
                    data: expect.objectContaining({ remainingSeconds: 540 }),
                }),
            )
            expect(warnLogMock).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Primary search failed, falling back to YouTube',
                }),
            )
        })

        it('does not skip a non-Spotify primary engine', async () => {
            mockPlayer.play.mockResolvedValueOnce({ title: 'Test Song' })

            const { telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'youtube',
                searchEngine: QueryType.YOUTUBE_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(telemetry.resolvedVia).toBe('primary')
            expect(infoLogMock).not.toHaveBeenCalled()
        })
    })

    describe('fallback resolution', () => {
        it('should fallback to YouTube when primary fails and provider is specified', async () => {
            const primaryError = new Error('Primary failed')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'youtube',
                searchEngine: QueryType.YOUTUBE_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Primary search failed, falling back to YouTube',
                }),
            )
        })

        it('should block SpotifyExtractor in YouTube fallback so it cannot intercept text queries', async () => {
            const primaryError = new Error(
                'No results found (Spotify extractor)',
            )
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockResolvedValueOnce(mockTrack)

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'pink floyd wish you were here',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            const youtubeFallbackCall = mockPlayer.play.mock.calls[1]
            expect(youtubeFallbackCall[2]).toMatchObject({
                searchEngine: QueryType.YOUTUBE_SEARCH,
                // Both of these claim plain text queries via a permissive
                // validate(). AttachmentExtractor swallowing this arm is what
                // made every fallback report itself as the attachment
                // extractor in production (#1930).
                blockExtractors: expect.arrayContaining([
                    'com.discord-player.itsmaat.spotifyextractor',
                    'com.discord-player.attachmentextractor',
                ]),
            })
        })

        it('should fallback to SoundCloud when YouTube also fails', async () => {
            const primaryError = new Error('Primary failed')
            const youtubeError = new Error('YouTube failed')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockRejectedValueOnce(youtubeError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'soundcloud',
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('soundcloud-fallback')
            expect(warnLogMock).toHaveBeenCalledTimes(2)
        })

        it('should block SpotifyExtractor in SoundCloud fallback so it cannot intercept text queries', async () => {
            const primaryError = new Error(
                'No results found (Spotify extractor)',
            )
            const youtubeError = new Error('YouTube failed')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockRejectedValueOnce(youtubeError)
                .mockResolvedValueOnce(mockTrack)

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'pink floyd wish you were here',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            const soundcloudFallbackCall = mockPlayer.play.mock.calls[2]
            expect(soundcloudFallbackCall[2]).toMatchObject({
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                blockExtractors: expect.arrayContaining([
                    'com.discord-player.itsmaat.spotifyextractor',
                    'com.discord-player.attachmentextractor',
                ]),
            })
        })

        it('keeps the YouTube extractor off the SoundCloud fallback arm', async () => {
            // discord-player-youtubei's validate() accepts any string, and it
            // registers before SoundCloud, so without the block it claims
            // SOUNDCLOUD_SEARCH and the "SoundCloud" arm re-runs YouTube.
            mockPlayer.play
                .mockRejectedValueOnce(new Error('Primary failed'))
                .mockRejectedValueOnce(new Error('YouTube failed'))
                .mockResolvedValueOnce({ track: { title: 'Test Song' } })

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'domadinho tamixanny',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            const youtubeCall = mockPlayer.play.mock.calls[1]
            expect(youtubeCall[2].blockExtractors).not.toContain(
                'com.retrouser955.discord-player.discord-player-youtubei',
            )
            const soundcloudCall = mockPlayer.play.mock.calls[2]
            expect(soundcloudCall[2].blockExtractors).toContain(
                'com.retrouser955.discord-player.discord-player-youtubei',
            )
        })

        it('never lets a text-search arm reach an extractor that cannot search', async () => {
            const mockTrack = { title: 'Test Song' }
            mockPlayer.play
                .mockRejectedValueOnce(new Error('Primary failed'))
                .mockRejectedValueOnce(new Error('YouTube failed'))
                .mockResolvedValueOnce({ track: mockTrack })

            await resolveQueryWithFallbacks({
                player: partial(mockPlayer),
                voiceChannel: partial(mockVoiceChannel),
                query: 'chico preto jurandyr',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            // Arms 2 and 3 are the text-search fallbacks. Neither may leave
            // AttachmentExtractor unblocked: it accepts the query, cannot
            // serve it, and then masks which provider actually failed.
            for (const call of mockPlayer.play.mock.calls.slice(1)) {
                expect(call[2].blockExtractors).toContain(
                    'com.discord-player.attachmentextractor',
                )
            }
        })
    })

    // #2145: a plain-text query ("human nature", "chicago michael jackson",
    // "eu vi tudo zimbra") surfaced NoResultError from the Spotify extractor
    // in prod even though Spotify resolves those trivially in its own
    // client. discord-player-spotify's client-credentials search() swallows
    // any failure (including a transient token/network hiccup) into an
    // empty result, which becomes NoResultError here — indistinguishable
    // from a genuine no-match on this side, but worth one immediate retry.
    describe('primary retry on NoResultError (#2145)', () => {
        class NoResultError extends Error {
            constructor(message: string) {
                super(message)
                this.name = 'NoResultError'
            }
        }

        it('retries the primary provider once and resolves without falling back', async () => {
            const noResultError = new NoResultError(
                'No results found for "human nature" (Extractor: com.discord-player.itsmaat.spotifyextractor)',
            )
            const mockTrack = { title: 'Human Nature' }

            mockPlayer.play
                .mockRejectedValueOnce(noResultError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'human nature',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('primary')
            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
            // No fallback warning: the retry recovered before conceding.
            expect(warnLogMock).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Primary search failed, falling back to YouTube',
                }),
            )
        })

        it('falls back to YouTube when the retry also fails', async () => {
            const noResultError = new NoResultError('No results found')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(noResultError)
                .mockRejectedValueOnce(noResultError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'human nature',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
            expect(mockPlayer.play).toHaveBeenCalledTimes(3)
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Primary search failed, falling back to YouTube',
                }),
            )
        })

        it('does not retry a non-NoResultError primary failure', async () => {
            const primaryError = new Error('Primary failed')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockResolvedValueOnce(mockTrack)

            const { telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            // One primary call, then straight to the YouTube fallback — no
            // extra retry call in between.
            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
        })

        it('does not retry a NoResultError when the primary provider is YouTube', async () => {
            const noResultError = new NoResultError('No results found')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(noResultError)
                .mockResolvedValueOnce(mockTrack)

            const { telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'youtube',
                searchEngine: QueryType.YOUTUBE_SEARCH,
                playOptions: mockPlayOptions,
            })

            // The retry exists for Spotify's swallowed client-credentials
            // failure only. An explicit YouTube no-result is a real
            // no-match, so it goes straight to the next fallback arm — one
            // primary call, then one YouTube-fallback call.
            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
            expect(telemetry.resolvedVia).toBe('youtube-fallback')
        })
    })

    describe('HOSTED_YOUTUBE_ENABLED = false', () => {
        const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

        beforeEach(() => {
            process.env.HOSTED_YOUTUBE_ENABLED = 'false'
        })

        afterEach(() => {
            if (originalEnv === undefined) {
                delete process.env.HOSTED_YOUTUBE_ENABLED
            } else {
                process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
            }
        })

        it('skips the YouTube fallback arm entirely and resolves via SoundCloud', async () => {
            const primaryError = new Error('Primary failed')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('soundcloud-fallback')
            // Exactly primary + soundcloud, no YouTube attempt in between.
            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
            expect(mockPlayer.play.mock.calls[1][2]).toMatchObject({
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
            })
            expect(warnLogMock).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Primary search failed, falling back to YouTube',
                }),
            )
        })

        it('a Spotify query that fails still resolves via SoundCloud, not YouTube', async () => {
            const primaryError = new Error('No results found (Spotify)')
            const mockTrack = { title: 'Wish You Were Here' }

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'pink floyd wish you were here',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('soundcloud-fallback')
            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
            for (const call of mockPlayer.play.mock.calls) {
                expect(call[2].searchEngine).not.toBe(QueryType.YOUTUBE_SEARCH)
            }
        })

        it('still throws when SoundCloud also fails, with no YouTube attempt counted', async () => {
            const primaryError = new Error('Primary failed')
            const soundcloudError = new Error('SoundCloud failed')

            mockPlayer.play
                .mockRejectedValueOnce(primaryError)
                .mockRejectedValueOnce(soundcloudError)

            await expect(
                resolveQueryWithFallbacks({
                    player: mockPlayer,
                    voiceChannel: mockVoiceChannel,
                    query: 'test query',
                    requestedProvider: 'default',
                    searchEngine: QueryType.SPOTIFY_SEARCH,
                    playOptions: mockPlayOptions,
                }),
            ).rejects.toThrow('SoundCloud failed')

            expect(mockPlayer.play).toHaveBeenCalledTimes(2)
        })

        it('still runs the #2145 Spotify retry before falling back to SoundCloud', async () => {
            // The retry-on-NoResultError check (isNoResultError) runs before
            // the isHostedYoutubeEnabled() branch, so a genuine NoResultError
            // still pays for the retry even with the flag off. A regression
            // that drops or reorders the retry would make this 2 calls
            // instead of 3.
            class NoResultError extends Error {
                constructor(message: string) {
                    super(message)
                    this.name = 'NoResultError'
                }
            }
            const noResultError = new NoResultError('No results found')
            const mockTrack = { title: 'Test Song' }

            mockPlayer.play
                .mockRejectedValueOnce(noResultError)
                .mockRejectedValueOnce(noResultError)
                .mockResolvedValueOnce(mockTrack)

            const { result, telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            expect(result).toEqual(mockTrack)
            expect(telemetry.resolvedVia).toBe('soundcloud-fallback')
            expect(mockPlayer.play).toHaveBeenCalledTimes(3)
            expect(mockPlayer.play.mock.calls[2][2]).toMatchObject({
                searchEngine: QueryType.SOUNDCLOUD_SEARCH,
            })
        })
    })

    describe('failure handling', () => {
        it('should include error class when all attempts fail', async () => {
            class CustomError extends Error {
                constructor() {
                    super('Custom failure')
                    this.name = 'CustomError'
                }
            }

            mockPlayer.play
                .mockRejectedValueOnce(new CustomError())
                .mockRejectedValueOnce(new CustomError())
                .mockRejectedValueOnce(new CustomError())

            await expect(
                resolveQueryWithFallbacks({
                    player: mockPlayer,
                    voiceChannel: mockVoiceChannel,
                    query: 'test query',
                    requestedProvider: 'soundcloud',
                    searchEngine: QueryType.SOUNDCLOUD_SEARCH,
                    playOptions: mockPlayOptions,
                }),
            ).rejects.toBeInstanceOf(CustomError)
        })

        it('should throw immediately when AUTO searchEngine and primary fails', async () => {
            const primaryError = new Error('Primary failed')
            mockPlayer.play.mockRejectedValueOnce(primaryError)

            await expect(
                resolveQueryWithFallbacks({
                    player: mockPlayer,
                    voiceChannel: mockVoiceChannel,
                    query: 'test query',
                    requestedProvider: 'default',
                    searchEngine: QueryType.AUTO,
                    playOptions: mockPlayOptions,
                }),
            ).rejects.toThrow('Primary failed')

            expect(warnLogMock).not.toHaveBeenCalled()
        })
    })

    describe('latency measurement', () => {
        it('should measure latency accurately', async () => {
            const mockTrack = { title: 'Test Song' }
            mockPlayer.play.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        setTimeout(() => resolve(mockTrack), 50)
                    }),
            )

            const { telemetry } = await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'test query',
                requestedProvider: 'default',
                searchEngine: QueryType.AUTO,
                playOptions: mockPlayOptions,
            })

            expect(telemetry.latencyMs).toBeGreaterThanOrEqual(40)
        })
    })

    describe('search relevance', () => {
        it('passes an afterSearch reranker through on every arm', async () => {
            const mockTrack = { title: 'Test Song' }
            mockPlayer.play
                .mockRejectedValueOnce(new Error('Primary failed'))
                .mockRejectedValueOnce(new Error('YouTube failed'))
                .mockResolvedValueOnce(mockTrack)

            await resolveQueryWithFallbacks({
                player: mockPlayer,
                voiceChannel: mockVoiceChannel,
                query: 'Prince',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: mockPlayOptions,
            })

            for (const call of mockPlayer.play.mock.calls) {
                expect(call[2].afterSearch).toEqual(expect.any(Function))
            }
        })
    })
})

function makeMockTrack(title: string, author: string) {
    return { title, author, metadata: null, setMetadata: jest.fn() }
}

describe('resolveQueryWithFallbacks onSearchResolved', () => {
    const channel = partial({ id: 'vc-1' })
    const searchResultOf = (...titles: string[]) =>
        partial({
            tracks: titles.map((t) => makeMockTrack(t, 'Artist')),
            hasPlaylist: () => false,
        })

    it('times each search through ranking and excludes subsequent playback', async () => {
        jest.useFakeTimers()
        mockObserve.mockClear()
        const play = jest
            .fn()
            .mockImplementationOnce(async () => {
                jest.advanceTimersByTime(300)
                throw new Error('primary failed')
            })
            .mockImplementationOnce(async (_c, _q, opts) => {
                jest.advanceTimersByTime(500)
                const result = await opts.afterSearch(searchResultOf('Song'))
                jest.advanceTimersByTime(800)
                return { track: result.tracks[0] }
            })
        try {
            await resolveQueryWithFallbacks({
                player: partial({ play }),
                voiceChannel: channel,
                query: 'song',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: {},
                onSearchResolved: () => jest.advanceTimersByTime(100),
            })
            expect(mockObserve.mock.calls).toEqual([
                [{ stage: 'search', outcome: 'fail' }, 0.3],
                [{ stage: 'search', outcome: 'ok' }, 0.6],
            ])
        } finally {
            jest.useRealTimers()
        }
    })

    it('is called with the reranked result from inside afterSearch, before play resolves', async () => {
        const seen: unknown[] = []
        let releasePlay!: () => void
        const playGate = new Promise<void>((resolve) => {
            releasePlay = resolve
        })
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf('Song'))
                await playGate
                return { track: { title: 'Song' } }
            }),
        }

        const pending = resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'song',
            requestedProvider: 'default',
            searchEngine: QueryType.AUTO,
            playOptions: {},
            onSearchResolved: (result) => seen.push(result),
        })
        await new Promise((resolve) => setImmediate(resolve))

        expect(seen).toHaveLength(1)
        releasePlay()
        await pending
    })

    it('rejects a track with no title before play starts and before the early reply', async () => {
        const onSearchResolved = jest.fn()
        const startPlayback = jest.fn()
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf(''))
                startPlayback()
                return { track: {} }
            }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'https://soundcloud.com/a/b',
                requestedProvider: 'default',
                searchEngine: QueryType.AUTO,
                playOptions: {},
                onSearchResolved,
            }),
        ).rejects.toMatchObject({ name: 'TrackMetadataUnavailableError' })
        expect(startPlayback).not.toHaveBeenCalled()
        expect(onSearchResolved).not.toHaveBeenCalled()
    })

    it('refuses an ASMR result without trying another provider or replying', async () => {
        const onSearchResolved = jest.fn()
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf('ASMR good boy roleplay'))
                return { track: {} }
            }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'bom garoto',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: {},
                onSearchResolved,
            }),
        ).rejects.toMatchObject({ name: 'AsmrBlockedError' })
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(onSearchResolved).not.toHaveBeenCalled()
    })

    it('stops at an ASMR result from the YouTube fallback, never reaching SoundCloud', async () => {
        const player: any = {
            play: jest
                .fn()
                .mockRejectedValueOnce(new Error('Primary failed'))
                .mockImplementationOnce(
                    async (_c: unknown, _q: unknown, opts: any) => {
                        await opts.afterSearch(searchResultOf('ASMR roleplay'))
                        return { track: {} }
                    },
                )
                .mockResolvedValue({ track: { title: 'Other' } }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'bom garoto',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: {},
            }),
        ).rejects.toMatchObject({ name: 'AsmrBlockedError' })
        expect(player.play).toHaveBeenCalledTimes(2)
    })

    it('blocks an ASMR query even when the result has no metadata to hydrate', async () => {
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf(''))
                return { track: {} }
            }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'asmr bom garoto',
                requestedProvider: 'default',
                searchEngine: QueryType.AUTO,
                playOptions: {},
            }),
        ).rejects.toMatchObject({ name: 'AsmrBlockedError' })
    })

    it('tries the next source when the hit has nothing to do with the query', async () => {
        const onSearchResolved = jest.fn()
        const player: any = {
            play: jest
                .fn()
                .mockImplementationOnce(
                    async (_c: unknown, _q: unknown, opts: any) => {
                        await opts.afterSearch(
                            partial({
                                tracks: [
                                    makeMockTrack(
                                        'Dona do Hospício - Ao vivo',
                                        'Thalles e Júnior',
                                    ),
                                ],
                                hasPlaylist: () => false,
                            }),
                        )
                        return { track: {} }
                    },
                )
                .mockImplementationOnce(
                    async (_c: unknown, _q: unknown, opts: any) => {
                        await opts.afterSearch(
                            partial({
                                tracks: [
                                    makeMockTrack(
                                        'O QUE SEPARA OS HOMENS DOS MENINOS 2',
                                        'Sant',
                                    ),
                                ],
                                hasPlaylist: () => false,
                            }),
                        )
                        return { track: { title: 'O QUE SEPARA 2' } }
                    },
                ),
        }

        const resolution = await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'o que separa os homens dos meninos part 2',
            requestedProvider: 'spotify',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
            onSearchResolved,
        })

        expect(resolution.telemetry.resolvedVia).toBe('youtube-fallback')
        expect(onSearchResolved).toHaveBeenCalledTimes(1)
        expect(onSearchResolved.mock.calls[0][0].tracks[0].author).toBe('Sant')
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message:
                    'Play: search result unrelated to the query, trying the next source',
            }),
        )
    })

    it('fails when no source has anything about the query', async () => {
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf('Unrelated Hit'))
                return { track: {} }
            }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'separa meninos',
                requestedProvider: 'spotify',
                searchEngine: QueryType.SPOTIFY_SEARCH,
                playOptions: {},
            }),
        ).rejects.toMatchObject({ name: 'UnrelatedSearchResultError' })
        expect(player.play).toHaveBeenCalledTimes(3)
    })

    it('moves a related hit ahead of an unrelated first one', async () => {
        const onSearchResolved = jest.fn()
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(
                    partial({
                        tracks: [
                            makeMockTrack('Other Song', 'Someone'),
                            makeMockTrack('Kiss of Life', 'Sade'),
                        ],
                        hasPlaylist: () => false,
                        setTracks(tracks: unknown[]) {
                            return { ...this, tracks }
                        },
                    }),
                )
                return { track: {} }
            }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'kiss of life sade',
            requestedProvider: 'spotify',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
            onSearchResolved,
        })

        expect(onSearchResolved.mock.calls[0][0].tracks[0].title).toBe(
            'Kiss of Life',
        )
    })

    it('lets a query too short to judge through', async () => {
        const onSearchResolved = jest.fn()
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf('Beautiful Day'))
                return { track: {} }
            }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'u2',
            requestedProvider: 'spotify',
            searchEngine: QueryType.SPOTIFY_SEARCH,
            playOptions: {},
            onSearchResolved,
        })

        expect(onSearchResolved).toHaveBeenCalledTimes(1)
    })

    it('is not called for an empty result', async () => {
        const onSearchResolved = jest.fn()
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf())
                return { track: {} }
            }),
        }

        await resolveQueryWithFallbacks({
            player,
            voiceChannel: channel,
            query: 'song',
            requestedProvider: 'default',
            searchEngine: QueryType.AUTO,
            playOptions: {},
            onSearchResolved,
        })

        expect(onSearchResolved).not.toHaveBeenCalled()
    })

    it('never lets a throwing callback fail the play', async () => {
        const player: any = {
            play: jest.fn(async (_c: unknown, _q: unknown, opts: any) => {
                await opts.afterSearch(searchResultOf('Song'))
                return { track: { title: 'Song' } }
            }),
        }

        await expect(
            resolveQueryWithFallbacks({
                player,
                voiceChannel: channel,
                query: 'song',
                requestedProvider: 'default',
                searchEngine: QueryType.AUTO,
                playOptions: {},
                onSearchResolved: () => {
                    throw new Error('callback bug')
                },
            }),
        ).resolves.toMatchObject({ telemetry: { resolvedVia: 'primary' } })
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'onSearchResolved callback failed',
            }),
        )
    })
})

describe('preferExactMatch', () => {
    it('promotes a track whose author exactly matches the query', async () => {
        const tracks = [
            makeMockTrack('Adicto', 'Prince Royce'),
            makeMockTrack('Purple Rain', 'Prince'),
        ]
        const result = {
            hasPlaylist: () => false,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        await preferExactMatch('Prince')(result as any)

        for (const track of tracks) {
            expect(track.setMetadata).toHaveBeenCalledWith({
                requestedQuery: 'Prince',
            })
        }
        expect(result.setTracks).toHaveBeenCalledWith([tracks[1], tracks[0]])
    })

    it.each([
        ['https://open.spotify.com/track/abc123'],
        ['HTTP://open.spotify.com/track/abc123'],
        ['  https://open.spotify.com/track/abc123'],
    ])('does not stamp requestedQuery for a URL query: %s', async (query) => {
        const tracks = [makeMockTrack('Adicto', 'Prince Royce')]
        const result = {
            hasPlaylist: () => false,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        await preferExactMatch(query)(result as any)

        expect(tracks[0].setMetadata).not.toHaveBeenCalled()
    })

    it('promotes a track whose title exactly matches the query', async () => {
        const tracks = [
            makeMockTrack('Some Other Song', 'Someone Else'),
            makeMockTrack('prince', 'A Tribute Band'),
        ]
        const result = {
            hasPlaylist: () => false,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        await preferExactMatch('Prince')(result as any)

        expect(result.setTracks).toHaveBeenCalledWith([tracks[1], tracks[0]])
    })

    it('leaves the result untouched when no exact match exists', async () => {
        const tracks = [
            makeMockTrack('Bohemian Rhapsody', 'Queen'),
            makeMockTrack('Somebody to Love', 'Queen'),
        ]
        const result = {
            hasPlaylist: () => false,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        const returned = await preferExactMatch('bohemian rhapsody queen')(
            result as any,
        )

        expect(result.setTracks).not.toHaveBeenCalled()
        expect(returned).toBe(result)
    })

    it('leaves the result untouched when the exact match is already first', async () => {
        const tracks = [
            makeMockTrack('Purple Rain', 'Prince'),
            makeMockTrack('Adicto', 'Prince Royce'),
        ]
        const result = {
            hasPlaylist: () => false,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        await preferExactMatch('Prince')(result as any)

        expect(result.setTracks).not.toHaveBeenCalled()
    })

    it('skips reordering for playlist results but still stamps requestedQuery', async () => {
        const tracks = [
            makeMockTrack('Adicto', 'Prince Royce'),
            makeMockTrack('Purple Rain', 'Prince'),
        ]
        const result = {
            hasPlaylist: () => true,
            tracks,
            setTracks: jest.fn((): unknown => result),
        }

        await preferExactMatch('Prince')(result as any)

        expect(result.setTracks).not.toHaveBeenCalled()
        for (const track of tracks) {
            expect(track.setMetadata).toHaveBeenCalledWith({
                requestedQuery: 'Prince',
            })
        }
    })

    // #2133: a top hit carrying an unrequested version marker (remix, sped
    // up, etc.) must not win by default over a marker-free candidate.
    describe('unrequested version marker demotion (#2133)', () => {
        it('demotes a remix top hit in favor of a later marker-free candidate', async () => {
            const tracks = [
                makeMockTrack('Song Title (Remix)', 'Some Uploader'),
                makeMockTrack('Song Title', 'The Real Artist'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('Song Title')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it('leaves an already-clean top hit untouched', async () => {
            const tracks = [
                makeMockTrack('Song Title', 'The Real Artist'),
                makeMockTrack('Song Title (Remix)', 'Some Uploader'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('Song Title')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('does not demote when the query itself asks for that version', async () => {
            const tracks = [
                makeMockTrack('Song Title (Remix)', 'Some Uploader'),
                makeMockTrack('Song Title', 'The Real Artist'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('Song Title Remix')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('leaves the result untouched when every candidate carries a marker', async () => {
            const tracks = [
                makeMockTrack('Song Title (Remix)', 'Some Uploader'),
                makeMockTrack('Song Title (Sped Up)', 'Another Uploader'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('Song Title')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('applies the exact-match reorder on top of the marker demotion', async () => {
            const tracks = [
                makeMockTrack('Song Title (Remix)', 'Some Uploader'),
                makeMockTrack('Some Other Song', 'Someone Else'),
                makeMockTrack('song title', 'The Real Artist'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('Song Title')(result as any)

            // Marker demotion promotes tracks[2], the same song without the
            // marker, skipping "Some Other Song". The exact-title pass then
            // finds it already on top.
            expect(result.setTracks).toHaveBeenCalledTimes(1)
            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[2],
                tracks[0],
                tracks[1],
            ])
        })

        it('does not promote an unrelated song over a live top hit', async () => {
            // Prod, 2026-11-16: "ai ja era jorge e mateus" queued Racionais
            // because "Vida Loka, Pt. 1" was the first hit without a marker.
            const tracks = [
                makeMockTrack('Aí Já Era - Ao Vivo', 'Jorge & Mateus'),
                makeMockTrack(
                    'Aí Já Era - Live In Buenos Aires / 2010',
                    'Jorge & Mateus',
                ),
                makeMockTrack('Vida Loka, Pt. 1', "Racionais MC's"),
                makeMockTrack('Coração no 100 - Ao Vivo', 'Erick Montteiro'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            const ranked = await preferExactMatch('ai ja era jorge e mateus')(
                result as any,
            )

            expect(result.setTracks).not.toHaveBeenCalled()
            expect(ranked.tracks[0]).toBe(tracks[0])
        })

        it('does not promote a clean title that is only part of the top title', async () => {
            const tracks = [
                makeMockTrack('Aí Já Era - Ao Vivo', 'Jorge & Mateus'),
                makeMockTrack('Era', 'Someone Else'),
            ]
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }

            await preferExactMatch('ai ja era')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })
    })

    describe('song name followed by artist name', () => {
        const resultOf = (tracks: ReturnType<typeof makeMockTrack>[]) => {
            const result = {
                hasPlaylist: () => false,
                tracks,
                setTracks: jest.fn((): unknown => result),
            }
            return result
        }

        it('promotes the track whose title and author both appear in the query', async () => {
            const tracks = [
                makeMockTrack('Halo', 'Cover Nation'),
                makeMockTrack('Halo', 'Beyoncé'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('halo beyonce')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it('promotes it when the artist comes first too', async () => {
            const tracks = [
                makeMockTrack('Halo', 'Cover Nation'),
                makeMockTrack('Halo', 'Beyoncé'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('Beyonce Halo')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it('tolerates a typo in the song and the artist (prod 2026-11-15)', async () => {
            // "/play eesquinas anavitorias" played Dovirto Fks' "ESQUINA",
            // Spotify's top hit, over ANAVITÓRIA's "Esquinas".
            const tracks = [
                makeMockTrack('ESQUINA', 'Dovirto Fks'),
                makeMockTrack('Esquinas', 'ANAVITÓRIA'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('eesquinas anavitorias')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it.each([
            ['extra letter at the start', 'eesquinas anavitoria'],
            ['extra letter in the middle', 'esquuinas anavitoria'],
            ['extra letter at the end', 'esquinass anavitoria'],
            ['missing letter in the middle', 'esqinas anavitoria'],
            ['missing letter at the end', 'esquinas anavitori'],
            ['wrong letter', 'esquimas anavitoria'],
            ['two letters swapped', 'esquians anavitoria'],
            ['typos in both words', 'esquinnas anavittoria'],
            ['two typos in a long word', 'esquinas aanavitoriaa'],
            ['artist name split in two', 'esquinas ana vitoria'],
            ['artist first, with a typo', 'anavitorria esquinas'],
            ['missing accent and capitals', 'ESQUINAS ANAVITORIA'],
        ])('promotes the named song with a %s', async (_shape, query) => {
            const tracks = [
                makeMockTrack('ESQUINA', 'Dovirto Fks'),
                makeMockTrack('Esquinas', 'ANAVITÓRIA'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch(query)(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it.each([
            ['a semicolon', 'ANAVITÓRIA; Lenine'],
            ['a spaced feature credit', 'ANAVITÓRIA feat. Lenine'],
        ])('splits credits separated by %s', async (_sep, author) => {
            const tracks = [
                makeMockTrack('Lisboa', 'Some Cover Band'),
                makeMockTrack('Lisboa', author),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('lisboa anavitoria')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it('does not split a band name that starts with FT', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('Severely', 'FT Island'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('severely island')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('matches one of several credited artists', async () => {
            const tracks = [
                makeMockTrack('Lisboa', 'Some Cover Band'),
                makeMockTrack('Lisboa', 'ANAVITÓRIA, Lenine'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('lisboaa anavitoria')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })

        it('picks the closest of several near matches', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('Esquinas', 'Anavitorinha'),
                makeMockTrack('Esquinas', 'ANAVITÓRIA'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('esquinas anavitorias')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[2],
                tracks[0],
                tracks[1],
            ])
        })

        it('does not treat a too-different word as a typo', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('Esquinas', 'ANAVITÓRIA'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('esquilos anabela')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('prefers an exact word match over a near one', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('Esquinas', 'Anavitorias'),
                makeMockTrack('Esquinas', 'ANAVITÓRIA'),
            ]
            const result = resultOf(tracks)

            // "Anavitorias" is one typo away and ranks first in the search;
            // the exact "ANAVITÓRIA" must still win.
            await preferExactMatch('esquinas anavitoria')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[2],
                tracks[0],
                tracks[1],
            ])
        })

        it('does not stretch a short word to a near one', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('Hale', 'Bay'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('halo bay')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('does not promote a cover that names the artist in its title', async () => {
            const tracks = [
                makeMockTrack('Halo', 'Some Label'),
                makeMockTrack('Halo (Beyoncé Cover)', 'Cover Nation'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('halo beyonce')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('keeps vowel signs in non-Latin scripts when matching words', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('कु', 'राम'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('क राम')(result as any)

            expect(result.setTracks).not.toHaveBeenCalled()
        })

        it('matches a non-Latin title and author given in either order', async () => {
            const tracks = [
                makeMockTrack('Other', 'Someone'),
                makeMockTrack('कु', 'राम'),
            ]
            const result = resultOf(tracks)

            await preferExactMatch('राम कु')(result as any)

            expect(result.setTracks).toHaveBeenCalledWith([
                tracks[1],
                tracks[0],
            ])
        })
    })
})

describe('emitPlayResolutionTelemetry', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('should emit breadcrumb with all telemetry data', () => {
        const telemetry = {
            resolvedVia: 'primary' as const,
            latencyMs: 123,
            requestedProvider: 'youtube',
        }

        emitPlayResolutionTelemetry(telemetry)

        expect(addBreadcrumbMock).toHaveBeenCalledWith(
            expect.stringContaining('play_provider_resolution'),
            'play',
            'info',
            expect.objectContaining({
                requestedProvider: 'youtube',
                resolvedVia: 'primary',
                latencyMs: 123,
            }),
        )
    })

    it('should include errorClass when present', () => {
        const telemetry = {
            resolvedVia: 'failed' as const,
            latencyMs: 200,
            requestedProvider: 'default',
            errorClass: 'CustomError',
        }

        emitPlayResolutionTelemetry(telemetry)

        expect(addBreadcrumbMock).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            expect.anything(),
            expect.objectContaining({
                errorClass: 'CustomError',
            }),
        )
    })

    it('should not throw when addBreadcrumb throws', () => {
        addBreadcrumbMock.mockImplementationOnce(() => {
            throw new Error('Telemetry error')
        })

        const telemetry = {
            resolvedVia: 'primary' as const,
            latencyMs: 100,
            requestedProvider: 'default',
        }

        // Should not throw
        expect(() => emitPlayResolutionTelemetry(telemetry)).not.toThrow()
    })

    it('should not include errorClass key when undefined', () => {
        const telemetry = {
            resolvedVia: 'primary' as const,
            latencyMs: 100,
            requestedProvider: 'default',
            errorClass: undefined,
        }

        emitPlayResolutionTelemetry(telemetry)

        const callArgs = addBreadcrumbMock.mock.calls[0][3]
        expect(callArgs).not.toHaveProperty('errorClass')
    })
})
