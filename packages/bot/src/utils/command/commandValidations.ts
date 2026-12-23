import type {
    ChatInputCommandInteraction,
    EmbedBuilder,
    GuildMember,
} from 'discord.js'
import type { TFunction } from 'i18next'
import {
    ChannelType,
    GuildMemberRoleManager,
    PermissionsBitField,
    PermissionFlagsBits,
} from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { errorEmbed, createErrorEmbed } from '../general/embeds'
import { interactionReply } from '../general/interactionReply'
import { botJoinBlock, type BotJoinBlock } from './botJoinBlock'
import {
    handleError,
    createUserErrorMessage,
    warnLog,
} from '@lucky/shared/utils'
import { guildSettingsService } from '@lucky/shared/services'
import { assertDefined } from '@lucky/shared/utils/guards'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { registerPendingPlay } from '../../services/onboarding/playOnVoiceJoin'

export async function requireGuild(
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    if (!interaction.guildId) {
        const error = handleError(
            new Error('Command can only be used in a guild/server'),
            {
                guildId: interaction.guildId ?? undefined,
                userId: interaction.user.id,
            },
        )

        await interactionReply({
            interaction,
            content: {
                embeds: [errorEmbed('Error', createUserErrorMessage(error))],
            },
        })
        return false
    }
    return true
}

type VoiceChannelCandidate = {
    id: string
    type: ChannelType
    members: {
        filter: (fn: (member: GuildMember) => boolean) => { size: number }
    }
    permissionsFor: (
        target: GuildMember,
    ) => Readonly<PermissionsBitField> | null
}

const MEMBER_JOIN_PERMISSIONS = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.Connect,
]
const BOT_PLAY_PERMISSIONS = [
    ...MEMBER_JOIN_PERMISSIONS,
    PermissionFlagsBits.Speak,
]

/** Voice channel the member can join and Lucky can play in. */
function isJoinableVoiceChannel(
    channel: VoiceChannelCandidate,
    member: GuildMember,
    me: GuildMember,
): boolean {
    return (
        channel.type === ChannelType.GuildVoice &&
        Boolean(channel.permissionsFor(member)?.has(MEMBER_JOIN_PERMISSIONS)) &&
        Boolean(channel.permissionsFor(me)?.has(BOT_PLAY_PERMISSIONS))
    )
}

function humanListeners(channel: VoiceChannelCandidate): number {
    return channel.members.filter((m) => !m.user?.bot).size
}

type SuggestionInteraction = {
    member: unknown
    guild?: {
        afkChannelId?: string | null
        members?: { me?: GuildMember | null }
        channels?: { cache?: { values: () => Iterable<unknown> } }
    } | null
}

function suggestionContext(interaction: SuggestionInteraction): {
    member: GuildMember
    me: GuildMember
    channels: Iterable<unknown>
    afkChannelId: string | null
} | null {
    const guild = interaction.guild
    const member = interaction.member as GuildMember | null
    const me = guild?.members?.me
    const cache = guild?.channels?.cache
    if (!member || !me || !cache) return null
    return {
        member,
        me,
        channels: cache.values(),
        afkChannelId: guild?.afkChannelId ?? null,
    }
}

/**
 * A voice channel to point a member at when they ran a music command from
 * outside voice: one they can join and Lucky can play in, the busiest first,
 * skipping the AFK channel. Prod 2026-11-29: a new guild got the bare "join a
 * voice channel" error three times in a minute, in English, and removed the
 * bot. A clickable channel turns the dead end into one tap.
 */
export function suggestVoiceChannelId(
    interaction: SuggestionInteraction,
): string | null {
    const context = suggestionContext(interaction)
    if (!context) return null

    let best: { id: string; listeners: number } | null = null
    for (const raw of context.channels) {
        const channel = raw as VoiceChannelCandidate
        if (channel.id === context.afkChannelId) continue
        if (!isJoinableVoiceChannel(channel, context.member, context.me)) {
            continue
        }
        const listeners = humanListeners(channel)
        if (!best || listeners > best.listeners) {
            best = { id: channel.id, listeners }
        }
    }
    return best?.id ?? null
}

/**
 * Tells the member why the bot cannot get into their channel. Only asked when
 * the bot is in no channel: otherwise the command is about the running session.
 */
