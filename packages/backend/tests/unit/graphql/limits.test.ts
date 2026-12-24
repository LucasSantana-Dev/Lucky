import { describe, expect, test } from '@jest/globals'
import { buildSchema, parse, validate } from 'graphql'
import { queryLimitsRule } from '../../../src/graphql/limits'
import { typeDefs } from '../../../src/graphql/schema'

const schema = buildSchema(typeDefs)

function check(query: string) {
    return validate(schema, parse(query), [queryLimitsRule]).map((error) => ({
        message: error.message,
        code: error.extensions.code,
    }))
}

// One field under `guilds` plus `count - 1` fields inside it.
const selections = (count: number) => `guilds { ${'id '.repeat(count - 1)}}`

const tooManyNodes = {
    message: 'Query exceeds limits: nodes 501/500',
    code: 'QUERY_TOO_COMPLEX',
}

describe('GraphQL node limit', () => {
    test('accepts a query with exactly the maximum number of nodes', () => {
        expect(check(`{ ${selections(500)} }`)).toEqual([])
    })

    test('stops counting at the limit when fragments multiply the selections', () => {
        const levels = 12
        const fragments = Array.from(
            { length: levels },
            (_, i) => `fragment F${i} on Guild { ...F${i + 1} ...F${i + 1} }`,
        )

        const errors = check(
            `{ guilds { ...F0 } }
             ${fragments.join('\n')}
             fragment F${levels} on Guild { id }`,
        )

        expect(errors).toEqual([tooManyNodes])
    })

    // 1 field, then 250 selections that each hold 1 field: 501 nodes, of which
    // 251 are fields.
    test.each([
        ['inline fragments', `{ guilds { ${'... { id } '.repeat(250)}} }`],
        [
            'fragment spreads',
            `{ guilds { ${'...F '.repeat(250)}} } fragment F on Guild { id }`,
        ],
    ])('counts %s as nodes', (_name, query) => {
        expect(check(query)).toEqual([tooManyNodes])
    })

    test('shares the node budget between the operations of a document', () => {
        const errors = check(
            `query A { ${selections(300)} } query B { ${selections(300)} }`,
        )

        expect(errors).toEqual([tooManyNodes])
    })
})
