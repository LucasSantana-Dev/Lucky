import { partial } from '../../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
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
    ideaLabel,
    clipLabel,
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
            fetchArchived: jest.fn(async (_opts?: unknown) => ({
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
            partial([
                thread('a', 'Old', 1),
                thread('b', 'New', 3),
                thread('c', 'Done', 4, { appliedTags: [SHIPPED] }),
                thread('d', 'Locked', 5, { locked: true }),
                thread('e', 'Voted', 0),
            ]),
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
        expect(rankIdeas(partial(many), null, new Map())).toHaveLength(3)
    })
})

describe('clipLabel', () => {
    it('never splits an emoji in half', () => {
        const label = clipLabel(`${'a'.repeat(78)}🎵🎵🎵`)
        expect(Array.from(label)).toHaveLength(80)
        expect(label.endsWith('🎵…')).toBe(true)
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

describe('buildIdeaVoteRow with the suggest button', () => {
    it('ends the row with "Suggest an idea" when given a label', () => {
        const row = buildIdeaVoteRow([{ id: '1', name: 'Idea' }], 'Suggest')
        const ids = (
            row!.toJSON().components as Array<{ custom_id: string }>
        ).map((c) => c.custom_id)
        expect(ids).toEqual([`${IDEA_VOTE_BUTTON_PREFIX}1`, 'idea_form'])
        expect(row!.toJSON().components.at(-1)).toEqual(
            expect.objectContaining({
                custom_id: 'idea_form',
                label: 'Suggest',
            }),
        )
    })

    it('stays hidden when there is no idea to vote on', () => {
        expect(buildIdeaVoteRow([], 'Suggest')).toBeNull()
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
        expect(await loadRecapIdeas(partial(makeClient(null)))).toEqual([])
    })

    it('merges active and archived posts and reads the forum once per window', async () => {
        const forum = makeForum(
            [thread('a', 'Active', 2)],
            [thread('b', 'Archived', 1)],
        )
        const client = makeClient(forum)

        const first = await loadRecapIdeas(partial(client), 1_000)
        const second = await loadRecapIdeas(partial(client), 2_000)

        expect(first.map((i) => i.id)).toEqual(['a', 'b'])
        expect(second).toBe(first)
        expect(forum.threads.fetchActive).toHaveBeenCalledTimes(1)
    })

    it('pages through archived posts until there are no more', async () => {
        const forum = makeForum([])
        const at = (n: number) => new Date(Date.UTC(2026, 11, n))
        forum.threads.fetchArchived
            .mockResolvedValueOnce(
                partial({
                    threads: new Map([
                        [
                            'p1',
                            { ...thread('p1', 'Page 1', 2), archivedAt: at(2) },
                        ],
                    ]),
                    hasMore: true,
                }),
            )
            .mockResolvedValueOnce(
                partial({
                    threads: new Map([
                        [
                            'p2',
                            { ...thread('p2', 'Page 2', 1), archivedAt: at(1) },
                        ],
                    ]),
                    hasMore: false,
                }),
            )

        const ideas = await loadRecapIdeas(partial(makeClient(forum)))

        expect(ideas.map((i) => i.id)).toEqual(['p1', 'p2'])
        expect(forum.threads.fetchArchived).toHaveBeenCalledTimes(2)
        expect(forum.threads.fetchArchived).toHaveBeenLastCalledWith(
            expect.objectContaining({ before: at(2) }),
        )
    })

    it('is empty, not thrown, when the forum read fails', async () => {
        const forum = makeForum([])
        forum.threads.fetchActive.mockRejectedValueOnce(new Error('down'))
        expect(await loadRecapIdeas(partial(makeClient(forum)))).toEqual([])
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

type FakeMessage = {
    author: { id: string }
    content: string
    edit?: jest.Mock
}

function makeThread(
    messages: FakeMessage[],
    extra: Partial<{
        pinned: FakeMessage[]
        locked: boolean
        appliedTags: string[]
        name: string
    }> = {},
) {
    const pin = jest.fn(async () => undefined)
    const finder = (list: FakeMessage[]) => ({
        find: (fn: (m: unknown) => boolean) => list.find(fn),
    })
    return {
        id: 'idea-1',
        name: extra.name ?? 'Lyrics in the player',
        parentId: FORUM_ID,
        guildId: SUPPORT_GUILD_ID,
        guild: {},
        locked: extra.locked ?? false,
        appliedTags: extra.appliedTags ?? [],
        client: { user: { id: 'bot' } },
        isThread: () => true,
        pin,
        messages: {
            fetch: jest.fn(async () => finder(messages)),
            fetchPinned: jest.fn(async () => finder(extra.pinned ?? [])),
        },
        send: jest.fn(async (_arg?: unknown) => ({ pin })),
    }
}

describe('updateIdeaCounter', () => {
    it('finds its pinned counter even when it is out of the recent messages', async () => {
        const edit = jest.fn(async (_arg?: unknown) => undefined)
        const th = makeThread([], {
            pinned: [{ author: { id: 'bot' }, content: '🗳️ old', edit }],
        })
        await updateIdeaCounter(partial(th), 7)
        expect(edit).toHaveBeenCalledTimes(1)
        expect(th.send).not.toHaveBeenCalled()
    })

    it('pins the counter it creates', async () => {
        const th = makeThread([])
        await updateIdeaCounter(partial(th), 1)
        expect(th.pin).toHaveBeenCalledTimes(1)
    })

    it('runs two updates for the same post one after the other', async () => {
        const posted: FakeMessage[] = []
        const th = makeThread(posted)
        th.send.mockImplementation(async (arg?: unknown) => {
            const edit = jest.fn(async (_a?: unknown) => undefined)
            posted.push({
                author: { id: 'bot' },
                content: (arg as { content: string }).content,
                edit,
            })
            return { pin: th.pin }
        })
        await Promise.all([
            updateIdeaCounter(partial(th), 1),
            updateIdeaCounter(partial(th), 2),
        ])
        expect(th.send).toHaveBeenCalledTimes(1)
        expect(posted[0].edit).toHaveBeenCalledWith(
            expect.objectContaining({
                content: '🗳️ ideas.counter {"count":2}',
            }),
        )
    })

    it('edits its own counter when there is one', async () => {
        const edit = jest.fn(async (_arg?: unknown) => undefined)
        const th = makeThread([
            { author: { id: 'someone' }, content: '🗳️ fake' },
            { author: { id: 'bot' }, content: '🗳️ ideas.counter', edit },
        ])
        await updateIdeaCounter(partial(th), 3)
        expect(edit).toHaveBeenCalledWith(
            expect.objectContaining({
                content: '🗳️ ideas.counter {"count":3}',
            }),
        )
        expect(th.send).not.toHaveBeenCalled()
    })

    it('posts the counter the first time', async () => {
        const th = makeThread([])
        await updateIdeaCounter(partial(th), 1)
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
        await handleIdeaVoteButton(partial(interaction))
        expect(createMany).not.toHaveBeenCalled()
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('ideas.gone'),
            }),
        )
    })

    it.each([
        ['locked', { locked: true }],
        ['shipped', { appliedTags: [SHIPPED] }],
    ])('refuses a vote on a %s idea from an old recap', async (_k, extra) => {
        const th = makeThread([], extra)
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        await handleIdeaVoteButton(partial(interaction))
        expect(createMany).not.toHaveBeenCalled()
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('ideas.gone'),
            }),
        )
    })

    it('escapes the idea title and pings nobody', async () => {
        const th = makeThread([], { name: '**bold** <@123>' })
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        createMany.mockResolvedValueOnce({ count: 1 })
        count.mockResolvedValueOnce(1)

        await handleIdeaVoteButton(partial(interaction))

        const reply = (interaction.reply.mock.calls[0] as unknown[])[0] as {
            content: string
            allowedMentions: unknown
        }
        // The mocked t() appends its variables as JSON; read them back.
        const vars = JSON.parse(
            reply.content.slice(reply.content.indexOf(' ') + 1),
        ) as { idea: string }
        expect(vars.idea).toBe('\\*\\*bold\\*\\* <@123>')
        expect(reply.allowedMentions).toEqual({ parse: [] })
    })

    it('stores the vote, thanks privately and updates the forum counter', async () => {
        const th = makeThread([])
        const interaction = makeInteraction(
            makeClient(makeForum([]), { 'idea-1': th }),
        )
        createMany.mockResolvedValueOnce({ count: 1 })
        count.mockResolvedValueOnce(2)

        await handleIdeaVoteButton(partial(interaction))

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

        await handleIdeaVoteButton(partial(interaction))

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

        await handleIdeaVoteButton(partial(interaction))

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'ideas.failed' }),
        )
    })
})

describe('ideaLabel', () => {
    const { translatorFor } =
        jest.requireActual<typeof import('../../i18n')>('../../i18n')
    it('translates the team ideas and keeps their emoji', () => {
        const pt = translatorFor('pt-BR')
        expect(ideaLabel('🔁 Repeat button', pt)).toBe('🔁 Botão de repetir')
        expect(ideaLabel('⏮️ Go back or jump to any queued song', pt)).toBe(
            '⏮️ Voltar ou pular pra qualquer música da fila',
        )
    })

    it('keeps a suggested idea in its own words', () => {
        const pt = translatorFor('pt-BR')
        expect(ideaLabel('🎚️ Equalizer presets', pt)).toBe(
            '🎚️ Equalizer presets',
        )
        expect(ideaLabel('🔁 Repeat button')).toBe('🔁 Repeat button')
    })
})
