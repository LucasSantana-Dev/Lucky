jest.mock('discord-player', () => {
    const loadMulti = jest.fn().mockResolvedValue(undefined)
    const register = jest.fn(async () => ({ handle: jest.fn() }))
    const MockPlayer = jest.fn().mockImplementation(function (this: any) {
        this.extractors = {
            store: new Map(),
            loadMulti,
            register,
            on: jest.fn(),
            off: jest.fn(),
        }
        this.setMaxListeners = jest.fn()
        this.events = {
            on: jest.fn(),
            removeAllListeners: jest.fn(),
        }
    })
    return {
        Player: MockPlayer,
        onBeforeCreateStream: jest.fn(),
        QueryResolver: {},
    }
})

jest.mock('@discord-player/extractor', () => ({
    DefaultExtractors: [],
    SoundCloudExtractor: class MockSoundCloudExtractor {},
    AppleMusicExtractor: class MockAppleMusicExtractor {},
    VimeoExtractor: class MockVimeoExtractor {},
    AttachmentExtractor: class MockAttachmentExtractor {},
    Internal: { AppleMusic: {} },
}))

jest.mock('discord-player-spotify', () => ({
    SpotifyExtractor: class MockSpotifyExtractor {},
}))

jest.mock('discord-player-youtubei', () => ({
    YoutubeExtractor: class MockYoutubeExtractor {},
}))

jest.mock('play-dl', () => ({
    getFreeClientID: jest.fn().mockResolvedValue('mock-client-id'),
    setToken: jest.fn().mockResolvedValue(undefined),
    search: jest.fn().mockResolvedValue([]),
    stream: jest.fn().mockResolvedValue({ stream: null }),
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
}))

jest.mock(
    '../../../src/services/musicManagement/search/providerHealth',
    () => ({
        providerHealthService: {
            isAvailable: jest.fn(() => true),
        },
    }),
)
jest.mock('../../../src/handlers/player/spotifySourceCache', () => ({
    getSpotifySource: jest.fn().mockResolvedValue(null),
    setSpotifySource: jest.fn().mockResolvedValue(undefined),
    setSpotifySourceNegative: jest.fn().mockResolvedValue(undefined),
    isNegativeEntry: jest.fn().mockReturnValue(false),
}))
jest.mock('../../../src/handlers/player/spotifyIsrc', () => ({
    useSpotifyApiForIsrc: jest.fn(),
    ensureSpotifyIsrc: jest.fn().mockResolvedValue(null),
    trackIsrc: jest.fn().mockReturnValue(null),
}))

