import { partial } from '../../../tests/utils/partial.js'
const connect = jest.fn(async () => undefined)
const subscribeToCommands = jest.fn(async () => undefined)
const publishState = jest.fn(async () => undefined)
const sendResult = jest.fn(async () => undefined)
const subscribeToSettings = jest.fn(
    async (_handler: (guildId: string) => void) => undefined,
)
const buildQueueStateMock = jest.fn(async () => ({
    isPlaying: false,
    tracks: [],
}))
const errorLogMock = jest.fn()
const infoLogMock = jest.fn()
const debugLogMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    musicControlService: {
        connect: (...a: Parameters<typeof connect>) => connect(...a),
        subscribeToCommands: (...a: Parameters<typeof subscribeToCommands>) =>
            subscribeToCommands(...a),
        publishState: (...a: Parameters<typeof publishState>) =>
            publishState(...a),
        sendResult: (...a: Parameters<typeof sendResult>) => sendResult(...a),
        subscribeToGuildSettingsChanged: (
            ...a: Parameters<typeof subscribeToSettings>
        ) => subscribeToSettings(...a),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...a: unknown[]) => infoLogMock(...a),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    debugLog: (...a: unknown[]) => debugLogMock(...a),
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('./mappers', () => ({
    buildQueueState: (...a: Parameters<typeof buildQueueStateMock>) =>
        buildQueueStateMock(...a),
    emptyQueueState: (guildId: string) => ({
        guildId,
        currentTrack: null,
        tracks: [],
        isPlaying: false,
    }),
}))
jest.mock('./commandHandlers', () => ({}))
jest.mock('./queueHandlers', () => ({}))
jest.mock('./settingsHandlers', () => ({}))
jest.mock('./djGate', () => ({
    DJ_ONLY_ERROR: 'dj_only',
    mayControlMusic: async () => true,
}))

import {
    HANDOVER_RETRY_ERROR,
    onWebMusicCommand,
    setupWebMusicHandler,
    stopWebMusicHandler,
} from './index'
import { setStandby } from '../../services/handover/handoverState'
import {
    markGuildHandedOut,
    markGuildHandoverInFlight,
    markGuildReceived,
    resetGuildHandoverStateForTests,
} from '../../services/handover/guildHandoverState'

type FinishHandler = (q: { guild: { id: string } }) => unknown

function makeClient() {
    const handlers: Record<string, FinishHandler> = {}
    const client = {
        player: {
            events: {
                on: (ev: string, h: FinishHandler) => {
                    handlers[ev] = h
                },
            },
            nodes: { cache: new Map() },
        },
    } as unknown as Parameters<typeof setupWebMusicHandler>[0]
    return { client, handlers }
}

describe('setupWebMusicHandler — playerFinish', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
    })
    afterEach(() => {
        jest.useRealTimers()
    })

    it('publishes queue state 500ms after playerFinish', async () => {
        const { client, handlers } = makeClient()
        await setupWebMusicHandler(client)

        await handlers.playerFinish({ guild: { id: 'g1' } })
        await jest.advanceTimersByTimeAsync(500)

        expect(buildQueueStateMock).toHaveBeenCalledWith(client, 'g1')
        expect(publishState).toHaveBeenCalled()
        expect(errorLogMock).not.toHaveBeenCalled()
    })

    it('logs (does not throw) when publishing after playerFinish rejects', async () => {
        const { client, handlers } = makeClient()
        await setupWebMusicHandler(client)
        buildQueueStateMock.mockRejectedValueOnce(new Error('boom'))

        await handlers.playerFinish({ guild: { id: 'g1' } })
        await jest.advanceTimersByTimeAsync(500)

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Error publishing queue state after playerFinish:',
            }),
        )
    })
})

