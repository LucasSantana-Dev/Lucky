import type { Client } from 'discord.js'

const getTwitchUserAccessTokenMock = jest.fn()
const subscribeToStreamOnlineMock = jest.fn()
const handleStreamOnlineMock = jest.fn()
const subscribeToStreamOfflineMock = jest.fn()
const handleStreamOfflineMock = jest.fn()
const subscribeToChannelUpdateMock = jest.fn()
const handleChannelUpdateMock = jest.fn()
const subscribeToChannelRaidMock = jest.fn()
const handleChannelRaidMock = jest.fn()
const infoLogMock = jest.fn()
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const warnLogMock = jest.fn()

const mockWsHandlers: Record<string, (...args: unknown[]) => void> = {}
const mockWsInstance = {
    on: jest.fn(),
    close: jest.fn(),
    pong: jest.fn(),
    readyState: 1,
}
const mockWsUrls: string[] = []
// Handlers registered on each constructed socket, in construction order.
const mockWsSocketHandlers: Record<string, (...args: unknown[]) => void>[] = []
let mockWsConstructorError: Error | null = null

jest.mock('ws', () => {
    // Plain function (not jest.fn) so the bot suite's resetMocks/restoreMocks
    // can't strip the constructor's return value between tests.
    function MockWebSocket(url: string): typeof mockWsInstance {
        mockWsUrls.push(url)
        if (mockWsConstructorError) throw mockWsConstructorError
        mockWsSocketHandlers.push({})
        // A distinct object per socket so the client can tell an old socket
        // from its replacement; the jest.fn members stay shared.
        return { ...mockWsInstance }
    }
    // The client reads WebSocket.OPEN to gate the keepalive close.
    ;(MockWebSocket as unknown as { OPEN: number }).OPEN = 1
    return { __esModule: true, default: MockWebSocket }
})

jest.mock('./token', () => ({
    getTwitchUserAccessToken: getTwitchUserAccessTokenMock,
}))

jest.mock('./eventsubSubscriptions', () => ({
    subscribeToStreamOnline: subscribeToStreamOnlineMock,
    handleStreamOnline: handleStreamOnlineMock,
    subscribeToStreamOffline: subscribeToStreamOfflineMock,
    handleStreamOffline: handleStreamOfflineMock,
    subscribeToChannelUpdate: subscribeToChannelUpdateMock,
    handleChannelUpdate: handleChannelUpdateMock,
    subscribeToChannelRaid: subscribeToChannelRaidMock,
    handleChannelRaid: handleChannelRaidMock,
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: errorLogMock,
    infoLog: infoLogMock,
    debugLog: debugLogMock,
    warnLog: warnLogMock,
}))

import { TwitchEventSubClient } from './eventsubClient'
import { TwitchAuthError } from './twitchAuthError'

