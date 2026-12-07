jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

const interactionReply = jest.fn() as jest.MockedFunction<
    (args: { interaction: unknown; content: unknown }) => Promise<void>
>
jest.mock('../../../utils/general/interactionReply.js', () => ({
    interactionReply,
}))

jest.mock('../../../utils/command/commandCategory.js', () => ({
    getCommandCategory: (cmd: { category?: string }) =>
        cmd.category ?? 'general',
    getAllCategories: () => [
        { key: 'general', label: 'General' },
        { key: 'music', label: 'Music' },
    ],
}))

jest.mock('../../../utils/general/embeds.js', () => ({
    EMBED_COLORS: { INFO: 0x3b82f6 },
}))

// translatorForInteraction transitively loads @lucky/shared/services (Prisma-
// backed, ESM), irrelevant to this suite, so stub it directly.
// The real English catalogue, so titles and labels read as users see them.
const translatorForInteraction = jest.fn(async () =>
    (
        jest.requireActual('../../../i18n') as typeof import('../../../i18n')
    ).translatorFor('en'),
)
jest.mock('../../../i18n/translatorForInteraction.js', () => ({
    translatorForInteraction,
}))

import { errorLog } from '@lucky/shared/utils'
import type { StringSelectMenuInteraction } from 'discord.js'
import type { TFunction } from 'i18next'
import {
    SUPPORT_SERVER_INVITE_URL,
    UPDATES_FOLLOW_URL,
} from '@lucky/shared/constants'
import helpCommand, {
    buildHelpLinkRow,
    handleHelpCategorySelect,
} from './help.js'
import {
    asInteraction,
    createMockClient,
    createMockInteraction,
} from '../../../../tests/utils/command/fixtures.js'
import {
    __resetFeatureHiddenCommandsForTests,
    refreshFeatureHiddenCommands,
} from '../../../config/commandFeatureFlags.js'

function makeCommand(name: string, description: string, category = 'general') {
    return {
        category,
        data: { name, description },
    }
}

function makeInteraction() {
    return {
        user: {
            id: 'u1',
            tag: 'alice#0000',
            displayAvatarURL: () => 'https://example.com/avatar.png',
        },
        options: {},
    }
}

function makeClient(commands: unknown[]) {
    return {
        user: {
            displayAvatarURL: () => 'https://example.com/bot-avatar.png',
        },
        commands: new Map(commands.map((cmd: any) => [cmd.data.name, cmd])),
    }
}

function makeSelectInteraction(selected: string, ownerId = 'u1') {
    return {
        values: [selected],
        user: {
            id: 'u1',
            tag: 'alice#0000',
            displayAvatarURL: () => 'https://example.com/avatar.png',
        },
        message: {
            interactionMetadata: { user: { id: ownerId } },
        },
        update: jest.fn().mockResolvedValue(undefined),
        followUp: jest.fn().mockResolvedValue(undefined),
        reply: jest.fn().mockResolvedValue(undefined),
    }
}

const originalMusicOnly = process.env.HOSTED_MUSIC_ONLY_COMMANDS

beforeEach(async () => {
    // /ban and other management commands sit behind MANAGEMENT_SUITE; read
    // every flag as on so these cases only cover the help layout.
    await refreshFeatureHiddenCommands(async () => true)
    interactionReply.mockClear().mockResolvedValue(undefined)
    ;(errorLog as jest.Mock).mockClear()
    // Most cases use made-up command names; the hosted filter (#2736) has
    // its own describe below.
    process.env.HOSTED_MUSIC_ONLY_COMMANDS = 'false'
})

afterEach(() => {
    __resetFeatureHiddenCommandsForTests()
    if (originalMusicOnly === undefined) {
        delete process.env.HOSTED_MUSIC_ONLY_COMMANDS
    } else {
        process.env.HOSTED_MUSIC_ONLY_COMMANDS = originalMusicOnly
    }
})

