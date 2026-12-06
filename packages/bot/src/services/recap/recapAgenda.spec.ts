import { RECAP_AGENDA, recapTopic } from './recapAgenda'

describe('recapTopic', () => {
    it('follows the calendar on the weeks it names', () => {
        expect(recapTopic('2026-12-13T18:00:00.000Z', true)).toEqual({
            topic: 'news',
            newsKey: 'seamlessUpdates',
        })
        expect(recapTopic('2026-12-20T18:00:00.000Z', true)).toEqual({
            topic: 'vote',
        })
    })

    it('falls back to the ideas, or to the vote when none are open', () => {
        expect(recapTopic('2027-01-03T18:00:00.000Z', true)).toEqual({
            topic: 'ideas',
        })
        expect(recapTopic('2027-01-03T18:00:00.000Z', false)).toEqual({
            topic: 'vote',
        })
        expect(recapTopic('not a date', true)).toEqual({ topic: 'ideas' })
    })

    it('never plans ideas for a week without any', () => {
        const agenda = [
            {
                from: '2027-01-10T00:00:00.000Z',
                until: '2027-01-11T00:00:00.000Z',
                topic: 'ideas' as const,
            },
        ]
        expect(recapTopic('2027-01-10T18:00:00.000Z', false, agenda)).toEqual({
            topic: 'vote',
        })
    })

    it('has one entry per week at most', () => {
        const starts = RECAP_AGENDA.map((e) => e.from)
        expect(new Set(starts).size).toBe(starts.length)
    })
})
