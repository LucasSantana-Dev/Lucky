const memberMayControlMusicMock = jest.fn()

jest.mock('../../utils/command/commandValidations', () => ({
    memberMayControlMusic: (...args: unknown[]) =>
        memberMayControlMusicMock(...args),
}))

import { PermissionFlagsBits } from 'discord.js'
import { mayControlMusic } from './djGate'

function command(type: string) {
    return {
        id: 'cmd-1',
        guildId: 'guild-1',
        userId: 'user-1',
        type,
        timestamp: 0,
    } as any
}

function client(member: unknown, fetched: unknown = null) {
    return {
        guilds: {
            cache: new Map([
                [
                    'guild-1',
                    {
                        members: {
                            cache: new Map(member ? [['user-1', member]] : []),
                            fetch: jest.fn(async () => {
                                if (fetched instanceof Error) throw fetched
                                if (!fetched)
                                    throw Object.assign(
                                        new Error('Unknown Member'),
                                        { code: 10007 },
                                    )
                                return fetched
                            }),
                        },
                    },
                ],
            ]),
        },
    } as any
}

function member(manages: boolean) {
    return {
        permissions: {
            has: (flag: bigint) =>
                manages && flag === PermissionFlagsBits.ManageGuild,
        },
    }
}

describe('dashboard DJ gate', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        memberMayControlMusicMock.mockResolvedValue(false)
    })

    it.each(['get_state', 'track_vote', 'recap_channel', 'stay_connected'])(
        'leaves %s open without checking the role',
        async (type) => {
            await expect(
                mayControlMusic(client(member(false)), command(type)),
            ).resolves.toBe(true)
            expect(memberMayControlMusicMock).not.toHaveBeenCalled()
        },
    )

    it.each([
        'play',
        'pause',
        'resume',
        'skip',
        'previous',
        'stop',
        'volume',
        'shuffle',
        'repeat',
        'seek',
        'queue_move',
        'queue_remove',
        'queue_clear',
        'import_playlist',
    ])('checks the DJ role for %s', async (type) => {
        const dashboardUser = member(false)
        await expect(
            mayControlMusic(client(dashboardUser), command(type)),
        ).resolves.toBe(false)
        expect(memberMayControlMusicMock).toHaveBeenCalledWith(
            dashboardUser,
            'guild-1',
            false,
        )
    })

    it('passes Manage Server through', async () => {
        memberMayControlMusicMock.mockResolvedValue(true)
        const manager = member(true)
        await mayControlMusic(client(manager), command('skip'))
        expect(memberMayControlMusicMock).toHaveBeenCalledWith(
            manager,
            'guild-1',
            true,
        )
    })

    it('fetches a member missing from the cache', async () => {
        const fetched = member(false)
        await mayControlMusic(client(null, fetched), command('skip'))
        expect(memberMayControlMusicMock).toHaveBeenCalledWith(
            fetched,
            'guild-1',
            false,
        )
    })

    it('checks with no member when the user left the server', async () => {
        await mayControlMusic(client(null), command('skip'))
        expect(memberMayControlMusicMock).toHaveBeenCalledWith(
            null,
            'guild-1',
            false,
        )
    })

    it('lets other Discord errors surface instead of refusing as non-DJ', async () => {
        const outage = new Error('Service Unavailable')
        await expect(
            mayControlMusic(client(null, outage), command('skip')),
        ).rejects.toBe(outage)
        expect(memberMayControlMusicMock).not.toHaveBeenCalled()
    })
})
