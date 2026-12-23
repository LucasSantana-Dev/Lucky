import {
    GuildMemberRoleManager,
    PermissionFlagsBits,
    PermissionsBitField,
} from 'discord.js'
import type { ChatInputCommandInteraction, GuildMember } from 'discord.js'

const getGuildSettingsMock = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    guildSettingsService: {
        getGuildSettings: (...args: unknown[]) => getGuildSettingsMock(...args),
    },
}))
jest.mock('@lucky/shared/utils', () => ({
    handleError: jest.fn(),
    createUserErrorMessage: jest.fn(() => 'error'),
    warnLog: jest.fn(),
}))

const interactionReplyMock = jest.fn()
jest.mock('../general/embeds', () => {
    const embed = (title: string, description: string) => ({
        data: { title, description },
    })
    return { errorEmbed: embed, createErrorEmbed: embed }
})
jest.mock('../general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))
const registerPendingPlayMock = jest.fn()
jest.mock('../../services/onboarding/playOnVoiceJoin', () => ({
    registerPendingPlay: (...args: unknown[]) =>
        registerPendingPlayMock(...args),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction:
        async () =>
        (key: string, options?: { channel?: string; command?: string }) =>
            [key, options?.channel, options?.command]
                .filter((part) => part !== undefined)
                .join('|'),
}))

import type { GuildQueue } from 'discord-player'
import {
    requireDJRoleInGuild,
    requireDJRoleHere,
    requireMusicManager,
    requireSameVoiceChannel,
    requireVoiceChannel,
    suggestVoiceChannelId,
    voiceChannelRefusal,
} from './commandValidations'
import { ChannelType } from 'discord.js'

function makeInteraction(
    overrides: Record<string, unknown> = {},
): ChatInputCommandInteraction {
    return {
        guildId: 'guild-1',
        member: {
            permissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        } as GuildMember,
        ...overrides,
    } as unknown as ChatInputCommandInteraction
}

function makeRoleManager(roleIds: string[]): GuildMemberRoleManager {
    const roleManager = Object.create(GuildMemberRoleManager.prototype)
    Object.defineProperty(roleManager, 'cache', {
        value: new Map(roleIds.map((id) => [id, {}])),
    })
    return roleManager as GuildMemberRoleManager
}

describe('requireDJRoleInGuild', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('rejects when the interaction has no guildId', async () => {
        const interaction = makeInteraction({ guildId: null })

        await expect(
            requireDJRoleInGuild(interaction, 'someCheck'),
        ).rejects.toThrow(
            'assertDefined: Guild ID required after someCheck check',
        )
    })

    it('grants members with ManageGuild without consulting guild settings', async () => {
        const interaction = makeInteraction()

        await expect(
            requireDJRoleInGuild(interaction, 'someCheck'),
        ).resolves.toBe(true)
        expect(getGuildSettingsMock).not.toHaveBeenCalled()
    })

    it('passes the resolved guildId to guild settings for a non-manager holding the DJ role', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: {
                permissions: new PermissionsBitField(),
                roles: makeRoleManager(['dj-role']),
            } as GuildMember,
        })

        await expect(
            requireDJRoleInGuild(interaction, 'someCheck'),
        ).resolves.toBe(true)
        expect(getGuildSettingsMock).toHaveBeenCalledWith('guild-1')
    })

    it('grants a raw member whose role id list holds the DJ role', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: ['other', 'dj-role'] },
        })

        await expect(
            requireDJRoleInGuild(interaction, 'someCheck'),
        ).resolves.toBe(true)
    })

    it('refuses a raw member whose role id list lacks the DJ role', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: ['other'] },
        })

        await expect(
            requireDJRoleInGuild(interaction, 'someCheck'),
        ).resolves.toBe(false)
        expect(interactionReplyMock).toHaveBeenCalledWith({
            interaction,
            content: {
                embeds: [
                    {
                        data: {
                            title: 'music.dj.onlyTitle',
                            description: 'music.dj.only',
                        },
                    },
                ],
                ephemeral: true,
            },
        })
    })
})

describe('requireDJRoleHere', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('passes outside a server without reading settings', async () => {
        await expect(
            requireDJRoleHere(makeInteraction({ guildId: null })),
        ).resolves.toBe(true)
        expect(getGuildSettingsMock).not.toHaveBeenCalled()
    })

    it('checks the role of the interaction server', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: ['other'] },
        })

        await expect(requireDJRoleHere(interaction)).resolves.toBe(false)
        expect(getGuildSettingsMock).toHaveBeenCalledWith('guild-1')
    })
})

