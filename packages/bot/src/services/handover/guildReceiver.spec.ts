jest.mock('@lucky/shared/services', () => ({
    redisClient: { isHealthy: () => false, getClient: () => null },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
}))
jest.mock('../musicManagement/sessionStartupRestore', () => ({
    restoreGuildSession: jest.fn(),
}))
jest.mock('../musicManagement/startupStreamPrewarm', () => ({
    prewarmGuildSnapshotStream: jest.fn(),
}))
jest.mock('../../handlers/player/extractorReadiness', () => ({
    whenExtractorsReady: jest.fn(async () => true),
}))
const getSnapshotMock = jest.fn()
jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        getSnapshot: (id: string) => getSnapshotMock(id),
    },
}))
const startGraceMock = jest.fn()
jest.mock('../../handlers/player/ytdlpBlockBreaker', () => ({
    startYtDlpBreakerGrace: () => startGraceMock(),
}))
const startPresenceMock = jest.fn(async (_holder: string) => undefined)
const stopPresenceMock = jest.fn(async () => undefined)
jest.mock('./standbyPresence', () => ({
    startStandbyPresence: (holder: string) => startPresenceMock(holder),
    stopStandbyPresence: () => stopPresenceMock(),
}))

import type { CustomClient } from '../../types'
import { setStandby } from './handoverState'
import {
    GUILD_HANDOVER_CHANNEL,
    isGuildReceived,
    resetGuildHandoverStateForTests,
} from './guildHandoverState'
import {
    NO_LISTENER_RESTORE_DELAY_MS,
    receiveGuild,
    resetGuildReceiverForTests,
    snapshotCallHasListeners,
    startGuildReceiver,
    stopGuildReceiver,
} from './guildReceiver'

const GUILD = '123456789012345678'
const client = { player: {} } as unknown as CustomClient

function fakeSubscriber() {
    let listener: ((channel: string, message: string) => void) | null = null
    return {
        subscribe: jest.fn(async () => 1),
        unsubscribe: jest.fn(async () => 0),
        disconnect: jest.fn(),
        on: jest.fn((_event: 'message', fn: typeof listener) => {
            listener = fn
        }),
        emit(channel: string, message: string) {
            listener?.(channel, message)
        },
    }
}

