import { normalizeTrackKey } from './autoplay/scoringUtils'

const mockUserTrackFeedback = {
    upsert: jest.fn().mockResolvedValue({}),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    findMany: jest.fn().mockResolvedValue([]),
    findUnique: jest.fn().mockResolvedValue(null),
    count: jest.fn().mockResolvedValue(0),
}

const mockUser = {
    upsert: jest.fn().mockResolvedValue({}),
}

const mockTransaction = jest.fn(async (ops: Promise<unknown>[]) =>
    Promise.all(ops),
)

const mockUserArtistPreference = {
    upsert: jest.fn().mockResolvedValue({}),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    findMany: jest.fn().mockResolvedValue([]),
}

const telemetryLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    telemetryLog: (...args: unknown[]) => telemetryLogMock(...args),
    getPrismaClient: () => ({
        $transaction: (ops: Promise<unknown>[]) => mockTransaction(ops),
        user: mockUser,
        userTrackFeedback: mockUserTrackFeedback,
        userArtistPreference: mockUserArtistPreference,
    }),
}))

import { RecommendationFeedbackService } from './feedbackService'

describe('RecommendationFeedbackService', () => {
    beforeEach(() => {
        mockUser.upsert.mockClear()
        mockTransaction.mockClear()
        mockUserTrackFeedback.upsert.mockClear()
        mockUserTrackFeedback.deleteMany.mockClear()
        mockUserTrackFeedback.findMany.mockClear()
        mockUserTrackFeedback.count.mockClear()
        mockUserTrackFeedback.findUnique.mockClear()
        mockUserArtistPreference.upsert.mockClear()
        mockUserArtistPreference.deleteMany.mockClear()
        mockUserArtistPreference.findMany.mockClear()
        telemetryLogMock.mockClear()
    })

    it.each([
        { feedback: 'dislike' as const, getter: 'getDislikedTrackKeys' },
        { feedback: 'like' as const, getter: 'getLikedTrackKeys' },
    ])(
        'stores $feedback feedback and returns keys via Postgres',
        async ({ feedback, getter }) => {
            const service = new RecommendationFeedbackService(30)
            const now = 10_000
            const key = service.buildTrackKey('Song', 'Artist')

            mockUserTrackFeedback.upsert.mockResolvedValueOnce({
                trackKey: key,
                feedback,
            })
            mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
                count: 0,
            })
            mockUserTrackFeedback.findMany.mockResolvedValueOnce([
                { trackKey: key, updatedAt: new Date(now) },
            ])

            await service.setFeedback(
                'guild-1',
                'user-1',
                'User One',
                key,
                feedback,
                now,
            )
            const keys = await (service[getter as keyof typeof service] as any)(
                'guild-1',
                'user-1',
                now + 100,
            )

            expect(keys.has(key)).toBe(true)
            expect(mockUserTrackFeedback.upsert).toHaveBeenCalled()
            expect(telemetryLogMock).toHaveBeenCalledWith('track_feedback', {
                guildId: 'guild-1',
                kind: feedback,
            })
        },
    )

    it('does not emit track_feedback telemetry when the upsert fails', async () => {
        const service = new RecommendationFeedbackService(30)
        const key = service.buildTrackKey('Song', 'Artist')
        mockUserTrackFeedback.upsert.mockRejectedValueOnce(new Error('db down'))

        await service.setFeedback('guild-1', 'user-1', 'User One', key, 'like')

        expect(telemetryLogMock).not.toHaveBeenCalled()
    })

    it('getFeedbackCounts returns correct liked/disliked counts', async () => {
        const service = new RecommendationFeedbackService(30)

        mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
            count: 0,
        })
        mockUserTrackFeedback.count.mockResolvedValueOnce(2)
        mockUserTrackFeedback.count.mockResolvedValueOnce(1)

        const counts = await service.getFeedbackCounts('user-1', Date.now())

        expect(counts.liked).toBe(2)
        expect(counts.disliked).toBe(1)
    })

    it('cleans expired feedback entries via lazy-prune', async () => {
        const now = 50_000
        const service = new RecommendationFeedbackService(30)
        mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
            count: 1,
        })
        mockUserTrackFeedback.findMany.mockResolvedValueOnce([])

        const disliked = await service.getDislikedTrackKeys(
            'guild-2',
            'user-2',
            now,
        )

        expect(disliked.size).toBe(0)
        expect(mockUserTrackFeedback.deleteMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    discordUserId: 'user-2',
                }),
            }),
        )
    })

    it.each([
        { getter: 'getDislikedTrackKeys' },
        { getter: 'getLikedTrackKeys' },
    ])('$getter returns empty set for undefined userId', async ({ getter }) => {
        const service = new RecommendationFeedbackService(30)

        const result = await (service[getter as keyof typeof service] as any)(
            'guild-1',
            undefined,
        )
        expect(result.size).toBe(0)
        expect(mockUserTrackFeedback.findMany).not.toHaveBeenCalled()
    })

    it.each([
        {
            feedback: 'prefer' as const,
            getter: 'getPreferredArtistKeys',
            tested: 'preferred',
        },
        {
            feedback: 'block' as const,
            getter: 'getBlockedArtistKeys',
            tested: 'blocked',
        },
    ])(
        '$getter returns $tested artists from Postgres',
        async ({ feedback, getter, tested }) => {
            const service = new RecommendationFeedbackService(30)
            const artistKey1 = `artist1_${feedback}`
            const artistKey2 = `artist2_${feedback}`

            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                {
                    discordUserId: 'user-1',
                    artistKey: artistKey1,
                    artistName: 'A',
                    preference: feedback,
                },
                {
                    discordUserId: 'user-1',
                    artistKey: artistKey2,
                    artistName: 'B',
                    preference: feedback,
                },
            ])

            const result = await (
                service[getter as keyof typeof service] as any
            )('guild-1', 'user-1')

            expect(result.has(artistKey1)).toBe(true)
            expect(result.has(artistKey2)).toBe(true)
            expect(result.size).toBe(2)
        },
    )

    it.each([
        { getter: 'getPreferredArtistKeys' },
        { getter: 'getBlockedArtistKeys' },
    ])('$getter returns empty set for undefined userId', async ({ getter }) => {
        const service = new RecommendationFeedbackService(30)

        const result = await (service[getter as keyof typeof service] as any)(
            'guild-1',
            undefined,
        )

        expect(result.size).toBe(0)
        expect(mockUserArtistPreference.findMany).not.toHaveBeenCalled()
    })

    it('removeArtistFeedback deletes artist preference from Postgres', async () => {
        const service = new RecommendationFeedbackService(30)

        mockUserArtistPreference.deleteMany.mockResolvedValueOnce({
            count: 1,
        })

        await service.removeArtistFeedback('guild-1', 'user-1', 'Taylor Swift')

        expect(mockUserArtistPreference.deleteMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    discordUserId: 'user-1',
                    guildId: 'guild-1',
                    artistKey: { in: ['taylorswift'] },
                }),
            }),
        )
    })

    it('getArtistFeedbackSummary returns preferred and blocked lists from Postgres', async () => {
        const service = new RecommendationFeedbackService(30)

        mockUserArtistPreference.findMany.mockResolvedValueOnce([
            { artistKey: 'artistone', preference: 'prefer' },
            { artistKey: 'artisttwo', preference: 'prefer' },
            { artistKey: 'badartist', preference: 'block' },
        ])

        const summary = await service.getArtistFeedbackSummary(
            'guild-1',
            'user-1',
        )

        expect(summary.preferred).toContain('artistone')
        expect(summary.preferred).toContain('artisttwo')
        expect(summary.blocked).toContain('badartist')
        expect(summary.preferred.length).toBe(2)
        expect(summary.blocked.length).toBe(1)
    })

    it('getArtistFeedbackSummary returns empty lists for undefined userId', async () => {
        const service = new RecommendationFeedbackService(30)

        const summary = await service.getArtistFeedbackSummary(
            'guild-1',
            undefined,
        )

        expect(summary.preferred).toEqual([])
        expect(summary.blocked).toEqual([])
        expect(mockUserArtistPreference.findMany).not.toHaveBeenCalled()
    })

    it.each([
        { feedback: 'like' as const, getter: 'getLikedTrackWeights' },
        { feedback: 'dislike' as const, getter: 'getDislikedTrackWeights' },
    ])(
        '$getter returns weighted map with decay',
        async ({ feedback, getter }) => {
            const service = new RecommendationFeedbackService(30)
            const key = service.buildTrackKey('Song', 'Artist')
            const now = Date.now()
            const updatedAt = now - 24 * 60 * 60 * 1000

            mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
                count: 0,
            })
            mockUserTrackFeedback.findMany.mockResolvedValueOnce([
                {
                    discordUserId: 'user-1',
                    feedback,
                    trackKey: key,
                    updatedAt: new Date(updatedAt),
                },
            ])

            const weights = await (
                service[getter as keyof typeof service] as any
            )('guild-1', 'user-1', now)

            expect(weights.has(key)).toBe(true)
            const weight = weights.get(key)
            expect(weight).toBeGreaterThan(0.95)
            expect(weight).toBeLessThanOrEqual(1.0)
        },
    )

    it.each([
        { getter: 'getLikedTrackWeights' },
        { getter: 'getDislikedTrackWeights' },
    ])('$getter returns empty map for empty userId', async ({ getter }) => {
        const service = new RecommendationFeedbackService(30)

        const weights = await (service[getter as keyof typeof service] as any)(
            'guild-1',
            '',
        )

        expect(weights.size).toBe(0)
        expect(mockUserTrackFeedback.findMany).not.toHaveBeenCalled()
    })

    it('decay weight reduces to 0.15 after 30 days', async () => {
        const baseTime = 100_000
        const service = new RecommendationFeedbackService(30)
        const key = service.buildTrackKey('Song C', 'Artist C')
        const thirtyDaysAgo = baseTime - 30 * 24 * 60 * 60 * 1000

        mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
            count: 0,
        })
        mockUserTrackFeedback.findMany.mockResolvedValueOnce([
            {
                discordUserId: 'user-1',
                feedback: 'like',
                trackKey: key,
                updatedAt: new Date(thirtyDaysAgo),
            },
        ])

        const weights = await service.getLikedTrackWeights(
            'guild-1',
            'user-1',
            baseTime,
        )

        const weight = weights.get(key)
        expect(weight).toBeCloseTo(0.15, 1)
    })

    it('clearFeedback deletes all explicit feedback for user', async () => {
        const service = new RecommendationFeedbackService(30)

        mockUserTrackFeedback.deleteMany.mockResolvedValueOnce({
            count: 5,
        })

        await service.clearFeedback('user-1')

        expect(mockUserTrackFeedback.deleteMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { discordUserId: 'user-1' },
            }),
        )
    })
})