describe('/help', () => {
    test('sends at least one message via interactionReply', async () => {
        const client = makeClient([
            makeCommand('ping', 'Check latency'),
            makeCommand('version', 'Show version'),
        ])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('calls interactionReply for each embed page', async () => {
        const client = makeClient([makeCommand('ping', 'Check latency')])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply.mock.calls.length).toBeGreaterThanOrEqual(1)
        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('handles empty command list', async () => {
        const client = makeClient([])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('handles many commands with pagination', async () => {
        // Category set to 'music': the default view only shows that
        // category (#2475), so a general-category flood wouldn't paginate
        // the page the assertion actually reads.
        const commands = Array.from({ length: 250 }, (_, i) =>
            makeCommand(
                `cmd${i}`,
                `Description for command number ${i} that is long enough to fill pages`,
                'music',
            ),
        )
        const client = makeClient(commands)
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply.mock.calls.length).toBeGreaterThan(1)
    })

    test('pages large command lists across multiple embeds', async () => {
        const commands = Array.from({ length: 250 }, (_, i) =>
            makeCommand(
                `cmd${i}`,
                `Description for command number ${i} that is long enough to fill pages`,
                'music',
            ),
        )
        const client = makeClient(commands)
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        const calls = interactionReply.mock.calls
        expect(calls.length).toBeGreaterThan(1)
        const firstCall = calls[0][0] as {
            content: { embeds: Array<{ data: { title?: string } }> }
        }
        expect(firstCall.content.embeds[0].data.title).toContain(
            `1/${calls.length}`,
        )
    })

    test('writes the reply in the server language, descriptions included', async () => {
        const { translatorFor } = jest.requireActual(
            '../../../i18n',
        ) as typeof import('../../../i18n')
        translatorForInteraction.mockResolvedValueOnce(translatorFor('pt-BR'))
        const client = makeClient([
            makeCommand('play', 'Play music', 'music'),
            makeCommand('somethingnew', 'Untranslated text', 'music'),
        ])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: {
                embeds: Array<{
                    data: {
                        title?: string
                        fields?: Array<{ name: string; value: string }>
                    }
                }>
                components: Array<{
                    components: Array<{ data: { placeholder?: string } }>
                }>
            }
        }
        const embed = call.content.embeds[0].data
        expect(embed.title).toBe('📚 Comandos do Lucky')
        const fields = embed.fields ?? []
        expect(fields[0].name).toBe('🎵 Música (2)')
        expect(fields[0].value).not.toContain('Play music')
        expect(fields[0].value).toContain('Untranslated text')
        const select = call.content.components[0].components[0]
        expect(select.data.placeholder).toBe('Ver outra categoria de comandos')
    })

    // #2475: hosted bot leads with music, default /help view shows only the
    // music category, with everything else reachable via the select menu.
    test('default view lists only music commands, hiding other categories', async () => {
        const client = makeClient([
            makeCommand('play', 'Play music', 'music'),
            makeCommand('ban', 'Ban a user', 'general'),
        ])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: {
                embeds: Array<{
                    data: { fields?: Array<{ name: string; value: string }> }
                }>
            }
        }
        const fields = call.content.embeds[0].data.fields ?? []
        const combined = fields.map((f) => `${f.name} ${f.value}`).join(' ')
        expect(combined).toContain('/play')
        expect(combined).not.toContain('/ban')
    })

    test('default reply attaches a category select menu', async () => {
        const client = makeClient([makeCommand('play', 'Play music', 'music')])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: { components?: unknown[] }
        }
        expect(call.content.components?.length).toBe(2)
    })

    test('link row offers a tracked invite, the top.gg vote, follow updates and ideas', () => {
        const t = ((key: string) => key) as unknown as TFunction
        const saved = process.env.WEBAPP_BACKEND_URL
        process.env.WEBAPP_BACKEND_URL = 'https://api.example.com'
        const withBackend = buildHelpLinkRow(t, null).toJSON().components
        delete process.env.WEBAPP_BACKEND_URL
        const withoutBackend = buildHelpLinkRow(t, null).toJSON().components
        if (saved === undefined) delete process.env.WEBAPP_BACKEND_URL
        else process.env.WEBAPP_BACKEND_URL = saved

        expect(withBackend).toEqual([
            expect.objectContaining({
                url: 'https://api.example.com/invite?utm_source=bot&utm_medium=help',
            }),
            expect.objectContaining({
                url: expect.stringContaining('top.gg/bot/'),
            }),
            expect.objectContaining({
                url: UPDATES_FOLLOW_URL,
                label: 'general.links.followUpdates',
            }),
            expect.objectContaining({
                url: 'https://api.example.com/community?utm_source=bot&utm_medium=help',
                label: 'general.links.ideasHelp',
            }),
        ])
        expect(withoutBackend).toHaveLength(3)
        // Without a backend the ideas button falls back to the raw invite.
        expect(withoutBackend[2]).toEqual(
            expect.objectContaining({ url: SUPPORT_SERVER_INVITE_URL }),
        )
    })

    test('link row opens the web dashboard first when the site is configured', () => {
        const t = ((key: string) => key) as unknown as TFunction
        const withSite = buildHelpLinkRow(
            t,
            'https://lucky.example.com',
        ).toJSON().components
        const withoutSite = buildHelpLinkRow(t, null).toJSON().components

        expect(withSite[0]).toEqual(
            expect.objectContaining({
                url: 'https://lucky.example.com/music',
                label: 'general.links.openDashboard',
            }),
        )
        expect(withSite).toHaveLength(withoutSite.length + 1)
        expect(
            withoutSite.some((c) =>
                'label' in c
                    ? c.label === 'general.links.openDashboard'
                    : false,
            ),
        ).toBe(false)
    })

    test('category select updates the message in place with the chosen category', async () => {
        const client = makeClient([
            makeCommand('play', 'Play music', 'music'),
            makeCommand('ban', 'Ban a user', 'general'),
        ])
        const interaction = makeSelectInteraction('general')

        await handleHelpCategorySelect(
            asInteraction<StringSelectMenuInteraction>(interaction),
            createMockClient(client),
        )

        expect(interaction.update).toHaveBeenCalledTimes(1)
        expect(interaction.reply).not.toHaveBeenCalled()
        const call = interaction.update.mock.calls[0][0] as {
            embeds: Array<{
                data: { fields?: Array<{ name: string; value: string }> }
            }>
        }
        const fields = call.embeds[0].data.fields ?? []
        const combined = fields.map((f) => `${f.name} ${f.value}`).join(' ')
        expect(combined).toContain('/ban')
        expect(combined).not.toContain('/play')
    })

    test('category select pages a large category across update and follow-ups', async () => {
        const commands = Array.from({ length: 250 }, (_, i) =>
            makeCommand(
                `cmd${i}`,
                `Description for command number ${i} that is long enough to fill pages`,
                'general',
            ),
        )
        const client = makeClient(commands)
        const interaction = makeSelectInteraction('general')

        await handleHelpCategorySelect(
            asInteraction<StringSelectMenuInteraction>(interaction),
            createMockClient(client),
        )

        expect(interaction.update).toHaveBeenCalledTimes(1)
        expect(interaction.followUp.mock.calls.length).toBeGreaterThan(0)
    })

    test('category select replies with an error when update fails', async () => {
        const client = makeClient([makeCommand('play', 'Play music', 'music')])
        const interaction = makeSelectInteraction('music')
        interaction.update.mockRejectedValueOnce(new Error('stale interaction'))

        await handleHelpCategorySelect(
            asInteraction<StringSelectMenuInteraction>(interaction),
            createMockClient(client),
        )

        expect(errorLog).toHaveBeenCalled()
        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('category select rejects a click from someone other than the invoker', async () => {
        const client = makeClient([makeCommand('play', 'Play music', 'music')])
        const interaction = makeSelectInteraction('music', 'someone-else')

        await handleHelpCategorySelect(
            asInteraction<StringSelectMenuInteraction>(interaction),
            createMockClient(client),
        )

        expect(interaction.update).not.toHaveBeenCalled()
        expect(interactionReply).toHaveBeenCalledTimes(1)
        const call = interactionReply.mock.calls[0][0] as {
            content: { content?: string; ephemeral?: boolean }
        }
        expect(call.content.ephemeral).toBe(true)
        expect(call.content.content).toBe(
            "This menu isn't yours to use. Run the command yourself to browse categories.",
        )
    })

    test('category select allows a click with no interactionMetadata to be rejected, not crash', async () => {
        const client = makeClient([makeCommand('play', 'Play music', 'music')])
        const interaction = {
            ...makeSelectInteraction('music'),
            message: {},
        }

        await handleHelpCategorySelect(
            asInteraction<StringSelectMenuInteraction>(interaction),
            createMockClient(client),
        )

        expect(interaction.update).not.toHaveBeenCalled()
        expect(interactionReply).toHaveBeenCalledTimes(1)
    })

    test('catches errors and replies with error message', async () => {
        const client = makeClient([makeCommand('ping', 'Check latency')])
        const interaction = createMockInteraction({
            ...makeInteraction(),
            user: {
                id: 'u1',
                tag: 'alice#0000',
                displayAvatarURL: () => {
                    throw new Error('avatar unavailable')
                },
            },
        })

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
        const call = interactionReply.mock.calls[0][0] as {
            content: { content?: string }
        }
        expect(call.content.content).toContain('Something went wrong')
        expect(errorLog).toHaveBeenCalled()
    })

    test('handles empty command list', async () => {
        const client = makeClient([])
        const interaction = createMockInteraction(makeInteraction())

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        expect(interactionReply).toHaveBeenCalledTimes(1)
        const call = interactionReply.mock.calls[0][0] as {
            content: { embeds?: unknown[] }
        }
        expect(Array.isArray(call.content.embeds)).toBe(true)
    })
})

describe('/help on the hosted bot (#2736)', () => {
    beforeEach(() => {
        delete process.env.HOSTED_MUSIC_ONLY_COMMANDS
    })

    test('offers no category whose commands are not registered here', async () => {
        const client = makeClient([
            makeCommand('play', 'Play music', 'music'),
            makeCommand('ban', 'Ban a user', 'general'),
        ])
        const interaction = createMockInteraction({
            ...makeInteraction(),
            guildId: '2',
        })

        await helpCommand.execute({
            client: createMockClient(client),
            interaction,
        })

        const call = interactionReply.mock.calls[0][0] as {
            content: {
                components: Array<{
                    components: Array<{
                        options: Array<{ data: { value: string } }>
                    }>
                }>
            }
        }
        const values = call.content.components[0].components[0].options.map(
            (o) => o.data.value,
        )
        expect(values).toEqual(['music'])
    })
})