async function refuseUnjoinableChannel(
    interaction: ChatInputCommandInteraction,
    channelId: string,
    block: BotJoinBlock,
): Promise<void> {
    warnLog({
        message: `requireVoiceChannel: bot cannot join (${block})`,
        data: {
            commandName: interaction.commandName,
            guildId: interaction.guildId ?? undefined,
            channelId,
        },
    })
    if (!interaction.deferred && !interaction.replied) {
        try {
            await interaction.deferReply({ flags: 64 })
        } catch {
            // interactionReply below records an expired interaction.
        }
    }
    const t = await translatorForInteraction(interaction)
    const embed =
        block === 'full'
            ? createErrorEmbed(
                  t('music.errors.voiceFullTitle'),
                  t('music.errors.voiceFull', { channel: `<#${channelId}>` }),
              )
            : createErrorEmbed(
                  t('music.station.missingPermissionsTitle'),
                  t('music.station.missingPermissionsDescription'),
              )
    await interactionReply({
        interaction,
        content: { embeds: [embed], ephemeral: true },
    })
}

/**
 * Refuses a command from outside voice. With `onJoin`, the refusal also
 * waits a few minutes for the member to join a channel and then runs it, so
 * a /play sent too early still plays.
 */
export async function requireVoiceChannel(
    interaction: ChatInputCommandInteraction,
    options: { onJoin?: () => Promise<void> } = {},
): Promise<boolean> {
    const member = interaction.member as GuildMember
    const channel = member?.voice?.channel
    if (channel) {
        const me = interaction.guild?.members?.me
        const block = me?.voice?.channelId ? null : botJoinBlock(channel, me)
        if (!block) return true
        await refuseUnjoinableChannel(interaction, channel.id, block)
        return false
    }

    const suggestedChannelId = suggestVoiceChannelId(interaction)
    warnLog({
        message: 'requireVoiceChannel: user not in voice channel',
        data: {
            commandName: interaction.commandName,
            userId: interaction.user.id,
            guildId: interaction.guildId ?? undefined,
            suggestedChannel: suggestedChannelId !== null,
        },
    })

    // Acknowledge before the translator lookup, which can miss the language
    // cache and outlast Discord's 3 s window.
    if (!interaction.deferred && !interaction.replied) {
        try {
            await interaction.deferReply({ flags: 64 })
        } catch {
            // interactionReply below records an expired interaction.
        }
    }
    const waitsForJoin = Boolean(options.onJoin && interaction.guildId)
    if (options.onJoin && interaction.guildId) {
        registerPendingPlay(
            interaction.guildId,
            interaction.user.id,
            options.onJoin,
        )
    }
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    t('music.errors.notInVoiceTitle'),
                    notInVoiceDescription(t, {
                        channelId: suggestedChannelId,
                        command: `/${interaction.commandName}`,
                        waitsForJoin,
                    }),
                ),
            ],
            ephemeral: true,
        },
    })
    return false
}

function notInVoiceDescription(
    t: TFunction,
    hint: { channelId: string | null; command: string; waitsForJoin: boolean },
): string {
    const channel = hint.channelId ? `<#${hint.channelId}>` : null
    if (hint.waitsForJoin) {
        return channel
            ? t('music.errors.notInVoiceAutoStart', { channel })
            : t('music.errors.notInVoiceAutoStartAny')
    }
    return channel
        ? t('music.errors.notInVoiceJoinChannel', {
              channel,
              command: hint.command,
          })
        : t('music.errors.notInVoiceRetry', { command: hint.command })
}

type VoiceGuardInteraction = {
    member: unknown
    memberPermissions?: Readonly<PermissionsBitField> | null
    guild?: {
        members?: { me?: { voice?: { channelId?: string | null } } | null }
    } | null
}

export type VoiceChannelRefusal =
    { reason: 'notInVoice' } | { reason: 'otherChannel'; botChannelId: string }

/** The voice channel the member is in, if any. */
function memberVoiceChannelId(member: unknown): string | null {
    const voice = (member as GuildMember | null)?.voice
    return voice?.channelId ?? voice?.channel?.id ?? null
}