describe('playerFactory', () => {
    beforeEach(() => {
        jest.resetModules()
    })

    describe('module exports', () => {
        it('exports createPlayer function', async () => {
            const mod =
                await import('../../../src/handlers/player/playerFactory')
            expect(mod.createPlayer).toBeDefined()
        })
    })

    describe('createPlayer', () => {
        it('creates a Player instance', async () => {
            const { Player } = await import('discord-player')
            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const mockClient = { user: { id: '123' } } as any

            const player = createPlayer({ client: mockClient })
            expect(player).toBeDefined()
            expect(Player).toHaveBeenCalledWith(mockClient, {
                queryCache: expect.objectContaining({
                    resolve: expect.any(Function),
                }),
            })
            const store = player.extractors.store
            expect(store.values).not.toBe(Map.prototype.values)
        })
    })

    describe('YoutubeExtractor registration', () => {
        it('registers YoutubeExtractor with createStream bridge', async () => {
            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')

            const player = createPlayer({
                client: { user: { id: '123' } } as any,
            }) as unknown as { extractors: { register: jest.Mock } }

            for (let i = 0; i < 50; i++) {
                const hasYoutube = player.extractors.register.mock.calls.some(
                    ([, opts]: [unknown, Record<string, unknown>]) =>
                        typeof opts?.createStream === 'function',
                )
                if (hasYoutube) break
                await new Promise((resolve) => setTimeout(resolve, 10))
            }

            expect(player.extractors.register).toHaveBeenCalled()

            const youtubeCall = player.extractors.register.mock.calls.find(
                ([, opts]: [unknown, Record<string, unknown>]) =>
                    typeof opts?.createStream === 'function',
            )
            expect(youtubeCall).toBeDefined()
            const [, options] = youtubeCall!
            expect(typeof options.createStream).toBe('function')
            // v3 API: streamOptions/generateWithPoToken removed
            expect(options.streamOptions).toBeUndefined()
            expect(options.generateWithPoToken).toBeUndefined()
        })

        it('sets a createStream override to route audio via SoundCloud', async () => {
            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')

            const player = createPlayer({
                client: { user: { id: '123' } } as any,
            }) as unknown as { extractors: { register: jest.Mock } }

            for (let i = 0; i < 50; i++) {
                const hasYoutube = player.extractors.register.mock.calls.some(
                    ([, opts]: [unknown, Record<string, unknown>]) =>
                        typeof opts?.createStream === 'function',
                )
                if (hasYoutube) break
                await new Promise((resolve) => setTimeout(resolve, 10))
            }

            const youtubeCall = player.extractors.register.mock.calls.find(
                ([, opts]: [unknown, Record<string, unknown>]) =>
                    typeof opts?.createStream === 'function',
            )
            expect(youtubeCall).toBeDefined()
            const [, options] = youtubeCall!
            expect(typeof options.createStream).toBe('function')
        })

        it('falls back to YoutubeiExtractor when YoutubeExtractor is absent (v2 compat)', async () => {
            jest.resetModules()
            jest.doMock('discord-player-youtubei', () => ({
                YoutubeiExtractor: class MockYoutubeiExtractorV2 {},
            }))

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const player = createPlayer({
                client: { user: { id: '123' } } as any,
            }) as unknown as { extractors: { register: jest.Mock } }

            for (let i = 0; i < 50; i++) {
                if (player.extractors.register.mock.calls.length > 0) break
                await new Promise((resolve) => setTimeout(resolve, 10))
            }

            expect(player.extractors.register).toHaveBeenCalled()
        })

        it('registers SpotifyExtractor as the first extractor', async () => {
            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')

            const player = createPlayer({
                client: { user: { id: '123' } } as any,
            }) as unknown as { extractors: { register: jest.Mock } }

            for (let i = 0; i < 50; i++) {
                const hasSpotify = player.extractors.register.mock.calls.some(
                    ([ExtractorClass]: [unknown]) =>
                        (ExtractorClass as { name?: string })?.name ===
                        'MockSpotifyExtractor',
                )
                if (hasSpotify) break
                await new Promise((resolve) => setTimeout(resolve, 10))
            }

            expect(player.extractors.register).toHaveBeenCalled()
            const firstCall = player.extractors.register.mock.calls[0]
            expect(firstCall).toBeDefined()
            expect((firstCall[0] as { name?: string })?.name).toBe(
                'MockSpotifyExtractor',
            )
        })

        it('logs error when SpotifyExtractor registration fails', async () => {
            jest.resetModules()
            jest.doMock('@lucky/shared/utils', () => ({
                errorLog: jest.fn(),
                infoLog: jest.fn(),
                warnLog: jest.fn(),
                debugLog: jest.fn(),
            }))

            const { SpotifyExtractor } = await import('discord-player-spotify')
            jest.doMock('discord-player', () => {
                const register = jest.fn().mockImplementation((ext) => {
                    if (ext === SpotifyExtractor) {
                        throw new Error('Spotify registration failed')
                    }
                    return Promise.resolve({ handle: jest.fn() })
                })
                const MockPlayer = jest.fn().mockImplementation(function (
                    this: any,
                ) {
                    this.extractors = {
                        store: new Map(),
                        register,
                        on: jest.fn(),
                        off: jest.fn(),
                    }
                    this.setMaxListeners = jest.fn()
                    this.events = {
                        on: jest.fn(),
                        removeAllListeners: jest.fn(),
                    }
                })
                return {
                    Player: MockPlayer,
                    onBeforeCreateStream: jest.fn(),
                    QueryResolver: {},
                }
            })

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const { errorLog } = await import('@lucky/shared/utils')

            createPlayer({ client: { user: { id: '123' } } as any })
            await new Promise((resolve) => setTimeout(resolve, 200))

            // errorLog, not warnLog: warn never reaches Sentry, so a failed
            // Spotify registration was invisible everywhere (#2051).
            expect(
                (errorLog as jest.Mock).mock.calls.some((call) =>
                    (call[0]?.message as string)?.includes(
                        'SpotifyExtractor failed to register',
                    ),
                ),
            ).toBe(true)
        })

        it('logs warn when a remaining extractor registration fails', async () => {
            jest.resetModules()
            jest.doMock('@lucky/shared/utils', () => ({
                errorLog: jest.fn(),
                infoLog: jest.fn(),
                warnLog: jest.fn(),
                debugLog: jest.fn(),
            }))

            const { SoundCloudExtractor } =
                await import('@discord-player/extractor')
            jest.doMock('discord-player', () => {
                const register = jest.fn().mockImplementation((ext) => {
                    if (ext === SoundCloudExtractor) {
                        throw new Error('SoundCloud registration failed')
                    }
                    return Promise.resolve({ handle: jest.fn() })
                })
                const MockPlayer = jest.fn().mockImplementation(function (
                    this: any,
                ) {
                    this.extractors = {
                        store: new Map(),
                        register,
                        on: jest.fn(),
                        off: jest.fn(),
                    }
                    this.setMaxListeners = jest.fn()
                    this.events = {
                        on: jest.fn(),
                        removeAllListeners: jest.fn(),
                    }
                })
                return {
                    Player: MockPlayer,
                    onBeforeCreateStream: jest.fn(),
                    QueryResolver: {},
                }
            })

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const { warnLog } = await import('@lucky/shared/utils')

            createPlayer({ client: { user: { id: '123' } } as any })
            await new Promise((resolve) => setTimeout(resolve, 200))

            expect(
                (warnLog as jest.Mock).mock.calls.some((call) =>
                    (call[0]?.message as string)?.includes(
                        'SoundCloud extractor failed to register',
                    ),
                ),
            ).toBe(true)
        })

        it('logs error when SpotifyExtractor registration returns null', async () => {
            jest.resetModules()
            jest.doMock('@lucky/shared/utils', () => ({
                errorLog: jest.fn(),
                infoLog: jest.fn(),
                warnLog: jest.fn(),
                debugLog: jest.fn(),
            }))

            const { SpotifyExtractor } = await import('discord-player-spotify')
            jest.doMock('discord-player', () => {
                const register = jest.fn().mockImplementation((ext) => {
                    if (ext === SpotifyExtractor) return Promise.resolve(null)
                    return Promise.resolve({ handle: jest.fn() })
                })
                const MockPlayer = jest.fn().mockImplementation(function (
                    this: any,
                ) {
                    this.extractors = {
                        store: new Map(),
                        register,
                        on: jest.fn(),
                        off: jest.fn(),
                    }
                    this.setMaxListeners = jest.fn()
                    this.events = {
                        on: jest.fn(),
                        removeAllListeners: jest.fn(),
                    }
                })
                return {
                    Player: MockPlayer,
                    onBeforeCreateStream: jest.fn(),
                    QueryResolver: {},
                }
            })

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const { errorLog } = await import('@lucky/shared/utils')

            createPlayer({ client: { user: { id: '123' } } as any })
            await new Promise((resolve) => setTimeout(resolve, 200))

            expect(
                (errorLog as jest.Mock).mock.calls.some((call) =>
                    (call[0]?.message as string)?.includes(
                        'SpotifyExtractor registration returned null',
                    ),
                ),
            ).toBe(true)
        })

        it('logs warn when a remaining extractor registration returns null', async () => {
            jest.resetModules()
            jest.doMock('@lucky/shared/utils', () => ({
                errorLog: jest.fn(),
                infoLog: jest.fn(),
                warnLog: jest.fn(),
                debugLog: jest.fn(),
            }))

            const { SoundCloudExtractor } =
                await import('@discord-player/extractor')
            jest.doMock('discord-player', () => {
                const register = jest.fn().mockImplementation((ext) => {
                    if (ext === SoundCloudExtractor)
                        return Promise.resolve(null)
                    return Promise.resolve({ handle: jest.fn() })
                })
                const MockPlayer = jest.fn().mockImplementation(function (
                    this: any,
                ) {
                    this.extractors = {
                        store: new Map(),
                        register,
                        on: jest.fn(),
                        off: jest.fn(),
                    }
                    this.setMaxListeners = jest.fn()
                    this.events = {
                        on: jest.fn(),
                        removeAllListeners: jest.fn(),
                    }
                })
                return {
                    Player: MockPlayer,
                    onBeforeCreateStream: jest.fn(),
                    QueryResolver: {},
                }
            })

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const { warnLog } = await import('@lucky/shared/utils')

            createPlayer({ client: { user: { id: '123' } } as any })
            await new Promise((resolve) => setTimeout(resolve, 200))

            expect(
                (warnLog as jest.Mock).mock.calls.some((call) =>
                    (call[0]?.message as string)?.includes(
                        'SoundCloud extractor registration returned null',
                    ),
                ),
            ).toBe(true)
        })

        it('logs warn and skips registration when no extractor export is found', async () => {
            jest.resetModules()
            jest.doMock('discord-player-youtubei', () => ({}))
            jest.doMock('@lucky/shared/utils', () => ({
                errorLog: jest.fn(),
                infoLog: jest.fn(),
                warnLog: jest.fn(),
                debugLog: jest.fn(),
            }))

            const { createPlayer } =
                await import('../../../src/handlers/player/playerFactory')
            const { warnLog } = await import('@lucky/shared/utils')

            const player = createPlayer({
                client: { user: { id: '123' } } as any,
            }) as unknown as { extractors: { register: jest.Mock } }

            await new Promise((resolve) => setTimeout(resolve, 200))

            expect(
                (warnLog as jest.Mock).mock.calls.some((call) =>
                    (call[0]?.message as string)?.includes(
                        'no extractor export found',
                    ),
                ),
            ).toBe(true)
            // YouTube extractor specifically should NOT have been registered
            // (identified by the createStream option it carries)
            const youtubeCall = player.extractors.register.mock.calls.find(
                ([, opts]: [unknown, Record<string, unknown>]) =>
                    typeof opts?.createStream === 'function',
            )
            expect(youtubeCall).toBeUndefined()
        })
    })
})
