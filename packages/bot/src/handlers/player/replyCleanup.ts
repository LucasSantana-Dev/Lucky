import {
    MessageFlags,
    type ChatInputCommandInteraction,
    type Message,
    type MessageComponentInteraction,
} from 'discord.js'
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
    remove: () => Promise<unknown>
    // Command replies only leave when they push the music panel up;
    // ephemeral follow-ups always leave.
    onlyUnderPanel: boolean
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
    if (
        entry.onlyUnderPanel &&
        !(await sharesChannelWithPanel(entry, messageId))
    )
        return
    try {
        await entry.remove()
    } catch (error) {
        debugLog({
            message: 'Failed to remove a music reply',
            error,
            data: { guildId: entry.guildId, messageId },
        })
    }
}

async function sharesChannelWithPanel(
    entry: PendingReply,
    messageId: string,
): Promise<boolean> {
    // Loaded late: the panel module pulls in the whole player, which the
    // command dispatcher should not load at startup.
    const { getSongInfoMessage } = await import('./nowPlayingDisplay')
    const panel = getSongInfoMessage(entry.guildId)
    // Only while the music panel lives in this channel: that is what the
    // reply pushes up. The reply that became the panel itself stays.
    if (!panel || panel.channelId !== entry.channelId) return false
    return panel.messageId !== messageId
}

function track(messageId: string, entry: PendingReply): void {
    const previous = pending.get(messageId)
    if (previous?.timer) clearTimeout(previous.timer)
    pending.set(messageId, entry)
    arm(messageId, entry)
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
        remove: () => interaction.deleteReply(),
        onlyUnderPanel: true,
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        idleMs: interactive ? INTERACTIVE_REPLY_IDLE_MS : PLAIN_REPLY_TTL_MS,
        expiresAt: interaction.createdTimestamp + REPLY_TOKEN_LIMIT_MS,
    }
    track(message.id, entry)
}

/**
 * Ephemeral follow-ups from button clicks (👍/👎 answers, "Mais de / Menos
 * de", the autoplay skip question) are seen only by the clicker, but they
 * stack under the panel in that person's view until dismissed by hand. They
 * leave on their own, deleted through the interaction token (never a
 * channel message delete).
 */
export function scheduleFollowUpCleanup(
    interaction: MessageComponentInteraction | ChatInputCommandInteraction,
    message: Pick<Message, 'id' | 'components'>,
): void {
    if (!interaction.guildId || !interaction.channelId) return
    const interactive = (message.components?.length ?? 0) > 0
    track(message.id, {
        remove: () => interaction.deleteReply(message.id),
        onlyUnderPanel: false,
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        idleMs: interactive ? INTERACTIVE_REPLY_IDLE_MS : PLAIN_REPLY_TTL_MS,
        expiresAt: interaction.createdTimestamp + REPLY_TOKEN_LIMIT_MS,
    })
}

/**
 * A reply's buttons were answered and taken away: what is left is plain
 * text, read in seconds.
 */
export function noteReplySettled(messageId: string): void {
    const entry = pending.get(messageId)
    if (!entry) return
    entry.idleMs = PLAIN_REPLY_TTL_MS
    arm(messageId, entry)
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