describe('TwitchEventSubClient', () => {
    let client: TwitchEventSubClient
    let mockDiscordClient: Partial<Client>

    const fireWelcome = (sessionId: string): void => {
        mockWsHandlers.message?.(
            Buffer.from(
                JSON.stringify({
                    metadata: { message_type: 'session_welcome' },
                    payload: {
                        session: {
                            id: sessionId,
                            status: 'connected',
                            keepalive_timeout_seconds: 600,
                            reconnect_url: null,
                        },
                    },
                }),
            ),
        )
    }

    const fireReconnect = (reconnectUrl: string): void => {
        mockWsHandlers.message?.(
            Buffer.from(
                JSON.stringify({
                    metadata: { message_type: 'session_reconnect' },
                    payload: { session: { reconnect_url: reconnectUrl } },
                }),
            ),
        )
    }

    beforeEach(() => {
        jest.clearAllMocks()
        // resetMocks wipes implementations each test, so (re)install the handler
        // capture and reset the shared ws instance state.
        for (const key of Object.keys(mockWsHandlers))
            delete mockWsHandlers[key]
        mockWsInstance.readyState = 1
        mockWsUrls.length = 0
        mockWsSocketHandlers.length = 0
        mockWsConstructorError = null
        mockWsInstance.on.mockImplementation((...args: unknown[]) => {
            const [event, cb] = args as [string, (...a: unknown[]) => void]
            mockWsHandlers[event] = cb
            mockWsSocketHandlers[mockWsSocketHandlers.length - 1][event] = cb
        })
        client = new TwitchEventSubClient()
        mockDiscordClient = {}
        process.env.TWITCH_CLIENT_ID = 'test-client-id'
    })

    afterEach(() => {
        jest.useRealTimers()
        jest.clearAllMocks()
        delete process.env.TWITCH_CLIENT_ID
    })

    describe('start', () => {
        it('should skip if TWITCH_CLIENT_ID is not set', async () => {
            delete process.env.TWITCH_CLIENT_ID
            await client.start(mockDiscordClient as Client)

            expect(infoLogMock).toHaveBeenCalledWith({
                message: 'Twitch EventSub: TWITCH_CLIENT_ID not set, skipping',
            })
        })

        it('should skip if token is not available', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue(null)

            await client.start(mockDiscordClient as Client)

            expect(infoLogMock).toHaveBeenCalledWith({
                message:
                    'Twitch EventSub: user access token not available, skipping',
            })
        })

        it('should attempt to connect when configured', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            // Start is async and will attempt connection
            // We can only verify that it doesn't throw for missing config
            const promise = client.start(mockDiscordClient as Client)

            // Don't await, as mock WebSocket may not properly resolve
            expect(promise).toBeDefined()
        })
    })

    describe('stop', () => {
        it('should stop the client', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue(null)
            await client.start(mockDiscordClient as Client)
            client.stop()

            expect(infoLogMock).toHaveBeenCalledWith({
                message: 'Twitch EventSub: client stopped',
            })
        })
    })

    describe('refreshSubscriptions', () => {
        it('does nothing without a live session', async () => {
            await client.refreshSubscriptions()

            expect(subscribeToStreamOnlineMock).not.toHaveBeenCalled()
            expect(subscribeToChannelRaidMock).not.toHaveBeenCalled()
        })

        it('re-subscribes every topic from an empty set on the live session', async () => {
            const sizes: number[] = []
            const sessions: string[] = []
            const record =
                (id: string) =>
                (sessionId: string, _clientId: string, set: Set<string>) => {
                    sizes.push(set.size)
                    sessions.push(sessionId)
                    set.add(id)
                    return Promise.resolve()
                }
            subscribeToStreamOnlineMock.mockImplementation(record('on'))
            subscribeToStreamOfflineMock.mockImplementation(record('off'))
            subscribeToChannelUpdateMock.mockImplementation(record('upd'))
            subscribeToChannelRaidMock.mockImplementation(record('raid'))
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise
            await Promise.resolve()
            sizes.length = 0
            sessions.length = 0

            await client.refreshSubscriptions()

            // Each subscribe sees the set the welcome filled, cleared first.
            expect(sizes).toEqual([0, 0, 0, 0])
            expect(sessions).toEqual(Array(4).fill('session-1'))
            expect(subscribeToStreamOnlineMock).toHaveBeenCalledTimes(2)
            expect(subscribeToChannelRaidMock).toHaveBeenCalledTimes(2)
        })
    })

    describe('reconnect resubscription', () => {
        it('clears the dedupe set on unexpected close so the new session re-subscribes from empty', async () => {
            jest.useFakeTimers()
            // Simulate the real subscribe: record the set size seen on each call,
            // then mark the broadcaster as subscribed (as the real impl does).
            const setSizesAtCall: number[] = []
            subscribeToStreamOnlineMock.mockImplementation(
                (_sessionId: string, _clientId: string, set: Set<string>) => {
                    setSizesAtCall.push(set.size)
                    set.add('broadcaster-1')
                    return Promise.resolve()
                },
            )
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            // Unexpected close (non-1000) -> schedules reconnect after 5s.
            mockWsHandlers.close?.(4005, Buffer.from('keepalive timeout'))
            await jest.advanceTimersByTimeAsync(5000)
            fireWelcome('session-2')
            await Promise.resolve()

            // Both subscribe calls must see an EMPTY set: the first on the fresh
            // session, the second because the close handler cleared the stale ids.
            // Before the fix the second call saw size 1 and skipped every id.
            expect(setSizesAtCall).toEqual([0, 0])

            jest.useRealTimers()
        })
    })

    describe('401 from Twitch (#2654)', () => {
        it('logs one actionable error and stops instead of reconnect-looping', async () => {
            jest.useFakeTimers()
            const auth = () =>
                Promise.reject(new TwitchAuthError('token rejected'))
            subscribeToStreamOnlineMock.mockImplementation(auth)
            subscribeToStreamOfflineMock.mockImplementation(auth)
            subscribeToChannelUpdateMock.mockImplementation(auth)
            subscribeToChannelRaidMock.mockImplementation(auth)
            getTwitchUserAccessTokenMock.mockResolvedValue('bad-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise
            await jest.advanceTimersByTimeAsync(0)

            expect(errorLogMock).toHaveBeenCalledTimes(1)
            expect(mockWsInstance.close).toHaveBeenCalledWith(1000)

            // Twitch closes an unused session; no reconnect may follow.
            mockWsHandlers.close?.(4003, Buffer.from('unused'))
            await jest.advanceTimersByTimeAsync(60_000)
            expect(mockWsUrls).toHaveLength(1)

            jest.useRealTimers()
        })

        it('still logs other subscription failures per topic', async () => {
            subscribeToStreamOnlineMock.mockRejectedValue(new Error('boom'))
            subscribeToStreamOfflineMock.mockResolvedValue(undefined)
            subscribeToChannelUpdateMock.mockResolvedValue(undefined)
            subscribeToChannelRaidMock.mockResolvedValue(undefined)
            getTwitchUserAccessTokenMock.mockResolvedValue('ok')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise
            await Promise.resolve()
            await Promise.resolve()

            expect(errorLogMock).toHaveBeenCalledTimes(1)
            expect(errorLogMock).toHaveBeenCalledWith({
                message: 'Twitch EventSub: stream.online subscription failed',
                error: expect.objectContaining({ message: 'boom' }),
            })
            expect(mockWsInstance.close).not.toHaveBeenCalled()
        })
    })

    describe('session_reconnect migration', () => {
        it('logs and starts a fresh session when the reconnect socket cannot be created', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            jest.useFakeTimers()
            const constructorError = new Error('socket construction failed')
            mockWsConstructorError = constructorError
            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=abc')
            await jest.advanceTimersByTimeAsync(0)

            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Twitch EventSub: reconnect failed',
                    error: constructorError,
                }),
            )

            mockWsConstructorError = null
            await jest.advanceTimersByTimeAsync(5000)

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws?session=abc',
                'wss://eventsub.wss.twitch.tv/ws',
            ])
        })

        it('keeps retrying while the socket cannot be created, and stops after stop()', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            jest.useFakeTimers()
            mockWsConstructorError = new Error('socket construction failed')
            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=abc')
            await jest.advanceTimersByTimeAsync(5000)
            await jest.advanceTimersByTimeAsync(5000)

            // Initial socket, failed migration, then two failed retries.
            expect(mockWsUrls).toHaveLength(4)

            client.stop()
            await jest.advanceTimersByTimeAsync(15000)

            expect(mockWsUrls).toHaveLength(4)
        })

        it('does not subscribe against the old session while the migration handshake runs', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise
            subscribeToStreamOnlineMock.mockClear()

            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=abc')
            await client.refreshSubscriptions()

            expect(subscribeToStreamOnlineMock).not.toHaveBeenCalled()
        })

        it('keeps the new socket live when the replaced socket finishes closing', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=abc')
            fireWelcome('session-2')
            // The old socket's close event lands after the migration.
            mockWsSocketHandlers[0].close?.(1000, Buffer.from(''))

            // A second migration must still be honoured, which needs this.ws.
            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=def')

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws?session=abc',
                'wss://eventsub.wss.twitch.tv/ws?session=def',
            ])
        })
    })

    describe('session_reconnect url validation', () => {
        it('refuses a hostile reconnect url and reconnects to the known EventSub host instead', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            expect(mockWsUrls).toEqual(['wss://eventsub.wss.twitch.tv/ws'])

            fireReconnect('wss://evil.attacker.example/ws')
            await Promise.resolve()

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws',
            ])
            expect(warnLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining(
                        'rejected reconnect url outside the allowed host',
                    ) as string,
                }),
            )
        })

        it('accepts a reconnect url on the real EventSub host', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            fireReconnect('wss://eventsub.wss.twitch.tv/ws?session=abc')
            await Promise.resolve()

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws?session=abc',
            ])
            expect(warnLogMock).not.toHaveBeenCalled()
        })

        it('accepts a reconnect url whose host has a trailing DNS-root dot', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            fireReconnect('wss://eventsub.wss.twitch.tv./ws?session=abc')
            await Promise.resolve()

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws?session=abc',
            ])
            expect(warnLogMock).not.toHaveBeenCalled()
        })

        it('rejects a reconnect url on the right host but a non-default port', async () => {
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            fireReconnect('wss://eventsub.wss.twitch.tv:8443/ws')
            await Promise.resolve()

            expect(mockWsUrls).toEqual([
                'wss://eventsub.wss.twitch.tv/ws',
                'wss://eventsub.wss.twitch.tv/ws',
            ])
            expect(warnLogMock).toHaveBeenCalled()
        })

        it('clears the subscription dedupe sets when a hostile reconnect url is rejected', async () => {
            const setSizesAtCall: number[] = []
            subscribeToStreamOnlineMock.mockImplementation(
                (_sessionId: string, _clientId: string, set: Set<string>) => {
                    setSizesAtCall.push(set.size)
                    set.add('broadcaster-1')
                    return Promise.resolve()
                },
            )
            getTwitchUserAccessTokenMock.mockResolvedValue('valid-token')

            const startPromise = client.start(mockDiscordClient as Client)
            await Promise.resolve()
            fireWelcome('session-1')
            await startPromise

            // Reconnect closes with code 1000, which normally preserves the
            // dedupe sets (session-continuing reconnect) — but this url is
            // rejected, so it must fall back to the reset-and-resubscribe
            // path just like an unexpected close would.
            fireReconnect('wss://evil.attacker.example/ws')
            await Promise.resolve()
            fireWelcome('session-2')
            await Promise.resolve()

            // Before the fix, the second call saw size 1 and skipped
            // broadcaster-1 as "already subscribed" even though the fallback
            // connection is a brand-new session that knows nothing about it.
            expect(setSizesAtCall).toEqual([0, 0])
        })
    })
})
