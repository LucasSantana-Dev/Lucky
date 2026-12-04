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
                                if (!fetched) throw new Error('unknown member')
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

    it.each(['skip', 'queue_move', 'queue_remove', 'queue_clear', 'play'])(
        'checks the DJ role for %s',
        async (type) => {
            const dashboardUser = member(false)
            await expect(
                mayControlMusic(client(dashboardUser), command(type)),
            ).resolves.toBe(false)
            expect(memberMayControlMusicMock).toHaveBeenCalledWith(
                dashboardUser,
                'guild-1',
                false,
            )
        },
    )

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
})
