import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals'
import { MessageFlags } from 'discord.js'

const getSongInfoMessageMock =
    jest.fn<
        (
            guildId: string,
        ) => { messageId: string; channelId: string } | undefined
    >()

jest.mock('@lucky/shared/utils', () => ({ debugLog: jest.fn() }))
jest.mock('./nowPlayingDisplay', () => ({
    getSongInfoMessage: (guildId: string) => getSongInfoMessageMock(guildId),
}))

import {
    INTERACTIVE_REPLY_IDLE_MS,
    PLAIN_REPLY_TTL_MS,
    noteReplyActivity,
    resetReplyCleanupForTests,
    scheduleMusicReplyCleanup,
} from './replyCleanup'

type ReplyOptions = {
    commandName?: string
    ephemeral?: boolean
    components?: number
    replied?: boolean
    messageId?: string
}

function makeInteraction(options: ReplyOptions = {}) {
    const deleteReply = jest.fn(async () => undefined)
    const interaction = {
        guildId: 'guild-1',
        channelId: 'channel-1',
        commandName: options.commandName ?? 'play',
        replied: options.replied ?? true,
        deferred: false,
        createdTimestamp: Date.now(),
        deleteReply,
        fetchReply: jest.fn(async () => ({
            id: options.messageId ?? 'reply-1',
            flags: {
                has: (flag: number) =>
                    flag === MessageFlags.Ephemeral &&
                    Boolean(options.ephemeral),
            },
            components: Array.from({ length: options.components ?? 0 }),
        })),
    }
    return { interaction: interaction as never, deleteReply }
}

describe('scheduleMusicReplyCleanup', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'panel-1',
            channelId: 'channel-1',
        })
    })

    afterEach(() => {
        resetReplyCleanupForTests()
        jest.useRealTimers()
    })

    it('removes a plain public reply once it has been read', async () => {
        const { interaction, deleteReply } = makeInteraction()
        await scheduleMusicReplyCleanup(interaction)

        await jest.advanceTimersByTimeAsync(PLAIN_REPLY_TTL_MS - 1)
        expect(deleteReply).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        expect(deleteReply).toHaveBeenCalledTimes(1)
    })

    it('leaves ephemeral replies alone', async () => {
        const { interaction, deleteReply } = makeInteraction({
            ephemeral: true,
        })
        await scheduleMusicReplyCleanup(interaction)
        await jest.advanceTimersByTimeAsync(15 * 60_000)
        expect(deleteReply).not.toHaveBeenCalled()
    })

    it('keeps replies people come back to, like lyrics', async () => {
        const { interaction, deleteReply } = makeInteraction({
            commandName: 'lyrics',
        })
        await scheduleMusicReplyCleanup(interaction)
        await jest.advanceTimersByTimeAsync(15 * 60_000)
        expect(deleteReply).not.toHaveBeenCalled()
    })

    it('never removes the reply that became the music panel', async () => {
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'reply-1',
            channelId: 'channel-1',
        })
        const { interaction, deleteReply } = makeInteraction()
        await scheduleMusicReplyCleanup(interaction)
        await jest.advanceTimersByTimeAsync(15 * 60_000)
        expect(deleteReply).not.toHaveBeenCalled()
    })

    it('does nothing when the panel is not in that channel', async () => {
        getSongInfoMessageMock.mockReturnValue(undefined)
        const { interaction, deleteReply } = makeInteraction()
        await scheduleMusicReplyCleanup(interaction)
        await jest.advanceTimersByTimeAsync(15 * 60_000)
        expect(deleteReply).not.toHaveBeenCalled()
    })

    it('waits while buttons on the reply keep being used', async () => {
        const { interaction, deleteReply } = makeInteraction({ components: 1 })
        await scheduleMusicReplyCleanup(interaction)

        await jest.advanceTimersByTimeAsync(INTERACTIVE_REPLY_IDLE_MS - 1_000)
        noteReplyActivity('reply-1')
        await jest.advanceTimersByTimeAsync(INTERACTIVE_REPLY_IDLE_MS - 1_000)
        expect(deleteReply).not.toHaveBeenCalled()

        await jest.advanceTimersByTimeAsync(1_000)
        expect(deleteReply).toHaveBeenCalledTimes(1)
    })

    it('removes it before the interaction token expires, even in use', async () => {
        const { interaction, deleteReply } = makeInteraction({ components: 1 })
        const createdAt = Date.now()
        let deletedAt = 0
        deleteReply.mockImplementation(async () => {
            deletedAt = Date.now()
        })
        await scheduleMusicReplyCleanup(interaction)
        for (let i = 0; i < 8; i++) {
            await jest.advanceTimersByTimeAsync(INTERACTIVE_REPLY_IDLE_MS - 1)
            noteReplyActivity('reply-1')
        }
        expect(deleteReply).toHaveBeenCalledTimes(1)
        expect(deletedAt - createdAt).toBeLessThan(15 * 60_000)
    })

    it('skips commands that never answered', async () => {
        const { interaction, deleteReply } = makeInteraction({
            replied: false,
        })
        await scheduleMusicReplyCleanup(interaction)
        await jest.advanceTimersByTimeAsync(15 * 60_000)
        expect(deleteReply).not.toHaveBeenCalled()
    })
})
