import { partial } from '../../../tests/utils/partial.js'
import { describe, it, expect, jest, beforeEach } from '@jest/globals'

const mockCreate = jest.fn<(a: unknown) => Promise<unknown>>()
jest.mock('@lucky/shared/services', () => ({
    SupportReportService: class {
        create = mockCreate
    },
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, vars?: object) =>
        vars ? `${key} ${JSON.stringify(vars)}` : key,
}))

const recordIdeaVote =
    jest.fn<
        (
            ideaId: string,
            userId: string,
            guildId: string | null,
        ) => Promise<{ added: boolean; count: number }>
    >()
const updateIdeaCounter = jest.fn<(th: unknown, n: number) => Promise<void>>()
const resolveIdeasForum = jest.fn<(c: unknown) => unknown>()
const readArchived = jest.fn<(f: unknown) => Promise<unknown[]>>()

jest.mock('./ideaVote', () => ({
    IDEA_FORM_BUTTON_ID: 'idea_form',
    readArchived: (f: unknown) => readArchived(f),
    recordIdeaVote: (a: string, b: string, c: string | null) =>
        recordIdeaVote(a, b, c),
    resetIdeasCache: jest.fn(),
    resolveIdeasForum: (c: unknown) => resolveIdeasForum(c),
    shippedTagId: (forum: {
        availableTags: Array<{ id: string; name: string }>
    }) => forum.availableTags.find((t) => t.name === 'Shipped')?.id ?? null,
    updateIdeaCounter: (th: unknown, n: number) => updateIdeaCounter(th, n),
}))

import type { ButtonInteraction, Client } from 'discord.js'
import {
    buildIdeaEmbed,
    buildIdeaModal,
    ensureIdeaPanel,
    handleIdeaFormButton,
    IDEA_COOLDOWN_MS,
    IDEA_FORM_BUTTON_ID,
    resetIdeaCooldowns,
    selectableTags,
    type IdeaSubmission,
} from './ideaForm'

const t = partial((key: string, vars?: object) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
)

const TAGS = [
    { id: 'tag-music', name: 'Music', emoji: { name: '🎵' } },
    { id: 'tag-dash', name: 'Dashboard', emoji: null },
    { id: 'tag-shipped', name: 'Shipped', emoji: null },
]

function makeForum(options: { active?: unknown[]; archived?: unknown[] } = {}) {
    const created = {
        id: 'post-1',
        url: 'https://discord.com/channels/s/post-1',
        pin: jest.fn(async () => undefined),
        setLocked: jest.fn(async (_locked: boolean) => undefined),
    }
    return {
        id: 'forum-1',
        guildId: 'support-guild',
        guild: { name: 'Lucky', roles: { everyone: { id: 'everyone' } } },
        permissionOverwrites: {
            cache: new Map<string, { deny: { has: (p: bigint) => boolean } }>(),
            edit: jest.fn(
                async (_id: string, _perms: object, _opts?: object) =>
                    undefined,
            ),
        },
        availableTags: TAGS,
        flags: { has: () => false },
        created,
        threads: {
            fetchActive: jest.fn(async () => ({
                threads: new Map(
                    (options.active ?? []).map((th, i) => [`a${i}`, th]),
                ),
            })),
            create: jest.fn(async (_opts: unknown) => created),
        },
    }
}

function idea(extra: Partial<IdeaSubmission> = {}): IdeaSubmission {
    return {
        title: 'Sleep timer',
        problem: 'Music keeps going after everyone falls asleep',
        how: '/sleep 30m',
        tag: partial(TAGS[0]),
        authorId: 'user-1',
        displayName: 'Ana',
        username: 'ana',
        avatarUrl: 'https://cdn/avatar.png',
        fromServer: null,
        ...extra,
    }
}

beforeEach(() => {
    jest.clearAllMocks()
    resetIdeaCooldowns()
    readArchived.mockResolvedValue([])
    recordIdeaVote.mockResolvedValue({ added: true, count: 1 })
    updateIdeaCounter.mockResolvedValue(undefined)
    mockCreate.mockResolvedValue({})
})

describe('selectableTags', () => {
    it('leaves the Shipped marker out', () => {
        const forum = makeForum()
        expect(selectableTags(partial(forum)).map((tag) => tag.name)).toEqual([
            'Music',
            'Dashboard',
        ])
    })
})

describe('buildIdeaModal', () => {
    it('offers the forum tags as a select', () => {
        const json = buildIdeaModal('m1', t, partial(TAGS.slice(0, 2))).toJSON()
        const select = json.components
            .map((c) => (c as { component: { custom_id: string } }).component)
            .find((c) => c.custom_id === 'idea_form_tag') as unknown as {
            options: Array<{ value: string }>
        }
        expect(select.options.map((o) => o.value)).toEqual([
            'tag-music',
            'tag-dash',
        ])
        expect(json.components).toHaveLength(4)
    })

    it('drops the select when the forum has no tags', () => {
        const json = buildIdeaModal('m1', t, []).toJSON()
        expect(json.components).toHaveLength(3)
    })
})

