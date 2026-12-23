import type { GuildQueue } from 'discord-player'
import { PermissionFlagsBits, type VoiceBasedChannel } from 'discord.js'
import { debugLog, errorLog, warnLog } from '@lucky/shared/utils'

const MAX_STATUS_LENGTH = 500
// 50001 Missing Access (bot cannot view the channel) and 50013 Missing
// Permissions are both expected refusals, not errors worth reporting.
const MISSING_ACCESS_CODES = new Set<number>([50001, 50013])
const BLOCKED_CHANNEL_MEMORY_MS = 60 * 60 * 1000

// Guilds already warned about the missing permission. One warning per guild
// per process keeps a misconfigured server from flooding the logs on every
// track start.
const warnedGuilds = new Set<string>()

// Channels Discord refused, keyed `guildId:channelId`, mapped to the time the
// memory expires. Refused requests count toward Discord's invalid-request
// limit, so they are not repeated while the entry is live.
const blockedChannels = new Map<string, number>()
const blockedKey = (guildId: string, channelId: string): string =>
    `${guildId}:${channelId}`

function isChannelBlocked(guildId: string, channelId: string): boolean {
    const key = blockedKey(guildId, channelId)
    const expiresAt = blockedChannels.get(key)
    if (expiresAt === undefined) return false
    if (Date.now() < expiresAt) return true
    blockedChannels.delete(key)
    return false
}

function truncateStatus(text: string): string {
    if (text.length <= MAX_STATUS_LENGTH) return text
    return text.slice(0, MAX_STATUS_LENGTH - 1) + '…'
}

function formatStatus(title: string, author?: string): string {
    return truncateStatus(author ? `▶ ${title} - ${author}` : `▶ ${title}`)
}

function warnMissingPermission(guildId: string, channelId: string): void {
    if (warnedGuilds.has(guildId)) return
    warnedGuilds.add(guildId)
    warnLog({
        message:
            'Cannot set voice channel status: Discord refused access (bot lacks the Set Voice Channel Status permission or cannot view this channel)',
        data: { guildId, channelId },
    })
}

type StatusAccess = 'allowed' | 'missing-permission' | 'not-connected'

// Discord requires Set Voice Channel Status, plus Manage Channels when the
// bot is not connected to that channel (the clear after a disconnect). A
// deleted queue has already asked to leave, but the cached voice state still
// says connected for a moment: trusting it got every such clear refused.
function checkAccess(
    channel: VoiceBasedChannel,
    leaving: boolean,
): StatusAccess {
    const me = channel.guild.members.me
    if (!me) return 'allowed' // unknown: let the API decide
    const permissions = channel.permissionsFor(me)
    if (!permissions?.has(PermissionFlagsBits.SetVoiceChannelStatus))
        return 'missing-permission'
    if (
        (leaving || me.voice?.channelId !== channel.id) &&
        !permissions.has(PermissionFlagsBits.ManageChannels)
    )
        return 'not-connected'
    return 'allowed'
}

// discord.js v14 has no VoiceChannel#setStatus, so the status goes through
// the raw REST route PUT /channels/{id}/voice-status.
async function putStatus(
    queue: GuildQueue,
    status: string,
    action: 'set' | 'clear',
): Promise<void> {
    const channel = queue.channel
    if (!channel) return

    const guildId = queue.guild.id
    const access = checkAccess(channel, queue.deleted)
    if (access === 'missing-permission') {
        warnMissingPermission(guildId, channel.id)
        return
    }
    if (access === 'not-connected') {
        // Expected after a disconnect without Manage Channels; not a
        // misconfiguration worth a warning.
        debugLog({
            message: `Skipped voice channel status ${action}: bot is not in the channel`,
            data: { guildId, channelId: channel.id },
        })
        return
    }

    if (isChannelBlocked(guildId, channel.id)) {
        debugLog({
            message: `Skipped voice channel status ${action}: Discord refused this channel recently`,
            data: { guildId, channelId: channel.id },
        })
        return
    }

    try {
        await channel.client.rest.put(`/channels/${channel.id}/voice-status`, {
            body: { status },
        })
        debugLog({
            message:
                action === 'set'
                    ? 'Voice channel status updated'
                    : 'Voice channel status cleared',
            data: { guildId, status },
        })
    } catch (error) {
        const code = (error as { code?: unknown })?.code
        if (typeof code === 'number' && MISSING_ACCESS_CODES.has(code)) {
            if (action === 'clear') {
                // The bot was on its way out. That says nothing about the
                // next session, which must still be able to set its status.
                debugLog({
                    message: 'Voice channel status clear refused by Discord',
                    data: { guildId, channelId: channel.id },
                })
                return
            }
            blockedChannels.set(
                blockedKey(guildId, channel.id),
                Date.now() + BLOCKED_CHANNEL_MEMORY_MS,
            )
            warnMissingPermission(guildId, channel.id)
            return
        }
        errorLog({
            message: `Failed to ${action} voice channel status`,
            error,
            data: { guildId, channelId: channel.id },
        })
    }
}

export async function setTrackStatus(queue: GuildQueue): Promise<void> {
    const track = queue.currentTrack
    if (!track) return
    await putStatus(queue, formatStatus(track.title, track.author), 'set')
}

export async function clearStatus(queue: GuildQueue): Promise<void> {
    await putStatus(queue, '', 'clear')
}

const LEAVE_CLEAR_TIMEOUT_MS = 1_000

/**
 * Clears the status while the bot is still in the call. Await it before a
 * stop on purpose deletes the queue: once the bot is out, Discord refuses the
 * clear and the last song stays on the channel for whoever is still there.
 * Never throws, and never holds the stop for more than a second.
 */
export async function clearStatusBeforeLeaving(
    queue: GuildQueue,
): Promise<void> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, LEAVE_CLEAR_TIMEOUT_MS)
    })
    try {
        await Promise.race([clearStatus(queue), timeout])
    } catch (error) {
        errorLog({ message: 'Failed to clear voice channel status', error })
    } finally {
        clearTimeout(timer)
    }
}

/** Test hook: forget warned guilds and remembered refused channels. */
export function resetWarnedGuilds(): void {
    warnedGuilds.clear()
    blockedChannels.clear()
}
