import {
    RECAP_PLAN,
    recapTopic,
    serverMoment,
    type RecapPlan,
} from './recapAgenda'

const DAY = 24 * 60 * 60 * 1000
const SUNDAY = '2027-01-10T18:00:00.000Z'

describe('serverMoment', () => {
    const closes = Date.parse(SUNDAY)

    it('calls the Lucky’s first two weeks in a server arriving', () => {
        expect(
            serverMoment({ to: SUNDAY, plays: 40, joinedAt: closes - 3 * DAY }),
        ).toBe('arriving')
        expect(
            serverMoment({
                to: SUNDAY,
                plays: 40,
                previousPlays: 40,
                joinedAt: closes - 14 * DAY,
            }),
        ).toBe('steady')
    })

    it('reads growing and cooling from the week before', () => {
        expect(serverMoment({ to: SUNDAY, plays: 60, previousPlays: 50 })).toBe(
            'growing',
        )
        expect(serverMoment({ to: SUNDAY, plays: 35, previousPlays: 50 })).toBe(
            'cooling',
        )
        expect(serverMoment({ to: SUNDAY, plays: 55, previousPlays: 50 })).toBe(
            'steady',
        )
    })

    it('does not read a trend off a near-silent or unknown week', () => {
        expect(serverMoment({ to: SUNDAY, plays: 40, previousPlays: 2 })).toBe(
            'steady',
        )
        expect(serverMoment({ to: SUNDAY, plays: 40 })).toBe('steady')
    })
})

describe('recapTopic', () => {
    const plan: RecapPlan = {
        news: [{ key: 'fresh', from: '2027-01-10T00:00:00.000Z' }],
        campaigns: [
            {
                from: '2027-01-15T00:00:00.000Z',
                until: '2027-01-20T00:00:00.000Z',
            },
        ],
    }

    it('gives a server that just got the Lucky a tip', () => {
        expect(recapTopic(SUNDAY, true, 'arriving', plan)).toEqual({
            topic: 'tip',
        })
    })

    it('asks a growing server to vote and invite', () => {
        expect(recapTopic(SUNDAY, true, 'growing', plan)).toEqual({
            topic: 'vote',
        })
    })

    it('gives a cooling server the latest news for four weeks', () => {
        expect(
            recapTopic('2027-01-31T18:00:00.000Z', true, 'cooling', plan),
        ).toEqual({ topic: 'news', newsKey: 'fresh' })
        expect(
            recapTopic('2027-02-07T18:00:00.000Z', true, 'cooling', plan),
        ).toEqual({ topic: 'ideas' })
    })

    it('gives a steady server the news in its first week only', () => {
        expect(recapTopic(SUNDAY, true, 'steady', plan)).toEqual({
            topic: 'news',
            newsKey: 'fresh',
        })
        expect(
            recapTopic('2027-01-24T18:00:00.000Z', true, 'steady', plan),
        ).toEqual({ topic: 'ideas' })
    })

    it('asks a steady server to vote while a campaign runs', () => {
        expect(
            recapTopic('2027-01-17T18:00:00.000Z', true, 'steady', plan),
        ).toEqual({ topic: 'vote' })
    })

    it('falls back to the vote when no idea is open', () => {
        expect(
            recapTopic('2027-01-24T18:00:00.000Z', false, 'steady', plan),
        ).toEqual({ topic: 'vote' })
        expect(recapTopic('not a date', true, 'steady', plan)).toEqual({
            topic: 'ideas',
        })
    })

    it('asks established servers for feedback once, after the December campaign', () => {
        const feedbackWeek = '2027-01-03T18:00:00.000Z'
        expect(recapTopic(feedbackWeek, true, 'steady')).toEqual({
            topic: 'feedback',
        })
        expect(recapTopic(feedbackWeek, true, 'growing')).toEqual({
            topic: 'feedback',
        })
        expect(recapTopic(feedbackWeek, true, 'cooling')).toEqual({
            topic: 'feedback',
        })
        expect(recapTopic(feedbackWeek, true, 'arriving')).toEqual({
            topic: 'tip',
        })
        expect(recapTopic('2026-12-27T18:00:00.000Z', true)).toEqual({
            topic: 'vote',
        })
        expect(recapTopic('2027-01-10T18:00:00.000Z', true)).toEqual({
            topic: 'ideas',
        })
    })

    it('follows the December plan', () => {
        expect(recapTopic('2026-12-13T18:00:00.000Z', true)).toEqual({
            topic: 'news',
            newsKey: 'seamlessUpdates',
        })
        expect(recapTopic('2026-12-20T18:00:00.000Z', true)).toEqual({
            topic: 'vote',
        })
        expect(recapTopic('2026-12-27T18:00:00.000Z', true, 'cooling')).toEqual(
            { topic: 'news', newsKey: 'seamlessUpdates' },
        )
        expect(RECAP_PLAN.campaigns.length).toBeGreaterThan(0)
    })
})