describe('requireMusicManager (#3269)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('grants members with Manage Server', async () => {
        await expect(
            requireMusicManager(makeInteraction(), 'guild-1'),
        ).resolves.toBe(true)
        expect(getGuildSettingsMock).not.toHaveBeenCalled()
    })

    it('grants a raw member whose Manage Server comes from memberPermissions', async () => {
        const interaction = makeInteraction({
            member: { permissions: '0', roles: [] },
            memberPermissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        })

        await expect(requireMusicManager(interaction, 'guild-1')).resolves.toBe(
            true,
        )
        expect(getGuildSettingsMock).not.toHaveBeenCalled()
    })

    it('grants a DJ role holder', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: ['dj-role'] },
        })

        await expect(requireMusicManager(interaction, 'guild-1')).resolves.toBe(
            true,
        )
    })

    it('refuses everyone else when no DJ role is configured', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: null })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: [] },
        })

        await expect(requireMusicManager(interaction, 'guild-1')).resolves.toBe(
            false,
        )
        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({ ephemeral: true }),
            }),
        )
    })

    it('refuses a member without the configured DJ role', async () => {
        getGuildSettingsMock.mockResolvedValueOnce({ djRoleId: 'dj-role' })
        const interaction = makeInteraction({
            member: { permissions: '0', roles: ['other'] },
        })

        await expect(requireMusicManager(interaction, 'guild-1')).resolves.toBe(
            false,
        )
    })
})

function makeVoiceInteraction(
    userChannelId: string | null,
    botChannelId: string | null = null,
) {
    return {
        guildId: 'guild-1',
        commandName: 'stop',
        user: { id: 'user-1' },
        member: {
            voice: {
                channelId: userChannelId,
                channel: userChannelId ? { id: userChannelId } : null,
            },
        },
        guild: { members: { me: { voice: { channelId: botChannelId } } } },
        deferred: false,
        replied: false,
        deferReply: jest.fn().mockResolvedValue(undefined),
    }
}

function makeQueue(channelId: string | null): GuildQueue {
    return {
        channel: channelId ? { id: channelId } : null,
    } as unknown as GuildQueue
}

function asSuggestion(
    interaction: unknown,
): Parameters<typeof suggestVoiceChannelId>[0] {
    return interaction as Parameters<typeof suggestVoiceChannelId>[0]
}

function asCommand(interaction: unknown): ChatInputCommandInteraction {
    return interaction as ChatInputCommandInteraction
}

describe('voiceChannelRefusal', () => {
    it('refuses a member who is in no voice channel', () => {
        const interaction = makeVoiceInteraction(null)

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toEqual({ reason: 'notInVoice' })
    })

    it('refuses a member in a different channel than the queue', () => {
        const interaction = makeVoiceInteraction('vc-other')

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toEqual({ reason: 'otherChannel', botChannelId: 'vc-bot' })
    })

    it('falls back to the bot voice state when no queue exists', () => {
        const interaction = makeVoiceInteraction('vc-other', 'vc-bot')

        expect(voiceChannelRefusal(asCommand(interaction), null)).toEqual({
            reason: 'otherChannel',
            botChannelId: 'vc-bot',
        })
    })

    it('allows a member in the same channel as the queue', () => {
        const interaction = makeVoiceInteraction('vc-bot')

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toBeNull()
    })

    it('lets a Manage Server member control the music from another channel', () => {
        const interaction = makeVoiceInteraction('vc-other')
        ;(interaction.member as Record<string, unknown>).permissions =
            new PermissionsBitField(PermissionFlagsBits.ManageGuild)

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toBeNull()
    })

    it('lets a Manage Server member control the music from outside voice', () => {
        const interaction = makeVoiceInteraction(null)
        ;(interaction.member as Record<string, unknown>).permissions =
            new PermissionsBitField(PermissionFlagsBits.ManageGuild)

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toBeNull()
    })

    it('reads Manage Server from memberPermissions when the member is raw', () => {
        const interaction = {
            ...makeVoiceInteraction('vc-other'),
            memberPermissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        }
        ;(interaction.member as Record<string, unknown>).permissions = '32'

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toBeNull()
    })

    it('refuses a manager outside the channel when managers are not exempt', () => {
        const interaction = {
            ...makeVoiceInteraction('vc-other'),
            memberPermissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        }

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot'), {
                allowManagers: false,
            }),
        ).toEqual({ reason: 'otherChannel', botChannelId: 'vc-bot' })
    })

    it('still refuses a member whose permissions lack Manage Server', () => {
        const interaction = makeVoiceInteraction('vc-other')
        ;(interaction.member as Record<string, unknown>).permissions =
            new PermissionsBitField(PermissionFlagsBits.SendMessages)

        expect(
            voiceChannelRefusal(asCommand(interaction), makeQueue('vc-bot')),
        ).toEqual({ reason: 'otherChannel', botChannelId: 'vc-bot' })
    })

    it('allows any voice member when the bot is not connected', () => {
        const interaction = makeVoiceInteraction('vc-any')

        expect(voiceChannelRefusal(asCommand(interaction), null)).toBeNull()
    })
})

