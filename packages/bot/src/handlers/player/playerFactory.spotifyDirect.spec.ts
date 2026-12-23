import { partial } from '../../../tests/utils/partial.js'
// #2740: Spotify tracks must reach the bridge through discord-player's
// onBeforeCreateStream hook, registered when the player is created and before
// any queue exists (the hook is read at queue creation).
const onBeforeCreateStreamMock = jest.fn()
const order: string[] = []
const mockMaxListeners: number[] = []
const mockEventListeners: Array<[string, unknown]> = []
let mockPlayerThrows: Error | null = null

jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
}))
jest.mock('./spotifyIsrc', () => ({ useSpotifyApiForIsrc: jest.fn() }))
jest.mock('./extractorHealth', () => ({ setExtractorDegraded: jest.fn() }))
jest.mock('./soundcloudMatcher', () => ({
    refreshSoundCloudClientId: jest.fn(async () => undefined),
}))
jest.mock('./resilientStreamBridge', () => ({
    createResilientStream: jest.fn(),
    streamSpotifyTrackViaBridge: jest.fn(),
}))
const mockStreamGuilds: Array<[unknown, unknown]> = []
const mockScopedGuilds: unknown[] = []
let mockActiveGuild: unknown
jest.mock('./queueLogContext', () => ({
    rememberStreamGuild: (track: unknown, guildId: unknown) =>
        mockStreamGuilds.push([track, guildId]),
    runInGuildLogContext: (guildId: unknown, fn: () => unknown) => {
        mockScopedGuilds.push(guildId)
        mockActiveGuild = guildId
        try {
            return fn()
        } finally {
            mockActiveGuild = undefined
        }
    },
    runInStreamLogContext: (_t: unknown, _e: unknown, fn: () => unknown) =>
        fn(),
}))
jest.mock('discord-player-spotify', () => ({ SpotifyExtractor: class {} }))
jest.mock('@discord-player/extractor', () => ({
    SoundCloudExtractor: class {},
    AppleMusicExtractor: class {},
    VimeoExtractor: class {},
    AttachmentExtractor: class {},
}))
jest.mock('discord-player-youtubei', () => ({ YoutubeExtractor: class {} }))
const mockQueryResolver: { preResolve?: (query: string) => unknown } = {}
jest.mock('discord-player', () => ({
    QueryResolver: mockQueryResolver,
    Player: class {
        extractors = {
            store: new Map(),
            register: jest.fn(async () => true),
            on: jest.fn(),
            off: jest.fn(),
        }
        constructor() {
            if (mockPlayerThrows) throw mockPlayerThrows
            order.push('Player')
        }
        events = {
            on: (event: string, listener: unknown) => {
                mockEventListeners.push([event, listener])
            },
        }
        setMaxListeners(n: number) {
            mockMaxListeners.push(n)
        }
    },
    onBeforeCreateStream: (...args: unknown[]) => {
        order.push('hook')
        return onBeforeCreateStreamMock(...args)
    },
}))

import { createPlayer as createRealPlayer } from './playerFactory'
import { whenExtractorsReady } from './extractorReadiness'
import { streamSpotifyTrackViaBridge } from './resilientStreamBridge'
import { capSessionHistory } from './sessionHistoryCap'
import { respectDisabledEffects } from './disabledEffects'
import { errorLog } from '@lucky/shared/utils'

// createPlayer() registers the extractors in the background. Ending the file
// before that is over makes Jest fail the run with every test green.
const players: Array<ReturnType<typeof createRealPlayer>> = []
const createPlayer: typeof createRealPlayer = (params) => {
    const player = createRealPlayer(params)
    players.push(player)
    return player
}

afterEach(async () => {
    await Promise.all(
        players.splice(0).map((player) => whenExtractorsReady(player, 4_000)),
    )
})

