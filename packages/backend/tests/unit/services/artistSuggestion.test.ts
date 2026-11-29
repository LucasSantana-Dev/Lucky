import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import type { SpotifyArtist } from '@lucky/shared/utils'
import {
    ArtistSuggestionService,
    pickPopularResults,
} from '../../../src/services/artistSuggestion'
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
        getSpotifyRelatedArtists: jest.fn(),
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
        test('should return preferred artists when cache misses on top artists', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)

            const mockPref = {
                spotifyId: 'pref_artist_1',
                artistKey: 'testartist',
                artistName: 'Test Artist',
                imageUrl: 'https://example.com/pref.jpg',
            }

            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                mockPref,
            ])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const suggestions = await service.getSuggestions('user_123')

            expect(suggestions).toContainEqual(
                expect.objectContaining({
                    id: 'pref_artist_1',
                    name: 'Test Artist',
                }),
            )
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

    describe('photos and look-alikes', () => {
        const artist = (
            name: string,
            popularity: number,
            imageUrl: string | null = 'https://i.scdn.co/x.jpg',
        ): SpotifyArtist => ({
            id: name,
            name,
            imageUrl,
            popularity,
            genres: [],
        })

        test('popular search keeps the artist and well-known acts only', () => {
            const kept = pickPopularResults('Taylor Swift', [
                artist('Taylor Swift', 100),
                artist('Taylor Swift Piano Covers', 20),
                artist('Bella Taylor', 12),
                artist('Sabrina Carpenter', 90),
                artist('Kendrick', 60, null),
            ]).map((a) => a.name)

            expect(kept).toEqual(['Taylor Swift', 'Sabrina Carpenter'])
        })

        test('fills the photo of a preference saved without one', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
            jest.mocked(getSpotifyClientToken).mockResolvedValue('token')
            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                {
                    spotifyId: null,
                    artistKey: 'marilia mendonca',
                    artistName: 'marilia mendonça',
                    imageUrl: null,
                },
            ])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)
            const { searchSpotifyArtists } = await import('@lucky/shared/utils')
            const search = jest.mocked(searchSpotifyArtists)
            search.mockImplementation(async (_token, query) =>
                query === 'marilia mendonça'
                    ? [
                          artist('Marília Mendonça Tributo', 10, 'https://bad'),
                          artist('Marília Mendonça', 80, 'https://good'),
                      ]
                    : [],
            )

            const first = await service.getSuggestions('user_123')
            expect(first[0].imageUrl).toBe('https://good')

            const lookups = search.mock.calls.filter(
                ([, q]) => q === 'marilia mendonça',
            ).length
            await service.getSuggestions('user_123')
            expect(
                search.mock.calls.filter(([, q]) => q === 'marilia mendonça')
                    .length,
            ).toBe(lookups)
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

            const mockPref = {
                spotifyId: 'artist_1',
                artistKey: 'testartist',
                artistName: 'Test Artist',
                imageUrl: null,
            }

            mockPrisma.userArtistPreference.findMany.mockResolvedValue([
                mockPref,
            ])
            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue(null)

            const suggestions = await service.handleGetSuggestions('user_123')

            expect(suggestions).toHaveLength(1)
            expect(suggestions[0]).toMatchObject({ id: 'artist_1' })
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
                12,
            )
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
            )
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
            jest.mocked(searchSpotifyArtists).mockResolvedValue([
                mockSpotifyArtist,
            ])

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
            search.mockResolvedValue([mockSpotifyArtist])
            await service.prewarmCache()

            const fresh = { ...mockSpotifyArtist, id: 'artist_fresh' }
            let releaseRefresh: () => void = () => {}
            const refreshGate = new Promise<void>((resolve) => {
                releaseRefresh = resolve
            })
            search.mockImplementation(async () => {
                await refreshGate
                return [fresh]
            })

            const realNow = Date.now()
            const nowSpy = jest
                .spyOn(Date, 'now')
                .mockReturnValue(realNow + 61_000)

            try {
                // Cache expired and the refetch is still pending: the old
                // list comes back right away instead of an empty 503.
                const stale = await service.getSuggestions('user_123')
                expect(stale).toEqual([mockSpotifyArtist])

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
            search.mockResolvedValue([mockSpotifyArtist])
            await service.prewarmCache()

            const nowSpy = jest
                .spyOn(Date, 'now')
                .mockReturnValue(Date.now() + 61_000)
            try {
                // Spotify returns nothing: the sweep comes back empty.
                search.mockResolvedValue([])
                expect(await service.getSuggestions('user_123')).toEqual([
                    mockSpotifyArtist,
                ])
                await new Promise((resolve) => setImmediate(resolve))
                const callsAfterEmpty = search.mock.calls.length

                // The old list was re-armed for another TTL, so the next
                // request is served from cache with no new sweep.
                expect(await service.getSuggestions('user_123')).toEqual([
                    mockSpotifyArtist,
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
})