describe('requireSameVoiceChannel', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('replies ephemerally, deferring as ephemeral first, when outside the bot channel', async () => {
        const interaction = makeVoiceInteraction('vc-other')

        await expect(
            requireSameVoiceChannel(
                makeQueue('vc-bot'),
                asCommand(interaction),
            ),
        ).resolves.toBe(false)

        expect(interaction.deferReply).toHaveBeenCalledWith({ flags: 64 })
        expect(interactionReplyMock).toHaveBeenCalledTimes(1)
        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.ephemeral).toBe(true)
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notSameVoice|<#vc-bot>',
        )
        expect(content.embeds[0].data.title).toBe(
            'music.errors.notSameVoiceTitle',
        )
    })

    it('replies with the translated not-in-voice error when the member is in no channel', async () => {
        const interaction = makeVoiceInteraction(null)

        await expect(
            requireSameVoiceChannel(null, asCommand(interaction)),
        ).resolves.toBe(false)

        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.ephemeral).toBe(true)
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notInVoice',
        )
    })

    it('still refuses ephemerally when the ephemeral defer rejects', async () => {
        const interaction = makeVoiceInteraction('vc-other')
        interaction.deferReply.mockRejectedValueOnce(
            Object.assign(new Error('Unknown interaction'), { code: 10062 }),
        )

        await expect(
            requireSameVoiceChannel(
                makeQueue('vc-bot'),
                asCommand(interaction),
            ),
        ).resolves.toBe(false)

        expect(interactionReplyMock).toHaveBeenCalledTimes(1)
        expect(interactionReplyMock.mock.calls[0][0].content.ephemeral).toBe(
            true,
        )
    })

    it('does not defer again when the interaction is already acknowledged', async () => {
        const interaction = {
            ...makeVoiceInteraction('vc-other'),
            deferred: true,
        }

        await requireSameVoiceChannel(
            makeQueue('vc-bot'),
            asCommand(interaction),
        )

        expect(interaction.deferReply).not.toHaveBeenCalled()
    })

    it('passes without replying when the member shares the bot channel', async () => {
        const interaction = makeVoiceInteraction('vc-bot')

        await expect(
            requireSameVoiceChannel(
                makeQueue('vc-bot'),
                asCommand(interaction),
            ),
        ).resolves.toBe(true)

        expect(interaction.deferReply).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })
})