describe('createPlayer Spotify bridge hook', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        order.length = 0
    })

    it('registers the Spotify bridge hook before constructing the player', () => {
        createPlayer({ client: partial({}) })

        expect(onBeforeCreateStreamMock).toHaveBeenCalledTimes(1)
        expect(order).toEqual(['hook', 'Player'])
    })

    it("streams through the bridge in the log context of the queue's guild", async () => {
        createPlayer({ client: partial({}) })
        const hook = onBeforeCreateStreamMock.mock.calls[0][0] as (
            track: unknown,
            queryType: string,
            queue: unknown,
        ) => Promise<unknown>
        const track = { source: 'spotify' }
        let guildDuringBridge: unknown
        ;(streamSpotifyTrackViaBridge as jest.Mock).mockImplementationOnce(
            async () => {
                guildDuringBridge = mockActiveGuild
                return 'stream'
            },
        )

        await expect(
            hook(track, 'spotifySong', { guild: { id: 'g1' } }),
        ).resolves.toBe('stream')

        expect(streamSpotifyTrackViaBridge).toHaveBeenCalledWith(track)
        expect(mockStreamGuilds).toContainEqual([track, 'g1'])
        expect(mockScopedGuilds).toContain('g1')
        expect(guildDuringBridge).toBe('g1')
    })
})

describe('createPlayer setup', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        delete mockQueryResolver.preResolve
        mockMaxListeners.length = 0
        mockPlayerThrows = null
    })

    it('raises max listeners to 20 to avoid leak warnings', () => {
        createPlayer({ client: partial({}) })

        expect(mockMaxListeners).toEqual([20])
    })

    it('caps the history of every queue it creates', () => {
        mockEventListeners.length = 0
        createPlayer({ client: partial({}) })

        expect(mockEventListeners).toContainEqual([
            'queueCreate',
            capSessionHistory,
        ])
    })

    it('respects disabled effects before each track starts', () => {
        mockEventListeners.length = 0
        createPlayer({ client: partial({}) })

        expect(mockEventListeners).toContainEqual([
            'willPlayTrack',
            respectDisabledEffects,
        ])
    })

    it('replaces the short link expansion before constructing the player', async () => {
        createPlayer({ client: partial({}) })

        await expect(
            mockQueryResolver.preResolve?.('lofi beats'),
        ).resolves.toBe('lofi beats')
    })

    it('logs and rethrows when the player cannot be constructed', () => {
        mockPlayerThrows = new Error('no gateway')

        expect(() => createPlayer({ client: partial({}) })).toThrow(
            'no gateway',
        )
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Error creating player:' }),
        )
    })
})

// discord-player searches the title on other sources when the extractors fail
// to stream, and plays the first hit. A rejection from this hook skips that.
describe('createPlayer attachment link hook', () => {
    const ID = 'com.discord-player.attachmentextractor'
    const track = { source: 'arbitrary', extractor: { identifier: ID } }

    const play = (get: jest.Mock) => {
        createPlayer({ client: partial({}) })
        const hook = onBeforeCreateStreamMock.mock.calls[0][0] as (
            track: unknown,
            queryType: string,
            queue: unknown,
        ) => Promise<unknown>
        return hook(track, 'arbitrary', {
            guild: { id: 'g1' },
            player: { extractors: { get } },
        })
    }

    beforeEach(() => {
        jest.clearAllMocks()
        mockPlayerThrows = null
    })

    it('streams from the registered attachment extractor', async () => {
        const stream = jest.fn(async () => 'guarded stream')
        const get = jest.fn(() => ({ stream }))

        await expect(play(get)).resolves.toBe('guarded stream')

        expect(get).toHaveBeenCalledWith(ID)
        expect(stream).toHaveBeenCalledWith(track)
        expect(streamSpotifyTrackViaBridge).not.toHaveBeenCalled()
    })

    it('rejects when that extractor refuses the stream', async () => {
        const stream = jest.fn(async () => {
            throw new Error('Attachment stream refused: HTTP 404')
        })

        await expect(play(jest.fn(() => ({ stream })))).rejects.toThrow(
            'Attachment stream refused: HTTP 404',
        )
    })

    it('rejects when no attachment extractor is registered', async () => {
        await expect(play(jest.fn(() => undefined))).rejects.toThrow(
            'Attachment extractor is not registered',
        )
    })
})
