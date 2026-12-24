import type { Track, GuildQueue } from 'discord-player'

const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const replenishQueueMock = jest.fn()
const randomIntMock = jest.fn()
const invalidatePrewarmMock = jest.fn()
const recheckPrewarmHeadMock = jest.fn()

jest.mock('../../handlers/player/prewarmIdentity', () => ({
    invalidatePrewarm: (queue: GuildQueue) => invalidatePrewarmMock(queue),
    recheckPrewarmHead: (queue: GuildQueue) => recheckPrewarmHeadMock(queue),
}))

jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

jest.mock('../../services/musicRecommendation/autoplay/replenisher', () => ({
    replenishQueue: (...args: unknown[]) => replenishQueueMock(...args),
}))

jest.mock('node:crypto', () => ({
    randomInt: (...args: unknown[]) => randomIntMock(...args),
}))

import {
    clearQueue,
    shuffleQueue,
    smartShuffleQueue,
    removeTrackFromQueue,
    moveTrackInQueue,
    extractSpotifyTrackId,
    markAsAutoplayTrack,
    moveUserTrackToPriority,
    blendAutoplayTracks,
    keepRequestsAheadOfAutoplay,
} from './queueEditOps'

function createTrack(
    title: string,
    author: string,
    url = '',
    requestedById?: string,
): Track {
    return {
        title,
        author,
        url,
        requestedBy: requestedById ? { id: requestedById } : undefined,
        metadata: {},
    } as unknown as Track
}

function createQueue(tracks: Track[]): GuildQueue {
    let queueTracks = [...tracks]
    const addTrackMock = jest.fn((track: Track) => queueTracks.push(track))
    const clearMock = jest.fn(() => {
        queueTracks = []
    })
    return {
        tracks: {
            toArray: () => [...queueTracks],
            get size() {
                return queueTracks.length
            },
            clear: clearMock,
        },
        clear: jest.fn(() => {
            queueTracks = []
        }),
        addTrack: addTrackMock,
        insertTrack: jest.fn((track: Track, pos: number) => {
            queueTracks.splice(pos, 0, track)
        }),
        node: {
            remove: jest.fn((track: Track) => {
                const idx = queueTracks.findIndex(
                    (t) => t.url === track.url && t.title === track.title,
                )
                if (idx >= 0) queueTracks.splice(idx, 1)
            }),
        },
        guild: { id: 'guild-1' },
        currentTrack: null,
    } as unknown as GuildQueue
}

describe('clearQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('calls queue.clear() and returns true', async () => {
        const queue = createQueue([])
        const result = await clearQueue(queue)
        expect(result).toBe(true)
        expect(queue.clear).toHaveBeenCalled()
    })

    it('returns false and logs error when clear throws', async () => {
        const queue = createQueue([])
        ;(queue.clear as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        errorLogMock.mockReturnValue(undefined)
        const result = await clearQueue(queue)
        expect(result).toBe(false)
        expect(errorLogMock).toHaveBeenCalled()
    })
})

describe('shuffleQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        randomIntMock.mockReturnValue(0)
        replenishQueueMock.mockResolvedValue(undefined)
    })

    it('returns true for single-track queue without shuffling', async () => {
        const track = createTrack('T1', 'A1')
        const queue = createQueue([track])
        const result = await shuffleQueue(queue)
        expect(result).toBe(true)
    })

    it('clears and re-adds tracks after shuffle', async () => {
        const tracks = [
            createTrack('T1', 'A1', 'u1'),
            createTrack('T2', 'A2', 'u2'),
            createTrack('T3', 'A3', 'u3'),
        ]
        const queue = createQueue(tracks)
        const result = await shuffleQueue(queue)
        expect(result).toBe(true)
        expect(queue.tracks.clear).toHaveBeenCalled()
        expect(queue.clear).not.toHaveBeenCalled()
        expect(queue.addTrack).toHaveBeenCalledTimes(3)
        expect(invalidatePrewarmMock).toHaveBeenCalledWith(queue)
        expect(invalidatePrewarmMock.mock.invocationCallOrder[0]).toBeLessThan(
            (queue.tracks.clear as jest.Mock).mock.invocationCallOrder[0],
        )
    })

    it('returns false when queue operation throws', async () => {
        const tracks = [createTrack('T1', 'A1'), createTrack('T2', 'A2')]
        const queue = createQueue(tracks)
        ;(queue.tracks.clear as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        errorLogMock.mockReturnValue(undefined)
        const result = await shuffleQueue(queue)
        expect(result).toBe(false)
    })
})