describe('requireVoiceChannel onboarding hint', () => {
    const JOIN = new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
    ])
    const NONE = new PermissionsBitField()

    function voiceChannel(
        id: string,
        listeners: number,
        options: {
            type?: ChannelType
            memberPerms?: PermissionsBitField
            botPerms?: PermissionsBitField
            bots?: number
        } = {},
    ) {
        const members = [
            ...Array.from({ length: listeners }, () => ({
                user: { bot: false },
            })),
            ...Array.from({ length: options.bots ?? 0 }, () => ({
                user: { bot: true },
            })),
        ]
        return {
            id,
            type: options.type ?? ChannelType.GuildVoice,
            members: {
                filter: (fn: (m: unknown) => boolean) => ({
                    size: members.filter(fn).length,
                }),
            },
            permissionsFor: (target: { id: string }) =>
                target.id === 'bot'
                    ? (options.botPerms ?? JOIN)
                    : (options.memberPerms ?? JOIN),
        }
    }

    function makeGuildInteraction(
        channels: unknown[],
        overrides: Record<string, unknown> = {},
    ) {
        return {
            guildId: 'guild-1',
            commandName: 'play',
            user: { id: 'user-1' },
            member: { id: 'user-1', voice: { channel: null } },
            deferred: false,
            replied: false,
            deferReply: jest.fn().mockResolvedValue(undefined),
            guild: {
                afkChannelId: 'afk',
                members: { me: { id: 'bot' } },
                channels: {
                    cache: new Map(
                        channels.map((c) => [(c as { id: string }).id, c]),
                    ),
                },
            },
            ...overrides,
        }
    }

    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('points at the busiest voice channel both can use, skipping AFK, text and locked ones', () => {
        const interaction = makeGuildInteraction([
            voiceChannel('quiet', 0),
            voiceChannel('busy', 3, { bots: 4 }),
            voiceChannel('afk', 9),
            voiceChannel('text', 9, { type: ChannelType.GuildText }),
            voiceChannel('locked', 8, { memberPerms: NONE }),
            voiceChannel('mute-bot', 7, { botPerms: NONE }),
        ])

        expect(suggestVoiceChannelId(asSuggestion(interaction))).toBe('busy')
    })

    it('returns null when no voice channel fits', () => {
        const interaction = makeGuildInteraction([
            voiceChannel('locked', 1, { memberPerms: NONE }),
        ])

        expect(suggestVoiceChannelId(asSuggestion(interaction))).toBeNull()
        expect(
            suggestVoiceChannelId(asSuggestion({ member: null, guild: null })),
        ).toBeNull()
    })

    it('refuses with a translated, clickable channel and the command to resend', async () => {
        const interaction = makeGuildInteraction([voiceChannel('vc-1', 0)])

        await expect(requireVoiceChannel(asCommand(interaction))).resolves.toBe(
            false,
        )

        expect(interaction.deferReply).toHaveBeenCalledWith({ flags: 64 })
        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.ephemeral).toBe(true)
        expect(content.embeds[0].data.title).toBe(
            'music.errors.notInVoiceTitle',
        )
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notInVoiceJoinChannel|<#vc-1>|/play',
        )
    })

    it('falls back to a plain translated retry hint without a channel', async () => {
        const interaction = makeGuildInteraction([], { deferred: true })

        await requireVoiceChannel(asCommand(interaction))

        expect(interaction.deferReply).not.toHaveBeenCalled()
        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notInVoiceRetry|/play',
        )
    })

    it('waits for the member to join and says the song starts by itself', async () => {
        const interaction = makeGuildInteraction([voiceChannel('vc-1', 0)])
        const onJoin = jest.fn()

        await requireVoiceChannel(asCommand(interaction), { onJoin })

        expect(registerPendingPlayMock).toHaveBeenCalledWith(
            'guild-1',
            'user-1',
            onJoin,
        )
        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notInVoiceAutoStart|<#vc-1>',
        )
    })

    it('says the song starts by itself without a channel to suggest', async () => {
        const interaction = makeGuildInteraction([])

        await requireVoiceChannel(asCommand(interaction), {
            onJoin: jest.fn(),
        })

        const { content } = interactionReplyMock.mock.calls[0][0]
        expect(content.embeds[0].data.description).toBe(
            'music.errors.notInVoiceAutoStartAny',
        )
    })

    it.each([
        [
            'full',
            { full: true, botPerms: JOIN },
            'music.errors.voiceFullTitle',
            'music.errors.voiceFull|<#vc-1>',
        ],
        [
            'closed to the bot',
            { full: false, botPerms: NONE },
            'music.station.missingPermissionsTitle',
            'music.station.missingPermissionsDescription',
        ],
    ])(
        'says why it cannot join when the channel is %s',
        async (_name, { full, botPerms }, title, description) => {
            const channel = { ...voiceChannel('vc-1', 2, { botPerms }), full }
            const interaction = makeGuildInteraction([], {
                member: { id: 'user-1', voice: { channel } },
            })

            await expect(
                requireVoiceChannel(asCommand(interaction)),
            ).resolves.toBe(false)

            const { content } = interactionReplyMock.mock.calls[0][0]
            expect(content.ephemeral).toBe(true)
            expect(content.embeds[0].data).toEqual({ title, description })
        },
    )

    it('does not judge the channel while the bot plays somewhere else', async () => {
        const channel = { ...voiceChannel('vc-1', 2), full: true }
        const interaction = makeGuildInteraction([], {
            member: { id: 'user-1', voice: { channel } },
        })
        Object.assign(interaction.guild.members.me, {
            voice: { channelId: 'vc-2' },
        })

        await expect(requireVoiceChannel(asCommand(interaction))).resolves.toBe(
            true,
        )
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('passes without replying when the member is in voice', async () => {
        const interaction = makeGuildInteraction([], {
            member: {
                id: 'user-1',
                voice: { channel: voiceChannel('vc-1', 1) },
            },
        })

        await expect(requireVoiceChannel(asCommand(interaction))).resolves.toBe(
            true,
        )
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })
})
