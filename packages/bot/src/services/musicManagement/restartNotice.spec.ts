jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

const getStoredClient = jest.fn()
jest.mock('../../bot/clientStore', () => ({
    getStoredClient: () => getStoredClient(),
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () => (key: string) => `t:${key}`),
}))

import {
    BACK_NOTE_TTL_MS,
    announceRestartToListeners,
    clearRestartNotices,
    postRestartNotice,
    resetRestartNoticesForTests,
    restartNoticeFrom,
    restartNoticeLocation,
    settleRestartNotice,
} from './restartNotice'

type Options = { playing?: boolean; humans?: boolean; track?: boolean }

function makeQueue(guildId: string, options: Options = {}) {
    const { playing = true, humans = true, track = true } = options
    const send = jest.fn(async () => ({ id: `msg-${guildId}` }))
    return {
        send,
        queue: {
            guild: { id: guildId, preferredLocale: 'pt-BR' },
            metadata: { channel: { id: `chan-${guildId}`, send } },
            currentTrack: track ? { title: 'x' } : null,
            node: { isPlaying: () => playing },
            channel: {
                members: {
                    some: (fn: (m: { user: { bot: boolean } }) => boolean) =>
                        [
                            { user: { bot: true } },
                            { user: { bot: !humans } },
                        ].some(fn),
                },
            },
        },
    }
}

function makeMessages() {
    return {
        edit: jest.fn(async () => ({})),
        delete: jest.fn(async () => ({})),
    }
}

describe('restartNotice', () => {
    beforeEach(() => {
        resetRestartNoticesForTests()
        getStoredClient.mockReset()
    })

    it('posts one notice per session, in the panel chat, and remembers it', async () => {
        const { queue, send } = makeQueue('g1')

        await Promise.all([postRestartNotice(queue), postRestartNotice(queue)])
        await postRestartNotice(queue)

        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith({
            content: 't:music.restartNotice.updating',
        })
        expect(restartNoticeLocation('g1')).toEqual({
            restartNoticeChannelId: 'chan-g1',
            restartNoticeMessageId: 'msg-g1',
        })
        expect(restartNoticeLocation('g2')).toEqual({})
    })

    it('skips a session without a chat and survives a failed send', async () => {
        const { queue } = makeQueue('g1')
        await postRestartNotice({ ...queue, metadata: { channel: null } })
        expect(restartNoticeLocation('g1')).toEqual({})

        const failing = makeQueue('g2')
        failing.send.mockRejectedValueOnce(new Error('Missing Permissions'))
        await expect(postRestartNotice(failing.queue)).resolves.toBeUndefined()
        expect(restartNoticeLocation('g2')).toEqual({})
    })

    it('announces only to sessions playing with a human in the room', async () => {
        const listening = makeQueue('g1')
        const paused = makeQueue('g2', { playing: false })
        const botsOnly = makeQueue('g3', { humans: false })
        const idle = makeQueue('g4', { track: false })
        getStoredClient.mockReturnValue({
            player: {
                nodes: {
                    cache: new Map(
                        [listening, paused, botsOnly, idle].map((q) => [
                            q.queue.guild.id,
                            q.queue,
                        ]),
                    ),
                },
            },
        })

        await announceRestartToListeners()

        expect(listening.send).toHaveBeenCalledTimes(1)
        expect(paused.send).not.toHaveBeenCalled()
        expect(botsOnly.send).not.toHaveBeenCalled()
        expect(idle.send).not.toHaveBeenCalled()
    })

    it('does nothing before the client exists', async () => {
        getStoredClient.mockReturnValue(null)
        await expect(announceRestartToListeners()).resolves.toBeUndefined()
    })

    it('reads a notice back from a snapshot entry only when complete', () => {
        expect(restartNoticeFrom(null)).toBeNull()
        expect(restartNoticeFrom({ restartNoticeChannelId: 'c' })).toBeNull()
        expect(
            restartNoticeFrom({
                restartNoticeChannelId: 'c',
                restartNoticeMessageId: 'm',
            }),
        ).toEqual({ restartNoticeChannelId: 'c', restartNoticeMessageId: 'm' })
    })

    describe('settleRestartNotice', () => {
        const notice = {
            restartNoticeChannelId: 'c1',
            restartNoticeMessageId: 'm1',
        }
        const guildWith = (messages: ReturnType<typeof makeMessages>) => ({
            id: 'g1',
            preferredLocale: 'es',
            channels: { cache: new Map([['c1', { messages }]]) },
        })

        beforeEach(() => jest.useFakeTimers())
        afterEach(() => jest.useRealTimers())

        it('turns the notice into a back note, then deletes it', async () => {
            const messages = makeMessages()

            await settleRestartNotice(guildWith(messages), notice, true)

            expect(messages.edit).toHaveBeenCalledWith('m1', {
                content: 't:music.restartNotice.back',
            })
            expect(messages.delete).not.toHaveBeenCalled()
            jest.advanceTimersByTime(BACK_NOTE_TTL_MS)
            expect(messages.delete).toHaveBeenCalledWith('m1')
        })

        it('deletes the notice at once when the session did not come back', async () => {
            const messages = makeMessages()

            await settleRestartNotice(guildWith(messages), notice, false)

            expect(messages.edit).not.toHaveBeenCalled()
            expect(messages.delete).toHaveBeenCalledWith('m1')
        })

        it('deletes the notice when the edit fails', async () => {
            const messages = makeMessages()
            messages.edit.mockRejectedValueOnce(new Error('Unknown Message'))
            messages.delete.mockRejectedValueOnce(new Error('Unknown Message'))

            await expect(
                settleRestartNotice(guildWith(messages), notice, true),
            ).resolves.toBeUndefined()
            expect(messages.delete).toHaveBeenCalledWith('m1')
        })

        it('does nothing when the chat is gone', async () => {
            const guild = {
                id: 'g1',
                channels: { cache: new Map<string, unknown>() },
            }
            await expect(
                settleRestartNotice(guild, notice, true),
            ).resolves.toBeUndefined()
        })
    })

    it('clears every notice when no restart came', async () => {
        const { queue } = makeQueue('g1')
        await postRestartNotice(queue)
        const messages = makeMessages()
        getStoredClient.mockReturnValue({
            channels: { cache: new Map([['chan-g1', { messages }]]) },
        })

        await clearRestartNotices()

        expect(messages.delete).toHaveBeenCalledWith('msg-g1')
        expect(restartNoticeLocation('g1')).toEqual({})
    })
})