describe('implicit feedback', () => {
    beforeEach(() => {
        mockUserTrackFeedback.upsert.mockClear()
        mockUserTrackFeedback.deleteMany.mockClear()
        mockUserTrackFeedback.findMany.mockClear()
        mockUserTrackFeedback.count.mockClear()
        mockUserArtistPreference.upsert.mockClear()
        mockUserArtistPreference.deleteMany.mockClear()
        mockUserArtistPreference.findMany.mockClear()
    })

    it('recordImplicitFeedback trims to 200 entries when exceeded', async () => {
        const service = new RecommendationFeedbackService(30)

        for (let i = 0; i < 201; i++) {
            await service.recordImplicitFeedback(
                'user-1',
                `track${i}::artist`,
                'implicit_like',
            )
        }

        const keys = await service.getImplicitLikeKeys('user-1')

        expect(keys.size).toBeLessThanOrEqual(200)
    })

    it.each([
        {
            type: 'implicit_dislike' as const,
            getter: 'getImplicitDislikeKeys',
            included: 'song1::artist',
            excluded: 'song2::artist',
        },
        {
            type: 'implicit_like' as const,
            getter: 'getImplicitLikeKeys',
            included: 'song2::artist',
            excluded: 'song1::artist',
        },
    ])(
        '$getter returns $type entries from in-memory cache',
        async ({ type, getter, included, excluded }) => {
            const service = new RecommendationFeedbackService(30)

            await service.recordImplicitFeedback(
                'user-1',
                'song1::artist',
                'implicit_dislike',
            )
            await service.recordImplicitFeedback(
                'user-1',
                'song2::artist',
                'implicit_like',
            )

            const keys = await (service[getter as keyof typeof service] as any)(
                'user-1',
            )

            expect(keys.has(included)).toBe(true)
            expect(keys.has(excluded)).toBe(false)
        },
    )

    it('recordImplicitFeedback handles errors gracefully', async () => {
        const service = new RecommendationFeedbackService(30)

        await expect(
            service.recordImplicitFeedback('user-1', 'key', 'implicit_like'),
        ).resolves.toBeUndefined()
    })

    it('reading implicit feedback for unknown user does not grow the map', async () => {
        const service = new RecommendationFeedbackService(30)

        const keys1 = await service.getImplicitLikeKeys('unknown-user-1')
        expect(keys1.size).toBe(0)

        const keys2 = await service.getImplicitLikeKeys('unknown-user-2')
        expect(keys2.size).toBe(0)

        await service.recordImplicitFeedback(
            'real-user',
            'track1::artist',
            'implicit_like',
        )

        const realKeys = await service.getImplicitLikeKeys('real-user')
        expect(realKeys.has('track1::artist')).toBe(true)
    })

    it('getImplicitDislikeKeys filters by TTL (14 days)', async () => {
        const service = new RecommendationFeedbackService(30)

        await service.recordImplicitFeedback(
            'user-1',
            'recenttrack::artist',
            'implicit_dislike',
        )

        const recentKeys = await service.getImplicitDislikeKeys('user-1')
        expect(recentKeys.size).toBe(1)
        expect(recentKeys.has('recenttrack::artist')).toBe(true)

        const cache = service['implicitFeedbackCache']
        if (cache.has('user-1')) {
            const userMap = cache.get('user-1')!
            if (userMap['oldtrack::artist']) {
                userMap['oldtrack::artist'].updatedAt =
                    Date.now() - 15 * 24 * 60 * 60 * 1000
            }
        }

        const userMap = cache.get('user-1') || {}
        userMap['oldtrack::artist'] = {
            type: 'implicit_dislike',
            updatedAt: Date.now() - 15 * 24 * 60 * 60 * 1000,
        }
        cache.set('user-1', userMap)

        const expiredKeys = await service.getImplicitDislikeKeys('user-1')
        expect(expiredKeys.size).toBe(1)
        expect(expiredKeys.has('recenttrack::artist')).toBe(true)
        expect(expiredKeys.has('oldtrack::artist')).toBe(false)

        const cacheAfterPrune = cache.get('user-1')
        expect(cacheAfterPrune?.['oldtrack::artist']).toBeUndefined()
    })

    describe('Artist feedback Postgres integration', () => {
        beforeEach(() => {
            mockUserArtistPreference.upsert.mockClear()
            mockUserArtistPreference.deleteMany.mockClear()
            mockUserArtistPreference.findMany.mockClear()
        })

        it('getPreferredArtistNames reads the whole call in one query', async () => {
            const service = new RecommendationFeedbackService(30)
            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                { artistName: 'Frank Ocean' },
                { artistName: '' },
                { artistName: 'SZA' },
            ])

            const names = await service.getPreferredArtistNames('guild-1', [
                'user-1',
                '',
                'user-2',
            ])

            expect(names).toEqual(['Frank Ocean', 'SZA'])
            expect(mockUserArtistPreference.findMany).toHaveBeenCalledTimes(1)
            expect(mockUserArtistPreference.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        guildId: 'guild-1',
                        discordUserId: { in: ['user-1', 'user-2'] },
                        preference: 'prefer',
                    },
                }),
            )
        })

        it('getPreferredArtistNames skips the query without members and survives a DB error', async () => {
            const service = new RecommendationFeedbackService(30)
            expect(
                await service.getPreferredArtistNames('guild-1', []),
            ).toEqual([])
            expect(mockUserArtistPreference.findMany).not.toHaveBeenCalled()

            mockUserArtistPreference.findMany.mockRejectedValueOnce(
                new Error('db down'),
            )
            expect(
                await service.getPreferredArtistNames('guild-1', ['user-1']),
            ).toEqual([])
        })

        it('setArtistFeedback upserts to Postgres', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.upsert.mockResolvedValueOnce({
                artistKey: 'artistkey',
                preference: 'prefer',
            })

            await service.setArtistFeedback(
                'guild-1',
                'user-1',
                'Artist Name',
                'prefer',
            )

            expect(mockUserArtistPreference.upsert).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        discordUserId_guildId_artistKey: {
                            discordUserId: 'user-1',
                            guildId: 'guild-1',
                            artistKey: expect.any(String),
                        },
                    }),
                    update: { preference: 'prefer' },
                    create: expect.objectContaining({
                        discordUserId: 'user-1',
                        guildId: 'guild-1',
                        artistName: 'Artist Name',
                        preference: 'prefer',
                    }),
                }),
            )
        })

        it.each(['prefer', 'block'] as const)(
            'setArtistFeedback keeps accents and replaces the legacy row (%s)',
            async (feedback) => {
                const service = new RecommendationFeedbackService(30)
                mockUserArtistPreference.findMany.mockResolvedValueOnce([
                    { artistKey: 'bjrk', artistName: 'Björk' },
                ])

                await service.setArtistFeedback(
                    'guild-1',
                    'user-1',
                    'Björk',
                    feedback,
                )

                expect(mockTransaction).toHaveBeenCalledTimes(1)
                expect(
                    mockUserArtistPreference.deleteMany,
                ).toHaveBeenCalledWith({
                    where: {
                        discordUserId: 'user-1',
                        guildId: 'guild-1',
                        artistKey: { in: ['bjrk'] },
                    },
                })
                expect(mockUserArtistPreference.upsert).toHaveBeenCalledWith(
                    expect.objectContaining({
                        where: {
                            discordUserId_guildId_artistKey: {
                                discordUserId: 'user-1',
                                guildId: 'guild-1',
                                artistKey: 'björk',
                            },
                        },
                        update: { preference: feedback },
                    }),
                )
            },
        )

        it('setArtistFeedback keeps a different artist stored under the ASCII key', async () => {
            const service = new RecommendationFeedbackService(30)
            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                { artistKey: 'bjrk', artistName: 'Bjrk' },
            ])

            await service.setArtistFeedback(
                'guild-1',
                'user-1',
                'Björk',
                'block',
            )

            expect(mockUserArtistPreference.deleteMany).not.toHaveBeenCalled()
            expect(mockUserArtistPreference.upsert).toHaveBeenCalledTimes(1)
        })

        it('setArtistFeedback skips the legacy cleanup for ASCII names', async () => {
            const service = new RecommendationFeedbackService(30)

            await service.setArtistFeedback(
                'guild-1',
                'user-1',
                'Taylor Swift',
                'prefer',
            )

            expect(mockUserArtistPreference.deleteMany).not.toHaveBeenCalled()
        })

        it('removeArtistFeedback deletes both key forms for accented names', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                { artistKey: 'bjrk', artistName: 'Björk' },
            ])

            await service.removeArtistFeedback('guild-1', 'user-1', 'Björk')

            expect(mockUserArtistPreference.deleteMany).toHaveBeenCalledWith({
                where: {
                    discordUserId: 'user-1',
                    guildId: 'guild-1',
                    artistKey: { in: ['björk', 'bjrk'] },
                },
            })
        })

        it('getPreferredArtistKeys queries Postgres only', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                {
                    discordUserId: 'user-1',
                    artistKey: 'artist1',
                    artistName: 'X',
                    preference: 'prefer',
                },
                {
                    discordUserId: 'user-1',
                    artistKey: 'artist2',
                    artistName: 'X',
                    preference: 'prefer',
                },
            ])

            const result = await service.getPreferredArtistKeys(
                'guild-1',
                'user-1',
            )

            expect(result.has('artist1')).toBe(true)
            expect(result.has('artist2')).toBe(true)
            expect(mockUserArtistPreference.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        discordUserId: { in: ['user-1'] },
                        guildId: 'guild-1',
                    }),
                    orderBy: { updatedAt: 'desc' },
                }),
            )
        })

        it('getBlockedArtistKeys queries Postgres only', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                {
                    discordUserId: 'user-1',
                    artistKey: 'blocked1',
                    artistName: 'X',
                    preference: 'block',
                },
            ])

            const result = await service.getBlockedArtistKeys(
                'guild-1',
                'user-1',
            )

            expect(result.has('blocked1')).toBe(true)
            expect(mockUserArtistPreference.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        discordUserId: { in: ['user-1'] },
                        guildId: 'guild-1',
                    }),
                }),
            )
        })

        it('maps legacy rows to the current key and keeps distinct artists apart', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.findMany.mockResolvedValueOnce([
                {
                    discordUserId: 'user-1',
                    preference: 'block',
                    artistKey: 'bjork',
                    artistName: 'Bjo\u0308rk',
                },
                {
                    discordUserId: 'user-1',
                    preference: 'block',
                    artistKey: 'bjork',
                    artistName: 'Bjork',
                },
                {
                    discordUserId: 'user-1',
                    preference: 'block',
                    artistKey: 'bjrk',
                    artistName: 'Björk - Topic',
                },
            ])

            const result = await service.getBlockedArtistKeys(
                'guild-1',
                'user-1',
            )

            expect([...result].sort()).toEqual(['bjork', 'björk'])
            expect(mockUserArtistPreference.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    select: expect.objectContaining({
                        artistKey: true,
                        artistName: true,
                    }),
                }),
            )
        })

        it('handles Postgres errors gracefully in artist methods', async () => {
            const service = new RecommendationFeedbackService(30)

            mockUserArtistPreference.findMany.mockRejectedValueOnce(
                new Error('DB error'),
            )

            const result = await service.getPreferredArtistKeys(
                'guild-1',
                'user-1',
            )

            expect(result.size).toBe(0)
        })
    })

    describe('guild-scope implicit dislike', () => {
        it('recordGuildImplicitDislike stores entry for guild', () => {
            const service = new RecommendationFeedbackService(30)

            service.recordGuildImplicitDislike('guild1', 'trackkey1')
            const result = service.getGuildImplicitDislikeKeys('guild1')

            expect(result.has('trackkey1')).toBe(true)
        })

        it('getGuildImplicitDislikeKeys returns empty set for unknown guild', () => {
            const service = new RecommendationFeedbackService(30)

            const result =
                service.getGuildImplicitDislikeKeys('nonexistent-guild')

            expect(result.size).toBe(0)
        })

        it('expired entries are not returned', () => {
            const service = new RecommendationFeedbackService(30)
            const now = 1000
            const oldTime = now - 15 * 24 * 60 * 60 * 1000

            service.recordGuildImplicitDislike('guild1', 'trackkey1', oldTime)

            const result = service.getGuildImplicitDislikeKeys('guild1', now)

            expect(result.size).toBe(0)
        })

        it('removes guild bucket from outer map when all entries expire', () => {
            const service = new RecommendationFeedbackService(30)
            const now = 1000
            const oldTime = now - 15 * 24 * 60 * 60 * 1000

            service.recordGuildImplicitDislike('guild1', 'trackkey1', oldTime)
            service.getGuildImplicitDislikeKeys('guild1', now)

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            expect(
                (service as any).guildImplicitDislikeCache.has('guild1'),
            ).toBe(false)
        })

        it('two guilds do not cross-contaminate', () => {
            const service = new RecommendationFeedbackService(30)

            service.recordGuildImplicitDislike('guild1', 'trackA')
            service.recordGuildImplicitDislike('guild2', 'trackB')

            const guild1Keys = service.getGuildImplicitDislikeKeys('guild1')
            const guild2Keys = service.getGuildImplicitDislikeKeys('guild2')

            expect(guild1Keys.has('trackA')).toBe(true)
            expect(guild1Keys.has('trackB')).toBe(false)
            expect(guild2Keys.has('trackB')).toBe(true)
            expect(guild2Keys.has('trackA')).toBe(false)
        })
    })

    describe('recordAutoplayRejection (#2933)', () => {
        const track = {
            title: 'Song (Official Video)',
            author: 'Artist feat. X',
        }
        const trackKey = normalizeTrackKey(track.title, track.author)

        it('records the track for the guild and every listener', async () => {
            const service = new RecommendationFeedbackService(30)

            service.recordAutoplayRejection('guild1', ['u1', 'u2'], track)

            expect(
                service.getGuildImplicitDislikeKeys('guild1').has(trackKey),
            ).toBe(true)
            expect(
                (await service.getImplicitDislikeKeys('u1')).has(trackKey),
            ).toBe(true)
            expect(
                (await service.getImplicitDislikeKeys('u2')).has(trackKey),
            ).toBe(true)
        })

        it('dislikes the artist at half weight, under the scorer artist key', () => {
            const service = new RecommendationFeedbackService(30)

            service.recordAutoplayRejection('guild1', [], track)

            const weights =
                service.getGuildImplicitArtistDislikeWeights('guild1')
            expect(weights.get(trackKey.split('::')[1])).toBeCloseTo(0.5, 3)
        })

        it('a mild rejection weighs the artist less', () => {
            const service = new RecommendationFeedbackService(30)

            service.recordAutoplayRejection('guild1', [], track, 0.5)

            const weights =
                service.getGuildImplicitArtistDislikeWeights('guild1')
            expect(weights.get(trackKey.split('::')[1])).toBeCloseTo(0.25, 3)
        })

        it('repeated rejections add up to a cap', () => {
            const service = new RecommendationFeedbackService(30)

            for (let i = 0; i < 10; i++) {
                service.recordAutoplayRejection('guild1', [], track)
            }

            const weights =
                service.getGuildImplicitArtistDislikeWeights('guild1')
            expect(weights.get(trackKey.split('::')[1])).toBeCloseTo(2, 3)
        })

        it('artist dislikes fade with age before the TTL (#2950)', () => {
            const service = new RecommendationFeedbackService(30)
            const now = Date.now()
            const day = 24 * 60 * 60 * 1000

            service.recordAutoplayRejection(
                'guild1',
                [],
                track,
                1,
                now - 6 * day,
            )

            const key = trackKey.split('::')[1]
            const faded = service
                .getGuildImplicitArtistDislikeWeights('guild1', now)
                .get(key)
            // Same curve as persisted votes: 1 - (6 / 30) * 0.85 = 0.83.
            expect(faded).toBeCloseTo(0.5 * 0.83, 5)
        })

        it('a new rejection does not refresh older ones (#2950)', () => {
            const service = new RecommendationFeedbackService(30)
            const now = Date.now()
            const day = 24 * 60 * 60 * 1000

            service.recordAutoplayRejection(
                'guild1',
                [],
                track,
                1,
                now - 10 * day,
            )
            service.recordAutoplayRejection('guild1', [], track, 1, now)

            const key = trackKey.split('::')[1]
            const weight = service
                .getGuildImplicitArtistDislikeWeights('guild1', now)
                .get(key)
            // Old 0.5 decayed by 10 days (0.3583) plus a fresh 0.5, not 1.0.
            expect(weight).toBeCloseTo(0.5 * (1 - (10 / 30) * 0.85) + 0.5, 5)
        })

        it('artist dislikes expire and stay per guild', () => {
            const service = new RecommendationFeedbackService(30)
            const now = 1000
            const oldTime = now - 15 * 24 * 60 * 60 * 1000

            service.recordAutoplayRejection('guild1', [], track, 1, oldTime)

            expect(
                service.getGuildImplicitArtistDislikeWeights('guild1', now)
                    .size,
            ).toBe(0)
            expect(
                service.getGuildImplicitArtistDislikeWeights('guild2').size,
            ).toBe(0)
        })
    })

    it.each([
        ['Bohemian Rhapsody (Official Video)', 'Queen'],
        ['Song', 'A, B'],
        ['Coração', 'Artista feat. Outro'],
    ])(
        'buildTrackKey(%s, %s) matches the scorer key (#2684)',
        (title, author) => {
            const service = new RecommendationFeedbackService(30)
            expect(service.buildTrackKey(title, author)).toBe(
                normalizeTrackKey(title, author),
            )
        },
    )

    it('setFeedback resolves true on a stored vote and false on a failed write', async () => {
        const service = new RecommendationFeedbackService(30)
        mockUserTrackFeedback.upsert.mockResolvedValueOnce({})
        await expect(
            service.setFeedback('guild-1', 'user-1', 'User One', 'k', 'like'),
        ).resolves.toBe(true)

        mockUserTrackFeedback.upsert.mockRejectedValueOnce(new Error('db down'))
        await expect(
            service.setFeedback('guild-1', 'user-1', 'User One', 'k', 'like'),
        ).resolves.toBe(false)
    })

    it('setFeedback ensures the voter User row before the vote (FK to User.discordId)', async () => {
        const service = new RecommendationFeedbackService(30)
        const order: string[] = []
        mockUser.upsert.mockImplementationOnce(async () => {
            order.push('user')
            return {}
        })
        mockUserTrackFeedback.upsert.mockImplementationOnce(async () => {
            order.push('feedback')
            return {}
        })

        await expect(
            service.setFeedback('guild-1', 'user-9', 'NewVoter', 'k', 'like'),
        ).resolves.toBe(true)

        expect(mockTransaction).toHaveBeenCalledTimes(1)
        // update: {} so a dashboard user's stored username/avatar is kept
        expect(mockUser.upsert).toHaveBeenCalledWith({
            where: { discordId: 'user-9' },
            update: {},
            create: { discordId: 'user-9', username: 'NewVoter' },
        })
        expect(order).toEqual(['user', 'feedback'])
    })

    it('setFeedback resolves false when the transaction fails', async () => {
        const service = new RecommendationFeedbackService(30)
        mockTransaction.mockRejectedValueOnce(new Error('fk violated'))

        await expect(
            service.setFeedback('guild-1', 'user-1', 'User One', 'k', 'like'),
        ).resolves.toBe(false)
        expect(telemetryLogMock).not.toHaveBeenCalled()
    })

    describe('one vote, for the dashboard thumbs', () => {
        const where = {
            discordUserId_guildId_trackKey: {
                discordUserId: 'user-1',
                guildId: 'guild-1',
                trackKey: 'song::artist',
            },
        }

        it('reads a live vote', async () => {
            mockUserTrackFeedback.findUnique.mockResolvedValueOnce({
                feedback: 'dislike',
                expiresAt: new Date(20_000),
            })
            const service = new RecommendationFeedbackService(30)
            await expect(
                service.getFeedback(
                    'guild-1',
                    'user-1',
                    'song::artist',
                    10_000,
                ),
            ).resolves.toBe('dislike')
            expect(mockUserTrackFeedback.findUnique).toHaveBeenCalledWith(
                expect.objectContaining({ where }),
            )
        })

        it('treats an expired vote as none', async () => {
            mockUserTrackFeedback.findUnique.mockResolvedValueOnce({
                feedback: 'like',
                expiresAt: new Date(5_000),
            })
            const service = new RecommendationFeedbackService(30)
            await expect(
                service.getFeedback(
                    'guild-1',
                    'user-1',
                    'song::artist',
                    10_000,
                ),
            ).resolves.toBeNull()
        })

        it('answers none when the read fails', async () => {
            mockUserTrackFeedback.findUnique.mockRejectedValueOnce(
                new Error('db down'),
            )
            const service = new RecommendationFeedbackService(30)
            await expect(
                service.getFeedback('guild-1', 'user-1', 'song::artist'),
            ).resolves.toBeNull()
        })

        it('takes back only that track', async () => {
            const service = new RecommendationFeedbackService(30)
            await expect(
                service.clearTrackFeedback('guild-1', 'user-1', 'song::artist'),
            ).resolves.toBe(true)
            expect(mockUserTrackFeedback.deleteMany).toHaveBeenCalledWith({
                where: {
                    discordUserId: 'user-1',
                    guildId: 'guild-1',
                    trackKey: 'song::artist',
                },
            })
        })

        it('reports a failed take-back', async () => {
            mockUserTrackFeedback.deleteMany.mockRejectedValueOnce(
                new Error('db down'),
            )
            const service = new RecommendationFeedbackService(30)
            await expect(
                service.clearTrackFeedback('guild-1', 'user-1', 'song::artist'),
            ).resolves.toBe(false)
        })
    })
})

