const callOrder: string[] = []

jest.mock('./watchdog', () => ({
    musicWatchdogService: {
        markIntentionalStop: (guildId: string) =>
            callOrder.push(`intentional:${guildId}`),
    },
}))

jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        deleteSnapshot: async (guildId: string) => {
            callOrder.push(`deleteSnapshot:${guildId}`)
        },
    },
}))

jest.mock('../musicRecommendation/autoplay/replenisher', () => ({
    clearSessionMoodCache: (guildId: string) =>
        callOrder.push(`mood:${guildId}`),
}))

jest.mock('./leaveNotice', () => ({
    disarmEndLeaveNotice: (guildId: string) =>
        callOrder.push(`disarm:${guildId}`),
}))

import { prepareIntentionalStop } from './intentionalStop'

describe('prepareIntentionalStop', () => {
    beforeEach(() => {
        callOrder.length = 0
    })

    it('flags the stop before dropping the snapshot, so a queueDelete in between does not save a new one', async () => {
        await prepareIntentionalStop('guild-1')

        expect(callOrder).toEqual([
            'intentional:guild-1',
            'disarm:guild-1',
            'deleteSnapshot:guild-1',
            'mood:guild-1',
        ])
    })
})
