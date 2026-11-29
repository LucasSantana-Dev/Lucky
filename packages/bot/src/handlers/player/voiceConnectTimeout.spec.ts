import {
    isVoiceConnectTimeout,
    recoverFromVoiceConnectTimeout,
    resetVoiceConnectRetries,
    VOICE_CONNECT_RETRY_WINDOW_MS,
} from './voiceConnectTimeout'

const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

function abortError(): Error {
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    return error
}

function stuckQueue(overrides: Record<string, unknown> = {}) {
    const track = { title: 'Innerbloom' }
    const rejoin = jest.fn(() => true)
    const play = jest.fn(() => Promise.resolve())
    const dispatcher = {
        audioResource: { ended: false } as unknown,
        isPlaying: jest.fn(() => false),
        voiceConnection: { state: { status: 'signalling' }, rejoin },
    }
    const queue = {
        guild: { id: 'guild-1' },
        currentTrack: track,
        dispatcher,
        node: { play },
        delete: jest.fn(),
        ...overrides,
    }
    return { queue, dispatcher, track, rejoin, play }
}

describe('voiceConnectTimeout', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetVoiceConnectRetries()
    })

    it('recognises the AbortError from the voice connect wait', () => {
        expect(isVoiceConnectTimeout(abortError())).toBe(true)
        expect(isVoiceConnectTimeout(new Error('ECONNRESET'))).toBe(false)
        expect(isVoiceConnectTimeout('AbortError')).toBe(false)
    })

    it('unsticks the queue, rejoins and plays the current track again', () => {
        const { queue, dispatcher, track, rejoin, play } = stuckQueue()

        const handled = recoverFromVoiceConnectTimeout(queue as any, 1_000)

        expect(handled).toBe(true)
        expect(dispatcher.audioResource).toBeNull()
        expect(rejoin).toHaveBeenCalledTimes(1)
        expect(play).toHaveBeenCalledWith(track, { queue: false })
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('deletes the queue when the retry times out again', () => {
        const { queue, rejoin } = stuckQueue()
        recoverFromVoiceConnectTimeout(queue as any, 1_000)

        const { dispatcher } = queue
        dispatcher.audioResource = { ended: false }
        recoverFromVoiceConnectTimeout(queue as any, 20_000)

        expect(rejoin).toHaveBeenCalledTimes(1)
        expect(dispatcher.audioResource).toBeNull()
        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('retries again once the window has passed', () => {
        const { queue, rejoin } = stuckQueue()
        recoverFromVoiceConnectTimeout(queue as any, 1_000)
        recoverFromVoiceConnectTimeout(
            queue as any,
            1_000 + VOICE_CONNECT_RETRY_WINDOW_MS,
        )

        expect(rejoin).toHaveBeenCalledTimes(2)
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('deletes the queue when there is no track to retry', () => {
        const { queue, play } = stuckQueue({ currentTrack: null })

        recoverFromVoiceConnectTimeout(queue as any, 1_000)

        expect(play).not.toHaveBeenCalled()
        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('deletes the queue when the retry play rejects', async () => {
        const { queue, play } = stuckQueue()
        play.mockReturnValueOnce(Promise.reject(new Error('no connection')))

        recoverFromVoiceConnectTimeout(queue as any, 1_000)
        await new Promise((resolve) => setImmediate(resolve))

        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('leaves a queue that is really playing alone', () => {
        const { queue, dispatcher, rejoin } = stuckQueue()
        dispatcher.isPlaying.mockReturnValue(true)

        expect(recoverFromVoiceConnectTimeout(queue as any, 1_000)).toBe(false)
        expect(dispatcher.audioResource).not.toBeNull()
        expect(rejoin).not.toHaveBeenCalled()
    })

    it('does nothing without a dispatcher', () => {
        const { queue } = stuckQueue({ dispatcher: null })

        expect(recoverFromVoiceConnectTimeout(queue as any, 1_000)).toBe(false)
        expect(queue.delete).not.toHaveBeenCalled()
    })
})
