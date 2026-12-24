import { redisClient } from '@lucky/shared/services'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import type { CustomClient } from '../../types'
import { restoreGuildSession } from '../musicManagement/sessionStartupRestore'
import { musicSessionSnapshotService } from '../musicRecommendation/sessionSnapshots'
import { prewarmGuildSnapshotStream } from '../musicManagement/startupStreamPrewarm'
import { whenExtractorsReady } from '../../handlers/player/extractorReadiness'
import { startYtDlpBreakerGrace } from '../../handlers/player/ytdlpBlockBreaker'
import {
    GUILD_HANDOVER_CHANNEL,
    guildReceiving,
    markGuildReceived,
    setGuildReceiving,
} from './guildHandoverState'
import { startStandbyPresence, stopStandbyPresence } from './standbyPresence'
import { isStandby } from './handoverState'

/**
 * Standby side of the per-guild deploy handover (2026-12-06).
 *
 * The old bot publishes each guild it hands over on GUILD_HANDOVER_CHANNEL,
 * at that guild's track boundary, after it saved the snapshot and left the
 * call. This standby takes the guild as its own and restores it by the
 * startup restore's path, while it stays a standby for every other guild.
 * A restore that fails leaves the snapshot in place: the startup sweep tries
 * it again once this bot is fully active.
 */
const EXTRACTOR_WAIT_MS = 8_000
// A guild nobody is listening to waits this long before its restore, and
// gets no prewarm. On 2026-12-20 (v2.114.1) three such guilds restored at
// once with the only one that had listeners: their yt-dlp and SoundCloud
// starts saturated the host, every stream start timed out, and the guild
// with listeners heard nothing for 90 s after its 5 s restore.
export const NO_LISTENER_RESTORE_DELAY_MS = 45_000

type Subscriber = {
    subscribe(channel: string): Promise<unknown>
    on(
        event: 'message',
        listener: (channel: string, message: string) => void,
    ): unknown
    unsubscribe(channel?: string): Promise<unknown>
    disconnect(): void
}

type ReceiverDeps = {
    createSubscriber: () => Subscriber | null
    restore: (client: CustomClient, guildId: string) => Promise<boolean>
    prewarm: (guildId: string) => Promise<boolean>
    hasListeners?: (client: CustomClient, guildId: string) => Promise<boolean>
    wait?: (ms: number) => Promise<void>
}

/**
 * Whether a person is in the call the guild's snapshot was saved in.
 * Unknown (no snapshot, channel not cached, an error) counts as yes, so
 * a doubt never delays anyone's music.
 */
export async function snapshotCallHasListeners(
    client: CustomClient,
    guildId: string,
): Promise<boolean> {
    try {
        const snapshot = await musicSessionSnapshotService.getSnapshot(guildId)
        const channelId = snapshot?.voiceChannelId
        if (!channelId) return true
        const channel = client.guilds.cache
            .get(guildId)
            ?.channels.cache.get(channelId)
        if (!channel?.isVoiceBased()) return true
        return channel.members.some((member) => !member.user.bot)
    } catch {
        return true
    }
}

const defaultDeps: ReceiverDeps = {
    createSubscriber: () =>
        (redisClient.getClient()?.duplicate() as unknown as Subscriber) ?? null,
    restore: restoreGuildSession,
    prewarm: (guildId) => prewarmGuildSnapshotStream(guildId),
    hasListeners: snapshotCallHasListeners,
}

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

let subscriber: Subscriber | null = null
// Runs once, at the first guild received: what keeps that session safe
// before the full activation (voice handlers, watchdog, autosave).
let onFirstGuild: (() => void) | null = null

