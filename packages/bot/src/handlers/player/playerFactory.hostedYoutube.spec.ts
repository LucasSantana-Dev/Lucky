import { partial } from '../../../tests/utils/partial.js'
// #2475: HOSTED_YOUTUBE_ENABLED kill switch. Verifies registerExtractorsInOrder
// skips the YouTube extractor entirely when explicitly disabled, and still
// registers it by default (unset defaults to enabled, so self-hosters are
// unaffected).
const registerMock = jest.fn()
const infoLogMock = jest.fn()
const warnLogMock = jest.fn()
const errorLogMock = jest.fn()
const setExtractorDegradedMock = jest.fn()
const refreshSoundCloudClientIdMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

jest.mock('./spotifyIsrc', () => ({ useSpotifyApiForIsrc: jest.fn() }))
jest.mock('./extractorHealth', () => ({
    setExtractorDegraded: (...args: unknown[]) =>
        setExtractorDegradedMock(...args),
}))

jest.mock('./soundcloudMatcher', () => ({
    refreshSoundCloudClientId: () => refreshSoundCloudClientIdMock(),
}))

jest.mock('./resilientStreamBridge', () => ({
    createResilientStream: jest.fn(),
}))

class FakeSpotifyExtractor {}
jest.mock('discord-player-spotify', () => ({
    SpotifyExtractor: FakeSpotifyExtractor,
}))

class FakeSoundCloudExtractor {}
class FakeAppleMusicExtractor {}
class FakeVimeoExtractor {}
class FakeAttachmentExtractor {}
jest.mock('@discord-player/extractor', () => ({
    SoundCloudExtractor: FakeSoundCloudExtractor,
    AppleMusicExtractor: FakeAppleMusicExtractor,
    VimeoExtractor: FakeVimeoExtractor,
    AttachmentExtractor: FakeAttachmentExtractor,
    Internal: { AppleMusic: {} },
}))

class FakeYoutubeExtractor {}
jest.mock('discord-player-youtubei', () => ({
    YoutubeExtractor: FakeYoutubeExtractor,
}))

import { registerExtractorsInOrder } from './playerFactory'

import { EventEmitter } from 'node:events'

function makeMockPlayer(extractors = new EventEmitter()) {
    return partial({
        extractors: Object.assign(extractors, { register: registerMock }),
    })
}

describe('registerExtractorsInOrder: HOSTED_YOUTUBE_ENABLED', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    beforeEach(() => {
        jest.clearAllMocks()
        registerMock.mockImplementation(async () => ({ handle: jest.fn() }))
        refreshSoundCloudClientIdMock.mockResolvedValue(undefined)
    })

    afterEach(() => {
        if (originalEnv === undefined) {
            delete process.env.HOSTED_YOUTUBE_ENABLED
        } else {
            process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
        }
    })

    it('does not register the YouTube extractor when the flag is off', async () => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'false'

        await registerExtractorsInOrder(makeMockPlayer())

        const registeredCtors = registerMock.mock.calls.map((call) => call[0])
        expect(registeredCtors).not.toContain(FakeYoutubeExtractor)
        // Everything else still registers, flag is YouTube-only.
        expect(registeredCtors).toContain(FakeSpotifyExtractor)
        expect(registeredCtors).toContain(FakeSoundCloudExtractor)
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    'HOSTED_YOUTUBE_ENABLED=false',
                ),
            }),
        )
        // Skipping registration is a deliberate no-op, not a degraded state:
        // nothing should mark YouTube specifically as degraded or log an
        // error on boot (other extractors, e.g. Spotify, may still call
        // setExtractorDegraded for their own unrelated reasons).
        expect(setExtractorDegradedMock).not.toHaveBeenCalledWith(
            'youtube',
            expect.anything(),
        )
        expect(errorLogMock).not.toHaveBeenCalled()
    })

    it('registers the YouTube extractor when the flag is on (default/unset)', async () => {
        delete process.env.HOSTED_YOUTUBE_ENABLED

        await registerExtractorsInOrder(makeMockPlayer())

        const registeredCtors = registerMock.mock.calls.map((call) => call[0])
        expect(registeredCtors).toContain(FakeYoutubeExtractor)
    })

    it('bounds the searches of the registered YouTube extractor', async () => {
        const handle = jest.fn()
        const youtube = { handle }
        registerMock.mockImplementation(async (ctor: unknown) =>
            ctor === FakeYoutubeExtractor ? youtube : { handle: jest.fn() },
        )

        await registerExtractorsInOrder(makeMockPlayer())

        expect(youtube.handle).not.toBe(handle)
    })

    it('fills in playlist durations on the registered YouTube extractor', async () => {
        const getPlaylist = jest.fn()
        const innertube = { getPlaylist }
        registerMock.mockImplementation(async () => ({
            handle: jest.fn(),
            innertube,
        }))

        await registerExtractorsInOrder(makeMockPlayer())

        expect(innertube.getPlaylist).not.toBe(getPlaylist)
    })

    it('registers the YouTube extractor when the flag is explicitly "true"', async () => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'true'

        await registerExtractorsInOrder(makeMockPlayer())

        const registeredCtors = registerMock.mock.calls.map((call) => call[0])
        expect(registeredCtors).toContain(FakeYoutubeExtractor)
    })

    it('logs the swallowed activate() error when registration returns null', async () => {
        delete process.env.HOSTED_YOUTUBE_ENABLED
        const extractors = new EventEmitter()
        const cause = new Error('fetch failed: HeadersOverflowError')
        registerMock.mockImplementation(async (ctor: unknown) => {
            if (ctor !== FakeYoutubeExtractor) return true
            extractors.emit('error', extractors, {}, cause)
            return null
        })

        await registerExtractorsInOrder(makeMockPlayer(extractors))

        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('returned null'),
                error: cause,
            }),
        )
        expect(extractors.listenerCount('error')).toBe(0)
    })
})
