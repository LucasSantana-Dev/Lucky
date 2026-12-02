// #2740: Spotify tracks must reach the bridge through discord-player's
// onBeforeCreateStream hook, registered when the player is created and before
// any queue exists (the hook is read at queue creation).
const onBeforeCreateStreamMock = jest.fn()
const order: string[] = []
const mockMaxListeners: number[] = []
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
jest.mock('discord-player-spotify', () => ({ SpotifyExtractor: class {} }))
jest.mock('@discord-player/extractor', () => ({
    SoundCloudExtractor: class {},
    AppleMusicExtractor: class {},
    VimeoExtractor: class {},
    AttachmentExtractor: class {},
}))
jest.mock('discord-player-youtubei', () => ({ YoutubeExtractor: class {} }))
jest.mock('discord-player', () => ({
    Player: class {
        extractors = {
            register: jest.fn(async () => true),
            on: jest.fn(),
            off: jest.fn(),
        }
        constructor() {
            if (mockPlayerThrows) throw mockPlayerThrows
            order.push('Player')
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

import { createPlayer } from './playerFactory'
import { streamSpotifyTrackViaBridge } from './resilientStreamBridge'
import { errorLog } from '@lucky/shared/utils'

describe('createPlayer Spotify bridge hook', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        order.length = 0
    })

    it('registers the Spotify bridge hook before constructing the player', () => {
        createPlayer({ client: {} as never })

        expect(onBeforeCreateStreamMock).toHaveBeenCalledTimes(1)
        expect(onBeforeCreateStreamMock).toHaveBeenCalledWith(
            streamSpotifyTrackViaBridge,
        )
        expect(order).toEqual(['hook', 'Player'])
    })
})

describe('createPlayer setup', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockMaxListeners.length = 0
        mockPlayerThrows = null
    })

    it('raises max listeners to 20 to avoid leak warnings', () => {
        createPlayer({ client: {} as never })

        expect(mockMaxListeners).toEqual([20])
    })

    it('logs and rethrows when the player cannot be constructed', () => {
        mockPlayerThrows = new Error('no gateway')

        expect(() => createPlayer({ client: {} as never })).toThrow(
            'no gateway',
        )
        expect(errorLog).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Error creating player:' }),
        )
    })
})
