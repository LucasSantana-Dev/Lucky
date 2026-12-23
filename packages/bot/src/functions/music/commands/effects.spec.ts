jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: jest.fn(),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createErrorEmbed: jest.fn((title: string, desc?: string) => ({
        title,
        description: desc,
    })),
    createSuccessEmbed: jest.fn((title: string, desc?: string) => ({
        title,
        description: desc,
    })),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: jest.fn(),
}))

const requireSameVoiceChannelMock = jest.fn(async (..._args: unknown[]) => true)

jest.mock('../../../utils/command/commandValidations', () => ({
    requireSameVoiceChannel: (...args: unknown[]) =>
        requireSameVoiceChannelMock(...args),
    requireGuild: jest.fn(async () => true),
    requireQueue: jest.fn(async () => true),
    requireIsPlaying: jest.fn(async () => true),
    requireDJRoleInGuild: jest.fn(async () => true),
}))

const updateGuildSettings = jest.fn(async (..._args: unknown[]) => true)
jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        updateGuildSettings: (...args: unknown[]) =>
            updateGuildSettings(...args),
    },
}))

const setTransitionFadePreference = jest.fn()
const stopTransitionFade = jest.fn()
const isTransitionFadeGloballyDisabled = jest.fn(() => false)
jest.mock('../../../handlers/player/transitionFade', () => ({
    isTransitionFadeGloballyDisabled: () => isTransitionFadeGloballyDisabled(),
    setTransitionFadePreference: (...args: unknown[]) =>
        setTransitionFadePreference(...args),
    stopTransitionFade: (...args: unknown[]) => stopTransitionFade(...args),
}))

jest.mock('@lucky/shared/utils/guards', () => ({
    assertDefined: jest.fn((value: unknown) => value),
}))

import effectsCommand from './effects'
import { interactionReply } from '../../../utils/general/interactionReply'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import {
    requireGuild,
    requireQueue,
    requireIsPlaying,
    requireDJRoleInGuild,
} from '../../../utils/command/commandValidations'

const createQueue = () => ({
    filters: {
        ffmpeg: {
            filters: [] as string[],
            setFilters: jest.fn(async (_filters: string[]) => undefined),
        },
        resampler: {
            toggleFilter: jest.fn(() => true),
            setFilter: jest.fn(),
        },
    },
})

const createInteraction = (
    subcommand: string,
    level: number | null = null,
) => ({
    guildId: 'guild-1',
    deferReply: jest.fn(async () => undefined),
    options: {
        getSubcommand: jest.fn(() => subcommand),
        getInteger: jest.fn(() => level),
        getBoolean: jest.fn(() => level === 1),
    },
})

const execute = effectsCommand.execute as unknown as (params: {
    client: unknown
    interaction: ReturnType<typeof createInteraction>
}) => Promise<void>

