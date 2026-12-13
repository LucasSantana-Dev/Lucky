import { partial } from '../../tests/utils/partial.js'
import { asFixture } from '../../tests/utils/services/serviceFixtures.js'
const parseURLMock = jest.fn()
const debugLogMock = jest.fn()
const errorLogMock = jest.fn()
const infoLogMock = jest.fn()
const warnLogMock = jest.fn()
const featureToggleMock = jest.fn()
const findUniqueMock = jest.fn()
const createMock = jest.fn()
const subFindManyMock = jest.fn()
const subFindUniqueMock = jest.fn()
const subCreateMock = jest.fn()
const subUpdateMock = jest.fn()

jest.mock(
    'rss-parser',
    () =>
        function Parser() {
            return { parseURL: (...args: unknown[]) => parseURLMock(...args) }
        },
)

jest.mock('@lucky/shared/utils', () => ({
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: {
        isEnabled: (...args: unknown[]) => featureToggleMock(...args),
    },
}))

jest.mock('@lucky/shared/utils/database/prismaClient', () => ({
    getPrismaClient: () => ({
        rssDiscoveredGuide: {
            findUnique: (...args: unknown[]) => findUniqueMock(...args),
            create: (...args: unknown[]) => createMock(...args),
        },
        rssFeedSubscription: {
            findMany: (...args: unknown[]) => subFindManyMock(...args),
            findUnique: (...args: unknown[]) => subFindUniqueMock(...args),
            create: (...args: unknown[]) => subCreateMock(...args),
            update: (...args: unknown[]) => subUpdateMock(...args),
        },
    }),
}))

import { startRssBridgeService, stopRssBridgeService } from './RssBridgeService'

const makeChannel = (overrides: Record<string, unknown> = {}) => ({
    isTextBased: () => true,
    send: jest.fn().mockResolvedValue(undefined as never),
    ...overrides,
})

const makeClient = (channel: unknown = makeChannel()) => ({
    channels: {
        fetch: jest.fn().mockResolvedValue(partial(channel)),
    },
})

const makeFeedItem = (overrides: Record<string, unknown> = {}) => ({
    title: 'Guide Title',
    link: 'https://criativaria.com.br/guias/my-guide',
    description: 'Short description',
    ...overrides,
})

beforeEach(() => {
    parseURLMock.mockReset()
    debugLogMock.mockReset()
    errorLogMock.mockReset()
    infoLogMock.mockReset()
    warnLogMock.mockReset()
    featureToggleMock.mockReset()
    findUniqueMock.mockReset()
    createMock.mockReset()

    featureToggleMock.mockResolvedValue(true)
    findUniqueMock.mockResolvedValue(null)
    createMock.mockResolvedValue({
        slug: 'guild-1:my-guide',
        title: 'Guide Title',
    })
    subFindManyMock.mockReset()
    subFindUniqueMock.mockReset()
    subCreateMock.mockReset()
    subUpdateMock.mockReset()
    subFindUniqueMock.mockResolvedValue({ id: 'sub-1' })
    subUpdateMock.mockResolvedValue({})
    subFindManyMock.mockResolvedValue([
        {
            id: 'sub-1',
            guildId: 'guild-1',
            feedUrl: 'https://criativaria.com.br/rss.xml',
            channelId: 'channel-123',
            mentionRoleId: null,
            lastItemGuid: null,
            enabled: true,
            createdAt: new Date(),
            updatedAt: new Date(),
        },
    ])
})

afterEach(() => {
    stopRssBridgeService()
})

describe('startRssBridgeService', () => {
    it('returns early when feature flag disabled', async () => {
        featureToggleMock.mockResolvedValue(false)
        await startRssBridgeService(asFixture(makeClient()))

        expect(parseURLMock).not.toHaveBeenCalled()
        expect(errorLogMock).not.toHaveBeenCalled()
        expect(infoLogMock).not.toHaveBeenCalled()
    })

    it('debugLogs and skips polling when no subscriptions exist', async () => {
        subFindManyMock.mockResolvedValue([])
        await startRssBridgeService(asFixture(makeClient()))

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('No RSS feed subscriptions'),
            }),
        )
        expect(parseURLMock).not.toHaveBeenCalled()
    })

    it('errorLogs feed errors internally without failing startup', async () => {
        parseURLMock.mockRejectedValue(partial(new Error('network error')))
        await startRssBridgeService(asFixture(makeClient()))

        // pollRssFeed has its own try-catch — error is swallowed there, not at startup
        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Error polling RSS feed' }),
        )
        // Startup succeeds despite the poll error (infoLog still fires)
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('started'),
            }),
        )
    })

    it('logs startup message and begins polling on happy path', async () => {
        parseURLMock.mockResolvedValue(partial({ items: [] }))
        await startRssBridgeService(asFixture(makeClient()))

        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('started'),
            }),
        )
        expect(parseURLMock).toHaveBeenCalledTimes(1)
    })
})

