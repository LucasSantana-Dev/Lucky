import { observeReplacementStart } from './replacementHealth'
import { partial } from '../../../tests/utils/partial.js'
import {
    beginRequest,
    bindTracks,
    pendingRequest,
} from '../../services/musicManagement/playRequestEvidence'
import {
    handleYouTubeParserError,
    recoverFromStreamExtractionError,
} from './streamRecovery'
import { QueryType } from 'discord-player'
import { closePlayStartWatch, openPlayStartWatch } from './playStartWatch'

const debugLogMock = jest.fn()
const warnLogMock = jest.fn()
const analyzeYouTubeErrorMock = jest.fn()
const logYouTubeErrorMock = jest.fn()
const recordSuccessMock = jest.fn()
const recordFailureMock = jest.fn()
const providerFromTrackMock = jest.fn()
const notifyChannelStreamFailedMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('@lucky/shared/config', () => ({
    youtubeConfig: {
        errorHandling: { skipOnParserError: true },
    },
}))

jest.mock('../../services/musicManagement/youtubeErrorHandler', () => ({
    analyzeYouTubeError: (...args: unknown[]) =>
        analyzeYouTubeErrorMock(...args),
    logYouTubeError: (...args: unknown[]) => logYouTubeErrorMock(...args),
}))

jest.mock('../../services/musicManagement/search/providerHealth', () => ({
    providerFromTrack: (...args: unknown[]) => providerFromTrackMock(...args),
    providerHealthService: {
        recordSuccess: (...args: unknown[]) => recordSuccessMock(...args),
        recordFailure: (...args: unknown[]) => recordFailureMock(...args),
    },
}))

jest.mock('./streamFailureNotifier', () => ({
    notifyChannelStreamFailed: (...args: unknown[]) =>
        notifyChannelStreamFailedMock(...args),
}))

