import { partial } from '../../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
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
    noteReplySettled,
    resetReplyCleanupForTests,
    scheduleFollowUpCleanup,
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
    return {
        interaction: partial<ChatInputCommandInteraction>(interaction),
        deleteReply,
    }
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

describe('scheduleFollowUpCleanup', () => {
    function makeButtonInteraction() {
        const deleteReply = jest.fn(async (_id?: string) => undefined)
        const interaction = {
            guildId: 'guild-1',
            channelId: 'channel-1',
            createdTimestamp: Date.now(),
            deleteReply,
        }
        return {
            interaction: partial<ChatInputCommandInteraction>(interaction),
            deleteReply,
        }
    }

    beforeEach(() => {
        jest.useFakeTimers()
        // Ephemeral follow-ups leave even with no panel in the channel.
        getSongInfoMessageMock.mockReturnValue(undefined)
    })

    afterEach(() => {
        resetReplyCleanupForTests()
        jest.useRealTimers()
    })

    it('deletes a plain ephemeral answer by its own id once read', async () => {
        const { interaction, deleteReply } = makeButtonInteraction()
        scheduleFollowUpCleanup(interaction, {
            id: 'followup-1',
            components: [],
        })

        await jest.advanceTimersByTimeAsync(PLAIN_REPLY_TTL_MS - 1)
        expect(deleteReply).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        expect(deleteReply).toHaveBeenCalledWith('followup-1')
    })

    it('gives an answer with buttons time to be used', async () => {
        const { interaction, deleteReply } = makeButtonInteraction()
        scheduleFollowUpCleanup(interaction, {
            id: 'followup-2',
            components: partial([{}]),
        })

        await jest.advanceTimersByTimeAsync(INTERACTIVE_REPLY_IDLE_MS - 1)
        expect(deleteReply).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        expect(deleteReply).toHaveBeenCalledWith('followup-2')
    })

    it('leaves soon after its buttons are answered', async () => {
        const { interaction, deleteReply } = makeButtonInteraction()
        scheduleFollowUpCleanup(interaction, {
            id: 'followup-3',
            components: partial([{}]),
        })
        await jest.advanceTimersByTimeAsync(10_000)
        noteReplyActivity('followup-3')
        noteReplySettled('followup-3')

        await jest.advanceTimersByTimeAsync(PLAIN_REPLY_TTL_MS)
        expect(deleteReply).toHaveBeenCalledWith('followup-3')
    })

    it('swallows a failed delete', async () => {
        const { interaction, deleteReply } = makeButtonInteraction()
        deleteReply.mockRejectedValueOnce(new Error('Unknown Message'))
        scheduleFollowUpCleanup(interaction, {
            id: 'followup-4',
            components: [],
        })
        await expect(
            jest.advanceTimersByTimeAsync(PLAIN_REPLY_TTL_MS),
        ).resolves.toBeUndefined()
        expect(deleteReply).toHaveBeenCalledTimes(1)
    })
})