function botVoiceChannelId(
    interaction: VoiceGuardInteraction,
    queue: GuildQueue | null,
): string | null {
    return (
        queue?.channel?.id ??
        interaction.guild?.members?.me?.voice?.channelId ??
        null
    )
}

/**
 * Manage Server, read from `memberPermissions` first: a raw or uncached
 * `member` carries its permissions as a bitfield string, not a bitfield.
 */
function canManageGuild(interaction: {
    member: unknown
    memberPermissions?: Readonly<PermissionsBitField> | null
}): boolean {
    const permissions =
        interaction.memberPermissions ??
        (interaction.member as GuildMember | null)?.permissions
    return (
        permissions instanceof PermissionsBitField &&
        permissions.has(PermissionFlagsBits.ManageGuild)
    )
}

/**
 * Why a member may not control the music, or null when they may. The bot's
 * channel comes from the queue, else from its own voice state; when the bot is
 * in no channel, any member in some voice channel passes (#3266). Members with
 * Manage Server pass from anywhere, so they can stop a session they are not in,
 * unless the caller sets `allowManagers: false` (ratings stay with listeners).
 */
export function voiceChannelRefusal(
    interaction: VoiceGuardInteraction,
    queue: GuildQueue | null,
    { allowManagers = true }: { allowManagers?: boolean } = {},
): VoiceChannelRefusal | null {
    if (allowManagers && canManageGuild(interaction)) return null

    const userChannelId = memberVoiceChannelId(interaction.member)
    if (!userChannelId) return { reason: 'notInVoice' }

    const botChannelId = botVoiceChannelId(interaction, queue)
    if (botChannelId && botChannelId !== userChannelId) {
        return { reason: 'otherChannel', botChannelId }
    }
    return null
}

export function voiceChannelRefusalEmbed(
    t: TFunction,
    refusal: VoiceChannelRefusal,
): EmbedBuilder {
    return refusal.reason === 'notInVoice'
        ? createErrorEmbed(
              t('music.errors.notInVoiceTitle'),
              t('music.errors.notInVoice'),
          )
        : createErrorEmbed(
              t('music.errors.notSameVoiceTitle'),
              t('music.errors.notSameVoice', {
                  channel: `<#${refusal.botChannelId}>`,
              }),
          )
}

/**
 * Music controls are for the members listening with the bot. Run before any
 * public defer: the refusal acknowledges ephemerally itself, ahead of the
 * translator lookup that can miss the language cache.
 */
export async function requireSameVoiceChannel(
    queue: GuildQueue | null,
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    const refusal = voiceChannelRefusal(interaction, queue)
    if (!refusal) return true

    warnLog({
        message: `requireSameVoiceChannel: ${refusal.reason}`,
        data: {
            commandName: interaction.commandName,
            userId: interaction.user.id,
            guildId: interaction.guildId ?? undefined,
        },
    })

    if (!interaction.deferred && !interaction.replied) {
        try {
            await interaction.deferReply({ flags: 64 })
        } catch {
            // interactionReply below records an expired interaction.
        }
    }
    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [voiceChannelRefusalEmbed(t, refusal)],
            ephemeral: true,
        },
    })
    return false
}

export async function requireQueue(
    queue: GuildQueue | null,
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    if (!queue) {
        warnLog({
            message: 'requireQueue: no active queue',
            data: {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId ?? undefined,
            },
        })

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    errorEmbed(
                        'No Queue',
                        'No music is playing. Use /play to start.',
                    ),
                ],
            },
        })
        return false
    }
    return true
}

export async function requireCurrentTrack(
    queue: GuildQueue | null,
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    if (!queue?.currentTrack) {
        warnLog({
            message: 'requireCurrentTrack: no current track',
            data: {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId ?? undefined,
            },
        })

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    errorEmbed('Not Playing', 'No track is currently playing.'),
                ],
                ephemeral: true,
            },
        })
        return false
    }
    return true
}

export async function requireIsPlaying(
    queue: GuildQueue | null,
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    if (!queue?.isPlaying()) {
        warnLog({
            message: 'requireIsPlaying: not playing',
            data: {
                commandName: interaction.commandName,
                userId: interaction.user.id,
                guildId: interaction.guildId ?? undefined,
            },
        })

        await interactionReply({
            interaction,
            content: {
                embeds: [
                    errorEmbed('Not Playing', 'No music is currently playing.'),
                ],
                ephemeral: true,
            },
        })
        return false
    }
    return true
}