describe('smartShuffleQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        randomIntMock.mockReturnValue(0)
    })

    it('shuffles queue and returns true on success', async () => {
        const tracks = [
            createTrack('T1', 'A1', 'u1'),
            createTrack('T2', 'A2', 'u2'),
            createTrack('T3', 'A3', 'u3'),
        ]
        const queue = createQueue(tracks)
        const result = await smartShuffleQueue(queue)
        expect(result).toBe(true)
        // tracks.clear(): queue.clear() also wipes the history behind Back.
        expect(queue.tracks.clear).toHaveBeenCalled()
        expect(queue.clear).not.toHaveBeenCalled()
    })

    it('returns false on error', async () => {
        const tracks = [createTrack('T1', 'A1'), createTrack('T2', 'A2')]
        const queue = createQueue(tracks)
        ;(queue.tracks.clear as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        errorLogMock.mockReturnValue(undefined)
        const result = await smartShuffleQueue(queue)
        expect(result).toBe(false)
    })
})

describe('removeTrackFromQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('removes track at valid position and returns it', async () => {
        const t1 = createTrack('T1', 'A1', 'u1')
        const queue = createQueue([t1, createTrack('T2', 'A2', 'u2')])
        const result = await removeTrackFromQueue(queue, 0)
        expect(result).toBe(t1)
        expect(queue.node.remove).toHaveBeenCalledWith(t1)
    })

    it('returns null for out-of-bounds position', async () => {
        const queue = createQueue([createTrack('T1', 'A1')])
        const result = await removeTrackFromQueue(queue, 5)
        expect(result).toBeNull()
    })

    it('returns null and logs error on exception', async () => {
        const queue = createQueue([createTrack('T1', 'A1', 'u1')])
        ;(queue.node.remove as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        errorLogMock.mockReturnValue(undefined)
        const result = await removeTrackFromQueue(queue, 0)
        expect(result).toBeNull()
    })
})

describe('moveTrackInQueue', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('moves track to a valid position and returns it', async () => {
        const t1 = createTrack('T1', 'A1', 'u1')
        const t3 = createTrack('T3', 'A3', 'u3')
        const queue = createQueue([t1, createTrack('T2', 'A2', 'u2'), t3])
        const result = await moveTrackInQueue(queue, 2, 0)
        expect(result).toBe(t3)
        expect(queue.node.remove).toHaveBeenCalledWith(t3)
    })

    it('returns null for out-of-bounds position', async () => {
        const queue = createQueue([createTrack('T1', 'A1')])
        const result = await moveTrackInQueue(queue, -1, 0)
        expect(result).toBeNull()
    })

    it('returns null and logs error on exception', async () => {
        const queue = createQueue([
            createTrack('T1', 'A1', 'u1'),
            createTrack('T2', 'A2', 'u2'),
        ])
        ;(queue.node.remove as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        errorLogMock.mockReturnValue(undefined)
        const result = await moveTrackInQueue(queue, 0, 1)
        expect(result).toBeNull()
    })
})

describe('extractSpotifyTrackId', () => {
    it('extracts ID from spotify URL', () => {
        const track = createTrack(
            'T',
            'A',
            'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh',
        )
        expect(extractSpotifyTrackId(track)).toBe('4iV5W9uYEdYUVa79Axb7Rh')
    })

    it('returns null for non-spotify URL', () => {
        const track = createTrack('T', 'A', 'https://youtube.com/watch?v=abc')
        expect(extractSpotifyTrackId(track)).toBeNull()
    })
})

describe('markAsAutoplayTrack', () => {
    it('marks track as autoplay with metadata', () => {
        const track = createTrack('T', 'A')
        markAsAutoplayTrack(track, 'similar vibes', 'user123')
        const meta = (track as unknown as { metadata: Record<string, unknown> })
            .metadata
        expect(meta.isAutoplay).toBe(true)
        expect(meta.recommendationReason).toBe('similar vibes')
        expect(meta.requestedById).toBe('user123')
    })

    it('handles metadata mutation', () => {
        const track = createTrack('T', 'A')
        const metadata = { existing: 'value' }
        Object.defineProperty(track, 'metadata', {
            value: metadata,
            configurable: false,
            writable: false,
        })
        markAsAutoplayTrack(track, 'reason', 'user456')
        const meta = (track as unknown as { metadata: Record<string, unknown> })
            .metadata
        expect(meta.isAutoplay).toBe(true)
        expect(meta.existing).toBe('value')
    })
})