describe('streamRecovery', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        analyzeYouTubeErrorMock.mockReturnValue({
            isParserError: false,
            isCompositeVideoError: false,
            isHypePointsError: false,
            isTypeMismatchError: false,
        })
        providerFromTrackMock.mockReturnValue('youtube')
        notifyChannelStreamFailedMock.mockResolvedValue(undefined)
    })

    describe('handleYouTubeParserError', () => {
        it('logs YouTube error and leaves the advance to discord-player', () => {
            const queue = {
                guild: { name: 'Guild 1' },
                currentTrack: {
                    requestedBy: { id: 'user-1' },
                },
                node: { skip: jest.fn() },
            }
            const error = new Error('parser failed')
            const youtubeErrorInfo = {
                isParserError: true,
                isCompositeVideoError: false,
                isHypePointsError: false,
                isTypeMismatchError: true,
                isGridShelfViewError: false,
                isSectionHeaderViewError: false,
                shouldRetry: false,
                retryWithFallback: false,
            }

            handleYouTubeParserError(queue as any, error, youtubeErrorInfo)

            expect(logYouTubeErrorMock).toHaveBeenCalledWith(
                error,
                expect.stringContaining('Guild 1'),
                'user-1',
            )
            expect(queue.node.skip).not.toHaveBeenCalled()
            expect(debugLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('parser error'),
                    data: expect.objectContaining({
                        errorType: 'TypeMismatch',
                    }),
                }),
            )
        })

        it('identifies error types correctly', () => {
            const queue = {
                guild: { name: 'Guild 1' },
                currentTrack: { requestedBy: { id: 'user-1' } },
                node: { skip: jest.fn() },
            }
            const error = new Error('composite error')

            analyzeYouTubeErrorMock.mockReturnValue({
                isParserError: true,
                isCompositeVideoError: true,
                isHypePointsError: false,
                isTypeMismatchError: false,
            })

            handleYouTubeParserError(
                queue as any,
                error,
                analyzeYouTubeErrorMock(),
            )

            expect(debugLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        errorType: 'CompositeVideoPrimaryInfo',
                    }),
                }),
            )
        })
    })

    describe('recoverFromStreamExtractionError', () => {
        it('queues a replacement without crediting YouTube before playerStart', async () => {
            const alternativeTrack = { url: 'https://example.com/alt' }
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: {
                    url: 'https://example.com/current',
                    title: 'Song A',
                    requestedBy: { id: 'user-1' },
                },
                player: {
                    search: jest.fn().mockResolvedValue({
                        tracks: [alternativeTrack],
                    }),
                },
                insertTrack: jest.fn(),
                node: { skip: jest.fn() },
            }

            const owner = {}
            beginRequest(owner, 'guild-1', 'play')
            bindTracks(owner, [queue.currentTrack as any])
            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )
            expect(pendingRequest(alternativeTrack as any)).toEqual(
                pendingRequest(queue.currentTrack as any),
            )

            expect(queue.player.search).toHaveBeenCalledWith('Song A', {
                requestedBy: { id: 'user-1' },
                searchEngine: QueryType.YOUTUBE_SEARCH,
                // SpotifyExtractor claims any text whatever the engine, so
                // without the block a Spotify outage kills recovery.
                blockExtractors: expect.arrayContaining([
                    'com.discord-player.itsmaat.spotifyextractor',
                ]),
            })
            expect(queue.insertTrack).toHaveBeenCalledWith(alternativeTrack, 0)
            expect(queue.node.skip).not.toHaveBeenCalled()
            expect(recordSuccessMock).not.toHaveBeenCalled()
            observeReplacementStart(
                partial(queue),
                partial(alternativeTrack),
                false,
            )
            expect(recordSuccessMock.mock.calls).toEqual([['youtube']])
        })

        // A direct link's title is its file name: a search on it plays some
        // other song.
        const queueFailing = (extractorId: string) => {
            const currentTrack = {
                url: 'https://media.test/audio.mp3',
                title: 'audio',
                requestedBy: { id: 'user-1' },
                extractor: { identifier: extractorId },
            }
            return {
                guild: { id: 'guild-1', name: 'Guild 1' },
                currentTrack,
                player: {
                    search: jest.fn().mockResolvedValue({
                        tracks: [{ url: 'https://example.com/alt' }],
                    }),
                },
                insertTrack: jest.fn(),
                node: { skip: jest.fn(), play: jest.fn() },
            }
        }
        const ATTACHMENT = 'com.discord-player.attachmentextractor'

        it('never searches for an attachment track and tells the channel once', async () => {
            const queue = queueFailing(ATTACHMENT)

            await expect(
                recoverFromStreamExtractionError(
                    queue as any,
                    queue.currentTrack as any,
                ),
            ).resolves.toBeNull()

            expect(queue.player.search).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledTimes(1)
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'audio',
            )
        })

        it('leaves the message to a /play waiting on that attachment track', async () => {
            const queue = queueFailing(ATTACHMENT)
            const watch = openPlayStartWatch(
                'guild-1',
                queue.currentTrack as any,
            )
            try {
                await recoverFromStreamExtractionError(
                    queue as any,
                    queue.currentTrack as any,
                )

                await expect(
                    Promise.race([watch.settled, Promise.resolve('unsettled')]),
                ).resolves.toBe('gave_up')
                expect(queue.player.search).not.toHaveBeenCalled()
                expect(notifyChannelStreamFailedMock).not.toHaveBeenCalled()
            } finally {
                closePlayStartWatch(watch)
            }
        })

        it('still recovers a track from another extractor', async () => {
            const queue = queueFailing('com.discord-player.soundcloudextractor')

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.player.search).toHaveBeenCalledTimes(1)
            expect(queue.insertTrack).toHaveBeenCalledWith(
                { url: 'https://example.com/alt' },
                0,
            )
        })

        it('does not recover a replacement it queued, so a blocked source cannot loop', async () => {
            const songA = {
                url: 'https://youtube.com/watch?v=a',
                title: 'Tem Café',
                requestedBy: { id: 'user-1' },
            }
            const songB = {
                url: 'https://youtube.com/watch?v=b',
                title: 'Tem Café (GR6 Filmes)',
                requestedBy: { id: 'user-1' },
            }
            // YouTube offers the other version each time, as it did on
            // 2026-10-21 while the yt-dlp breaker was open.
            const search = jest
                .fn()
                .mockResolvedValueOnce({ tracks: [songB] })
                .mockResolvedValueOnce({ tracks: [songA] })
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: songA,
                player: { search },
                insertTrack: jest.fn(),
                node: { skip: jest.fn(), play: jest.fn() },
            }

            await recoverFromStreamExtractionError(queue as any, songA as any)
            await recoverFromStreamExtractionError(queue as any, songB as any)

            expect(search).toHaveBeenCalledTimes(1)
            expect(queue.insertTrack).toHaveBeenCalledTimes(1)
            expect(queue.insertTrack).toHaveBeenCalledWith(songB, 0)
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message:
                        'Stream failed on a recovery replacement, not recovering again',
                }),
            )
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'Tem Café (GR6 Filmes)',
            )
        })

        it('gives up when no requester is available', async () => {
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: {},
                currentTrack: {
                    url: 'https://example.com/current',
                    title: 'Song A',
                },
                player: { search: jest.fn() },
                node: { skip: jest.fn() },
            }

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.player.search).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'Song A',
            )
            expect(queue.node.skip).not.toHaveBeenCalled()
        })

        it('gives up when currentTrack has no title', async () => {
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: {
                    url: 'https://example.com/current',
                    title: '',
                    requestedBy: { id: 'user-1' },
                },
                player: { search: jest.fn() },
                node: { skip: jest.fn() },
            }

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.player.search).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                '',
            )
            expect(queue.node.skip).not.toHaveBeenCalled()
        })

        it('gives up when YouTube search returns no results', async () => {
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: {
                    url: 'https://example.com/current',
                    title: 'Song A',
                    requestedBy: { id: 'user-1' },
                },
                player: {
                    search: jest.fn().mockResolvedValue({ tracks: [] }),
                },
                insertTrack: jest.fn(),
                node: { skip: jest.fn() },
            }

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.insertTrack).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'Song A',
            )
            expect(queue.node.skip).not.toHaveBeenCalled()
        })

        it('gives up when search times out (returns null)', async () => {
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: {
                    url: 'https://example.com/current',
                    title: 'Slow Song',
                    requestedBy: { id: 'user-1' },
                },
                player: { search: jest.fn().mockResolvedValue(null) },
                insertTrack: jest.fn(),
                node: { skip: jest.fn() },
            }

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.insertTrack).not.toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).toHaveBeenCalled()
            expect(queue.node.skip).not.toHaveBeenCalled()
        })

        it('times out after 10s when YouTube search does not resolve', async () => {
            jest.useFakeTimers()
            try {
                const searchPromise = new Promise((resolve) => {
                    setTimeout(() => resolve({ tracks: [] }), 20_000)
                })
                const queue = {
                    guild: { id: 'guild-1', name: 'Guild 1' },
                    metadata: { requestedBy: { id: 'user-1' } },
                    currentTrack: {
                        url: 'https://example.com/current',
                        title: 'Hangs Song',
                        requestedBy: { id: 'user-1' },
                    },
                    player: { search: jest.fn(() => searchPromise) },
                    insertTrack: jest.fn(),
                    node: { skip: jest.fn() },
                }

                const promise = recoverFromStreamExtractionError(
                    queue as any,
                    queue.currentTrack as any,
                )

                jest.advanceTimersByTime(10_000)
                await promise

                expect(queue.insertTrack).not.toHaveBeenCalled()
                expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                    queue,
                    'Hangs Song',
                )
                expect(queue.node.skip).not.toHaveBeenCalled()
            } finally {
                jest.useRealTimers()
            }
        })

        it('gives up without reinserting when all alternatives have same URL', async () => {
            const queue = {
                guild: { id: 'guild-1', name: 'Guild 1' },
                metadata: { requestedBy: { id: 'user-1' } },
                currentTrack: {
                    url: 'https://www.youtube.com/watch?v=abc123',
                    title: 'Song A',
                    requestedBy: { id: 'user-1' },
                },
                player: {
                    search: jest.fn().mockResolvedValue({
                        tracks: [
                            {
                                url: 'https://www.youtube.com/watch?v=abc123',
                                title: 'Song A',
                            },
                        ],
                    }),
                },
                insertTrack: jest.fn(),
                node: { skip: jest.fn() },
            }

            await recoverFromStreamExtractionError(
                queue as any,
                queue.currentTrack as any,
            )

            expect(queue.insertTrack).not.toHaveBeenCalled()
            expect(queue.node.skip).not.toHaveBeenCalled()
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('same track alternative'),
                }),
            )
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

            it('skips the YouTube search recovery and goes straight to the failure path', async () => {
                const queue = {
                    guild: { id: 'guild-1', name: 'Guild 1' },
                    metadata: { requestedBy: { id: 'user-1' } },
                    currentTrack: {
                        url: 'https://example.com/current',
                        title: 'Song A',
                        requestedBy: { id: 'user-1' },
                    },
                    player: { search: jest.fn() },
                    insertTrack: jest.fn(),
                    node: { skip: jest.fn() },
                }

                await recoverFromStreamExtractionError(
                    queue as any,
                    queue.currentTrack as any,
                )

                expect(queue.player.search).not.toHaveBeenCalled()
                expect(queue.insertTrack).not.toHaveBeenCalled()
                expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                    queue,
                    'Song A',
                )
                expect(queue.node.skip).not.toHaveBeenCalled()
            })
        })
    })

    describe('with a /play watching the failed track', () => {
        const failedTrack = {
            id: 'track-1',
            url: 'https://example.com/current',
            title: 'Song A',
            requestedBy: { id: 'user-1' },
        }
        const makeQueue = (tracks: unknown[]) => ({
            guild: { id: 'guild-1', name: 'Guild 1' },
            metadata: { requestedBy: { id: 'user-1' } },
            currentTrack: failedTrack,
            player: { search: jest.fn().mockResolvedValue({ tracks }) },
            insertTrack: jest.fn(),
            node: { skip: jest.fn() },
        })

        it('keeps the recovered handoff outcome when a replacement is queued', async () => {
            const watch = openPlayStartWatch('guild-1', failedTrack as any)
            const queue = makeQueue([
                { id: 'alt', url: 'https://example.com/alt' },
            ])

            await recoverFromStreamExtractionError(
                queue as any,
                failedTrack as any,
            )

            await expect(watch.settled).resolves.toBe('recovered')
            expect(queue.insertTrack).toHaveBeenCalled()
            expect(notifyChannelStreamFailedMock).not.toHaveBeenCalled()
            closePlayStartWatch(watch)
        })

        it('accepts a synchronous replacement start during node.play exactly once', async () => {
            const replacement = { id: 'alt', url: 'https://example.com/alt' }
            const queue = {
                ...makeQueue([replacement]),
                currentTrack: null,
                node: {
                    play: jest.fn(async () => {
                        observeReplacementStart(
                            partial(queue),
                            partial(replacement),
                            false,
                        )
                        expect(recordSuccessMock).toHaveBeenCalledWith(
                            'youtube',
                        )
                    }),
                },
            }

            await recoverFromStreamExtractionError(
                partial(queue),
                partial(failedTrack),
            )
            expect(recordSuccessMock).toHaveBeenCalledTimes(1)
        })

        it('does not credit a resolved play without a start or a later resume', async () => {
            const replacement = { id: 'alt', url: 'https://example.com/alt' }
            const queue = {
                ...makeQueue([replacement]),
                currentTrack: null,
                node: { play: jest.fn().mockResolvedValue(undefined) },
            }

            await recoverFromStreamExtractionError(
                partial(queue),
                partial(failedTrack),
            )
            expect(queue.node.play).toHaveBeenCalledWith(replacement)
            expect(recordSuccessMock).not.toHaveBeenCalled()
            observeReplacementStart(partial(queue), partial(replacement), true)
            observeReplacementStart(partial(queue), partial(replacement), false)
            expect(recordSuccessMock).not.toHaveBeenCalled()
        })

        it('forgets a replacement if inserting it throws', async () => {
            const replacement = { id: 'alt', url: 'https://example.com/alt' }
            const queue = makeQueue([replacement])
            const error = new Error('queue full')
            queue.insertTrack.mockImplementation(() => {
                throw error
            })

            await expect(
                recoverFromStreamExtractionError(
                    partial(queue),
                    partial(failedTrack),
                ),
            ).rejects.toBe(error)
            observeReplacementStart(partial(queue), partial(replacement), false)
            expect(recordSuccessMock).not.toHaveBeenCalled()
        })

        it('reports gave_up instead of messaging the channel, so the user sees one message', async () => {
            const watch = openPlayStartWatch('guild-1', failedTrack as any)
            const queue = makeQueue([])

            await recoverFromStreamExtractionError(
                queue as any,
                failedTrack as any,
            )

            await expect(watch.settled).resolves.toBe('gave_up')
            expect(notifyChannelStreamFailedMock).not.toHaveBeenCalled()
            expect(queue.node.skip).not.toHaveBeenCalled()
            closePlayStartWatch(watch)
        })

        it('still notifies the channel when the watch is for another track', async () => {
            const watch = openPlayStartWatch('guild-1', {
                id: 'other',
                url: 'https://example.com/other',
            } as any)
            const queue = makeQueue([])

            await recoverFromStreamExtractionError(
                queue as any,
                failedTrack as any,
            )

            expect(notifyChannelStreamFailedMock).toHaveBeenCalledWith(
                queue,
                'Song A',
            )
            closePlayStartWatch(watch)
        })

        it('tells a watching /play when a parser error skips the track', () => {
            const watch = openPlayStartWatch('guild-1', failedTrack as any)
            const queue = makeQueue([])
            analyzeYouTubeErrorMock.mockReturnValue({
                isParserError: true,
                isCompositeVideoError: false,
                isHypePointsError: false,
                isTypeMismatchError: false,
            })

            handleYouTubeParserError(
                queue as any,
                new Error('parser'),
                analyzeYouTubeErrorMock() as any,
            )

            return expect(watch.settled)
                .resolves.toBe('gave_up')
                .finally(() => closePlayStartWatch(watch))
        })
    })
})
