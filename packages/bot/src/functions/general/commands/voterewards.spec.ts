import { partial } from '../../../../tests/utils/partial.js'
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

jest.mock('@lucky/shared/constants', () => ({
    COLOR: {
        INFO_GREEN: 0x22c55e,
        LUCKY_PURPLE: 0x7c3aed,
    },
    TOP_GG_VOTE_URL: 'https://top.gg/bot/962198089161134131/vote',
}))

const interactionReply = jest.fn() as jest.MockedFunction<
    (args: { interaction: unknown; content: unknown }) => Promise<void>
>
jest.mock('../../../utils/general/interactionReply.js', () => ({
    interactionReply,
}))

import voterewardsCommand from './voterewards.js'
import {
    asInteraction,
    createMockClient,
} from '../../../../tests/utils/command/fixtures.js'

function makeInteraction() {
    return {
        user: { id: 'u1', tag: 'alice#0000' },
        deferReply: jest.fn().mockResolvedValue(undefined),
    }
}

const realFetch = global.fetch

beforeEach(() => {
    interactionReply.mockClear().mockResolvedValue(undefined)
    delete process.env.WEBAPP_BACKEND_URL
    delete process.env.LUCKY_NOTIFY_API_KEY
    // Deterministic backend: every nominal test gets a valid VoteState without
    // touching the network (previously hit http://localhost:3000 for real).
    global.fetch = partial<typeof fetch>(
        jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                hasVoted: false,
                streak: 10,
                nextVoteInSeconds: 43200,
            }),
        }),
    )
})

afterEach(() => {
    global.fetch = realFetch
})

describe('/voterewards', () => {
    test('sends response with vote info', async () => {
        process.env.WEBAPP_BACKEND_URL = 'http://localhost:3000'
        process.env.LUCKY_NOTIFY_API_KEY = 'test-key'

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('includes tiers in response', async () => {
        process.env.WEBAPP_BACKEND_URL = 'http://localhost:3000'
        process.env.LUCKY_NOTIFY_API_KEY = 'test-key'

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: { embeds?: Array<unknown> }
        }
        expect(Array.isArray(call.content.embeds)).toBe(true)
    })

    test('includes vote URL link', async () => {
        process.env.WEBAPP_BACKEND_URL = 'http://localhost:3000'
        process.env.LUCKY_NOTIFY_API_KEY = 'test-key'

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: { embeds?: Array<{ description?: string }> }
        }
        const embed = call.content.embeds?.[0] as any
        expect(embed?.description).toContain('top.gg')
    })

    test('handles missing backend config gracefully', async () => {
        delete process.env.WEBAPP_BACKEND_URL
        delete process.env.LUCKY_NOTIFY_API_KEY

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('handles API errors gracefully', async () => {
        process.env.WEBAPP_BACKEND_URL = 'http://localhost:3000'
        process.env.LUCKY_NOTIFY_API_KEY = 'test-key'

        const interaction = asInteraction(makeInteraction())

        // Simulate network error by overriding fetch
        global.fetch = jest
            .fn()
            .mockRejectedValueOnce(new Error('Network error'))

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    // Every claim the old tier table made; none may come back.
    const REMOVED_PERK_PROMISES =
        /perk|autoplay weighting|early access|dashboard badge|priority support/i

    test('no perk text in description when vote state is returned', async () => {
        process.env.WEBAPP_BACKEND_URL = 'http://localhost:3000'
        process.env.LUCKY_NOTIFY_API_KEY = 'test-key'

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: { embeds?: Array<{ description?: string }> }
        }
        const embed = call.content.embeds?.[0] as { description?: string }
        expect(embed?.description).not.toMatch(REMOVED_PERK_PROMISES)
    })

    test('no perk text in fallback embed when backend is unavailable', async () => {
        delete process.env.WEBAPP_BACKEND_URL
        delete process.env.LUCKY_NOTIFY_API_KEY

        const interaction = asInteraction(makeInteraction())

        await voterewardsCommand.execute({
            client: createMockClient({}),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: { embeds?: Array<{ description?: string }> }
        }
        const embed = call.content.embeds?.[0] as { description?: string }
        expect(embed?.description).not.toMatch(REMOVED_PERK_PROMISES)
    })
})