describe('stopRssBridgeService', () => {
    it('is a no-op when no interval is running', () => {
        expect(() => stopRssBridgeService()).not.toThrow()
        expect(infoLogMock).not.toHaveBeenCalled()
    })

    it('clears the interval and logs when service is running', async () => {
        parseURLMock.mockResolvedValue(partial({ items: [] }))
        await startRssBridgeService(asFixture(makeClient()))
        infoLogMock.mockClear()

        stopRssBridgeService()

        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('stopped'),
            }),
        )
    })

    it('is a no-op when called twice', async () => {
        parseURLMock.mockResolvedValue(partial({ items: [] }))
        await startRssBridgeService(asFixture(makeClient()))
        stopRssBridgeService()
        infoLogMock.mockClear()

        stopRssBridgeService()

        expect(infoLogMock).not.toHaveBeenCalled()
    })
})

describe('RSS feed polling', () => {
    it('debugLogs and returns when feed has no items', async () => {
        parseURLMock.mockResolvedValue(partial({ items: [] }))
        await startRssBridgeService(asFixture(makeClient()))

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('No items'),
            }),
        )
        expect(findUniqueMock).not.toHaveBeenCalled()
    })

    it('errorLogs when channel is not text-based', async () => {
        const nonTextChannel = { isTextBased: () => false }
        parseURLMock.mockResolvedValue(partial({ items: [makeFeedItem()] }))
        await startRssBridgeService(asFixture(makeClient(nonTextChannel)))

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('not a text channel'),
            }),
        )
        expect(findUniqueMock).not.toHaveBeenCalled()
    })

    it('errorLogs when channel lacks send method', async () => {
        const channelNoSend = { isTextBased: () => true }
        parseURLMock.mockResolvedValue(partial({ items: [makeFeedItem()] }))
        await startRssBridgeService(asFixture(makeClient(channelNoSend)))

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('not a text channel'),
            }),
        )
    })

    it('debugLogs and skips items with no link or guid', async () => {
        parseURLMock.mockResolvedValue(
            partial({
                items: [makeFeedItem({ link: undefined, guid: undefined })],
            }),
        )
        await startRssBridgeService(asFixture(makeClient()))

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Could not extract GUID'),
            }),
        )
        expect(findUniqueMock).not.toHaveBeenCalled()
    })

    it('falls back to the raw link as dedup key for unparseable links', async () => {
        const channel = makeChannel()
        parseURLMock.mockResolvedValue(
            partial({
                items: [makeFeedItem({ link: 'not-a-url' })],
            }),
        )
        await startRssBridgeService(asFixture(makeClient(channel)))

        // Unparseable URL → extractSlug null → the raw link becomes the key
        expect(findUniqueMock).toHaveBeenCalledWith(
            expect.objectContaining({ where: { slug: 'not-a-url' } }),
        )
        expect(channel.send).toHaveBeenCalled()
    })

    it('debugLogs and skips items already in DB', async () => {
        findUniqueMock.mockResolvedValue({ slug: 'my-guide' })
        parseURLMock.mockResolvedValue(partial({ items: [makeFeedItem()] }))
        await startRssBridgeService(asFixture(makeClient()))

        expect(debugLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('already posted'),
            }),
        )
        expect(createMock).not.toHaveBeenCalled()
    })

    it('creates DB record and sends Discord embed for new item', async () => {
        const channel = makeChannel()
        parseURLMock.mockResolvedValue(partial({ items: [makeFeedItem()] }))
        await startRssBridgeService(asFixture(makeClient(channel)))

        expect(createMock).toHaveBeenCalledWith({
            data: { slug: 'guild-1:my-guide', title: 'Guide Title' },
        })
        expect(channel.send).toHaveBeenCalledWith(
            expect.objectContaining({
                embeds: expect.arrayContaining([
                    expect.objectContaining({
                        title: 'Guide Title',
                        url: 'https://criativaria.com.br/guias/my-guide',
                    }),
                ]),
            }),
        )
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('posted'),
            }),
        )
    })

    it('uses content when description is absent', async () => {
        const channel = makeChannel()
        parseURLMock.mockResolvedValue(
            partial({
                items: [
                    makeFeedItem({
                        description: undefined,
                        content: 'Content text',
                    }),
                ],
            }),
        )
        await startRssBridgeService(asFixture(makeClient(channel)))

        expect(channel.send).toHaveBeenCalledWith(
            expect.objectContaining({
                embeds: expect.arrayContaining([
                    expect.objectContaining({ description: 'Content text' }),
                ]),
            }),
        )
    })

    it('falls back to "Untitled" when item has no title', async () => {
        const channel = makeChannel()
        parseURLMock.mockResolvedValue(
            partial({
                items: [makeFeedItem({ title: undefined })],
            }),
        )
        await startRssBridgeService(asFixture(makeClient(channel)))

        expect(channel.send).toHaveBeenCalledWith(
            expect.objectContaining({
                embeds: expect.arrayContaining([
                    expect.objectContaining({ title: 'Untitled' }),
                ]),
            }),
        )
    })

    it('truncates description longer than 150 characters', async () => {
        const channel = makeChannel()
        const longDesc = 'A'.repeat(200)
        parseURLMock.mockResolvedValue(
            partial({
                items: [makeFeedItem({ description: longDesc })],
            }),
        )
        await startRssBridgeService(asFixture(makeClient(channel)))

        const embed = (channel.send as jest.Mock).mock.calls[0] as [
            { embeds: { description: string }[] },
        ]
        const description = embed[0].embeds[0].description
        expect(description.length).toBeLessThanOrEqual(150)
        expect(description.endsWith('…')).toBe(true)
    })

    it('does not truncate description 150 characters or shorter', async () => {
        const channel = makeChannel()
        const desc = 'B'.repeat(150)
        parseURLMock.mockResolvedValue(
            partial({
                items: [makeFeedItem({ description: desc })],
            }),
        )
        await startRssBridgeService(asFixture(makeClient(channel)))

        const embed = (channel.send as jest.Mock).mock.calls[0] as [
            { embeds: { description: string }[] },
        ]
        expect(embed[0].embeds[0].description).toBe(desc)
    })

    it('errorLogs per item when DB create fails and continues to next item', async () => {
        const channel = makeChannel()
        const item1 = makeFeedItem({
            link: 'https://criativaria.com.br/guias/guide-1',
        })
        const item2 = makeFeedItem({
            link: 'https://criativaria.com.br/guias/guide-2',
            title: 'Guide 2',
        })
        createMock
            .mockRejectedValueOnce(partial(new Error('DB error')))
            .mockResolvedValueOnce(partial({ slug: 'guide-2' }))
        parseURLMock.mockResolvedValue(partial({ items: [item1, item2] }))

        await startRssBridgeService(asFixture(makeClient(channel)))

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('Failed to post'),
            }),
        )
        // Second item should still be processed
        expect(createMock).toHaveBeenCalledTimes(2)
    })

    it('processes multiple new items in sequence', async () => {
        const channel = makeChannel()
        const items = [
            makeFeedItem({
                link: 'https://criativaria.com.br/guias/guide-a',
                title: 'Guide A',
            }),
            makeFeedItem({
                link: 'https://criativaria.com.br/guias/guide-b',
                title: 'Guide B',
            }),
        ]
        parseURLMock.mockResolvedValue(partial({ items }))

        await startRssBridgeService(asFixture(makeClient(channel)))

        expect(createMock).toHaveBeenCalledTimes(2)
        expect(channel.send).toHaveBeenCalledTimes(2)
    })

    describe('Per-guild RSS subscriptions', () => {
        const sub = (mentionRoleId: string | null) => ({
            id: 'sub1',
            guildId: 'guild1',
            feedUrl: 'https://example.com/rss.xml',
            channelId: 'channel1',
            mentionRoleId,
            lastItemGuid: null,
            enabled: true,
            createdAt: new Date(),
            updatedAt: new Date(),
        })

        it('sends RSS item with role mention when mentionRoleId is set', async () => {
            subFindManyMock.mockResolvedValue([sub('role1')])
            parseURLMock.mockResolvedValue(
                partial({
                    items: [makeFeedItem({ guid: 'guid-1' })],
                }),
            )
            const channel = makeChannel()
            await startRssBridgeService(asFixture(makeClient(channel)))

            expect(channel.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: '<@&role1>',
                    allowedMentions: { roles: ['role1'] },
                }),
            )
        })

        it('sends no mention when mentionRoleId is not set', async () => {
            subFindManyMock.mockResolvedValue([sub(null)])
            parseURLMock.mockResolvedValue(
                partial({
                    items: [makeFeedItem({ guid: 'guid-1' })],
                }),
            )
            const channel = makeChannel()
            await startRssBridgeService(asFixture(makeClient(channel)))

            expect(channel.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: undefined,
                    allowedMentions: undefined,
                }),
            )
        })
    })
})

