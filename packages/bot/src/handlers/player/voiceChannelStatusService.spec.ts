import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

import {
    setTrackStatus,
    clearStatus,
    clearStatusBeforeLeaving,
    resetWarnedGuilds,
} from './voiceChannelStatusService'

type PutMock = jest.Mock<Promise<unknown>, unknown[]>

const SET_VOICE_CHANNEL_STATUS = 1n << 48n
const MANAGE_CHANNELS = 1n << 4n

const makeChannel = (
    opts: {
        hasPermission?: boolean
        manageChannels?: boolean
        connected?: boolean
        put?: PutMock
        me?: unknown
    } = {},
) => {
    const granted = new Set<bigint>()
    if (opts.hasPermission ?? true) granted.add(SET_VOICE_CHANNEL_STATUS)
    if (opts.manageChannels) granted.add(MANAGE_CHANNELS)
    const has = jest.fn((perm: unknown) => granted.has(perm as bigint))
    const put: PutMock = partial(
        opts.put ?? jest.fn<Promise<unknown>, unknown[]>(),
    )
    if (!opts.put) put.mockResolvedValue(undefined as never)
    const me = {
        id: 'bot',
        voice: {
            channelId: (opts.connected ?? true) ? 'channel-1' : null,
        },
    }
    return {
        id: 'channel-1',
        guild: {
            members: { me: 'me' in opts ? opts.me : me },
        },
        permissionsFor: jest.fn().mockReturnValue({ has }),
        client: { rest: { put } },
    }
}

const makeQueue = (overrides: Record<string, unknown> = {}) => ({
    guild: { id: 'guild-1' },
    currentTrack: { title: 'My Song', author: 'Artist' },
    channel: makeChannel(),
    ...overrides,
})

const putOf = (queue: ReturnType<typeof makeQueue>) =>
    (queue.channel as ReturnType<typeof makeChannel>).client.rest.put

beforeEach(() => {
    debugLogMock.mockReset()
    errorLogMock.mockReset()
    warnLogMock.mockReset()
    resetWarnedGuilds()
})