describe('buildIdeaEmbed', () => {
    it('credits and mentions the author', () => {
        const json = buildIdeaEmbed(idea(), t).toJSON()
        expect(json.title).toBe('💡 Sleep timer')
        expect(json.author?.name).toContain('Ana')
        expect(json.author?.icon_url).toBe('https://cdn/avatar.png')
        const meta = json.fields?.at(-1)?.value ?? ''
        expect(meta).toContain('<@user-1>')
        expect(meta).toContain('Music')
        expect(json.footer?.text).toContain('"username":"ana"')
    })

    it('skips the "how" field when empty and names the origin server', () => {
        const json = buildIdeaEmbed(
            idea({ how: '', fromServer: 'Game Room' }),
            t,
        ).toJSON()
        expect(json.fields?.map((f) => f.name)).not.toContain(
            'ideas.form.post.how',
        )
        expect(json.footer?.text).toContain('Game Room')
    })
})

describe('ensureIdeaPanel', () => {
    function client(forum: unknown) {
        resolveIdeasForum.mockReturnValue(forum)
        return { user: { id: 'bot-1' } } as unknown as Client
    }

    it('opens, pins and locks the panel post when missing', async () => {
        const forum = makeForum()
        await ensureIdeaPanel(client(forum))
        expect(forum.threads.create).toHaveBeenCalledTimes(1)
        expect(forum.created.pin).toHaveBeenCalled()
        expect(forum.created.setLocked).toHaveBeenCalledWith(true)
    })

    it('limits new posts to the form, keeping Lucky allowed first', async () => {
        const forum = makeForum()
        await ensureIdeaPanel(client(forum))
        const calls = forum.permissionOverwrites.edit.mock.calls
        expect(calls.map((c) => c[0])).toEqual(['bot-1', 'everyone'])
        expect(calls[0][1]).toEqual(
            expect.objectContaining({ SendMessages: true }),
        )
        expect(calls[1][1]).toEqual({ SendMessages: false })
    })

    it('leaves posting alone when @everyone is already denied', async () => {
        const forum = makeForum()
        forum.permissionOverwrites.cache.set('everyone', {
            deny: { has: () => true },
        })
        await ensureIdeaPanel(client(forum))
        expect(forum.permissionOverwrites.edit).not.toHaveBeenCalled()
    })

    it('does nothing when the panel is already there', async () => {
        const panel = {
            parentId: 'forum-1',
            ownerId: 'bot-1',
            locked: true,
            fetchStarterMessage: async () => ({
                components: [
                    { components: [{ customId: IDEA_FORM_BUTTON_ID }] },
                ],
            }),
        }
        const forum = makeForum({ active: [panel] })
        await ensureIdeaPanel(client(forum))
        expect(forum.threads.create).not.toHaveBeenCalled()
    })

    it('finds an archived panel and pins it again when the pin was lost', async () => {
        const panel = {
            parentId: 'forum-1',
            ownerId: 'bot-1',
            locked: true,
            flags: { has: () => false },
            pin: jest.fn(async () => undefined),
            fetchStarterMessage: async () => ({
                components: [
                    { components: [{ customId: IDEA_FORM_BUTTON_ID }] },
                ],
            }),
        }
        readArchived.mockResolvedValue([panel])
        const forum = makeForum()
        await ensureIdeaPanel(client(forum))
        expect(forum.threads.create).not.toHaveBeenCalled()
        expect(panel.pin).toHaveBeenCalledTimes(1)
    })

    it('ignores open idea posts made by the bot', async () => {
        const post = {
            parentId: 'forum-1',
            ownerId: 'bot-1',
            locked: false,
            fetchStarterMessage: jest.fn(),
        }
        const forum = makeForum({ active: [post] })
        await ensureIdeaPanel(client(forum))
        expect(post.fetchStarterMessage).not.toHaveBeenCalled()
        expect(forum.threads.create).toHaveBeenCalledTimes(1)
    })
})

