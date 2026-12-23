import {
    ChannelType,
    PermissionFlagsBits,
    PermissionsBitField,
    type VoiceBasedChannel,
} from 'discord.js'
import type { GuildQueue } from 'discord-player'

const infoLogMock = jest.fn()
const clearStatusMock = jest.fn(async (_queue: unknown) => undefined)

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
}))
jest.mock('./voiceChannelStatusService', () => ({
    clearStatusBeforeLeaving: (queue: unknown) => clearStatusMock(queue),
}))

import { followToVoice } from './followToVoice'

type Member = { user: { bot: boolean } }
const person: Member = { user: { bot: false } }
const bot: Member = { user: { bot: true } }

function channel(
    id: string,
    members: Member[],
    options: { full?: boolean } = {},
) {
    return {
        id,
        type: ChannelType.GuildVoice,
        full: options.full ?? false,
        members,
        permissionsFor: () =>
            new PermissionsBitField([
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.Connect,
                PermissionFlagsBits.Speak,
            ]),
    }
}

const asChannel = (value: unknown) => value as VoiceBasedChannel

function sessionIn(from: ReturnType<typeof channel> | null) {
    const rejoin = jest.fn((_config: unknown) => true)
    const queue = {
        deleted: false,
        guild: {
            id: 'guild-1',
            members: { me: { id: 'bot', voice: { channelId: from?.id } } },
        },
        channel: from,
        connection: {
            joinConfig: { channelId: from?.id, selfDeaf: true },
            rejoin,
        },
    }
    return { queue, rejoin, asQueue: queue as unknown as GuildQueue }
}

describe('followToVoice', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearStatusMock.mockImplementation(async () => undefined)
    })

    it('moves a session left alone to the channel of the member', async () => {
        const { queue, rejoin, asQueue } = sessionIn(channel('old', [bot]))
        const target = channel('new', [person])
        // discord-player reads queue.channel when Discord confirms the move.
        rejoin.mockImplementation(() => queue.channel === target)

        await expect(followToVoice(asQueue, asChannel(target))).resolves.toBe(
            true,
        )

        expect(rejoin).toHaveBeenCalledWith({
            channelId: 'new',
            selfDeaf: true,
        })
        expect(queue.channel).toBe(target)
        expect(clearStatusMock).toHaveBeenCalledWith(queue)
    })

    it('stays while people are listening', async () => {
        const { rejoin, asQueue } = sessionIn(channel('old', [bot, person]))

        await expect(
            followToVoice(asQueue, asChannel(channel('new', [person]))),
        ).resolves.toBe(false)
        expect(rejoin).not.toHaveBeenCalled()
        expect(clearStatusMock).not.toHaveBeenCalled()
    })

    it('stays when someone comes back while the status is cleared', async () => {
        const old = channel('old', [bot])
        const { rejoin, asQueue } = sessionIn(old)
        clearStatusMock.mockImplementation(async () => {
            old.members.push(person)
            return undefined
        })

        await expect(
            followToVoice(asQueue, asChannel(channel('new', [person]))),
        ).resolves.toBe(false)
        expect(rejoin).not.toHaveBeenCalled()
    })

    it('does nothing in the same channel', async () => {
        const { rejoin, asQueue } = sessionIn(channel('old', []))

        await expect(
            followToVoice(asQueue, asChannel(channel('old', []))),
        ).resolves.toBe(false)
        expect(rejoin).not.toHaveBeenCalled()
    })

    it('stays when Discord would not let it into the new channel', async () => {
        const { rejoin, asQueue } = sessionIn(channel('old', [bot]))
        const full = channel('new', [person], { full: true })

        await expect(followToVoice(asQueue, asChannel(full))).resolves.toBe(
            false,
        )
        expect(rejoin).not.toHaveBeenCalled()
    })

    it('keeps the old channel when the move cannot be sent', async () => {
        const old = channel('old', [bot])
        const { queue, rejoin, asQueue } = sessionIn(old)
        rejoin.mockReturnValue(false)

        await expect(
            followToVoice(asQueue, asChannel(channel('new', [person]))),
        ).resolves.toBe(false)
        expect(queue.channel).toBe(old)
        expect(infoLogMock).not.toHaveBeenCalled()
    })

    it('does nothing without a session in voice', async () => {
        const target = asChannel(channel('new', [person]))

        await expect(followToVoice(null, target)).resolves.toBe(false)
        await expect(
            followToVoice(sessionIn(null).asQueue, target),
        ).resolves.toBe(false)
    })
})