describe('moveUserTrackToPriority', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('moves user track before autoplay tracks', () => {
        const autoTrack = createTrack('Auto', 'Bot', 'u1')
        ;(
            autoTrack as unknown as { metadata: Record<string, unknown> }
        ).metadata = { isAutoplay: true }
        const userTrack = createTrack('User', 'Human', 'u2')
        const queue = createQueue([autoTrack, userTrack])
        moveUserTrackToPriority(queue, userTrack)
        expect(queue.node.remove).toHaveBeenCalledWith(userTrack)
    })

    it('does nothing when track is not in queue', () => {
        const queue = createQueue([])
        moveUserTrackToPriority(queue, createTrack('T1', 'A1', 'u1'))
        expect(queue.node.remove).not.toHaveBeenCalled()
    })

    it('handles exception from queue.node.remove', () => {
        const autoTrack = createTrack('Auto', 'Bot', 'u1')
        ;(
            autoTrack as unknown as { metadata: Record<string, unknown> }
        ).metadata = { isAutoplay: true }
        const userTrack = createTrack('User', 'Human', 'u2')
        const queue = createQueue([autoTrack, userTrack])
        ;(queue.node.remove as jest.Mock).mockImplementation(() => {
            throw new Error('fail')
        })
        debugLogMock.mockReturnValue(undefined)
        moveUserTrackToPriority(queue, userTrack)
        expect(queue.insertTrack).not.toHaveBeenCalled()
    })
})

describe('keepRequestsAheadOfAutoplay', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })
    function autoplayPick(title: string): Track {
        const track = createTrack(title, 'Bot', `auto:${title}`)
        ;(track as unknown as { metadata: Record<string, unknown> }).metadata =
            { isAutoplay: true }
        return track
    }

    function storeQueue(tracks: Track[]): {
        queue: GuildQueue
        store: Track[]
        emit: jest.Mock
    } {
        const store = [...tracks]
        const emit = jest.fn()
        const queue = {
            tracks: { store, toArray: () => [...store] },
            guild: { id: 'guild-1' },
            emit,
        } as unknown as GuildQueue
        return { queue, store, emit }
    }

    const titles = (tracks: Track[]) => tracks.map((t) => t.title)

    it('moves album tracks queued behind the autoplay buffer ahead of it, in order', () => {
        // Real case (3/12): "rosalia lux album" queued, its tracks 2+ sat
        // behind two autoplay picks, so a skip played an autoplay pick.
        const { queue, store, emit } = storeQueue([
            autoplayPick('SUPERSONICO'),
            autoplayPick('BZRP 53'),
            createTrack('Sexo, Violencia y Llantas', 'ROSALIA', 'r2'),
            createTrack('Reliquia', 'ROSALIA', 'r3'),
        ])

        recheckPrewarmHeadMock.mockImplementationOnce(
            (changedQueue: GuildQueue) => {
                expect(changedQueue.tracks.toArray()[0]?.title).toBe(
                    'Sexo, Violencia y Llantas',
                )
            },
        )
        expect(keepRequestsAheadOfAutoplay(queue)).toBe(true)
        expect(recheckPrewarmHeadMock).toHaveBeenCalledWith(queue)
        expect(invalidatePrewarmMock).not.toHaveBeenCalled()
        expect(titles(store)).toEqual([
            'Sexo, Violencia y Llantas',
            'Reliquia',
            'SUPERSONICO',
            'BZRP 53',
        ])
        // Reordering the store must not emit add/remove events: the add
        // handlers call this function, so an event here would recurse.
        expect(emit).not.toHaveBeenCalled()
    })

    it('keeps relative order when requests and picks are interleaved', () => {
        const { queue, store } = storeQueue([
            createTrack('R1', 'H', 'r1'),
            autoplayPick('A1'),
            createTrack('R2', 'H', 'r2'),
            autoplayPick('A2'),
            createTrack('R3', 'H', 'r3'),
        ])

        const originalHead = store[0]
        recheckPrewarmHeadMock.mockImplementationOnce(
            (changedQueue: GuildQueue) => {
                expect(changedQueue.tracks.toArray()[0]).toBe(originalHead)
            },
        )
        keepRequestsAheadOfAutoplay(queue)

        expect(recheckPrewarmHeadMock).toHaveBeenCalledWith(queue)
        expect(invalidatePrewarmMock).not.toHaveBeenCalled()
        expect(titles(store)).toEqual(['R1', 'R2', 'R3', 'A1', 'A2'])
    })

    it('leaves an already ordered queue untouched and emits nothing', () => {
        const ordered = [
            createTrack('R1', 'H', 'r1'),
            autoplayPick('A1'),
            autoplayPick('A2'),
        ]
        const { queue, store, emit } = storeQueue(ordered)

        expect(keepRequestsAheadOfAutoplay(queue)).toBe(false)
        expect(store).toEqual(ordered)
        expect(recheckPrewarmHeadMock).not.toHaveBeenCalled()
        expect(emit).not.toHaveBeenCalled()
    })

    it('does nothing when there are no autoplay picks or no store', () => {
        const { queue } = storeQueue([
            createTrack('R1', 'H', 'r1'),
            createTrack('R2', 'H', 'r2'),
        ])
        expect(keepRequestsAheadOfAutoplay(queue)).toBe(false)
        expect(
            keepRequestsAheadOfAutoplay({
                tracks: {},
            } as unknown as GuildQueue),
        ).toBe(false)
    })
})