/** Takes one handed-over guild and restores it. Never throws. */
export async function receiveGuild(
    client: CustomClient,
    guildId: string,
    deps: Pick<
        ReceiverDeps,
        'restore' | 'prewarm' | 'hasListeners' | 'wait'
    > = defaultDeps,
): Promise<boolean> {
    if (!/^\d{5,25}$/.test(guildId)) {
        warnLog({
            message: 'Handover: ignored a malformed guild id',
            data: { guildId },
        })
        return false
    }
    const running = guildReceiving(guildId)
    if (running) return running
    markGuildReceived(guildId)
    // Restores share the host with the old bot: its slow starts are not a
    // YouTube outage.
    startYtDlpBreakerGrace()
    const first = onFirstGuild
    onFirstGuild = null
    if (first) {
        try {
            first()
        } catch (error) {
            errorLog({
                message: 'Handover: could not prepare for received guilds',
                error,
            })
        }
    }
    const task = (async () => {
        infoLog({ message: 'Handover: guild received', data: { guildId } })
        try {
            const listened = deps.hasListeners
                ? await deps.hasListeners(client, guildId)
                : true
            if (listened) {
                void deps.prewarm(guildId)
            } else {
                // Leaves the host to the guilds people are hearing.
                infoLog({
                    message:
                        'Handover: nobody in the call, restoring the guild later',
                    data: { guildId, delayMs: NO_LISTENER_RESTORE_DELAY_MS },
                })
                await (deps.wait ?? sleep)(NO_LISTENER_RESTORE_DELAY_MS)
            }
            if (client.player) {
                await whenExtractorsReady(client.player, EXTRACTOR_WAIT_MS)
            }
            const restored = await deps.restore(client, guildId)
            infoLog({
                message: restored
                    ? 'Handover: guild restored'
                    : 'Handover: guild received with nothing to restore',
                data: { guildId },
            })
            return restored
        } catch (error) {
            errorLog({
                message: 'Handover: could not restore a received guild',
                error,
                data: { guildId },
            })
            return false
        }
    })()
    setGuildReceiving(guildId, task)
    try {
        return await task
    } finally {
        setGuildReceiving(guildId, null)
    }
}

/**
 * Subscribes to the handover channel, then announces this standby (the old
 * bot only migrates guild by guild when it sees the announcement). Returns
 * false when Redis is unavailable: the standby then only takes over whole.
 */
export async function startGuildReceiver(
    client: CustomClient,
    holderId: string,
    deps: ReceiverDeps = defaultDeps,
    firstGuildHook: (() => void) | null = null,
): Promise<boolean> {
    if (subscriber) return true
    if (!isStandby()) return false
    onFirstGuild = firstGuildHook
    const sub = deps.createSubscriber()
    if (!sub) return false
    try {
        sub.on('message', (channel, message) => {
            if (channel !== GUILD_HANDOVER_CHANNEL) return
            void receiveGuild(client, message.trim(), deps)
        })
        await sub.subscribe(GUILD_HANDOVER_CHANNEL)
    } catch (error) {
        warnLog({
            message: 'Handover: could not subscribe to guild handovers',
            error,
        })
        try {
            sub.disconnect()
        } catch {
            // Nothing to close.
        }
        return false
    }
    subscriber = sub
    // Took over meanwhile (the old bot vanished): nothing comes one by one.
    if (!isStandby()) {
        await stopGuildReceiver()
        return false
    }
    await startStandbyPresence(holderId)
    infoLog({ message: 'Handover: standby ready to take guilds one by one' })
    return true
}

/** Stops taking guilds: this bot is now the active one. */
export async function stopGuildReceiver(): Promise<void> {
    onFirstGuild = null
    await stopStandbyPresence()
    const sub = subscriber
    subscriber = null
    if (!sub) return
    try {
        await sub.unsubscribe(GUILD_HANDOVER_CHANNEL)
    } catch {
        // Closed below anyway.
    }
    try {
        sub.disconnect()
    } catch {
        // Already closed.
    }
}

/** Test seam. */
export function resetGuildReceiverForTests(): void {
    subscriber = null
    onFirstGuild = null
}
