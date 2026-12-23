import type { GuildQueue } from 'discord-player'
import type { Client, VoiceState } from 'discord.js'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { createWarningEmbed } from '../../utils/general/embeds'
import type { CustomClient } from '../../types'
import type { QueueMetadata } from '../../types/QueueMetadata'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { scopeVoiceStateLogs } from './queueLogContext'
import {
    AUDIBILITY_NOTICES,
    ensureAudible,
    type AudibilityOutcome,
} from '../../utils/music/audibility'
import { scheduleNowPlayingRefresh } from './nowPlayingDisplay'
import { ownsGuild } from '../../services/handover/guildHandoverState'

async function notifyAudibilityOutcome(
    queue: GuildQueue | null | undefined,
    outcome: AudibilityOutcome,
): Promise<void> {
    const notice = AUDIBILITY_NOTICES[outcome]
    if (!notice) return

    const channel = (queue?.metadata as QueueMetadata | undefined)?.channel
    if (!queue || !channel) return

    try {
        const t = await translatorForInteraction({
            guildId: queue.guild.id,
            guild: queue.guild,
        })
        await channel.send({
            embeds: [createWarningEmbed(t(notice.title), t(notice.body))],
        })
    } catch (error) {
        debugLog({
            message: 'Failed to notify channel about audibility outcome',
            error,
            data: { guildId: queue.guild.id, outcome },
        })
    }
}

/**
 * Checks audibility when the bot joins or moves into a voice channel, and
 * again whenever its server mute is switched on mid-session. The voice state
 * here is fresh by construction, the same reason setupStageSpeaker listens on
 * `voiceStateUpdate` rather than the player's `connection` event.
 */
export const setupVoiceAudibilityCheck = (client: Client): void => {
    client.on(
        'voiceStateUpdate',
        scopeVoiceStateLogs(
            async (oldState: VoiceState, newState: VoiceState) => {
                if (newState.member?.id !== client.user?.id) return
                if (!newState.channelId) return
                // The other bot plays this guild (per-guild deploy handover).
                if (!ownsGuild(newState.guild?.id)) return

                const guildId = newState.guild.id
                const queue = (client as CustomClient).player?.nodes.get(
                    guildId,
                )
                // The panel says so while the bot is muted, and stops saying
                // so once it is not.
                if (
                    queue &&
                    Boolean(oldState.serverMute) !==
                        Boolean(newState.serverMute)
                ) {
                    scheduleNowPlayingRefresh(queue)
                }

                const movedChannel = oldState.channelId !== newState.channelId
                const mutedNow = !oldState.serverMute && newState.serverMute
                if (!movedChannel && !mutedNow) return

                const outcome = ensureAudible(newState)
                if (outcome === 'not-applicable' || outcome === 'audible')
                    return

                warnLog({
                    message: `voice: bot cannot be heard (${outcome})`,
                    data: { guildId, channelId: newState.channelId },
                })
                await notifyAudibilityOutcome(queue, outcome)
            },
        ),
    )
}
