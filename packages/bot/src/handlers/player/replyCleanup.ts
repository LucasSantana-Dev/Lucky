import { MessageFlags, type ChatInputCommandInteraction } from 'discord.js'
import { debugLog } from '@lucky/shared/utils'

// A plain answer ("added to the queue", "skipped") is read in seconds.
export const PLAIN_REPLY_TTL_MS = 45_000
// Buttons or menus wait for someone to use them; each use restarts the clock.
export const INTERACTIVE_REPLY_IDLE_MS = 120_000
// The interaction token lives 15 minutes; past it deleteReply no longer works.
export const REPLY_TOKEN_LIMIT_MS = 14 * 60_000

// Replies people come back to read, so they stay.
const KEEP_REPLY_COMMANDS = new Set(['lyrics', 'recap'])

type PendingReply = {
    interaction: ChatInputCommandInteraction
    channelId: string
    guildId: string
    idleMs: number
    expiresAt: number
    timer?: ReturnType<typeof setTimeout>
}

const pending = new Map<string, PendingReply>()

function arm(messageId: string, entry: PendingReply): void {
    if (entry.timer) clearTimeout(entry.timer)
    const wait = Math.min(entry.idleMs, entry.expiresAt - Date.now())
    if (wait <= 0) {
        pending.delete(messageId)
        return
    }
    entry.timer = setTimeout(() => {
        void removeReply(messageId)
    }, wait)
    entry.timer.unref?.()
}

async function removeReply(messageId: string): Promise<void> {
    const entry = pending.get(messageId)
    if (!entry) return
    pending.delete(messageId)
    // Loaded late: the panel module pulls in the whole player, which the
    // command dispatcher should not load at startup.
    const { getSongInfoMessage } = await import('./nowPlayingDisplay')
    const panel = getSongInfoMessage(entry.guildId)
    // Only while the music panel lives in this channel: that is what the
    // reply pushes up. The reply that became the panel itself stays.
    if (!panel || panel.channelId !== entry.channelId) return
    if (panel.messageId === messageId) return
    try {
        await entry.interaction.deleteReply()
    } catch (error) {
        debugLog({
            message: 'Failed to remove a music command reply',
            error,
            data: { guildId: entry.guildId, messageId },
        })
    }
}

/**
 * Music command replies that are visible to everyone leave the channel after
 * a while, so they do not bury the music panel. Ephemeral replies are only
 * seen by one person and are left alone.
 */
export async function scheduleMusicReplyCleanup(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    if (!interaction.guildId || !interaction.channelId) return
    if (!interaction.replied && !interaction.deferred) return
    if (KEEP_REPLY_COMMANDS.has(interaction.commandName)) return
    let message
    try {
        message = await interaction.fetchReply()
    } catch {
        return
    }
    if (message.flags?.has(MessageFlags.Ephemeral)) return
    const interactive = (message.components?.length ?? 0) > 0
    const entry: PendingReply = {
        interaction,
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        idleMs: interactive ? INTERACTIVE_REPLY_IDLE_MS : PLAIN_REPLY_TTL_MS,
        expiresAt: interaction.createdTimestamp + REPLY_TOKEN_LIMIT_MS,
    }
    const previous = pending.get(message.id)
    if (previous?.timer) clearTimeout(previous.timer)
    pending.set(message.id, entry)
    arm(message.id, entry)
}

/** A button or menu on a reply was used: it is still in use, so it waits. */
export function noteReplyActivity(messageId: string): void {
    const entry = pending.get(messageId)
    if (!entry) return
    entry.idleMs = INTERACTIVE_REPLY_IDLE_MS
    arm(messageId, entry)
}

export function resetReplyCleanupForTests(): void {
    for (const entry of pending.values()) {
        if (entry.timer) clearTimeout(entry.timer)
    }
    pending.clear()
}
