import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import type { Express } from 'express'
import {
    setupArtistsRoutes,
    artistSuggestionService,
} from '../../../src/routes/artists'
import {
    searchSpotifyArtists,
    getSpotifyRelatedArtists,
    getPrismaClient,
} from '@lucky/shared/utils'
import {
    getSpotifyClientToken,
    isSpotifyAuthConfigured,
} from '../../../src/services/SpotifyAuthService'
import { spotifyLinkService } from '@lucky/shared/services'
import {
    createMockRequest,
    createMockResponse,
    createMockNext,
} from '../../fixtures/test-helpers'
import { type AsyncMockFn, partial } from '../../fixtures/mock-types'

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    getPrismaClient: jest.fn(),
    searchSpotifyArtists: jest.fn(),
    // Deezer has no picture here, so these cases exercise the Spotify fill.
    findDeezerArtistPicture: jest.fn(async () => null),
    // Deezer has no answer either, so search and related fall back to Spotify.
    searchDeezerArtists: jest.fn(async () => []),
    findDeezerArtist: jest.fn(async () => null),
    getDeezerRelatedArtists: jest.fn(async () => []),
    isSpotifyBlocked: jest.fn(() => false),
    getSpotifyRelatedArtists: jest.fn(),
    getSimilarArtistsByName: jest.fn(),
    pickArtistMatch: jest.requireActual<{ pickArtistMatch: unknown }>(
        '@lucky/shared/utils',
    ).pickArtistMatch,
}))

jest.mock('../../../src/services/SpotifyAuthService', () => ({
    getSpotifyClientToken: jest.fn(),
    isSpotifyAuthConfigured: jest.fn(),
}))

jest.mock('@lucky/shared/services', () => ({
    spotifyLinkService: {
        getValidAccessToken: jest.fn(),
    },
    redisClient: {
        get: jest.fn<AsyncMockFn>().mockResolvedValue(null),
        setex: jest.fn<AsyncMockFn>().mockResolvedValue('OK'),
    },
}))

jest.mock('../../../src/middleware/rateLimit', () => ({
    apiLimiter: (_req: any, _res: any, next: any) => next?.(),
    writeLimiter: (_req: any, _res: any, next: any) => next?.(),
}))

jest.mock('../../../src/middleware/validate', () => ({
    validateBody: (schema: any) => (_req: any, _res: any, next: any) =>
        next?.(),
    validateQuery: (schema: any) => (_req: any, _res: any, next: any) =>
        next?.(),
    validateParams: (schema: any) => (_req: any, _res: any, next: any) =>
        next?.(),
}))

jest.mock('../../../src/middleware/auth', () => ({
    requireAuth: (_req: any, _res: any, next: any) => next?.(),
}))

// Helper to extract handler from mocked Express app route registration
// Routes now have middleware, so handler is at the last index
function getRouteHandler(mockMethod: any, index = 0): any {
    const call = mockMethod.mock.calls[index]
    // Find the last argument which should be the handler function
    return call[call.length - 1]
}

const mockApp = {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
} as unknown as Express

const mockArtist = {
    id: 'spotify-1',
    name: 'Drake',
    imageUrl: 'https://example.com/image.jpg',
    popularity: 85,
    genres: ['hip-hop', 'rap'],
}

const mockPreference = {
    id: 'pref-1',
    discordUserId: 'discord-123',
    guildId: 'guild-1',
    artistKey: 'drake',
    artistName: 'Drake',
    spotifyId: 'spotify-1',
    imageUrl: 'https://example.com/image.jpg',
    preference: 'prefer' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
}