export async function requireInteractionOptions(
    interaction: ChatInputCommandInteraction,
    options: string[],
) {
    if (!options.includes(interaction.options.getSubcommand() ?? '')) {
        const error = handleError(new Error('Invalid interaction option'), {
            guildId: interaction.guildId ?? undefined,
            userId: interaction.user.id,
        })

        await interactionReply({
            interaction,
            content: {
                embeds: [errorEmbed('Error', createUserErrorMessage(error))],
            },
        })
        return false
    }
    return true
}

/** A raw or uncached member lists its roles as an array of role ids. */
function memberHasRole(member: GuildMember, roleId: string): boolean {
    const roles = member.roles as GuildMemberRoleManager | string[] | undefined
    if (roles instanceof GuildMemberRoleManager) return roles.cache.has(roleId)
    return Array.isArray(roles) && roles.includes(roleId)
}

/**
 * Whether a member may drive the music when the server has a DJ role: no DJ
 * role configured, Manage Server, or the role itself. Used by slash
 * commands and player buttons (through interactionMayControlMusic) and by
 * the dashboard (webMusic/djGate), so the DJ role means the same everywhere.
 */
export async function memberMayControlMusic(
    member: GuildMember | null | undefined,
    guildId: string,
    canManage: boolean,
): Promise<boolean> {
    if (canManage) return true
    const settings = await guildSettingsService.getGuildSettings(guildId)
    if (!settings?.djRoleId) return true
    if (!member) return false
    return memberHasRole(member, settings.djRoleId)
}

/** Whether the member of a slash command or button may drive the music. */
export function interactionMayControlMusic(
    interaction: {
        member: unknown
        memberPermissions?: Readonly<PermissionsBitField> | null
    },
    guildId: string,
): Promise<boolean> {
    return memberMayControlMusic(
        interaction.member as GuildMember | null,
        guildId,
        canManageGuild(interaction),
    )
}

/** The "DJ only" refusal, pointing everyone else to /voteskip. */
export function djOnlyEmbed(t: TFunction): EmbedBuilder {
    return createErrorEmbed(t('music.dj.onlyTitle'), t('music.dj.only'))
}

export async function requireDJRole(
    interaction: ChatInputCommandInteraction,
    guildId: string,
): Promise<boolean> {
    if (!interaction.member) return true
    if (await interactionMayControlMusic(interaction, guildId)) return true

    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            embeds: [djOnlyEmbed(t)],
            ephemeral: true,
        },
    })
    return false
}

/**
 * Stricter than requireDJRole for settings that limit other members: with no
 * DJ role configured it falls back to Manage Server instead of letting
 * everyone through, so a throttled user cannot lift their own limit (#3269).
 */
export async function requireMusicManager(
    interaction: ChatInputCommandInteraction,
    guildId: string,
): Promise<boolean> {
    if (canManageGuild(interaction)) return true

    const member = interaction.member as GuildMember | null
    const settings = await guildSettingsService.getGuildSettings(guildId)
    if (
        member &&
        settings?.djRoleId &&
        memberHasRole(member, settings.djRoleId)
    )
        return true

    await interactionReply({
        interaction,
        content: {
            embeds: [
                createErrorEmbed(
                    'Not allowed',
                    settings?.djRoleId
                        ? 'This needs the DJ role or the Manage Server permission.'
                        : 'This needs the Manage Server permission.',
                ),
            ],
            ephemeral: true,
        },
    })
    return false
}

/** requireDJRole for the interaction's own server; outside one it passes. */
export function requireDJRoleHere(
    interaction: ChatInputCommandInteraction,
): Promise<boolean> {
    return interaction.guildId
        ? requireDJRole(interaction, interaction.guildId)
        : Promise.resolve(true)
}

export async function requireDJRoleInGuild(
    interaction: ChatInputCommandInteraction,
    checkLabel: string,
): Promise<boolean> {
    return requireDJRole(
        interaction,
        assertDefined(
            interaction.guildId,
            `Guild ID required after ${checkLabel} check`,
        ),
    )
}
