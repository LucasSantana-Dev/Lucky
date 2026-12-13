import { partial } from '../../../tests/utils/partial.js'
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

import type { ChatInputCommandInteraction } from 'discord.js'
import {
    asReplayInteraction,
    handlePendingPlayVoiceJoin,
    hasPendingPlayInGuild,
    registerPendingPlay,
    takePendingPlay,
} from './playOnVoiceJoin'

function joinState(userId: string, channelId: string | null, bot = false) {
    return {
        id: userId,
        channelId,
        guild: { id: 'guild-1' },
        member: { user: { bot } },
    }
}

describe('pending play on voice join', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        takePendingPlay('guild-1', 'user-1')
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    it('runs the pending play once when the member joins a channel', async () => {
        const run = jest.fn().mockResolvedValue(undefined)
        registerPendingPlay('guild-1', 'user-1', run)

        await expect(
            handlePendingPlayVoiceJoin(
                { channelId: null },
                joinState('user-1', 'vc-1'),
            ),
        ).resolves.toBe(true)
        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-1', 'vc-1'),
        )

        expect(run).toHaveBeenCalledTimes(1)
    })

    it('ignores channel moves, leaves, bots and other members', async () => {
        const run = jest.fn().mockResolvedValue(undefined)
        registerPendingPlay('guild-1', 'user-1', run)

        await handlePendingPlayVoiceJoin(
            { channelId: 'vc-1' },
            joinState('user-1', 'vc-2'),
        )
        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-1', null),
        )
        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-1', 'vc-1', true),
        )
        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-2', 'vc-1'),
        )

        expect(run).not.toHaveBeenCalled()
    })

    it('forgets the pending play after its time runs out', async () => {
        const run = jest.fn().mockResolvedValue(undefined)
        registerPendingPlay('guild-1', 'user-1', run, 1000)

        jest.advanceTimersByTime(1001)
        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-1', 'vc-1'),
        )

        expect(run).not.toHaveBeenCalled()
    })

    it('keeps only the latest request per member', async () => {
        const first = jest.fn().mockResolvedValue(undefined)
        const second = jest.fn().mockResolvedValue(undefined)
        registerPendingPlay('guild-1', 'user-1', first)
        registerPendingPlay('guild-1', 'user-1', second)

        await handlePendingPlayVoiceJoin(
            { channelId: null },
            joinState('user-1', 'vc-1'),
        )

        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
    })

    it('logs instead of throwing when the play fails', async () => {
        registerPendingPlay(
            'guild-1',
            'user-1',
            jest.fn().mockRejectedValue(new Error('boom')),
        )

        await expect(
            handlePendingPlayVoiceJoin(
                { channelId: null },
                joinState('user-1', 'vc-1'),
            ),
        ).resolves.toBe(true)
    })
})

describe('hasPendingPlayInGuild', () => {
    it('is true while any member waits and while the replay runs', async () => {
        let finish: () => void = () => undefined
        registerPendingPlay(
            'guild-p',
            'member-a',
            () => new Promise<void>((resolve) => (finish = resolve)),
        )
        expect(hasPendingPlayInGuild('guild-p')).toBe(true)
        expect(hasPendingPlayInGuild('guild-other')).toBe(false)

        const running = handlePendingPlayVoiceJoin(
            { channelId: null },
            {
                id: 'member-a',
                channelId: 'vc',
                guild: { id: 'guild-p' },
                member: { user: { bot: false } },
            },
        )
        expect(hasPendingPlayInGuild('guild-p')).toBe(true)
        finish()
        await running
        expect(hasPendingPlayInGuild('guild-p')).toBe(false)
    })
})

describe('asReplayInteraction', () => {
    function makeSpentInteraction() {
        const followUpMessage = { id: 'follow-1' }
        return {
            deferred: true,
            replied: false,
            commandName: 'play',
            options: {
                getString(this: unknown, name: string) {
                    return name === 'query' ? 'song' : null
                },
            },
            followUp: jest.fn().mockResolvedValue(followUpMessage),
            editReply: jest.fn().mockResolvedValue(followUpMessage),
            fetchReply: jest.fn().mockResolvedValue(followUpMessage),
            deferReply: jest.fn(),
        }
    }

    it('turns the defer into a public follow-up and edits that follow-up', async () => {
        const original = makeSpentInteraction()
        const replay = asReplayInteraction(
            original as unknown as ChatInputCommandInteraction,
            'starting',
        )

        expect(replay.deferred).toBe(false)
        expect(replay.replied).toBe(false)
        await replay.deferReply()
        expect(replay.deferred).toBe(true)
        expect(original.followUp).toHaveBeenCalledWith({
            content: 'starting',
        })
        expect(original.deferReply).not.toHaveBeenCalled()

        await replay.editReply(partial({ content: 'now playing', flags: 64 }))
        expect(original.editReply).toHaveBeenCalledWith({
            content: 'now playing',
            message: { id: 'follow-1' },
        })

        await replay.fetchReply()
        expect(original.fetchReply).toHaveBeenCalledWith('follow-1')
    })

    it('passes everything else through to the original interaction', () => {
        const original = makeSpentInteraction()
        const replay = asReplayInteraction(
            original as unknown as ChatInputCommandInteraction,
            'starting',
        )

        expect(replay.commandName).toBe('play')
        expect(replay.options.getString('query')).toBe('song')
    })

    it('posts the follow-up first when edited before any defer', async () => {
        const original = makeSpentInteraction()
        const replay = asReplayInteraction(
            original as unknown as ChatInputCommandInteraction,
            'starting',
        )

        await replay.editReply('hi')

        expect(original.followUp).toHaveBeenCalledTimes(1)
        expect(original.editReply).toHaveBeenCalledWith({
            content: 'hi',
            message: { id: 'follow-1' },
        })
    })
})