describe('member batching', () => {
    beforeEach(() => {
        mockUserTrackFeedback.deleteMany.mockClear()
        mockUserTrackFeedback.findMany.mockReset()
        mockUserArtistPreference.findMany.mockReset()
    })

    it('reads likes and dislikes of a whole call with one prune and one query', async () => {
        const service = new RecommendationFeedbackService(30)
        const now = Date.now()
        mockUserTrackFeedback.findMany.mockResolvedValueOnce([
            {
                discordUserId: 'u1',
                feedback: 'like',
                trackKey: 'k1',
                updatedAt: new Date(now),
            },
            {
                discordUserId: 'u2',
                feedback: 'dislike',
                trackKey: 'k2',
                updatedAt: new Date(now),
            },
        ])

        const [liked1, liked2, disliked1, disliked2] = await Promise.all([
            service.getLikedTrackWeights('g', 'u1', now),
            service.getLikedTrackWeights('g', 'u2', now),
            service.getDislikedTrackWeights('g', 'u1', now),
            service.getDislikedTrackWeights('g', 'u2', now),
        ])

        expect([...liked1.keys()]).toEqual(['k1'])
        expect(liked2.size).toBe(0)
        expect(disliked1.size).toBe(0)
        expect([...disliked2.keys()]).toEqual(['k2'])
        expect(mockUserTrackFeedback.deleteMany).toHaveBeenCalledTimes(1)
        expect(mockUserTrackFeedback.findMany).toHaveBeenCalledTimes(1)
        expect(mockUserTrackFeedback.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    discordUserId: { in: ['u1', 'u2'] },
                }),
            }),
        )
    })

    it('reads preferred and blocked artists of a whole call with one query', async () => {
        const service = new RecommendationFeedbackService(30)
        mockUserArtistPreference.findMany.mockResolvedValueOnce([
            {
                discordUserId: 'u1',
                preference: 'prefer',
                artistKey: 'a',
                artistName: 'A',
            },
            {
                discordUserId: 'u2',
                preference: 'block',
                artistKey: 'b',
                artistName: 'B',
            },
        ])

        const [preferred1, blocked2, blocked1] = await Promise.all([
            service.getPreferredArtistKeys('g', 'u1'),
            service.getBlockedArtistKeys('g', 'u2'),
            service.getBlockedArtistKeys('g', 'u1'),
        ])

        expect([...preferred1]).toEqual(['a'])
        expect([...blocked2]).toEqual(['b'])
        expect(blocked1.size).toBe(0)
        expect(mockUserArtistPreference.findMany).toHaveBeenCalledTimes(1)
    })
})
