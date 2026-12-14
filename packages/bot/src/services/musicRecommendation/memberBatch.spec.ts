import { createMemberBatcher } from './memberBatch'

describe('createMemberBatcher', () => {
    it('answers requests made in the same tick with one load', async () => {
        const load = jest.fn(async (ids: string[]) =>
            Object.fromEntries(ids.map((id) => [id, `rows-of-${id}`])),
        )
        const get = createMemberBatcher<string, Record<string, string>, string>(
            {
                keyOf: () => 'guild-1',
                load,
                pick: (rows, id) => rows[id],
            },
        )

        const results = await Promise.all(['a', 'b', 'c'].map(get))

        expect(results).toEqual(['rows-of-a', 'rows-of-b', 'rows-of-c'])
        expect(load).toHaveBeenCalledTimes(1)
        expect(load).toHaveBeenCalledWith(['a', 'b', 'c'])
    })

    it('loads separate keys and later ticks separately', async () => {
        const load = jest.fn(async (requests: string[]) => requests)
        const get = createMemberBatcher<string, string[], number>({
            keyOf: (request) => request.split(':')[0],
            load,
            pick: (rows) => rows.length,
        })

        await Promise.all([get('g1:a'), get('g2:b'), get('g1:c')])
        await get('g1:d')

        expect(load.mock.calls).toEqual([
            [['g1:a', 'g1:c']],
            [['g2:b']],
            [['g1:d']],
        ])
    })

    it('rejects every waiter when the load throws before returning a promise', async () => {
        const get = createMemberBatcher<string, never, string>({
            keyOf: () => 'k',
            load: (() => {
                throw new Error('sync throw')
            }) as never,
            pick: () => 'never',
        })

        const results = await Promise.allSettled([get('a'), get('b')])

        expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    })

    it('rejects every waiter when the load fails', async () => {
        const get = createMemberBatcher<string, never, string>({
            keyOf: () => 'k',
            load: async () => {
                throw new Error('db down')
            },
            pick: () => 'never',
        })

        const results = await Promise.allSettled([get('a'), get('b')])

        expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    })
})