describe('blendAutoplayTracks', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        replenishQueueMock.mockResolvedValue(undefined)
    })

    it('returns early without calling replenishQueue when there are no autoplay tracks', async () => {
        const t1 = createTrack('T1', 'A1', 'u1')
        const queue = createQueue([t1])
        await blendAutoplayTracks(queue, t1)
        expect(queue.node.remove).not.toHaveBeenCalled()
        expect(replenishQueueMock).not.toHaveBeenCalled()
    })

    it('removes excess autoplay tracks based on blend ratio', async () => {
        const seedTrack = createTrack('Seed', 'A', 'seed')
        const auto1 = createTrack('Auto1', 'Bot', 'u1')
        const auto2 = createTrack('Auto2', 'Bot', 'u2')
        const auto3 = createTrack('Auto3', 'Bot', 'u3')
        const auto4 = createTrack('Auto4', 'Bot', 'u4')
        for (const t of [auto1, auto2, auto3, auto4]) {
            ;(t as unknown as { metadata: Record<string, unknown> }).metadata =
                { isAutoplay: true }
        }
        const queue = createQueue([auto1, auto2, auto3, auto4])
        await blendAutoplayTracks(queue, seedTrack, 0.5)
        // keepCount = ceil(4 * 0.5) = 2, toRemove = 2
        expect(queue.node.remove).toHaveBeenCalledTimes(2)
        expect(replenishQueueMock).toHaveBeenCalledWith(queue)
    })

    describe('integration: real queue.tracks mutation', () => {
        beforeEach(() => {
            jest.clearAllMocks()
            replenishQueueMock.mockResolvedValue(undefined)
        })

        it('removes autoplay tracks from queue.tracks, keeping correct count with ratio 0.5', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const auto1 = createTrack('Auto1', 'Bot', 'u1')
            const auto2 = createTrack('Auto2', 'Bot', 'u2')
            const auto3 = createTrack('Auto3', 'Bot', 'u3')
            const auto4 = createTrack('Auto4', 'Bot', 'u4')
            for (const t of [auto1, auto2, auto3, auto4]) {
                ;(
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata = { isAutoplay: true }
            }
            const queue = createQueue([auto1, auto2, auto3, auto4])

            expect(queue.tracks.size).toBe(4)

            await blendAutoplayTracks(queue, seedTrack, 0.5)

            // keepCount = ceil(4 * 0.5) = 2, so 2 tracks removed
            expect(queue.tracks.size).toBe(2)
            const remainingTracks = queue.tracks.toArray()
            expect(remainingTracks).toHaveLength(2)
            expect(remainingTracks[0]).toBe(auto1)
            expect(remainingTracks[1]).toBe(auto2)
        })

        it('handles ratio 0 by removing all autoplay tracks', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const auto1 = createTrack('Auto1', 'Bot', 'u1')
            const auto2 = createTrack('Auto2', 'Bot', 'u2')
            for (const t of [auto1, auto2]) {
                ;(
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata = { isAutoplay: true }
            }
            const queue = createQueue([auto1, auto2])

            await blendAutoplayTracks(queue, seedTrack, 0)

            // keepCount = ceil(2 * 0) = 0, so all 2 tracks removed
            expect(queue.tracks.size).toBe(0)
            expect(replenishQueueMock).toHaveBeenCalledWith(queue)
        })

        it('handles ratio 1 by keeping all autoplay tracks', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const auto1 = createTrack('Auto1', 'Bot', 'u1')
            const auto2 = createTrack('Auto2', 'Bot', 'u2')
            const auto3 = createTrack('Auto3', 'Bot', 'u3')
            for (const t of [auto1, auto2, auto3]) {
                ;(
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata = { isAutoplay: true }
            }
            const queue = createQueue([auto1, auto2, auto3])

            await blendAutoplayTracks(queue, seedTrack, 1)

            // keepCount = ceil(3 * 1) = 3, so 0 tracks removed
            expect(queue.tracks.size).toBe(3)
            expect(queue.tracks.toArray()).toEqual([auto1, auto2, auto3])
            expect(replenishQueueMock).toHaveBeenCalledWith(queue)
        })

        it('leaves non-autoplay tracks untouched when blending', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const userTrack1 = createTrack('User1', 'Human', 'u1')
            const auto1 = createTrack('Auto1', 'Bot', 'a1')
            const auto2 = createTrack('Auto2', 'Bot', 'a2')
            const userTrack2 = createTrack('User2', 'Human', 'u2')

            ;(
                auto1 as unknown as { metadata: Record<string, unknown> }
            ).metadata = { isAutoplay: true }
            ;(
                auto2 as unknown as { metadata: Record<string, unknown> }
            ).metadata = { isAutoplay: true }

            const queue = createQueue([userTrack1, auto1, auto2, userTrack2])

            await blendAutoplayTracks(queue, seedTrack, 0.5)

            // keepCount = ceil(2 * 0.5) = 1, so 1 autoplay track removed
            expect(queue.tracks.size).toBe(3)
            const remaining = queue.tracks.toArray()
            expect(remaining).toContain(userTrack1)
            expect(remaining).toContain(userTrack2)
            // One of the two autoplay tracks should remain
            const autoplayRemaining = remaining.filter((t) => {
                const meta = (
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata
                return (meta as { isAutoplay?: boolean }).isAutoplay === true
            })
            expect(autoplayRemaining).toHaveLength(1)
        })

        it('invokes replenishQueue with the queue after mutation', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const auto1 = createTrack('Auto1', 'Bot', 'u1')
            const auto2 = createTrack('Auto2', 'Bot', 'u2')
            for (const t of [auto1, auto2]) {
                ;(
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata = { isAutoplay: true }
            }
            const queue = createQueue([auto1, auto2])

            await blendAutoplayTracks(queue, seedTrack, 0.5)

            // Verify replenishQueue was called with the queue
            expect(replenishQueueMock).toHaveBeenCalledWith(queue)
            expect(replenishQueueMock).toHaveBeenCalledTimes(1)
        })

        it('does not crash on remove failures for individual tracks', async () => {
            const seedTrack = createTrack('Seed', 'A', 'seed')
            const auto1 = createTrack('Auto1', 'Bot', 'u1')
            const auto2 = createTrack('Auto2', 'Bot', 'u2')
            const auto3 = createTrack('Auto3', 'Bot', 'u3')
            for (const t of [auto1, auto2, auto3]) {
                ;(
                    t as unknown as { metadata: Record<string, unknown> }
                ).metadata = { isAutoplay: true }
            }
            const queue = createQueue([auto1, auto2, auto3])

            // Make node.remove fail on the second call, delegating successful
            // calls to the stub's real implementation (mutates the live array)
            const originalRemove = (
                queue.node.remove as jest.Mock
            ).getMockImplementation() as (track: Track) => void
            const removeCallCount = { count: 0 }
            ;(queue.node.remove as jest.Mock).mockImplementation(
                (track: Track) => {
                    removeCallCount.count++
                    if (removeCallCount.count === 2) {
                        throw new Error('simulated removal failure')
                    }
                    originalRemove(track)
                },
            )

            // Should not throw despite the failure
            await blendAutoplayTracks(queue, seedTrack, 0.33)

            // keepCount = ceil(3 * 0.33) = 1, so 2 removals are attempted:
            // the first succeeds (queue drops to 2), the second throws and is
            // swallowed by the per-track try-catch — leaving 2 tracks
            expect(queue.tracks.size).toBe(2)
            expect(replenishQueueMock).toHaveBeenCalledWith(queue)
        })
    })
})