describe('VoiceChannelStatusService', () => {
    describe('setTrackStatus', () => {
        it('PUTs the track to the voice-status REST route', async () => {
            const queue = makeQueue()
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '▶ My Song - Artist' } },
            )
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('omits the separator when the track has no author', async () => {
            const queue = makeQueue({
                currentTrack: { title: 'My Song', author: '' },
            })
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '▶ My Song' } },
            )
        })

        it('does nothing without a voice channel', async () => {
            const queue = makeQueue({ channel: null })
            await expect(
                setTrackStatus(partial<GuildQueue>(queue)),
            ).resolves.toBeUndefined()
        })

        it('does nothing without a current track', async () => {
            const queue = makeQueue({ currentTrack: null })
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).not.toHaveBeenCalled()
        })

        it('truncates the status to 500 characters', async () => {
            const queue = makeQueue({
                currentTrack: {
                    title: 'T'.repeat(300),
                    author: 'A'.repeat(300),
                },
            })
            await setTrackStatus(partial<GuildQueue>(queue))

            const [, options] = putOf(queue).mock.calls[0] as [
                string,
                { body: { status: string } },
            ]
            expect(options.body.status).toHaveLength(500)
            expect(options.body.status.endsWith('…')).toBe(true)
        })

        it('warns once per guild and skips the call when the permission is missing', async () => {
            const queue = makeQueue({
                channel: makeChannel({ hasPermission: false }),
            })
            await setTrackStatus(partial<GuildQueue>(queue))
            await setTrackStatus(partial<GuildQueue>(queue))
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).not.toHaveBeenCalled()
            expect(warnLogMock).toHaveBeenCalledTimes(1)
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining(
                        'Set Voice Channel Status',
                    ),
                    data: { guildId: 'guild-1', channelId: 'channel-1' },
                }),
            )
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('warns separately for each guild missing the permission', async () => {
            const a = makeQueue({
                channel: makeChannel({ hasPermission: false }),
            })
            const b = makeQueue({
                guild: { id: 'guild-2' },
                channel: makeChannel({ hasPermission: false }),
            })
            await setTrackStatus(partial(a))
            await setTrackStatus(partial(b))

            expect(warnLogMock).toHaveBeenCalledTimes(2)
        })

        it('treats a 50013 API error as a missing permission, warning once', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValue(
                Object.assign(new Error('Missing Permissions'), {
                    code: 50013,
                }),
            )
            const queue = makeQueue({ channel: makeChannel({ put }) })
            await setTrackStatus(partial<GuildQueue>(queue))
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(put).toHaveBeenCalledTimes(1)
            expect(warnLogMock).toHaveBeenCalledTimes(1)
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('treats a 50001 API error as expected, warning once and never logging an error', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValue(
                Object.assign(new Error('Missing Access'), { code: 50001 }),
            )
            const queue = makeQueue({ channel: makeChannel({ put }) })
            await setTrackStatus(partial<GuildQueue>(queue))
            await clearStatus(partial<GuildQueue>(queue))

            expect(warnLogMock).toHaveBeenCalledTimes(1)
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it.each([50001, 50013])(
            'does not call the API again for the same channel after a %i refusal',
            async (code) => {
                const put = jest.fn<Promise<unknown>, unknown[]>()
                put.mockRejectedValue(
                    Object.assign(new Error('refused'), { code }),
                )
                const queue = makeQueue({ channel: makeChannel({ put }) })
                await setTrackStatus(partial<GuildQueue>(queue))
                await setTrackStatus(partial<GuildQueue>(queue))
                await clearStatus(partial<GuildQueue>(queue))

                expect(put).toHaveBeenCalledTimes(1)
                expect(debugLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        data: { guildId: 'guild-1', channelId: 'channel-1' },
                    }),
                )
            },
        )

        it('attempts the API again once the remember window has passed', async () => {
            jest.useFakeTimers()
            try {
                const put = jest.fn<Promise<unknown>, unknown[]>()
                put.mockRejectedValue(
                    Object.assign(new Error('Missing Access'), {
                        code: 50001,
                    }),
                )
                const queue = makeQueue({ channel: makeChannel({ put }) })
                await setTrackStatus(partial<GuildQueue>(queue))
                jest.advanceTimersByTime(59 * 60 * 1000)
                await setTrackStatus(partial<GuildQueue>(queue))
                expect(put).toHaveBeenCalledTimes(1)

                jest.advanceTimersByTime(2 * 60 * 1000)
                await setTrackStatus(partial<GuildQueue>(queue))
                expect(put).toHaveBeenCalledTimes(2)
            } finally {
                jest.useRealTimers()
            }
        })

        it('still calls the API for a different channel after a refusal', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValueOnce(
                Object.assign(new Error('Missing Access'), { code: 50001 }),
            )
            put.mockResolvedValue(undefined)
            const queue = makeQueue({ channel: makeChannel({ put }) })
            await setTrackStatus(partial<GuildQueue>(queue))
            const other = makeQueue({
                channel: {
                    ...makeChannel({ put, manageChannels: true }),
                    id: 'channel-2',
                },
            })
            await setTrackStatus(partial<GuildQueue>(other))

            expect(put).toHaveBeenCalledTimes(2)
        })

        it('lets the API decide when the bot member is not cached', async () => {
            const queue = makeQueue({ channel: makeChannel({ me: null }) })
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalled()
        })

        it('logs other API errors without throwing', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValue(new Error('API error'))
            const queue = makeQueue({ channel: makeChannel({ put }) })

            await expect(
                setTrackStatus(partial<GuildQueue>(queue)),
            ).resolves.toBeUndefined()
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Failed to set voice channel status',
                }),
            )
            expect(warnLogMock).not.toHaveBeenCalled()
        })
    })

    describe('clearStatus', () => {
        it('PUTs an empty status', async () => {
            const queue = makeQueue()
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '' } },
            )
        })

        it('clears even when no track is playing', async () => {
            const queue = makeQueue({ currentTrack: null })
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledTimes(1)
        })

        it('does nothing without a voice channel', async () => {
            const queue = makeQueue({ channel: null })
            await expect(
                clearStatus(partial<GuildQueue>(queue)),
            ).resolves.toBeUndefined()
        })

        it('skips quietly after a disconnect without Manage Channels', async () => {
            const queue = makeQueue({
                channel: makeChannel({ connected: false }),
            })
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).not.toHaveBeenCalled()
            expect(warnLogMock).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('clears after a disconnect when the bot has Manage Channels', async () => {
            const queue = makeQueue({
                channel: makeChannel({
                    connected: false,
                    manageChannels: true,
                }),
            })
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '' } },
            )
        })

        it('logs API errors without throwing', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValue(new Error('fail'))
            const queue = makeQueue({ channel: makeChannel({ put }) })

            await expect(
                clearStatus(partial<GuildQueue>(queue)),
            ).resolves.toBeUndefined()
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Failed to clear voice channel status',
                }),
            )
        })

        it('does not ask Discord for a deleted queue the cache still shows as connected', async () => {
            const queue = makeQueue({ deleted: true })
            await clearStatus(partial<GuildQueue>(queue))

            expect(putOf(queue)).not.toHaveBeenCalled()
        })

        it('a refused clear neither warns nor silences the next session', async () => {
            const put = jest.fn<Promise<unknown>, unknown[]>()
            put.mockRejectedValueOnce(
                Object.assign(new Error('Missing Permissions'), {
                    code: 50013,
                }),
            )
            put.mockResolvedValue(undefined)
            const queue = makeQueue({ channel: makeChannel({ put }) })
            await clearStatus(partial<GuildQueue>(queue))
            await setTrackStatus(partial<GuildQueue>(queue))

            expect(warnLogMock).not.toHaveBeenCalled()
            expect(put).toHaveBeenLastCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '▶ My Song - Artist' } },
            )
        })
    })

    describe('clearStatusBeforeLeaving', () => {
        it('clears the status', async () => {
            const queue = makeQueue()
            await clearStatusBeforeLeaving(partial<GuildQueue>(queue))

            expect(putOf(queue)).toHaveBeenCalledWith(
                '/channels/channel-1/voice-status',
                { body: { status: '' } },
            )
        })

        it('lets the stop go on after a second when Discord does not answer', async () => {
            jest.useFakeTimers()
            try {
                const put = jest.fn<Promise<unknown>, unknown[]>()
                put.mockReturnValue(new Promise(() => {}))
                const queue = makeQueue({ channel: makeChannel({ put }) })
                let done = false
                const waiting = clearStatusBeforeLeaving(
                    partial<GuildQueue>(queue),
                ).then(() => {
                    done = true
                })
                await jest.advanceTimersByTimeAsync(900)
                expect(done).toBe(false)
                await jest.advanceTimersByTimeAsync(200)
                expect(done).toBe(true)
                await waiting
            } finally {
                jest.useRealTimers()
            }
        })

        it('never throws, so a failure cannot block the stop', async () => {
            const channel = {
                ...makeChannel(),
                permissionsFor: () => {
                    throw new Error('no cache')
                },
            }
            await expect(
                clearStatusBeforeLeaving(
                    partial<GuildQueue>(makeQueue({ channel })),
                ),
            ).resolves.toBeUndefined()
            expect(errorLogMock).toHaveBeenCalledTimes(1)
        })
    })
})