describe('dead feed handling (#3088)', () => {
    const HOUR = 3600000
    const deadFeed = () => new Error('Status code 404')

    beforeEach(() => jest.useFakeTimers())
    afterEach(() => {
        stopRssBridgeService()
        jest.useRealTimers()
    })

    it('logs a 404 at warning level, not as a Sentry error', async () => {
        parseURLMock.mockRejectedValue(partial(deadFeed()))
        await startRssBridgeService(asFixture(makeClient()))

        expect(errorLogMock).not.toHaveBeenCalled()
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'RSS feed is not available' }),
        )
    })

    it('still reports other failures as errors', async () => {
        parseURLMock.mockRejectedValue(partial(new Error('boom')))
        await startRssBridgeService(asFixture(makeClient()))

        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Error polling RSS feed' }),
        )
    })

    it('backs off after 3 failures and tells the guild once', async () => {
        parseURLMock.mockRejectedValue(partial(deadFeed()))
        const channel = makeChannel()
        await startRssBridgeService(asFixture(makeClient(channel)))
        await jest.advanceTimersByTimeAsync(HOUR)
        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(3)
        expect(channel.send).toHaveBeenCalledTimes(1)

        expect(channel.send).toHaveBeenCalledWith(
            expect.objectContaining({ allowedMentions: { parse: [] } }),
        )

        // The next five polls are skipped while backing off
        await jest.advanceTimersByTimeAsync(HOUR * 5)
        expect(parseURLMock).toHaveBeenCalledTimes(3)
        expect(channel.send).toHaveBeenCalledTimes(1)

        // The sixth poll after the third failure resumes polling
        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(4)
    })

    it('retries the notice when the first send fails', async () => {
        parseURLMock.mockRejectedValue(partial(deadFeed()))
        const send = jest
            .fn()
            .mockRejectedValueOnce(partial(new Error('discord down')))
            .mockResolvedValue(undefined as never)
        await startRssBridgeService(
            asFixture(makeClient(makeChannel({ send }))),
        )
        await jest.advanceTimersByTimeAsync(HOUR * 2)
        expect(send).toHaveBeenCalledTimes(1)

        // Skip the backoff window, then the next failure retries the notice
        await jest.advanceTimersByTimeAsync(HOUR * 6)
        expect(send).toHaveBeenCalledTimes(2)

        // Notified now: later failures stay quiet
        await jest.advanceTimersByTimeAsync(HOUR * 6)
        expect(send).toHaveBeenCalledTimes(2)
    })

    it('downgrades non-dead failures to warnings after the threshold', async () => {
        parseURLMock.mockRejectedValue(partial(new Error('boom')))
        await startRssBridgeService(asFixture(makeClient()))
        await jest.advanceTimersByTimeAsync(HOUR * 2)
        expect(errorLogMock).toHaveBeenCalledTimes(3)
        expect(warnLogMock).not.toHaveBeenCalled()

        await jest.advanceTimersByTimeAsync(HOUR * 5)
        expect(parseURLMock).toHaveBeenCalledTimes(3)

        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(4)
        expect(errorLogMock).toHaveBeenCalledTimes(3)
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'RSS feed still failing' }),
        )
    })

    it('treats the first failure after recovery as a fresh failure', async () => {
        parseURLMock
            .mockRejectedValueOnce(partial(new Error('boom')))
            .mockRejectedValueOnce(partial(new Error('boom')))
            .mockRejectedValueOnce(partial(new Error('boom')))
            .mockResolvedValueOnce(partial({ items: [] }))
            .mockRejectedValue(partial(new Error('boom')))
        await startRssBridgeService(asFixture(makeClient()))
        await jest.advanceTimersByTimeAsync(HOUR * 2)
        expect(parseURLMock).toHaveBeenCalledTimes(3)

        // Five skipped polls, then the feed recovers
        await jest.advanceTimersByTimeAsync(HOUR * 5)
        expect(parseURLMock).toHaveBeenCalledTimes(3)
        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(4)
        expect(errorLogMock).toHaveBeenCalledTimes(3)

        // The next failure counts as the first one again: an error, no backoff
        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(5)
        expect(errorLogMock).toHaveBeenCalledTimes(4)
        expect(warnLogMock).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(HOUR)
        expect(parseURLMock).toHaveBeenCalledTimes(6)
    })
})
