import { describe, it, expect, jest, beforeEach } from '@jest/globals'
import { ChannelType } from 'discord.js'

const createMany = jest.fn<(a: unknown) => Promise<{ count: number }>>()
const count = jest.fn<(a: unknown) => Promise<number>>()
const groupBy = jest.fn<(a: unknown) => Promise<unknown[]>>()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({ ideaVote: { createMany, count, groupBy } }),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, vars?: object) =>
        vars ? `${key} ${JSON.stringify(vars)}` : key,
}))

import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import {
    buildIdeaVoteRow,
    communityUrl,
    handleIdeaVoteButton,
    IDEA_VOTE_BUTTON_PREFIX,
    loadRecapIdeas,
    rankIdeas,
    recordIdeaVote,
    resetIdeasCache,
    updateIdeaCounter,
} from './ideaVote'

const FORUM_ID = 'forum-1'
const SHIPPED = 'tag-shipped'

function thread(
    id: string,
    name: string,
    created: number,
    extra: Partial<{ appliedTags: string[]; locked: boolean }> = {},
) {
    return {
        id,
        name,
        createdTimestamp: created,
        appliedTags: extra.appliedTags ?? [],
        locked: extra.locked ?? false,
        parentId: FORUM_ID,
    }
}

function makeForum(active: unknown[], archived: unknown[] = []) {
    return {
        id: FORUM_ID,
        name: '💡-ideas',
        type: ChannelType.GuildForum,
        availableTags: [{ id: SHIPPED, name: 'Shipped' }],
        threads: {
            fetchActive: jest.fn(async () => ({
                threads: new Map(
                    active.map((t) => [(t as { id: string }).id, t]),
                ),
            })),
            fetchArchived: jest.fn(async () => ({
                threads: new Map(
                    archived.map((t) => [(t as { id: string }).id, t]),
                ),
            })),
        },
    }
}

function makeClient(
    forum: unknown | null,
    channels: Record<string, unknown> = {},
) {
    const guild = forum
        ? {
              channels: {
                  cache: {
                      find: (fn: (c: unknown) => boolean) =>
                          fn(forum) ? forum : undefined,
                  },
              },
          }
        : undefined
    return {
        guilds: {
            cache: {
                get: (id: string) =>
                    id === SUPPORT_GUILD_ID ? guild : undefined,
            },
        },
        channels: {
            fetch: jest.fn(async (id: string) => channels[id] ?? null),
        },
    }
}

beforeEach(() => {
    jest.clearAllMocks()
    resetIdeasCache()
    delete process.env.WEBAPP_BACKEND_URL
    groupBy.mockResolvedValue([])
})

describe('rankIdeas', () => {
    it('leaves out shipped and locked ideas, most voted first, then newest', () => {
        const ideas = rankIdeas(
            [
                thread('a', 'Old', 1),
                thread('b', 'New', 3),
                thread('c', 'Done', 4, { appliedTags: [SHIPPED] }),
                thread('d', 'Locked', 5, { locked: true }),
                thread('e', 'Voted', 0),
            ] as never,
            SHIPPED,
            new Map([['e', 4]]),
        )
        expect(ideas).toEqual([
            { id: 'e', name: 'Voted' },
            { id: 'b', name: 'New' },
            { id: 'a', name: 'Old' },
        ])
    })

    it('keeps at most three', () => {
        const many = [1, 2, 3, 4, 5].map((n) => thread(`t${n}`, `I${n}`, n))
        expect(rankIdeas(many as never, null, new Map())).toHaveLength(3)
    })
})

describe('buildIdeaVoteRow', () => {
    it('is null without ideas', () => {
        expect(buildIdeaVoteRow([])).toBeNull()
    })

    it('clips long titles to the 80-character button limit', () => {
        const row = buildIdeaVoteRow([{ id: '1', name: 'x'.repeat(120) }])
        const [button] = row!.toJSON().components as Array<{
            label: string
            custom_id: string
        }>
        expect(button.label).toHaveLength(80)
        expect(button.custom_id).toBe(`${IDEA_VOTE_BUTTON_PREFIX}1`)
    })
})

