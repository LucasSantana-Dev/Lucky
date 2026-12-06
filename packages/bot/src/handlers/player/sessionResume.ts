import { markSessionEnd } from '../../services/musicManagement/sessionEndReason'
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
} from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { debugLog, errorLog, infoLog } from '@lucky/shared/utils'
import { ENVIRONMENT_CONFIG } from '@lucky/shared/config'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import {
    voiceChannelRefusal,
    voiceChannelRefusalEmbed,
} from '../../utils/command/commandValidations'
import { resolveGuildQueue } from '../../services/musicManagement/queueResolver'
import { queueLeaveOptionsFor } from '../../services/musicManagement/queueLeaveOptions'
import { musicSessionSnapshotService } from '../../services/musicRecommendation/sessionSnapshots'
import { musicWatchdogService } from '../../services/musicManagement/watchdog'
import type { CustomClient } from '../../types'
import { getSongInfoMessage } from './nowPlayingDisplay'

/** Custom id of the "Continue where you left off" button (empty-channel end). */
export const SESSION_RESUME_BUTTON_ID = 'session_resume'

export type SessionResumeOutcome =
    'restored' | 'not_in_voice' | 'already_playing' | 'snapshot_gone' | 'failed'

function buildSessionResumeRow(label: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(SESSION_RESUME_BUTTON_ID)
            .setLabel(label)
            .setEmoji('▶️')
            .setStyle(ButtonStyle.Primary),
    )
}

/**
 * The session ended because everyone left: swap the controls on the last
 * now-playing panel (dead now, the queue is gone) for one button that brings
 * the saved queue back. Call only after a non-empty snapshot was saved. Edits
 * the panel in place and never posts, so a server without a panel to edit
 * simply gets no button. Best effort: a failure here must not break the
 * empty-channel cleanup.
 */
export async function offerSessionResume(queue: GuildQueue): Promise<boolean> {
    const guildId = queue.guild.id
    try {
        const panel = getSongInfoMessage(guildId)
        if (!panel) return false
        const channel = queue.guild.channels.cache.get(panel.channelId)
        if (!channel?.isTextBased()) return false
        const t = await translatorForInteraction({
            guildId,
            guild: queue.guild,
        })
        const message = await channel.messages.fetch(panel.messageId)
        await message.edit({
            components: [
                buildSessionResumeRow(t('music.sessionResume.button')),
            ],
        })
        infoLog({
            message: 'session resume: offered',
            data: { guildId },
        })
        return true
    } catch (error) {
        debugLog({
            message: 'session resume: could not offer the button',
            error,
            data: { guildId },
        })
        return false
    }
}

function isBusy(queue: GuildQueue | null): boolean {
    return Boolean(
        queue &&
        (queue.currentTrack || queue.tracks.size > 0 || queue.node.isPlaying()),
    )
}

async function removeButton(interaction: ButtonInteraction): Promise<void> {
    try {
        await interaction.editReply({ components: [] })
    } catch (error) {
        debugLog({
            message: 'session resume: could not remove the button',
            error,
            data: { guildId: interaction.guildId },
        })
    }
}

/** Restores the saved queue into the member's voice channel. */
async function restoreIntoMemberChannel(
    interaction: ButtonInteraction,
    client: CustomClient,
): Promise<boolean> {
    const guildId = interaction.guildId as string
    const member = interaction.member as GuildMember
    const voiceChannel = member.voice.channel
    if (!voiceChannel || !interaction.guild) return false

    const existing = resolveGuildQueue(client, guildId).queue
    const queue =
        existing ??
        client.player.nodes.create(interaction.guild, {
            metadata: {
                channel: interaction.channel,
                requestedBy: interaction.user,
                vcMemberIds: Array.from(voiceChannel.members.values())
                    .filter((m) => !m.user.bot)
                    .map((m) => m.id),
            },
            selfDeaf: true,
            connectionTimeout: ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT,
            ...(await queueLeaveOptionsFor(guildId)),
        })
    if (!existing) queue.setRepeatMode(3) // autoplay, like a fresh /play queue

    const { controller, release } =
        musicWatchdogService.registerRecoveryController(guildId)
    try {
        if (!queue.connection) await queue.connect(voiceChannel)
        const result = await musicSessionSnapshotService.restoreSnapshot(
            queue,
            interaction.user,
            { signal: controller.signal, keepAutoplay: true },
        )
        // The connection handler's own restore may have won the race and
        // queued everything already: that is a success too.
        if (result.restoredCount > 0 || isBusy(queue)) return true
        if (!existing && !queue.deleted) {
            markSessionEnd(guildId, 'recovery_failed')
            queue.delete()
        }
        return false
    } catch (error) {
        if (!existing && !queue.deleted) {
            markSessionEnd(guildId, 'recovery_failed')
            queue.delete()
        }
        throw error
    } finally {
        release()
    }
}

async function resolveOutcome(
    interaction: ButtonInteraction,
    client: CustomClient,
): Promise<SessionResumeOutcome> {
    const guildId = interaction.guildId as string
    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    const refusal = voiceChannelRefusal(interaction, null, {
        allowManagers: false,
    })
    if (refusal) {
        await interaction.followUp({
            embeds: [voiceChannelRefusalEmbed(t, refusal)],
            flags: MessageFlags.Ephemeral,
        })
        return 'not_in_voice'
    }

    if (isBusy(resolveGuildQueue(client, guildId).queue)) {
        await reply(t('music.sessionResume.alreadyPlaying'))
        await removeButton(interaction)
        return 'already_playing'
    }

    const snapshot = await musicSessionSnapshotService.getSnapshot(guildId)
    if (
        !snapshot ||
        (!snapshot.currentTrack && snapshot.upcomingTracks.length === 0)
    ) {
        await reply(t('music.sessionResume.gone'))
        await removeButton(interaction)
        return 'snapshot_gone'
    }

    let restored: boolean
    try {
        restored = await restoreIntoMemberChannel(interaction, client)
    } catch (error) {
        errorLog({
            message: 'session resume: restore failed',
            error,
            data: { guildId },
        })
        await reply(t('music.sessionResume.failed'))
        return 'failed'
    }
    if (!restored) {
        await reply(t('music.sessionResume.gone'))
        await removeButton(interaction)
        return 'snapshot_gone'
    }
    await removeButton(interaction)
    await reply(t('music.sessionResume.resumed'))
    return 'restored'
}

/**
 * Click on "Continue where you left off". Acks first (the restore searches
 * every track), then answers ephemerally; the button stays only when the
 * member can simply try again (not in voice, or a transient failure).
 */
export async function handleSessionResumeButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    await interaction.deferUpdate()
    const outcome = await resolveOutcome(
        interaction,
        interaction.client as unknown as CustomClient,
    )
    infoLog({
        message: 'session resume: clicked',
        data: { guildId, outcome },
    })
}