function deps(sub: ReturnType<typeof fakeSubscriber> | null) {
    return {
        createSubscriber: jest.fn(() => sub),
        restore: jest.fn(async () => true),
        prewarm: jest.fn(async () => true),
    }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('guildReceiver', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        setStandby(true)
    })
    afterEach(() => {
        resetGuildReceiverForTests()
        resetGuildHandoverStateForTests()
        setStandby(false)
    })

    it('subscribes, then announces the standby, and restores each guild it receives', async () => {
        const sub = fakeSubscriber()
        const d = deps(sub)
        const started = await startGuildReceiver(client, 'holder-1', d)

        expect(started).toBe(true)
        expect(sub.subscribe).toHaveBeenCalledWith(GUILD_HANDOVER_CHANNEL)
        expect(startPresenceMock).toHaveBeenCalledWith('holder-1')
        const subscribedAt = sub.subscribe.mock.invocationCallOrder[0]
        const announcedAt = startPresenceMock.mock.invocationCallOrder[0]
        expect(announcedAt).toBeGreaterThan(subscribedAt)

        sub.emit(GUILD_HANDOVER_CHANNEL, GUILD)
        await flush()
        expect(isGuildReceived(GUILD)).toBe(true)
        expect(d.prewarm).toHaveBeenCalledWith(GUILD)
        expect(d.restore).toHaveBeenCalledWith(client, GUILD)
    })

    it('ignores other channels and malformed ids', async () => {
        const sub = fakeSubscriber()
        const d = deps(sub)
        await startGuildReceiver(client, 'holder-1', d)
        sub.emit('other', GUILD)
        sub.emit(GUILD_HANDOVER_CHANNEL, 'not-a-guild')
        await flush()
        expect(d.restore).not.toHaveBeenCalled()
        expect(isGuildReceived('not-a-guild')).toBe(false)
    })

    it('does not announce itself when it cannot subscribe', async () => {
        const sub = fakeSubscriber()
        sub.subscribe.mockRejectedValueOnce(new Error('down'))
        const started = await startGuildReceiver(client, 'holder-1', deps(sub))
        expect(started).toBe(false)
        expect(startPresenceMock).not.toHaveBeenCalled()
        expect(sub.disconnect).toHaveBeenCalled()
    })

    it('does not start without Redis or once this bot is active', async () => {
        expect(await startGuildReceiver(client, 'h', deps(null))).toBe(false)
        setStandby(false)
        const sub = fakeSubscriber()
        expect(await startGuildReceiver(client, 'h', deps(sub))).toBe(false)
        expect(sub.subscribe).not.toHaveBeenCalled()
        expect(startPresenceMock).not.toHaveBeenCalled()
    })

    it('stops announcing and unsubscribes when it stops', async () => {
        const sub = fakeSubscriber()
        await startGuildReceiver(client, 'holder-1', deps(sub))
        await stopGuildReceiver()
        expect(stopPresenceMock).toHaveBeenCalled()
        expect(sub.unsubscribe).toHaveBeenCalledWith(GUILD_HANDOVER_CHANNEL)
        expect(sub.disconnect).toHaveBeenCalled()
    })

    it('starts the yt-dlp breaker grace when a guild arrives', async () => {
        startGraceMock.mockClear()
        await receiveGuild(client, GUILD, deps(null))
        expect(startGraceMock).toHaveBeenCalled()
    })

    it('restores a guild nobody hears later, without a prewarm', async () => {
        const d = {
            ...deps(null),
            hasListeners: jest.fn(async () => false),
            wait: jest.fn(async () => undefined),
        }
        await expect(receiveGuild(client, GUILD, d)).resolves.toBe(true)
        expect(d.wait).toHaveBeenCalledWith(NO_LISTENER_RESTORE_DELAY_MS)
        expect(d.prewarm).not.toHaveBeenCalled()
        expect(d.restore).toHaveBeenCalledTimes(1)
    })

    it('restores a guild with listeners at once, with a prewarm', async () => {
        const d = {
            ...deps(null),
            hasListeners: jest.fn(async () => true),
            wait: jest.fn(async () => undefined),
        }
        await receiveGuild(client, GUILD, d)
        expect(d.wait).not.toHaveBeenCalled()
        expect(d.prewarm).toHaveBeenCalledWith(GUILD)
    })

    it('a failed restore still marks the guild received and never throws', async () => {
        const d = deps(null)
        d.restore.mockRejectedValueOnce(new Error('boom'))
        await expect(receiveGuild(client, GUILD, d)).resolves.toBe(false)
        expect(isGuildReceived(GUILD)).toBe(true)
    })

    it('a guild published twice is restored once while the first runs', async () => {
        const d = deps(null)
        let finish: (v: boolean) => void = () => undefined
        d.restore.mockImplementationOnce(
            () => new Promise<boolean>((resolve) => (finish = resolve)),
        )
        const first = receiveGuild(client, GUILD, d)
        const second = receiveGuild(client, GUILD, d)
        await flush()
        finish(true)
        await expect(Promise.all([first, second])).resolves.toEqual([
            true,
            true,
        ])
        expect(d.restore).toHaveBeenCalledTimes(1)
    })

    it('runs the first-guild hook once, before the first restore', async () => {
        const sub = fakeSubscriber()
        const d = deps(sub)
        const hook = jest.fn()
        await startGuildReceiver(client, 'holder-1', d, hook)
        expect(hook).not.toHaveBeenCalled()

        sub.emit(GUILD_HANDOVER_CHANNEL, GUILD)
        sub.emit(GUILD_HANDOVER_CHANNEL, '223456789012345678')
        await flush()

        expect(hook).toHaveBeenCalledTimes(1)
        expect(hook.mock.invocationCallOrder[0]).toBeLessThan(
            d.restore.mock.invocationCallOrder[0],
        )
        expect(d.restore).toHaveBeenCalledTimes(2)
    })

    it('a throwing first-guild hook does not stop the restore', async () => {
        const sub = fakeSubscriber()
        const d = deps(sub)
        await startGuildReceiver(client, 'holder-1', d, () => {
            throw new Error('boom')
        })
        sub.emit(GUILD_HANDOVER_CHANNEL, GUILD)
        await flush()
        expect(d.restore).toHaveBeenCalledWith(client, GUILD)
    })
})

describe('snapshotCallHasListeners', () => {
    const VOICE = '999999999999999999'
    function clientWith(members: Array<{ user: { bot: boolean } }> | null) {
        const channel =
            members === null ? undefined : { isVoiceBased: () => true, members }
        return {
            guilds: {
                cache: new Map([
                    [
                        GUILD,
                        { channels: { cache: new Map([[VOICE, channel]]) } },
                    ],
                ]),
            },
        } as unknown as CustomClient
    }

    beforeEach(() => getSnapshotMock.mockReset())

    it('is false when only bots are in the saved call', async () => {
        getSnapshotMock.mockResolvedValue({ voiceChannelId: VOICE })
        await expect(
            snapshotCallHasListeners(
                clientWith([{ user: { bot: true } }]),
                GUILD,
            ),
        ).resolves.toBe(false)
    })

    it('is true when a person is in the saved call', async () => {
        getSnapshotMock.mockResolvedValue({ voiceChannelId: VOICE })
        const c = clientWith([
            { user: { bot: true } },
            { user: { bot: false } },
        ])
        await expect(snapshotCallHasListeners(c, GUILD)).resolves.toBe(true)
    })

    it('counts unknown as listened', async () => {
        getSnapshotMock.mockResolvedValue(null)
        await expect(
            snapshotCallHasListeners(clientWith([]), GUILD),
        ).resolves.toBe(true)
        getSnapshotMock.mockResolvedValue({ voiceChannelId: VOICE })
        await expect(
            snapshotCallHasListeners(clientWith(null), GUILD),
        ).resolves.toBe(true)
        getSnapshotMock.mockRejectedValue(new Error('redis down'))
        await expect(
            snapshotCallHasListeners(clientWith([]), GUILD),
        ).resolves.toBe(true)
    })
})
