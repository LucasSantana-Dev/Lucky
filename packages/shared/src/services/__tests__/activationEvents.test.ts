import { describe, expect, it, jest, beforeEach } from '@jest/globals'

const mockCreate = jest.fn() as jest.MockedFunction<
    (...args: any[]) => Promise<any>
>
const mockCreateMany =
    jest.fn<
        (q: {
            data: { sessionEndKey: string; reason: string }
            skipDuplicates: boolean
        }) => Promise<{ count: number }>
    >()
const mockUpdateMany = jest.fn<
    (q: {
        where: {
            sessionEndKey: string
            kind: string
            guildDiscordId: string
            OR: { reason: string | { startsWith: string } }[]
        }
        data: { reason: string }
    }) => Promise<unknown>
>()
const mockWarnLog = jest.fn()
let mockClientThrows = false

jest.mock('../../utils/database/prismaClient', () => ({
    getPrismaClient: () => {
        if (mockClientThrows) throw new Error('no client')
        return {
            activationEvent: {
                create: mockCreate,
                createMany: mockCreateMany,
                updateMany: mockUpdateMany,
            },
        }
    },
}))
jest.mock('../../utils/general/log', () => ({
    warnLog: (...args: unknown[]) => mockWarnLog(...args),
}))

import { recordActivationEvent, persistSessionEnd } from '../activationEvents'

const GUILD = '123456789012345678'

describe('recordActivationEvent', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockClientThrows = false
        mockCreate.mockResolvedValue({})
    })

    it.each(['stop', 'restart:no_humans'])(
        'counts one insert with %s first and gives stop precedence',
        async (first) => {
            const rows = new Map<string, string>()
            mockCreateMany.mockImplementation(
                async ({ data, skipDuplicates }) => {
                    if (skipDuplicates && rows.has(data.sessionEndKey))
                        return { count: 0 }
                    rows.set(data.sessionEndKey, data.reason)
                    return { count: 1 }
                },
            )
            mockUpdateMany.mockImplementation(async ({ where, data }) => {
                if (!rows.get(where.sessionEndKey)?.startsWith('restart'))
                    return { count: 0 }
                rows.set(where.sessionEndKey, data.reason)
                return { count: 1 }
            })
            const other = first === 'stop' ? 'restart:no_humans' : 'stop'
            const results = await Promise.all(
                [first, other, first].map((reason) =>
                    persistSessionEnd(GUILD, reason, 'key-one'),
                ),
            )
            expect(results).toEqual([
                'inserted',
                first === 'stop' ? 'duplicate' : 'corrected',
                'duplicate',
            ])
            expect(rows.get('key-one')).toBe('stop')
            expect(mockUpdateMany).toHaveBeenCalledWith({
                where: {
                    sessionEndKey: 'key-one',
                    guildDiscordId: GUILD,
                    kind: 'session_ended',
                    OR: [
                        { reason: 'restart' },
                        { reason: { startsWith: 'restart:' } },
                    ],
                },
                data: { reason: 'stop' },
            })
            await expect(
                persistSessionEnd(GUILD, 'stop', 'key-two'),
            ).resolves.toBe('inserted')
            expect(rows.size).toBe(2)
        },
    )

    it('distinguishes a failed session write from a duplicate without logging arguments', async () => {
        mockCreateMany.mockRejectedValueOnce(new Error('private key'))
        await expect(persistSessionEnd(GUILD, 'stop', 'key-one')).resolves.toBe(
            'write_error',
        )
        expect(mockWarnLog).not.toHaveBeenCalled()
    })

    it('writes a row for a snowflake guild id', async () => {
        await expect(
            recordActivationEvent(GUILD, 'station_click', 'started'),
        ).resolves.toBe(true)
        expect(mockCreate).toHaveBeenCalledWith({
            data: {
                guildDiscordId: GUILD,
                kind: 'station_click',
                reason: 'started',
            },
        })
    })

    it('stores a null reason when none is given', async () => {
        await recordActivationEvent(GUILD, 'recap_auto_enabled')
        expect(mockCreate.mock.calls[0][0].data.reason).toBeNull()
    })

    it.each(['unknown', '123', '', 42, null, undefined])(
        'writes nothing for invalid guild id %p',
        async (bad) => {
            await expect(
                recordActivationEvent(bad, 'onboarding_delivered'),
            ).resolves.toBe(false)
            expect(mockCreate).not.toHaveBeenCalled()
        },
    )

    it('swallows an insert failure and logs a warning', async () => {
        mockCreate.mockRejectedValue(new Error('db down'))
        await expect(
            recordActivationEvent(GUILD, 'onboarding_failed', 'x'),
        ).resolves.toBe(false)
        expect(mockWarnLog).toHaveBeenCalledTimes(1)
    })

    it('still resolves false when warnLog itself throws', async () => {
        mockCreate.mockRejectedValue(new Error('db down'))
        mockWarnLog.mockImplementationOnce(() => {
            throw new Error('log down')
        })
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
        await expect(
            recordActivationEvent(GUILD, 'onboarding_failed'),
        ).resolves.toBe(false)
        expect(spy).toHaveBeenCalledWith(
            'activation event log failed',
            expect.any(Error),
        )
        spy.mockRestore()
    })

    it('returns false when the prisma client itself throws', async () => {
        mockClientThrows = true
        await expect(
            recordActivationEvent(GUILD, 'onboarding_delivered'),
        ).resolves.toBe(false)
        expect(mockWarnLog).toHaveBeenCalledTimes(1)
    })
})
