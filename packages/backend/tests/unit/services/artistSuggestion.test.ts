import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import type { SpotifyArtist } from '@lucky/shared/utils'
import { ArtistSuggestionService } from '../../../src/services/artistSuggestion'
import { AppError } from '../../../src/errors/AppError'
import {
    isSpotifyAuthConfigured,
    getSpotifyClientToken,
} from '../../../src/services/SpotifyAuthService'
import { spotifyLinkService } from '@lucky/shared/services'
import {
    getPrismaClient,
    errorLog,
    captureException,
} from '@lucky/shared/utils'
import { type AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SpotifyAuthService')
jest.mock('@lucky/shared/services')
jest.mock('@lucky/shared/utils', () => {
    const actual = jest.requireActual<Record<string, unknown>>(
        '@lucky/shared/utils',
    )
    return {
        ...actual,
        getPrismaClient: jest.fn(),
        searchSpotifyArtists: jest.fn(),
        findDeezerArtistPicture: jest.fn(async () => null),
        searchDeezerArtists: jest.fn(async () => []),
        findDeezerArtist: jest.fn(async () => null),
        getDeezerRelatedArtists: jest.fn(async () => []),
        isSpotifyBlocked: jest.fn(() => false),
        getSpotifyRelatedArtists: jest.fn(),
        getSimilarArtistsByName: jest.fn(),
        errorLog: jest.fn(),
        warnLog: jest.fn(),
        debugLog: jest.fn(),
        captureException: jest.fn(),
    }
})

describe('ArtistSuggestionService', () => {
    let service: ArtistSuggestionService
    let mockPrisma: any

    const mockSpotifyArtist: SpotifyArtist = {
        id: 'artist_1',
        name: 'Test Artist',
        imageUrl: 'https://example.com/image.jpg',
        popularity: 75,
        genres: ['pop', 'rock'],
    }

    // Spotify answering every search with a profile named after the query,
    // so pickArtistMatch accepts it. Same id for all: they merge into one.
    const echoSearch =
        (artist: SpotifyArtist = mockSpotifyArtist) =>
        async (_token: string, query: string) => [{ ...artist, name: query }]

    beforeEach(() => {
        jest.clearAllMocks()

        mockPrisma = {
            $transaction: jest.fn(async (ops: Promise<unknown>[]) =>
                Promise.all(ops),
            ),
            userArtistPreference: {
                findMany: jest.fn(),
                upsert: jest.fn(),
                delete: jest.fn(),
                deleteMany: jest.fn(),
            },
        }
        jest.mocked(getPrismaClient).mockReturnValue(mockPrisma)
        ;(spotifyLinkService as any) = {
            getValidAccessToken: jest.fn(),
        }
        jest.mocked(errorLog).mockImplementation(() => {})

        service = new ArtistSuggestionService({
            maxSuggestions: 10,
            fallbackCacheTtlSeconds: 60,
            userTopArtistsCacheTtlSeconds: 15,
        })
    })

    describe('getSuggestions', () => {
        test('leaves out artists already preferred or blocked in this server', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                {
                    spotifyId: 'x',
                    artistKey: 'taylorswift',
                    artistName: 'Taylor Swift',
                    imageUrl: null,
                    preference: 'prefer',
                },
                {
                    spotifyId: null,
                    artistKey: 'drake',
                    artistName: 'drake',
                    imageUrl: null,
                    preference: 'block',
                },
            ])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            let n = 0
            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t, query) => [
                    { ...mockSpotifyArtist, id: `id_${n++}`, name: query },
                ],
            )

            try {
                const names = (
                    await service.getSuggestions('user_123', 'guild_1')
                ).map((a) => a.name)
                expect(names).not.toContain('Taylor Swift')
                expect(names).not.toContain('Drake')
                expect(names).toContain('Dua Lipa')
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })

        test('should throw when Spotify is not configured', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)

            await expect(service.getSuggestions('user_123')).rejects.toThrow(
                'Spotify not configured',
            )
        })

        test('should load Spotify top artists when not yet cached', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('token_123')

            const originalFetch = global.fetch
            global.fetch = jest.fn<AsyncMockFn>().mockResolvedValue({
                ok: true,
                json: async () => ({
                    items: [{ id: 'artist_1', name: 'Test Artist' }],
                }),
            }) as unknown as typeof fetch

            try {
                const suggestions = await service.getSuggestions('user_123')
                expect(suggestions).toContainEqual(
                    expect.objectContaining({ id: 'artist_1' }),
                )
            } finally {
                global.fetch = originalFetch
            }
        })

        test('should respect maxSuggestions limit', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)

            const manyPrefs = Array.from({ length: 15 }, (_, i) => ({
                spotifyId: `artist_${i}`,
                artistKey: `artist${i}`,
                artistName: `Artist ${i}`,
                imageUrl: null,
            }))

            mockPrisma.userArtistPreference.findMany.mockResolvedValue(
                manyPrefs,
            )
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const suggestions = await service.getSuggestions('user_123')

            expect(suggestions.length).toBeLessThanOrEqual(10)
        })
    })

    describe('history tier', () => {
        test('puts the artists people here ask for first, weighting own requests', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            mockPrisma.trackHistory = {
                groupBy: jest.fn(async (args: any) =>
                    args.where.playedBy
                        ? [
                              {
                                  author: 'Matuê - Topic',
                                  _count: { _all: 4 },
                              },
                          ]
                        : [
                              {
                                  author: 'Henrique e Juliano',
                                  _count: { _all: 10 },
                              },
                              {
                                  author: 'Matuê feat. Teto',
                                  _count: { _all: 1 },
                              },
                          ],
                ),
            }
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            let n = 0
            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t, query) => [
                    { ...mockSpotifyArtist, id: `id_${n++}`, name: query },
                ],
            )

            try {
                const names = (
                    await service.getSuggestions('user_123', 'guild_1')
                ).map((a) => a.name)
                // 4 own plays x3 + 1 from the server = 13, ahead of 10.
                expect(names.slice(0, 2)).toEqual([
                    'Matuê',
                    'Henrique e Juliano',
                ])
                // Matuê once, though it came from two differently named uploads
                // and the popular list may hold more.
                expect(names.filter((x) => x === 'Matuê')).toHaveLength(1)

                const calls = mockPrisma.trackHistory.groupBy.mock.calls
                for (const [args] of calls) {
                    expect(args.where.isAutoplay).toBe(false)
                }
                expect(calls.map(([a]: any) => a.where.guildId)).toContain(
                    'guild_1',
                )
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })

        test('drops an author Spotify has no profile for', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            mockPrisma.trackHistory = {
                groupBy: jest.fn(async () => [
                    { author: 'Some Random Channel', _count: { _all: 9 } },
                ]),
            }
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockResolvedValue([
                { ...mockSpotifyArtist, name: 'Completely Different' },
            ])

            try {
                const suggestions = await service.getSuggestions(
                    'user_123',
                    'guild_1',
                )
                expect(suggestions.map((a) => a.name)).not.toContain(
                    'Completely Different',
                )
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })
    })

    describe('speed', () => {
        const setup = () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            mockPrisma.trackHistory = {
                groupBy: jest.fn(async () => [
                    { author: 'Slowpoke Band', _count: { _all: 5 } },
                ]),
            }
        }

        test('does not wait on a slow Spotify lookup, and shows it next load', async () => {
            setup()
            const fast = new ArtistSuggestionService({
                maxSuggestions: 10,
                lookupBudgetMs: 20,
            })
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            let release: () => void = () => {}
            const gate = new Promise<void>((r) => {
                release = r
            })
            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t, query) => {
                    if (query === 'Slowpoke Band') await gate
                    return [{ ...mockSpotifyArtist, id: query, name: query }]
                },
            )

            try {
                const started = Date.now()
                const first = await fast.getSuggestions('user_123', 'guild_1')
                expect(Date.now() - started).toBeLessThan(1000)
                expect(first.map((a) => a.name)).not.toContain('Slowpoke Band')

                release()
                await new Promise((r) => setImmediate(r))

                const second = await fast.getSuggestions('user_123', 'guild_1')
                expect(second[0]?.name).toBe('Slowpoke Band')
                // The history ranking was read once for both loads.
                expect(mockPrisma.trackHistory.groupBy).toHaveBeenCalledTimes(2)
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })

        test('reads only this server when counting own requests', async () => {
            setup()
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockResolvedValue([])
            try {
                await service.getSuggestions('user_123', 'guild_1')
                const wheres = mockPrisma.trackHistory.groupBy.mock.calls.map(
                    ([a]: any) => a.where,
                )
                expect(wheres).toContainEqual(
                    expect.objectContaining({
                        playedBy: 'user_123',
                        guildId: 'guild_1',
                    }),
                )
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })
    })

    describe('handleGetSuggestions', () => {
        test('should throw 401 when discordUserId is missing', async () => {
            const error = (await service
                .handleGetSuggestions(undefined)
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(401)
            expect(error.message).toBe('Not authenticated')
        })

        test('should throw 503 when Spotify not configured', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)

            const error = (await service
                .handleGetSuggestions('user_123')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
        })

        test('should throw 503 when suggestions are empty', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockResolvedValue([])
            jest.mocked(getSpotifyClientToken).mockResolvedValue(null)

            const error = (await service
                .handleGetSuggestions('user_123')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
            expect(error.message).toMatch(/temporarily unavailable/)
        })

        test('should return suggestions when all conditions met', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockImplementation(echoSearch())

            try {
                const suggestions =
                    await service.handleGetSuggestions('user_123')
                expect(suggestions).toHaveLength(1)
                expect(suggestions[0]).toMatchObject({ id: 'artist_1' })
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })

        test('converts an unexpected getSuggestions failure to 503 and captures it', async () => {
            // getSuggestions itself swallows per-tier failures, so force it to
            // reject directly — this is the only way to exercise the outer
            // catch-all in handleGetSuggestions (where captureException lives).
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            const boom = new Error('unexpected: getSuggestions blew up')
            const getSuggestionsSpy = jest
                .spyOn(service, 'getSuggestions')
                .mockRejectedValue(boom)

            const error = (await service
                .handleGetSuggestions('user_123')
                .catch((e: unknown) => e)) as AppError

            // 503 (not 500) to the client...
            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
            expect(error.message).toMatch(/temporarily unavailable/)
            // ...but the real error IS captured for alerting (errorHandler only
            // captures the 500 path, which this conversion bypasses).
            expect(captureException).toHaveBeenCalledWith(
                boom,
                expect.objectContaining({
                    context: 'artist-suggestions-unexpected',
                }),
            )

            getSuggestionsSpy.mockRestore()
        })

        test('does NOT captureException on expected empty-result unavailability', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            jest.mocked(getSpotifyClientToken).mockResolvedValue(null)

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockResolvedValue([])

            const error = (await service
                .handleGetSuggestions('user_123')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
            // Empty result is an expected AppError, not a bug — must not alert.
            expect(captureException).not.toHaveBeenCalled()
        })
    })

    describe('handleSearchArtists', () => {
        test('should throw 400 when query is empty', async () => {
            const error = (await service
                .handleSearchArtists('')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
            expect(error.message).toMatch(/Missing query/)
        })

        test('should throw 503 when Spotify not configured', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)

            const error = (await service
                .handleSearchArtists('test')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
        })

        test('should throw 503 when Spotify token unavailable', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue(null)

            const error = (await service
                .handleSearchArtists('test')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
        })

        test('should return search results', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockResolvedValue([
                mockSpotifyArtist,
            ])

            const results = await service.handleSearchArtists('test')

            expect(results).toEqual([mockSpotifyArtist])
            expect(searchSpotifyArtists).toHaveBeenCalledWith(
                'token_123',
                'test',
                20,
            )
        })

        test('answers from Deezer first and skips Spotify', async () => {
            const { searchDeezerArtists, searchSpotifyArtists } =
                await import('@lucky/shared/utils')
            jest.mocked(searchDeezerArtists).mockResolvedValueOnce([
                {
                    id: '399',
                    name: 'Radiohead',
                    imageUrl: 'https://e-cdns-images.dzcdn.net/r.jpg',
                    fans: 4_000_000,
                },
            ])

            const results = await service.handleSearchArtists('radiohead')

            expect(results).toEqual([
                {
                    id: 'deezer:399',
                    name: 'Radiohead',
                    imageUrl: 'https://e-cdns-images.dzcdn.net/r.jpg',
                    popularity: 94,
                    genres: [],
                },
            ])
            expect(searchSpotifyArtists).not.toHaveBeenCalled()
        })
    })

    describe('handleGetRelatedArtists', () => {
        test('should throw 400 when artistId is missing', async () => {
            const error = (await service
                .handleGetRelatedArtists(undefined)
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
            expect(error.message).toMatch(/Missing artistId/)
        })

        test('should throw 503 when Spotify not configured', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)

            const error = (await service
                .handleGetRelatedArtists('artist_1')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(503)
        })

        test('should return related artists', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')

            const { getSpotifyRelatedArtists } =
                await import('@lucky/shared/utils')
            jest.mocked(getSpotifyRelatedArtists).mockResolvedValue([
                mockSpotifyArtist,
            ])

            const results = await service.handleGetRelatedArtists('artist_1')

            expect(results).toEqual([mockSpotifyArtist])
            expect(getSpotifyRelatedArtists).toHaveBeenCalledWith(
                'token_123',
                'artist_1',
                25,
            )
        })

        test('uses the artist name sent by the page and caches the answer', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            const { getSimilarArtistsByName, getSpotifyRelatedArtists } =
                await import('@lucky/shared/utils')
            jest.mocked(getSimilarArtistsByName).mockResolvedValue([
                mockSpotifyArtist,
            ])

            await service.handleGetRelatedArtists('pref:anitta', 'Anitta')
            await service.handleGetRelatedArtists('pref:anitta', 'Anitta')

            expect(getSimilarArtistsByName).toHaveBeenCalledTimes(1)
            expect(getSimilarArtistsByName).toHaveBeenCalledWith(
                'token_123',
                'Anitta',
                25,
            )
            expect(getSpotifyRelatedArtists).not.toHaveBeenCalled()
        })

        test("uses Deezer's related list by name, without the artist itself", async () => {
            const {
                findDeezerArtist,
                getDeezerRelatedArtists,
                getSimilarArtistsByName,
            } = await import('@lucky/shared/utils')
            jest.mocked(findDeezerArtist).mockResolvedValueOnce({
                id: '399',
                name: 'Radiohead',
                imageUrl: null,
                fans: 1,
            })
            jest.mocked(getDeezerRelatedArtists).mockResolvedValueOnce([
                { id: '1', name: 'Radiohead', imageUrl: null, fans: 1 },
                { id: '2', name: 'Thom Yorke', imageUrl: null, fans: 10 },
            ])

            const results = await service.handleGetRelatedArtists(
                'spotify_rh',
                'Radiohead',
            )

            expect(results.map((a) => a.id)).toEqual(['deezer:2'])
            expect(getDeezerRelatedArtists).toHaveBeenCalledWith('399', 25)
            expect(getSimilarArtistsByName).not.toHaveBeenCalled()
        })

        test('a Deezer id skips the name lookup', async () => {
            const { findDeezerArtist, getDeezerRelatedArtists } =
                await import('@lucky/shared/utils')
            jest.mocked(getDeezerRelatedArtists).mockResolvedValueOnce([
                { id: '2', name: 'Thom Yorke', imageUrl: null, fans: 10 },
            ])

            const results = await service.handleGetRelatedArtists('deezer:399')

            expect(results.map((a) => a.name)).toEqual(['Thom Yorke'])
            expect(findDeezerArtist).not.toHaveBeenCalled()
            expect(getDeezerRelatedArtists).toHaveBeenCalledWith('399', 25)
        })
    })

    describe('handleGetPreferredArtists', () => {
        test('should throw 401 when discordUserId is missing', async () => {
            const error = (await service
                .handleGetPreferredArtists(undefined, undefined)
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(401)
            expect(error.message).toBe('Not authenticated')
        })

        test('should return preferences without guildId filter', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                { artistKey: 'artist1', preference: 'prefer' },
            ])

            const results = await service.handleGetPreferredArtists(
                'user_123',
                undefined,
            )

            expect(results).toHaveLength(1)
            expect(
                mockPrisma.userArtistPreference.findMany,
            ).toHaveBeenCalledWith({
                where: { discordUserId: 'user_123' },
                orderBy: { createdAt: 'desc' },
            })
        })

        test('fills missing photos and fixes the casing from Spotify', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                {
                    artistKey: 'michaeljackson',
                    artistName: 'michael jackson',
                    imageUrl: null,
                },
                {
                    artistKey: 'frankocea',
                    artistName: 'frank ocea',
                    imageUrl: null,
                },
            ])
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t, query) => [
                    {
                        ...mockSpotifyArtist,
                        name: query.startsWith('michael')
                            ? 'Michael Jackson'
                            : 'Frank Ocean',
                        imageUrl: `https://img/${query}`,
                    },
                ],
            )

            try {
                const rows = (await service.handleGetPreferredArtists(
                    'user_123',
                    'guild_1',
                )) as {
                    artistKey: string
                    artistName: string
                    imageUrl: string
                }[]
                expect(rows[0]).toMatchObject({
                    artistKey: 'michaeljackson',
                    artistName: 'Michael Jackson',
                    imageUrl: 'https://img/michael jackson',
                })
                // Near match: the photo helps, but the saved name is kept
                // (capitalized) since it is a different key.
                expect(rows[1]).toMatchObject({
                    artistKey: 'frankocea',
                    artistName: 'Frank Ocea',
                    imageUrl: 'https://img/frank ocea',
                })
            } finally {
                jest.mocked(searchSpotifyArtists).mockReset()
            }
        })

        test('should filter by guildId when provided', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])

            await service.handleGetPreferredArtists('user_123', 'guild_456')

            expect(
                mockPrisma.userArtistPreference.findMany,
            ).toHaveBeenCalledWith({
                where: { discordUserId: 'user_123', guildId: 'guild_456' },
                orderBy: { createdAt: 'desc' },
            })
        })
    })

    describe('handleSavePreferredArtist', () => {
        test('should throw 401 when discordUserId is missing', async () => {
            const error = (await service
                .handleSavePreferredArtist(undefined, {})
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(401)
        })

        test('should throw 400 on invalid body', async () => {
            const error = (await service
                .handleSavePreferredArtist('user_123', { guildId: 'guild_1' })
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
            expect(typeof error.message).toBe('string')
        })

        test('should upsert preference', async () => {
            mockPrisma.userArtistPreference.upsert.mockResolvedValue({
                discordUserId: 'user_123',
                guildId: 'guild_1',
                artistKey: 'testartist',
                artistName: 'Test Artist',
                preference: 'prefer',
            })

            await service.handleSavePreferredArtist('user_123', {
                guildId: 'guild_1',
                artistKey: 'Test Artist',
                artistName: 'Test Artist',
                preference: 'prefer',
            })

            expect(mockPrisma.userArtistPreference.upsert).toHaveBeenCalled()
            expect(
                mockPrisma.userArtistPreference.deleteMany,
            ).not.toHaveBeenCalled()
        })

        test('keeps accents in the key and drops the legacy ASCII row', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValueOnce([
                { artistKey: 'bjrk', artistName: 'Björk' },
                { artistKey: 'bjrk2', artistName: 'Someone Else' },
            ])

            await service.handleSavePreferredArtist('user_123', {
                guildId: 'guild_1',
                artistKey: 'björk',
                artistName: 'Björk',
                preference: 'block',
            })

            expect(
                mockPrisma.userArtistPreference.deleteMany,
            ).toHaveBeenCalledWith({
                where: {
                    discordUserId: 'user_123',
                    guildId: 'guild_1',
                    artistKey: { in: ['bjrk'] },
                },
            })
            expect(
                mockPrisma.userArtistPreference.upsert.mock.calls[0][0].where
                    .discordUserId_guildId_artistKey.artistKey,
            ).toBe('björk')
            expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
        })

        test('keeps a different artist stored under the ASCII key', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValueOnce([
                { artistKey: 'bjrk', artistName: 'Bjrk' },
            ])

            await service.handleSavePreferredArtist('user_123', {
                guildId: 'guild_1',
                artistKey: 'björk',
                artistName: 'Björk',
            })

            expect(
                mockPrisma.userArtistPreference.deleteMany,
            ).not.toHaveBeenCalled()
            expect(mockPrisma.userArtistPreference.upsert).toHaveBeenCalled()
        })

        test.each(['!!!', '\u0301\u0308'])(
            'should throw 400 when the name %j has no letters or digits',
            async (name) => {
                const error = (await service
                    .handleSavePreferredArtist('user_123', {
                        guildId: 'guild_1',
                        artistKey: name,
                        artistName: name,
                    })
                    .catch((e: unknown) => e)) as AppError

                expect(error).toBeInstanceOf(AppError)
                expect(error.statusCode).toBe(400)
                expect(
                    mockPrisma.userArtistPreference.upsert,
                ).not.toHaveBeenCalled()
            },
        )
    })

    describe('handleBatchSavePreferences', () => {
        test('stores a Deezer id as no Spotify id', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            mockPrisma.userArtistPreference.upsert.mockImplementation(
                async (args: unknown) => args,
            )
            await service.handleBatchSavePreferences('user_123', {
                guildId: 'guild_1',
                items: [
                    {
                        artistId: 'deezer:399',
                        artistKey: 'radiohead',
                        artistName: 'Radiohead',
                        imageUrl: null,
                        preference: 'prefer',
                    },
                ],
            })
            const call = mockPrisma.userArtistPreference.upsert.mock.calls[0][0]
            expect(call.create.spotifyId).toBeNull()
            expect(call.update.spotifyId).toBeNull()
        })

        test('should throw 401 when discordUserId is missing', async () => {
            const error = (await service
                .handleBatchSavePreferences(undefined, {
                    guildId: 'g1',
                    items: [],
                })
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(401)
        })

        test('should throw 400 on invalid body', async () => {
            const error = (await service
                .handleBatchSavePreferences('user_123', { items: [] })
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
        })

        test('should batch upsert preferences', async () => {
            mockPrisma.userArtistPreference.upsert.mockResolvedValue({
                discordUserId: 'user_123',
            })

            await service.handleBatchSavePreferences('user_123', {
                guildId: 'guild_1',
                items: [
                    {
                        artistId: 'artist_1',
                        artistKey: 'artist1',
                        artistName: 'Artist 1',
                        imageUrl: null,
                        preference: 'prefer',
                    },
                ],
            })

            expect(mockPrisma.userArtistPreference.upsert).toHaveBeenCalled()
        })
    })

    describe('handleBatchSavePreferences legacy keys', () => {
        test('replaces legacy rows in one transaction and skips empty keys', async () => {
            mockPrisma.userArtistPreference.findMany.mockResolvedValueOnce([
                { artistKey: 'bjrk', artistName: 'Björk' },
            ])
            mockPrisma.userArtistPreference.deleteMany.mockResolvedValue({
                count: 1,
            })
            mockPrisma.userArtistPreference.upsert.mockResolvedValue({
                artistKey: 'björk',
            })

            const results = await service.handleBatchSavePreferences(
                'user_123',
                {
                    guildId: 'guild_1',
                    items: [
                        {
                            artistId: 'a1',
                            artistKey: 'björk',
                            artistName: 'Björk',
                            imageUrl: null,
                            preference: 'block',
                        },
                        {
                            artistId: 'a2',
                            artistKey: '!!!',
                            artistName: '!!!',
                            imageUrl: null,
                            preference: 'prefer',
                        },
                    ],
                },
            )

            expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
            expect(
                mockPrisma.userArtistPreference.deleteMany,
            ).toHaveBeenCalledWith({
                where: {
                    discordUserId: 'user_123',
                    guildId: 'guild_1',
                    artistKey: { in: ['bjrk'] },
                },
            })
            expect(
                mockPrisma.userArtistPreference.upsert,
            ).toHaveBeenCalledTimes(1)
            expect(results).toEqual([{ artistKey: 'björk' }])
        })
    })

    describe('handleDeletePreferredArtist', () => {
        test('should throw 401 when discordUserId is missing', async () => {
            const error = (await service
                .handleDeletePreferredArtist(undefined, 'key', 'guild')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(401)
        })

        test('should throw 400 when artistKey is missing', async () => {
            const error = (await service
                .handleDeletePreferredArtist('user_123', undefined, 'guild')
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
            expect(error.message).toMatch(/Missing artistKey/)
        })

        test('should throw 400 when guildId is missing', async () => {
            const error = (await service
                .handleDeletePreferredArtist('user_123', 'key', undefined)
                .catch((e: unknown) => e)) as AppError

            expect(error).toBeInstanceOf(AppError)
            expect(error.statusCode).toBe(400)
            expect(error.message).toMatch(/Missing guildId/)
        })

        test('should delete preference', async () => {
            mockPrisma.userArtistPreference.delete.mockResolvedValue({})

            await service.handleDeletePreferredArtist(
                'user_123',
                'testartist',
                'guild_1',
            )

            expect(mockPrisma.userArtistPreference.delete).toHaveBeenCalledWith(
                {
                    where: {
                        discordUserId_guildId_artistKey: {
                            discordUserId: 'user_123',
                            guildId: 'guild_1',
                            artistKey: 'testartist',
                        },
                    },
                },
            )
        })
    })

    describe('prewarmCache', () => {
        test('should skip when Spotify not configured', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)

            await service.prewarmCache()

            expect(isSpotifyAuthConfigured).toHaveBeenCalled()
        })

        test('should not refetch once the in-memory fallback cache is warm', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            jest.mocked(searchSpotifyArtists).mockImplementation(echoSearch())

            await service.prewarmCache()
            const callsAfterWarm =
                jest.mocked(searchSpotifyArtists).mock.calls.length
            expect(callsAfterWarm).toBeGreaterThan(0)

            // Second prewarm finds the cache warm and performs no Spotify search.
            await service.prewarmCache()
            expect(jest.mocked(searchSpotifyArtists).mock.calls.length).toBe(
                callsAfterWarm,
            )
        })
    })

    describe('cache behavior', () => {
        test('serves the expired popular list while it refreshes in the background (LUCKY-7C)', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            const search = jest.mocked(searchSpotifyArtists)
            search.mockImplementation(echoSearch())
            await service.prewarmCache()

            const fresh = { ...mockSpotifyArtist, id: 'artist_fresh' }
            let releaseRefresh: () => void = () => {}
            const refreshGate = new Promise<void>((resolve) => {
                releaseRefresh = resolve
            })
            search.mockImplementation(async (_t, query) => {
                await refreshGate
                return [{ ...fresh, name: query }]
            })

            const realNow = Date.now()
            const nowSpy = jest
                .spyOn(Date, 'now')
                .mockReturnValue(realNow + 61_000)

            try {
                // Cache expired and the refetch is still pending: the old
                // list comes back right away instead of an empty 503.
                const stale = await service.getSuggestions('user_123')
                expect(stale).toEqual([
                    expect.objectContaining({ id: 'artist_1' }),
                ])

                // A second request while refreshing shares the same fetch.
                const callsDuringRefresh = search.mock.calls.length
                await service.getSuggestions('user_123')
                expect(search.mock.calls.length).toBe(callsDuringRefresh)

                releaseRefresh()
                await new Promise((resolve) => setImmediate(resolve))

                const next = await service.getSuggestions('user_123')
                expect(next).toContainEqual(
                    expect.objectContaining({ id: 'artist_fresh' }),
                )
                expect(next).not.toContainEqual(
                    expect.objectContaining({ id: 'artist_1' }),
                )
            } finally {
                nowSpy.mockRestore()
                // clearAllMocks keeps implementations; do not leak this one.
                search.mockReset()
            }
        })

        test('an empty refresh keeps serving the old list without sweeping again per request', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            const search = jest.mocked(searchSpotifyArtists)
            search.mockImplementation(echoSearch())
            await service.prewarmCache()

            const nowSpy = jest
                .spyOn(Date, 'now')
                .mockReturnValue(Date.now() + 61_000)
            try {
                // Spotify returns nothing: the sweep comes back empty.
                search.mockResolvedValue([])
                expect(await service.getSuggestions('user_123')).toEqual([
                    expect.objectContaining({ id: 'artist_1' }),
                ])
                await new Promise((resolve) => setImmediate(resolve))
                const callsAfterEmpty = search.mock.calls.length

                // The old list was re-armed for another TTL, so the next
                // request is served from cache with no new sweep.
                expect(await service.getSuggestions('user_123')).toEqual([
                    expect.objectContaining({ id: 'artist_1' }),
                ])
                expect(search.mock.calls.length).toBe(callsAfterEmpty)
            } finally {
                nowSpy.mockRestore()
                search.mockReset()
            }
        })

        test('caches user top artists in-memory and skips refetch on repeat calls', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('token_123')

            const originalFetch = global.fetch
            const fetch = jest.fn<AsyncMockFn>().mockResolvedValue({
                ok: true,
                json: async () => ({
                    items: [
                        {
                            id: 'artist_1',
                            name: 'Artist 1',
                            popularity: 75,
                            genres: [],
                            images: [{ url: 'https://example.com/image.jpg' }],
                        },
                    ],
                }),
            })
            global.fetch = fetch as unknown as typeof global.fetch

            try {
                await service.getSuggestions('user_123')
                // First load fetches the three Spotify time-range pages.
                const callsAfterFirst = fetch.mock.calls.length
                expect(callsAfterFirst).toBeGreaterThan(0)

                // Second load is served from the in-memory cache — no new fetch.
                const second = await service.getSuggestions('user_123')
                expect(fetch.mock.calls.length).toBe(callsAfterFirst)
                expect(second).toContainEqual(
                    expect.objectContaining({ id: 'artist_1' }),
                )
            } finally {
                global.fetch = originalFetch
            }
        })

        test('returns partial results when one time_range times out', async () => {
            const mockArtist = {
                id: 'artist_1',
                name: 'Test Artist',
                images: [{ url: 'https://example.com/image.jpg' }],
                popularity: 75,
                genres: ['pop'],
            }

            const originalFetch = global.fetch
            const fetch = jest.fn()
            const timeoutError = new DOMException('Timeout', 'AbortError')
            Object.defineProperty(timeoutError, 'name', {
                value: 'TimeoutError',
                writable: false,
            })

            // First call (short_term): success
            // Second call (medium_term): timeout
            // Third call (long_term): success
            let callCount = 0
            fetch.mockImplementation(async () => {
                callCount++
                if (callCount === 1) {
                    // short_term success
                    return {
                        ok: true,
                        json: async () => ({ items: [mockArtist] }),
                    }
                } else if (callCount === 2) {
                    // medium_term timeout
                    throw timeoutError
                } else {
                    // long_term success
                    return {
                        ok: true,
                        json: async () => ({
                            items: [
                                {
                                    ...mockArtist,
                                    id: 'artist_2',
                                    name: 'Another Artist',
                                },
                            ],
                        }),
                    }
                }
            })
            global.fetch = fetch as unknown as typeof global.fetch

            try {
                ;(spotifyLinkService as any).getValidAccessToken = jest
                    .fn<AsyncMockFn>()
                    .mockResolvedValue('test-token')
                const suggestions = await service.getSuggestions('user_123')

                // Should have results from short_term and long_term, skipping the timed-out medium_term
                expect(suggestions.length).toBe(2)
                expect(suggestions).toContainEqual(
                    expect.objectContaining({ id: 'artist_1' }),
                )
                expect(suggestions).toContainEqual(
                    expect.objectContaining({ id: 'artist_2' }),
                )

                // warnLog should be called for the timeout
                const { warnLog } = await import('@lucky/shared/utils')
                expect(warnLog).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: expect.stringContaining('timed out'),
                    }),
                )
            } finally {
                global.fetch = originalFetch
            }
        })
    })

    describe('handleGetArtistPhotos', () => {
        test('takes Deezer first and asks Spotify only for what it lacks', async () => {
            const utils = await import('@lucky/shared/utils')
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token_123')
            jest.mocked(utils.findDeezerArtistPicture).mockImplementation(
                async (name: string) =>
                    name === 'Matuê' ? 'https://deezer/matue.jpg' : null,
            )
            jest.mocked(utils.searchSpotifyArtists).mockImplementation(
                echoSearch(),
            )

            const photos = await service.handleGetArtistPhotos([
                'Matuê',
                'Teto',
                'Matuê',
            ])

            expect(photos).toEqual([
                { name: 'Matuê', imageUrl: 'https://deezer/matue.jpg' },
                { name: 'Teto', imageUrl: mockSpotifyArtist.imageUrl },
            ])
            expect(utils.searchSpotifyArtists).toHaveBeenCalledTimes(1)
            expect(
                jest.mocked(utils.searchSpotifyArtists).mock.calls[0]?.[1],
            ).toBe('Teto')
        })

        test('skips Spotify while it is blocked and caches Deezer answers', async () => {
            const utils = await import('@lucky/shared/utils')
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(utils.isSpotifyBlocked).mockReturnValue(true)
            jest.mocked(utils.findDeezerArtistPicture).mockResolvedValue(null)

            await expect(
                service.handleGetArtistPhotos(['Teto']),
            ).resolves.toEqual([{ name: 'Teto', imageUrl: null }])
            await service.handleGetArtistPhotos(['Teto'])

            expect(utils.searchSpotifyArtists).not.toHaveBeenCalled()
            expect(utils.findDeezerArtistPicture).toHaveBeenCalledTimes(1)
            jest.mocked(utils.isSpotifyBlocked).mockReturnValue(false)
        })
    })
})