describe('communityUrl', () => {
    it('goes through the tracked route when a backend is set', () => {
        process.env.WEBAPP_BACKEND_URL = 'https://api.example.com'
        expect(communityUrl('help')).toBe(
            'https://api.example.com/community?utm_source=bot&utm_medium=help',
        )
    })

    it('falls back to the plain invite', () => {
        expect(communityUrl('help')).toMatch(/^https:\/\/discord\.gg\//)
    })
})

describe('loadRecapIdeas', () => {
    it('is empty when the bot cannot see the forum', async () => {
        expect(await loadRecapIdeas(makeClient(null) as never)).toEqual([])
    })

    it('merges active and archived posts and reads the forum once per window', async () => {
        const forum = makeForum(
            [thread('a', 'Active', 2)],
            [thread('b', 'Archived', 1)],
        )
        const client = makeClient(forum)

        const first = await loadRecapIdeas(client as never, 1_000)
        const second = await loadRecapIdeas(client as never, 2_000)

        expect(first.map((i) => i.id)).toEqual(['a', 'b'])
        expect(second).toBe(first)
        expect(forum.threads.fetchActive).toHaveBeenCalledTimes(1)
    })

    it('is empty, not thrown, when the forum read fails', async () => {
        const forum = makeForum([])
        forum.threads.fetchActive.mockRejectedValueOnce(new Error('down'))
        expect(await loadRecapIdeas(makeClient(forum) as never)).toEqual([])
    })
})

describe('recordIdeaVote', () => {
    it('counts a second click by the same person once', async () => {
        createMany.mockResolvedValueOnce({ count: 1 })
        count.mockResolvedValueOnce(1)
        createMany.mockResolvedValueOnce({ count: 0 })
        count.mockResolvedValueOnce(1)

        expect(await recordIdeaVote('i', 'u', 'g')).toEqual({
            added: true,
            count: 1,
        })
        expect(await recordIdeaVote('i', 'u', 'g')).toEqual({
            added: false,
            count: 1,
        })
        expect(createMany).toHaveBeenCalledWith({
            data: [{ ideaId: 'i', discordUserId: 'u', guildId: 'g' }],
            skipDuplicates: true,
        })
    })
})

function makeThread(
    messages: Array<{
        author: { id: string }
        content: string
        edit?: jest.Mock
    }>,
) {
    return {
        id: 'idea-1',
        name: 'Lyrics in the player',
        parentId: FORUM_ID,
        guildId: SUPPORT_GUILD_ID,
        guild: {},
        client: { user: { id: 'bot' } },
        isThread: () => true,
        messages: {
            fetch: jest.fn(async () => ({
                find: (fn: (m: unknown) => boolean) => messages.find(fn),
            })),
        },
        send: jest.fn(async (_arg?: unknown) => undefined),
    }
}

describe('updateIdeaCounter', () => {
    it('edits its own counter when there is one', async () => {
        const edit = jest.fn(async (_arg?: unknown) => undefined)
        const th = makeThread([
            { author: { id: 'someone' }, content: '🗳️ fake' },
            { author: { id: 'bot' }, content: '🗳️ ideas.counter', edit },
        ])
        await updateIdeaCounter(th as never, 3)
        expect(edit).toHaveBeenCalledWith(
            expect.objectContaining({
                content: '🗳️ ideas.counter {"count":3}',
            }),
        )
        expect(th.send).not.toHaveBeenCalled()
    })

    it('posts the counter the first time', async () => {
        const th = makeThread([])
        await updateIdeaCounter(th as never, 1)
        expect(th.send).toHaveBeenCalledWith(
            expect.objectContaining({
                content: '🗳️ ideas.counter {"count":1}',
            }),
        )
    })
})

describe('handleIdeaVoteButton', () => {
    function makeInteraction(client: unknown) {
        return {
            customId: `${IDEA_VOTE_BUTTON_PREFIX}idea-1`,
            client,
            user: { id: 'u1' },
            guildId: 'g1',
            replied: false,
            deferred: false,
            reply: jest.fn(async (_arg?: unknown) => undefined),
        }
    }

    it('says the idea is gone when the post is not in the ideas forum', async () => {
        const other = { ...makeThread([]), parentId: 'elsewhere' }
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': other }),
        )
        await handleIdeaVoteButton(interaction as never)
        expect(createMany).not.toHaveBeenCalled()
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('ideas.gone'),
            }),
        )
    })

    it('stores the vote, thanks privately and updates the forum counter', async () => {
        const th = makeThread([])
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        createMany.mockResolvedValueOnce({ count: 1 })
        count.mockResolvedValueOnce(2)

        await handleIdeaVoteButton(interaction as never)

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('ideas.voted'),
            }),
        )
        expect(th.send).toHaveBeenCalledTimes(1)
    })

    it('does not touch the counter on a repeat vote', async () => {
        const th = makeThread([])
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        createMany.mockResolvedValueOnce({ count: 0 })
        count.mockResolvedValueOnce(2)

        await handleIdeaVoteButton(interaction as never)

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('ideas.alreadyVoted'),
            }),
        )
        expect(th.send).not.toHaveBeenCalled()
    })

    it('answers with an error when the vote cannot be stored', async () => {
        const th = makeThread([])
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        createMany.mockRejectedValueOnce(new Error('db down'))

        await handleIdeaVoteButton(interaction as never)

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'ideas.failed' }),
        )
    })
})