describe('handleIdeaFormButton', () => {
    function interaction(submitValues: {
        tag?: string[]
        how?: string
        guildId?: string
        guildName?: string
        title?: string
    }) {
        const submit = {
            id: 'submit-1',
            user: {
                id: 'user-1',
                username: 'ana',
                globalName: 'Ana',
                displayAvatarURL: () => 'https://cdn/avatar.png',
            },
            member: null,
            guildId: submitValues.guildId ?? 'guild-9',
            guild: { name: submitValues.guildName ?? 'Game Room' },
            customId: 'idea_form_modal_i1',
            fields: {
                getTextInputValue: (id: string) =>
                    ({
                        idea_form_title: submitValues.title ?? ' Sleep timer ',
                        idea_form_problem: 'Music keeps going all night',
                        idea_form_how: submitValues.how ?? '',
                    })[id] ?? '',
                getStringSelectValues: () => submitValues.tag ?? [],
            },
            deferReply: jest.fn(async () => undefined),
            editReply: jest.fn(async (_c: unknown) => undefined),
        }
        const i = {
            id: 'i1',
            user: { id: 'user-1' },
            client: {},
            guildId: submit.guildId,
            showModal: jest.fn(async (_m: unknown) => undefined),
            awaitModalSubmit: jest.fn(async () => submit),
            reply: jest.fn(async (_r: unknown) => undefined),
        }
        return { i, submit }
    }

    it('posts the idea in the forum with tag, credit and first vote', async () => {
        const forum = makeForum()
        resolveIdeasForum.mockReturnValue(forum)
        const { i, submit } = interaction({ tag: ['tag-music'] })

        await handleIdeaFormButton(i as unknown as ButtonInteraction)

        const opts = forum.threads.create.mock.calls[0][0] as {
            name: string
            appliedTags?: string[]
            message: {
                content: string
                allowedMentions: { users: string[] }
                embeds: Array<{ toJSON(): { footer?: { text: string } } }>
            }
        }
        expect(opts.name).toBe('Sleep timer')
        expect(opts.appliedTags).toEqual(['tag-music'])
        expect(opts.message.content).toContain('<@user-1>')
        expect(opts.message.allowedMentions).toEqual({ users: ['user-1'] })
        expect(opts.message.embeds[0].toJSON().footer?.text).toContain(
            'Game Room',
        )
        expect(recordIdeaVote).toHaveBeenCalledWith(
            'post-1',
            'user-1',
            'guild-9',
        )
        expect(updateIdeaCounter).toHaveBeenCalledWith(forum.created, 1)
        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                errorCategory: 'idea',
                submissionKey: 'idea:submit-1',
            }),
        )
        expect(String(submit.editReply.mock.calls[0][0])).toContain(
            'ideas.form.posted',
        )
    })

    it('refuses a second idea inside the cooldown without opening the form', async () => {
        const forum = makeForum()
        resolveIdeasForum.mockReturnValue(forum)
        const first = interaction({})
        await handleIdeaFormButton(
            first.i as unknown as ButtonInteraction,
            () => 1_000,
        )
        const second = interaction({})
        await handleIdeaFormButton(
            second.i as unknown as ButtonInteraction,
            () => 1_000 + IDEA_COOLDOWN_MS - 1,
        )
        expect(second.i.showModal).not.toHaveBeenCalled()
        expect(
            (second.i.reply.mock.calls[0][0] as { content: string }).content,
        ).toContain('ideas.form.cooldown')
        expect(forum.threads.create).toHaveBeenCalledTimes(1)
    })

    it('refuses a blank idea without posting', async () => {
        const forum = makeForum()
        resolveIdeasForum.mockReturnValue(forum)
        const { i, submit } = interaction({ title: '     ' })
        await handleIdeaFormButton(i as unknown as ButtonInteraction)
        expect(submit.editReply).toHaveBeenCalledWith('ideas.form.empty')
        expect(forum.threads.create).not.toHaveBeenCalled()
    })

    it('checks the cooldown again on submit, so two open forms post once', async () => {
        const forum = makeForum()
        resolveIdeasForum.mockReturnValue(forum)
        const first = interaction({})
        const second = interaction({})
        // Both forms are opened before either is sent.
        let releaseFirst: () => void = () => undefined
        const firstSubmit = first.i.awaitModalSubmit.getMockImplementation()!
        first.i.awaitModalSubmit.mockImplementation(() =>
            partial(
                new Promise((resolve) => {
                    releaseFirst = () => resolve(firstSubmit() as never)
                }),
            ),
        )
        const running = handleIdeaFormButton(
            first.i as unknown as ButtonInteraction,
            () => 1_000,
        )
        await handleIdeaFormButton(
            second.i as unknown as ButtonInteraction,
            () => 1_000,
        )
        releaseFirst()
        await running
        expect(forum.threads.create).toHaveBeenCalledTimes(1)
        expect(first.i.showModal).toHaveBeenCalled()
        expect(second.i.showModal).toHaveBeenCalled()
    })

    it('tells the person when the forum cannot be reached', async () => {
        resolveIdeasForum.mockReturnValue(null)
        const { i } = interaction({})
        await handleIdeaFormButton(i as unknown as ButtonInteraction)
        expect(i.showModal).not.toHaveBeenCalled()
        expect(i.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'ideas.form.unavailable' }),
        )
    })

    it('reports a failed post and keeps no cooldown', async () => {
        const forum = makeForum()
        forum.threads.create.mockRejectedValueOnce(new Error('missing access'))
        resolveIdeasForum.mockReturnValue(forum)
        const { i, submit } = interaction({})
        await handleIdeaFormButton(i as unknown as ButtonInteraction, () => 5)
        expect(submit.editReply).toHaveBeenCalledWith('ideas.form.failed')
        expect(recordIdeaVote).not.toHaveBeenCalled()

        const retry = interaction({})
        await handleIdeaFormButton(
            retry.i as unknown as ButtonInteraction,
            () => 6,
        )
        expect(retry.i.showModal).toHaveBeenCalled()
    })
})
