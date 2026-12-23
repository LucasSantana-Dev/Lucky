import { PermissionFlagsBits, PermissionsBitField } from 'discord.js'
import {
    isVoiceConnectTimeout,
    recoverFromVoiceConnectTimeout,
    resetVoiceConnectRetries,
    VOICE_CONNECT_RETRY_DELAYS_MS,
    VOICE_CONNECT_RETRY_WINDOW_MS,
} from './voiceConnectTimeout'

const warnLogMock = jest.fn()
const errorLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

function abortError(): Error {
    const error = new Error('The operation was aborted')
    error.name = 'AbortError'
    return error
}

const TRACK = { title: 'Innerbloom' }

/** What playStream leaves behind when the connection never gets ready. */
const stuckResource = (metadata: unknown = TRACK): unknown => ({
    ended: false,
    metadata,
})

function stuckQueue(
    overrides: Record<string, unknown> = {},
    track: typeof TRACK | null = TRACK,
) {
    const rejoin = jest.fn(() => true)
    const play = jest.fn(() => Promise.resolve())
    const dispatcher = {
        audioResource: stuckResource(track),
        isPlaying: jest.fn(() => false),
        voiceConnection: { state: { status: 'signalling' }, rejoin },
    }
    const queue = {
        guild: { id: 'guild-1' },
        // Same as GuildQueue: the current track is the one of the resource.
        get currentTrack() {
            const resource = dispatcher.audioResource as {
                metadata?: unknown
            } | null
            return resource?.metadata ?? null
        },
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

    it('waits longer before each later rejoin', () => {
        jest.useFakeTimers()
        try {
            const { queue, dispatcher, rejoin, play } = stuckQueue()
            recoverFromVoiceConnectTimeout(queue as any, 1_000)
            expect(rejoin).toHaveBeenCalledTimes(1)

            dispatcher.audioResource = stuckResource()
            recoverFromVoiceConnectTimeout(queue as any, 21_000)
            expect(dispatcher.audioResource).toBeNull()
            expect(rejoin).toHaveBeenCalledTimes(1)

            jest.advanceTimersByTime(VOICE_CONNECT_RETRY_DELAYS_MS[1] - 1)
            expect(rejoin).toHaveBeenCalledTimes(1)
            jest.advanceTimersByTime(1)
            expect(rejoin).toHaveBeenCalledTimes(2)
            expect(play).toHaveBeenCalledTimes(2)
            expect(queue.delete).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('deletes the queue once every retry has timed out', () => {
        jest.useFakeTimers()
        try {
            const { queue, dispatcher, rejoin } = stuckQueue()
            let now = 1_000
            for (const delay of VOICE_CONNECT_RETRY_DELAYS_MS) {
                dispatcher.audioResource = stuckResource()
                recoverFromVoiceConnectTimeout(queue as any, now)
                jest.advanceTimersByTime(delay)
                now += delay + 20_000
            }
            expect(rejoin).toHaveBeenCalledTimes(
                VOICE_CONNECT_RETRY_DELAYS_MS.length,
            )
            expect(queue.delete).not.toHaveBeenCalled()

            dispatcher.audioResource = stuckResource()
            recoverFromVoiceConnectTimeout(queue as any, now)

            expect(dispatcher.audioResource).toBeNull()
            expect(queue.delete).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('skips a delayed rejoin when the queue was deleted meanwhile', () => {
        jest.useFakeTimers()
        try {
            const { queue, dispatcher, rejoin } = stuckQueue()
            recoverFromVoiceConnectTimeout(queue as any, 1_000)
            dispatcher.audioResource = stuckResource()
            recoverFromVoiceConnectTimeout(queue as any, 21_000)
            ;(queue as { deleted?: boolean }).deleted = true

            jest.advanceTimersByTime(VOICE_CONNECT_RETRY_DELAYS_MS[1])

            expect(rejoin).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('skips a delayed rejoin when another track took over meanwhile', () => {
        jest.useFakeTimers()
        try {
            const { queue, dispatcher, rejoin, play } = stuckQueue()
            recoverFromVoiceConnectTimeout(queue as any, 1_000)
            dispatcher.audioResource = stuckResource()
            recoverFromVoiceConnectTimeout(queue as any, 21_000)
            dispatcher.audioResource = stuckResource({
                title: 'Something else',
            })

            jest.advanceTimersByTime(VOICE_CONNECT_RETRY_DELAYS_MS[1])

            expect(rejoin).toHaveBeenCalledTimes(1)
            expect(play).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('gives a new queue in the same guild every attempt again', () => {
        const first = stuckQueue()
        recoverFromVoiceConnectTimeout(first.queue as any, 1_000)
        first.dispatcher.audioResource = stuckResource()
        recoverFromVoiceConnectTimeout(first.queue as any, 21_000)
        first.dispatcher.audioResource = stuckResource()
        recoverFromVoiceConnectTimeout(first.queue as any, 41_000)

        const second = stuckQueue()
        recoverFromVoiceConnectTimeout(second.queue as any, 61_000)

        expect(second.rejoin).toHaveBeenCalledTimes(1)
        expect(second.queue.delete).not.toHaveBeenCalled()
    })

    it('starts counting again once the window has passed', () => {
        const { queue, dispatcher, rejoin } = stuckQueue()
        recoverFromVoiceConnectTimeout(queue as any, 1_000)
        dispatcher.audioResource = stuckResource()
        recoverFromVoiceConnectTimeout(
            queue as any,
            1_000 + VOICE_CONNECT_RETRY_WINDOW_MS,
        )

        expect(rejoin).toHaveBeenCalledTimes(2)
        expect(queue.delete).not.toHaveBeenCalled()
    })

    it('deletes the queue when there is no track to retry', () => {
        const { queue, play } = stuckQueue({}, null)

        recoverFromVoiceConnectTimeout(queue as any, 1_000)

        expect(play).not.toHaveBeenCalled()
        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('only warns when the queue gives up with no track to play', () => {
        const { queue } = stuckQueue({}, null)

        recoverFromVoiceConnectTimeout(queue as any, 1_000)

        expect(queue.delete).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(errorLogMock).not.toHaveBeenCalled()
    })

    it('deletes the queue when the retry play rejects', async () => {
        const { queue, play } = stuckQueue()
        play.mockReturnValueOnce(Promise.reject(new Error('no connection')))

        recoverFromVoiceConnectTimeout(queue as any, 1_000)
        await new Promise((resolve) => setImmediate(resolve))

        expect(queue.delete).toHaveBeenCalledTimes(1)
    })

    it('reports the give up once at error level with guild, attempts and status', () => {
        const { queue, dispatcher } = stuckQueue()
        let now = 1_000
        for (let i = 0; i < VOICE_CONNECT_RETRY_DELAYS_MS.length; i++) {
            dispatcher.audioResource = stuckResource()
            recoverFromVoiceConnectTimeout(queue as any, now)
            now += 20_000
        }
        expect(errorLogMock).not.toHaveBeenCalled()
        expect(queue.delete).not.toHaveBeenCalled()

        dispatcher.audioResource = stuckResource()
        recoverFromVoiceConnectTimeout(queue as any, now)

        expect(queue.delete).toHaveBeenCalledTimes(1)
        expect(errorLogMock).toHaveBeenCalledTimes(1)
        const params = errorLogMock.mock.calls[0][0]
        expect(params.error).toBeInstanceOf(Error)
        expect(params.data).toMatchObject({
            guildId: 'guild-1',
            attempts: VOICE_CONNECT_RETRY_DELAYS_MS.length,
            connectionStatus: 'signalling',
        })
    })

    it.each([
        ['full', true, 'full', null, false],
        ['open', false, 'none', null, false],
        ['open, already joined', false, 'none', 'vc-1', true],
    ])(
        'logs whether Discord had a reason to ignore the join (%s channel)',
        (_name, full, joinBlock, channelId, botInChannel) => {
            const { queue } = stuckQueue({
                guild: {
                    id: 'guild-1',
                    members: { me: { id: 'bot', voice: { channelId } } },
                },
                channel: {
                    id: 'vc-1',
                    full,
                    permissionsFor: () =>
                        new PermissionsBitField([
                            PermissionFlagsBits.ViewChannel,
                            PermissionFlagsBits.Connect,
                            PermissionFlagsBits.Speak,
                        ]),
                },
            })

            recoverFromVoiceConnectTimeout(queue as any, 1_000)

            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ joinBlock, botInChannel }),
                }),
            )
        },
    )

    it('reports nothing at error level while a retry is still in progress', () => {
        const { queue, rejoin } = stuckQueue()

        recoverFromVoiceConnectTimeout(queue as any, 1_000)

        expect(rejoin).toHaveBeenCalledTimes(1)
        expect(warnLogMock).toHaveBeenCalledTimes(1)
        expect(errorLogMock).not.toHaveBeenCalled()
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