describe('setupWebMusicHandler — periodic publish (#2160)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
    })
    afterEach(() => {
        jest.useRealTimers()
    })

    it('warns (visible in prod) when the 30s periodic publish tick fails', async () => {
        const { client } = makeClient()
        client.player.nodes.cache.set(
            'g1',
            partial({
                guild: { id: 'g1' } as never,
            }),
        )
        buildQueueStateMock.mockRejectedValueOnce(new Error('boom'))
        await setupWebMusicHandler(client)

        await jest.advanceTimersByTimeAsync(30000)

        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Error during periodic state publish',
                data: expect.objectContaining({ guildId: 'g1' }),
            }),
        )
    })
})

describe('web commands during a per-guild deploy handover', () => {
    // An unknown type: handleCommand answers it without touching a handler.
    const cmd = (guildId: string) =>
        partial({ id: 'c1', type: 'nope', guildId })

    beforeEach(() => jest.clearAllMocks())
    afterEach(() => {
        resetGuildHandoverStateForTests()
        setStandby(false)
        stopWebMusicHandler()
    })

    it('subscribes once per client, so the standby activation adds nothing', async () => {
        const { client } = makeClient()
        await setupWebMusicHandler(client)
        await setupWebMusicHandler(client)
        expect(subscribeToCommands).toHaveBeenCalledTimes(1)
    })

    it('the old bot stays silent for a guild the standby plays', async () => {
        const { client } = makeClient()
        markGuildHandedOut('g-moved')
        await onWebMusicCommand(client, cmd('g-moved'))
        expect(sendResult).not.toHaveBeenCalled()

        await onWebMusicCommand(client, cmd('g-here'))
        expect(sendResult).toHaveBeenCalledTimes(1)
    })

    it('the old bot answers a guild in the middle of its move with a retry', async () => {
        const { client } = makeClient()
        markGuildHandedOut('g-moving')
        markGuildHandoverInFlight('g-moving')
        await onWebMusicCommand(client, cmd('g-moving'))
        expect(sendResult).toHaveBeenCalledWith(
            expect.objectContaining({
                id: 'c1',
                success: false,
                error: HANDOVER_RETRY_ERROR,
            }),
        )
    })

    it('a standby answers only the guilds handed to it', async () => {
        const { client } = makeClient()
        setStandby(true)
        markGuildReceived('g-moved')
        await onWebMusicCommand(client, cmd('g-other'))
        expect(sendResult).not.toHaveBeenCalled()

        await onWebMusicCommand(client, cmd('g-moved'))
        expect(sendResult).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'c1', guildId: 'g-moved' }),
        )
    })
})

describe('setupWebMusicHandler: stopped queues', () => {
    beforeEach(() => jest.clearAllMocks())
    afterEach(() => {
        resetGuildHandoverStateForTests()
        stopWebMusicHandler()
    })

    it.each(['queueDelete', 'disconnect'])(
        'publishes an empty state on %s so the panel stops showing the track',
        async (event) => {
            const { client, handlers } = makeClient()
            await setupWebMusicHandler(client)
            await handlers[event]({ guild: { id: 'g1' } })
            expect(publishState).toHaveBeenCalledWith(
                expect.objectContaining({
                    guildId: 'g1',
                    currentTrack: null,
                    isPlaying: false,
                }),
            )
        },
    )

    it('stays silent for a guild handed to the standby', async () => {
        const { client, handlers } = makeClient()
        await setupWebMusicHandler(client)
        markGuildHandedOut('g-moved')
        await handlers.queueDelete({ guild: { id: 'g-moved' } })
        expect(publishState).not.toHaveBeenCalled()
    })
})

describe('setupWebMusicHandler: dashboard settings', () => {
    afterEach(() => stopWebMusicHandler())

    it('drops the cached guild language when the dashboard saves settings', async () => {
        const resolve = await import('../../i18n/resolveGuildLanguage')
        const invalidate = jest.spyOn(resolve, 'invalidateGuildLanguage')
        const { client } = makeClient()
        await setupWebMusicHandler(client)

        const handler = subscribeToSettings.mock.calls[0][0]
        handler('g1')

        expect(invalidate).toHaveBeenCalledWith('g1')
    })
})