describe('Artists Routes', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        artistSuggestionService.resetCachesForTests()
        jest.mocked(isSpotifyAuthConfigured).mockReturnValue(true)
        jest.mocked(getSpotifyClientToken).mockResolvedValue('client-token')
        jest.mocked(spotifyLinkService.getValidAccessToken).mockResolvedValue(
            null,
        )
        // Reset mockApp for each test to avoid accumulated route registrations
        jest.mocked(mockApp.get).mockClear()
        jest.mocked(mockApp.post).mockClear()
        jest.mocked(mockApp.put).mockClear()
        jest.mocked(mockApp.delete).mockClear()
    })

    describe('GET /api/artists/suggestions', () => {
        test('should return user top artists when OAuth link exists', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
            }) as any
            const res = createMockResponse()

            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('user-token')

            const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
                new Response(
                    JSON.stringify({
                        items: [
                            {
                                id: 'top-1',
                                name: 'Kanye West',
                                images: [
                                    { url: 'https://example.com/kanye.jpg' },
                                ],
                                popularity: 90,
                                genres: ['hip-hop'],
                            },
                        ],
                    }),
                    { status: 200 },
                ),
            )

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    artists: expect.any(Array),
                }),
            )
            expect(
                jest.mocked(res.json).mock.calls[0][0].artists.length,
            ).toBeGreaterThan(0)

            fetchSpy.mockRestore()
        })

        test('should fall back to popular artists search when OAuth fails', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
            }) as any
            const res = createMockResponse()

            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('user-token')
            const fetchSpy = jest
                .spyOn(global, 'fetch')
                .mockRejectedValueOnce(new Error('Network error'))

            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t: string, query: string) => [
                    { ...mockArtist, name: query },
                ],
            )

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(jest.mocked(searchSpotifyArtists)).toHaveBeenCalled()
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    artists: expect.any(Array),
                }),
            )

            fetchSpy.mockRestore()
        })

        test('should merge artists from multiple time ranges (short/medium/long term)', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
            }) as any
            const res = createMockResponse()

            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('user-token')

            const shortTermArtists = [
                {
                    id: 'short-1',
                    name: 'Recent Artist 1',
                    images: [{ url: 'https://example.com/short1.jpg' }],
                    popularity: 85,
                    genres: ['pop'],
                },
            ]
            const mediumTermArtists = [
                {
                    id: 'medium-1',
                    name: 'Mid Artist 1',
                    images: [{ url: 'https://example.com/medium1.jpg' }],
                    popularity: 80,
                    genres: ['rock'],
                },
            ]
            const longTermArtists = [
                {
                    id: 'long-1',
                    name: 'Classic Artist 1',
                    images: [{ url: 'https://example.com/long1.jpg' }],
                    popularity: 75,
                    genres: ['jazz'],
                },
            ]

            const fetchSpy = jest
                .spyOn(global, 'fetch')
                .mockResolvedValueOnce(
                    new Response(JSON.stringify({ items: shortTermArtists }), {
                        status: 200,
                    }),
                )
                .mockResolvedValueOnce(
                    new Response(JSON.stringify({ items: mediumTermArtists }), {
                        status: 200,
                    }),
                )
                .mockResolvedValueOnce(
                    new Response(JSON.stringify({ items: longTermArtists }), {
                        status: 200,
                    }),
                )

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    artists: expect.arrayContaining([
                        expect.objectContaining({ id: 'short-1' }),
                        expect.objectContaining({ id: 'medium-1' }),
                        expect.objectContaining({ id: 'long-1' }),
                    ]),
                }),
            )

            fetchSpy.mockRestore()
        })

        test('serves the popular fallback (cache key v3)', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
            }) as any
            const res = createMockResponse()

            jest.mocked(
                spotifyLinkService.getValidAccessToken,
            ).mockResolvedValue('user-token')
            const fetchSpy = jest
                .spyOn(global, 'fetch')
                .mockRejectedValueOnce(new Error('Network error'))

            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t: string, query: string) => [
                    { ...mockArtist, name: query },
                ],
            )

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 0)

            const next = createMockNext()
            await handler(req, res, next)

            // The popular fallback answers when the user's Spotify fails
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    artists: expect.any(Array),
                }),
            )

            fetchSpy.mockRestore()
        })
    })

    describe('GET /api/artists/search', () => {
        test('should search artists by query', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                query: { q: 'Drake' },
            }) as any
            const res = createMockResponse()

            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t: string, query: string) => [
                    { ...mockArtist, name: query },
                ],
            )

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 1)

            const next = createMockNext()
            await handler(req, res, next)

            expect(jest.mocked(searchSpotifyArtists)).toHaveBeenCalledWith(
                'client-token',
                'Drake',
                20,
            )
            expect(res.json).toHaveBeenCalledWith({
                artists: [mockArtist],
            })
        })
    })

    describe('GET /api/artists/photos', () => {
        const photosHandler = () => {
            setupArtistsRoutes(mockApp)
            return getRouteHandler(jest.mocked(mockApp.get), 4)
        }

        test('returns the Spotify photo per ranking name, cleaning YouTube suffixes', async () => {
            jest.mocked(searchSpotifyArtists).mockImplementation(
                async (_t: string, query: string) =>
                    query === 'Drake' ? [mockArtist] : [],
            )
            const req = createMockRequest({
                user: { id: 'discord-123' },
                query: { name: ['Drake - Topic', 'Nobody Known'] },
            }) as any
            const res = createMockResponse()

            await photosHandler()(req, res, createMockNext())

            expect(jest.mocked(searchSpotifyArtists)).toHaveBeenCalledWith(
                'client-token',
                'Drake',
                5,
            )
            expect(res.json).toHaveBeenCalledWith({
                photos: [
                    { name: 'Drake - Topic', imageUrl: mockArtist.imageUrl },
                    { name: 'Nobody Known', imageUrl: null },
                ],
            })
        })

        test('accepts a single name and answers null photos without Spotify', async () => {
            jest.mocked(isSpotifyAuthConfigured).mockReturnValue(false)
            const req = createMockRequest({
                user: { id: 'discord-123' },
                query: { name: 'Drake' },
            }) as any
            const res = createMockResponse()

            await photosHandler()(req, res, createMockNext())

            expect(jest.mocked(searchSpotifyArtists)).not.toHaveBeenCalled()
            expect(res.json).toHaveBeenCalledWith({
                photos: [{ name: 'Drake', imageUrl: null }],
            })
        })

        test('answers null photos when the Spotify token fails', async () => {
            jest.mocked(getSpotifyClientToken).mockResolvedValue(null as never)
            const req = createMockRequest({
                user: { id: 'discord-123' },
                query: { name: ['Drake', 'Drake', ' '] },
            }) as any
            const res = createMockResponse()

            await photosHandler()(req, res, createMockNext())

            expect(res.json).toHaveBeenCalledWith({
                photos: [{ name: 'Drake', imageUrl: null }],
            })
        })
    })

    describe('GET /api/artists/:artistId/related', () => {
        test('should fetch related artists', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                params: { artistId: 'spotify-1' },
            }) as any
            const res = createMockResponse()

            jest.mocked(getSpotifyRelatedArtists).mockResolvedValue([
                mockArtist,
            ])

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 2)

            const next = createMockNext()
            await handler(req, res, next)

            expect(jest.mocked(getSpotifyRelatedArtists)).toHaveBeenCalledWith(
                'client-token',
                'spotify-1',
                25,
            )
            expect(res.json).toHaveBeenCalledWith({
                artists: [mockArtist],
            })
        })
    })

    describe('GET /api/users/me/preferred-artists', () => {
        test('should fetch user preferences for guild', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                query: { guildId: 'guild-1' },
            }) as any
            const res = createMockResponse()

            const mockDb = {
                userArtistPreference: {
                    findMany: jest
                        .fn<AsyncMockFn>()
                        .mockResolvedValue([mockPreference]),
                },
            }
            jest.mocked(getPrismaClient).mockReturnValue(partial(mockDb))

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.get), 3)

            const next = createMockNext()
            await handler(req, res, next)

            expect(mockDb.userArtistPreference.findMany).toHaveBeenCalledWith({
                where: { discordUserId: 'discord-123', guildId: 'guild-1' },
                orderBy: { createdAt: 'desc' },
            })
            expect(res.json).toHaveBeenCalledWith({
                preferences: [mockPreference],
            })
        })
    })

    describe('POST /api/users/me/preferred-artists', () => {
        test('should save artist preference', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                body: {
                    guildId: 'guild-1',
                    artistKey: 'drake',
                    artistName: 'Drake',
                    spotifyId: 'spotify-1',
                    imageUrl: 'https://example.com/image.jpg',
                    preference: 'prefer',
                },
            }) as any
            const res = createMockResponse()

            const mockDb = {
                $transaction: jest.fn(async (ops: unknown[]) =>
                    Promise.all(ops),
                ),
                userArtistPreference: {
                    findMany: jest.fn<AsyncMockFn>().mockResolvedValue([]),
                    deleteMany: jest.fn(),
                    upsert: jest
                        .fn<AsyncMockFn>()
                        .mockResolvedValue(mockPreference),
                },
            }
            jest.mocked(getPrismaClient).mockReturnValue(partial(mockDb))

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.post), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(mockDb.userArtistPreference.upsert).toHaveBeenCalled()
            expect(res.json).toHaveBeenCalledWith({
                preference: mockPreference,
            })
        })
    })

    describe('PUT /api/artists/preferences/batch', () => {
        test('should save multiple artist preferences', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                body: {
                    guildId: 'guild-1',
                    items: [
                        {
                            artistId: 'spotify-1',
                            artistKey: 'drake',
                            artistName: 'Drake',
                            imageUrl: 'https://example.com/image.jpg',
                            preference: 'prefer',
                        },
                        {
                            artistId: 'spotify-2',
                            artistKey: 'weeknd',
                            artistName: 'The Weeknd',
                            imageUrl: 'https://example.com/weeknd.jpg',
                            preference: 'block',
                        },
                    ],
                },
            }) as any
            const res = createMockResponse()

            const mockDb = {
                $transaction: jest.fn(async (ops: unknown[]) =>
                    Promise.all(ops),
                ),
                userArtistPreference: {
                    findMany: jest.fn<AsyncMockFn>().mockResolvedValue([]),
                    deleteMany: jest.fn(),
                    upsert: jest
                        .fn<AsyncMockFn>()
                        .mockResolvedValue(mockPreference),
                },
            }
            jest.mocked(getPrismaClient).mockReturnValue(partial(mockDb))

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.put), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(mockDb.userArtistPreference.upsert).toHaveBeenCalledTimes(2)
            expect(res.json).toHaveBeenCalledWith({
                preferences: expect.any(Array),
            })
        })

        test('should handle empty items array', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                body: {
                    guildId: 'guild-1',
                    items: [],
                },
            }) as any
            const res = createMockResponse()

            const mockDb = {
                $transaction: jest.fn(async (ops: unknown[]) =>
                    Promise.all(ops),
                ),
                userArtistPreference: {
                    findMany: jest.fn<AsyncMockFn>().mockResolvedValue([]),
                    deleteMany: jest.fn(),
                    upsert: jest.fn(),
                },
            }
            jest.mocked(getPrismaClient).mockReturnValue(partial(mockDb))

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.put), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(mockDb.userArtistPreference.upsert).toHaveBeenCalledTimes(0)
            expect(res.json).toHaveBeenCalledWith({
                preferences: [],
            })
        })
    })

    describe('DELETE /api/users/me/preferred-artists/:artistKey', () => {
        test('should delete artist preference', async () => {
            const req = createMockRequest({
                user: { id: 'discord-123' },
                params: { artistKey: 'drake' },
                query: { guildId: 'guild-1' },
            }) as any
            const res = createMockResponse()

            const mockDb = {
                userArtistPreference: {
                    delete: jest
                        .fn<AsyncMockFn>()
                        .mockResolvedValue(mockPreference),
                },
            }
            jest.mocked(getPrismaClient).mockReturnValue(partial(mockDb))

            setupArtistsRoutes(mockApp)
            const handler = getRouteHandler(jest.mocked(mockApp.delete), 0)

            const next = createMockNext()
            await handler(req, res, next)

            expect(mockDb.userArtistPreference.delete).toHaveBeenCalled()
            expect(res.json).toHaveBeenCalledWith({ success: true })
        })
    })
})
