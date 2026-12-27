import type { Guild } from 'discord.js'
import type { Track } from 'discord-player'
import { getPrismaClient } from '@lucky/shared/utils'
import { registry } from './prometheus'
import {
    recordGuildJoin,
    recordGuildLeave,
} from '../../services/guildMembershipService'
import {
    beginRequest,
    bindTracks,
    observeStart,
} from '../../services/musicManagement/playRequestEvidence'

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: jest.fn(),
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    infoLog: jest.fn(),
}))

const transaction = jest.fn()
const write = jest.fn()
const name = 'lucky_bot_cohort_writes_total'
const samples = async () =>
    (await registry.getSingleMetric(name)?.get())?.values

beforeEach(() => {
    registry.resetMetrics()
    transaction.mockReset().mockResolvedValue([])
    write.mockReset().mockResolvedValue(1)
    jest.mocked(getPrismaClient).mockReturnValue({
        guild: { upsert: jest.fn(), updateMany: jest.fn() },
        guildMembershipEvent: { create: jest.fn() },
        $transaction: transaction,
        $executeRaw: write,
    } as never)
})

it.each(['join', 'leave'])(
    'counts one outcome per settled %s transaction',
    async (stage) => {
        const persist = () =>
            stage === 'join'
                ? recordGuildJoin({ id: 'synthetic', name: 'private' } as Guild)
                : recordGuildLeave('synthetic', 'private')
        const pending = persist()
        expect(await samples()).toEqual([])
        await pending
        transaction.mockRejectedValueOnce(new Error('offline'))
        await expect(persist()).resolves.toBeUndefined()
        expect(await samples()).toEqual([
            { labels: { stage, outcome: 'written' }, value: 1 },
            { labels: { stage, outcome: 'failed' }, value: 1 },
        ])
    },
)

it.each([
    [1, 'written'],
    [0, 'unchanged'],
    [null, 'failed'],
] as const)(
    'records a single request and start outcome for row count %s',
    async (rows, outcome) => {
        if (rows === null) write.mockRejectedValue(new Error('offline'))
        else write.mockResolvedValue(rows)
        const owner = {}
        const track = {} as Track
        const automatic = { metadata: { isAutoplay: true } } as unknown as Track
        beginRequest(owner, 'synthetic', 'web_play', 100)
        bindTracks(owner, [automatic, track])
        await observeStart('synthetic', automatic, false, 120)
        await observeStart('synthetic', track, false, 150)
        await observeStart('synthetic', track, false, 180)
        expect(write).toHaveBeenCalledTimes(2)
        expect(await samples()).toEqual([
            { labels: { stage: 'request', outcome }, value: 1 },
            { labels: { stage: 'start', outcome }, value: 1 },
        ])
    },
)

it('counts client initialization failures while preserving the original rejection', async () => {
    const failure = new Error('unavailable')
    jest.mocked(getPrismaClient).mockImplementationOnce(() => {
        throw failure
    })
    await expect(recordGuildLeave('synthetic')).rejects.toBe(failure)
    expect(await samples()).toEqual([
        { labels: { stage: 'leave', outcome: 'failed' }, value: 1 },
    ])
})