describe('effects command', () => {
    let queue: ReturnType<typeof createQueue>

    beforeEach(() => {
        jest.clearAllMocks()
        queue = createQueue()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({ queue })
        ;(requireGuild as jest.Mock).mockResolvedValue(true)
        ;(requireQueue as jest.Mock).mockResolvedValue(true)
        ;(requireIsPlaying as jest.Mock).mockResolvedValue(true)
        ;(requireDJRoleInGuild as jest.Mock).mockResolvedValue(true)
    })

    it('refuses a member outside the bot voice channel (#3266)', async () => {
        requireSameVoiceChannelMock.mockResolvedValueOnce(false)
        const interaction = createInteraction('reset') as any

        await execute({ client: {}, interaction })

        expect(requireSameVoiceChannelMock).toHaveBeenCalledWith(
            queue,
            interaction,
        )
        expect(requireQueue).not.toHaveBeenCalled()
        expect(queue.filters.ffmpeg.setFilters).not.toHaveBeenCalled()
    })

    it('stops before resolving a queue when not in a guild', async () => {
        ;(requireGuild as jest.Mock).mockResolvedValue(false)

        await execute({
            client: {},
            interaction: createInteraction('reset') as any,
        })

        expect(resolveGuildQueue).not.toHaveBeenCalled()
    })

    it('stops when the caller lacks the DJ role', async () => {
        ;(requireDJRoleInGuild as jest.Mock).mockResolvedValue(false)

        await execute({
            client: {},
            interaction: createInteraction('reset') as any,
        })

        expect(resolveGuildQueue).not.toHaveBeenCalled()
    })

    it('stops when there is no active queue', async () => {
        ;(requireQueue as jest.Mock).mockResolvedValue(false)

        await execute({
            client: {},
            interaction: createInteraction('reset') as any,
        })

        expect(queue.filters.ffmpeg.setFilters).not.toHaveBeenCalled()
    })

    it('stops when nothing is playing', async () => {
        ;(requireIsPlaying as jest.Mock).mockResolvedValue(false)

        await execute({
            client: {},
            interaction: createInteraction('reset') as any,
        })

        expect(queue.filters.ffmpeg.setFilters).not.toHaveBeenCalled()
    })

    describe('bassboost', () => {
        it('rejects a level below 0', async () => {
            await execute({
                client: {},
                interaction: createInteraction('bassboost', -1) as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description:
                                '🔊 Bass boost level must be between 0 and 5!',
                        }),
                    ],
                },
            })
            expect(queue.filters.ffmpeg.setFilters).not.toHaveBeenCalled()
        })

        it('rejects a level above 5', async () => {
            await execute({
                client: {},
                interaction: createInteraction('bassboost', 6) as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description:
                                '🔊 Bass boost level must be between 0 and 5!',
                        }),
                    ],
                },
            })
            expect(queue.filters.ffmpeg.setFilters).not.toHaveBeenCalled()
        })

        it('removes only the bass filters at level 0', async () => {
            queue.filters.ffmpeg.filters = ['8D', 'bassboost']
            await execute({
                client: {},
                interaction: createInteraction('bassboost', 0) as any,
            })

            expect(queue.filters.ffmpeg.setFilters.mock.calls).toEqual([
                [['8D']],
            ])
            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description: '🔊 Bass boost disabled',
                        }),
                    ],
                },
            })
        })

        it.each([
            [1, 'bassboost_low'],
            [2, 'bassboost_low'],
            [3, 'bassboost'],
            [4, 'bassboost'],
            [5, 'bassboost_high'],
        ])('applies the mapped filter for level %i', async (level, filter) => {
            await execute({
                client: {},
                interaction: createInteraction('bassboost', level) as any,
            })

            expect(queue.filters.ffmpeg.setFilters).toHaveBeenCalledWith([
                filter,
            ])
            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description: `🔊 Bass boost level set to ${level}`,
                        }),
                    ],
                },
            })
        })

        it('replaces the level already on instead of stacking or undoing it', async () => {
            queue.filters.ffmpeg.filters = ['bassboost']
            for (const level of [3, 5]) {
                await execute({
                    client: {},
                    interaction: createInteraction('bassboost', level) as any,
                })
            }

            expect(queue.filters.ffmpeg.setFilters.mock.calls).toEqual([
                [['bassboost']],
                [['bassboost_high']],
            ])
        })

        // 2026-12-18: the stream restart took 3 to 10 s, so every answer
        // came after Discord had closed the interaction.
        it.each([
            ['bassboost', 3],
            ['reset', null],
        ] as const)(
            'acknowledges %s before the stream restarts',
            async (subcommand, level) => {
                const interaction = createInteraction(subcommand, level) as any

                await execute({ client: {}, interaction })

                expect(
                    interaction.deferReply.mock.invocationCallOrder[0],
                ).toBeLessThan(
                    queue.filters.ffmpeg.setFilters.mock.invocationCallOrder[0],
                )
            },
        )

        it('reports failure when applying the filter rejects', async () => {
            ;(
                queue.filters.ffmpeg.setFilters as jest.Mock
            ).mockRejectedValueOnce(new Error('ffmpeg unavailable'))

            await execute({
                client: {},
                interaction: createInteraction('bassboost', 3) as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            title: 'Error',
                            description: 'Failed to apply bass boost effect.',
                        }),
                    ],
                },
            })
        })
    })

    describe('nightcore', () => {
        it('reports enabled when the resampler toggles on', async () => {
            ;(
                queue.filters.resampler.toggleFilter as jest.Mock
            ).mockReturnValue(true)

            await execute({
                client: {},
                interaction: createInteraction('nightcore') as any,
            })

            expect(queue.filters.resampler.toggleFilter).toHaveBeenCalledWith(
                'nightcore',
            )
            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description: '🎵 Nightcore enabled',
                        }),
                    ],
                },
            })
        })

        it('reports disabled when the resampler toggles off', async () => {
            ;(
                queue.filters.resampler.toggleFilter as jest.Mock
            ).mockReturnValue(false)

            await execute({
                client: {},
                interaction: createInteraction('nightcore') as any,
            })

            expect(queue.filters.resampler.toggleFilter).toHaveBeenCalledWith(
                'nightcore',
            )
            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description: '🎵 Nightcore disabled',
                        }),
                    ],
                },
            })
        })

        it('reports disabled when the queue has no resampler', async () => {
            ;(queue.filters as { resampler?: unknown }).resampler = undefined

            await execute({
                client: {},
                interaction: createInteraction('nightcore') as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            description: '🎵 Nightcore disabled',
                        }),
                    ],
                },
            })
        })

        it('reports failure when toggling throws', async () => {
            ;(
                queue.filters.resampler.toggleFilter as jest.Mock
            ).mockImplementation(() => {
                throw new Error('resampler unavailable')
            })

            await execute({
                client: {},
                interaction: createInteraction('nightcore') as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            title: 'Error',
                            description: 'Failed to toggle nightcore effect.',
                        }),
                    ],
                },
            })
        })
    })

    describe('reset', () => {
        it('clears ffmpeg filters and disables nightcore', async () => {
            await execute({
                client: {},
                interaction: createInteraction('reset') as any,
            })

            expect(queue.filters.ffmpeg.setFilters).toHaveBeenCalledWith([])
            expect(queue.filters.resampler.setFilter).toHaveBeenCalledWith(null)
            expect(queue.filters.resampler.toggleFilter).not.toHaveBeenCalled()
            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            title: 'Effects reset',
                            description: '✨ All effects have been cleared.',
                        }),
                    ],
                },
            })
        })

        it('does not crash when the queue has no resampler', async () => {
            ;(queue.filters as { resampler?: unknown }).resampler = undefined

            await execute({
                client: {},
                interaction: createInteraction('reset') as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({ title: 'Effects reset' }),
                    ],
                },
            })
        })

        it('reports failure when clearing filters rejects', async () => {
            ;(
                queue.filters.ffmpeg.setFilters as jest.Mock
            ).mockRejectedValueOnce(new Error('ffmpeg unavailable'))

            await execute({
                client: {},
                interaction: createInteraction('reset') as any,
            })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction: expect.anything(),
                content: {
                    embeds: [
                        expect.objectContaining({
                            title: 'Error',
                            description: 'Failed to reset effects.',
                        }),
                    ],
                },
            })
        })
    })

    describe('fade', () => {
        const fadeInteraction = (enabled: boolean) =>
            createInteraction('fade', enabled ? 1 : 0) as any

        it('turns smooth transitions off for the server, even with nothing playing', async () => {
            ;(requireIsPlaying as jest.Mock).mockResolvedValue(false)

            await execute({ client: {}, interaction: fadeInteraction(false) })

            expect(updateGuildSettings).toHaveBeenCalledWith('guild-1', {
                transitionFade: false,
            })
            expect(setTransitionFadePreference).toHaveBeenCalledWith(
                'guild-1',
                false,
            )
            expect(stopTransitionFade).toHaveBeenCalledWith('guild-1', queue)
            expect(requireSameVoiceChannelMock).not.toHaveBeenCalled()
            expect(requireIsPlaying).not.toHaveBeenCalled()
            expect(interactionReply).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: {
                        embeds: [
                            expect.objectContaining({
                                title: 'Smooth transitions',
                                description:
                                    expect.stringContaining('turned off'),
                            }),
                        ],
                    },
                }),
            )
        })

        it('turns them back on from the next track', async () => {
            await execute({ client: {}, interaction: fadeInteraction(true) })

            expect(updateGuildSettings).toHaveBeenCalledWith('guild-1', {
                transitionFade: true,
            })
            expect(setTransitionFadePreference).toHaveBeenCalledWith(
                'guild-1',
                true,
            )
            expect(stopTransitionFade).not.toHaveBeenCalled()
        })

        it('acknowledges before saving, so a slow write still gets a reply', async () => {
            const interaction = fadeInteraction(false)
            updateGuildSettings.mockImplementationOnce(async () => {
                expect(interaction.deferReply).toHaveBeenCalled()
                return true
            })

            await execute({ client: {}, interaction })

            expect(updateGuildSettings).toHaveBeenCalled()
        })

        it('says the fade is off for the whole bot when the global switch is off', async () => {
            isTransitionFadeGloballyDisabled.mockReturnValueOnce(true)

            await execute({ client: {}, interaction: fadeInteraction(true) })

            expect(interactionReply).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: {
                        embeds: [
                            expect.objectContaining({
                                description:
                                    expect.stringContaining('whole bot'),
                            }),
                        ],
                    },
                }),
            )
        })

        it('keeps the old choice when saving fails', async () => {
            updateGuildSettings.mockResolvedValueOnce(false)

            await execute({ client: {}, interaction: fadeInteraction(false) })

            expect(setTransitionFadePreference).not.toHaveBeenCalled()
            expect(stopTransitionFade).not.toHaveBeenCalled()
            expect(interactionReply).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: {
                        embeds: [
                            expect.objectContaining({
                                description:
                                    'Failed to save the transition setting.',
                            }),
                        ],
                    },
                }),
            )
        })
    })
})
