import type { GuildQueue } from 'discord-player'
import { debugLog } from '@lucky/shared/utils'

/**
 * Smooth transitions between tracks: the volume ramps up at the start of a
 * track and down over its last seconds. discord-player plays one audio
 * resource per queue, so two tracks cannot overlap; this is a fade, not a
 * true crossfade.
 *
 * A prototype: only the guilds listed in `TRANSITION_FADE_GUILD_IDS` (comma
 * separated) get it. The ramp writes the queue's volume transformer
 * directly and leaves the volume the listener chose (the filters cache that
 * /volume writes) untouched, so /volume mid-fade still sets the level the
 * fade returns to, and the next track starts at it.
 */
export const FADE_IN_MS = 1500
export const FADE_OUT_MS = 3000
export const FADE_TICK_MS = 200

const SNOWFLAKE = /^\d{17,20}$/
const ticks = new Map<string, ReturnType<typeof setInterval>>()

export function isTransitionFadeEnabled(guildId: string): boolean {
    const raw = process.env.TRANSITION_FADE_GUILD_IDS ?? ''
    return raw
        .split(',')
        .map((id) => id.trim())
        .some((id) => SNOWFLAKE.test(id) && id === guildId)
}

type FadeQueue = Pick<GuildQueue, 'guild' | 'currentTrack' | 'node'> & {
    deleted?: boolean
    filters: {
        volume: { setVolume(volume: number): boolean } | null
        _lastFiltersCache?: { volume?: number }
    }
}

function chosenVolume(queue: FadeQueue): number {
    return queue.filters._lastFiltersCache?.volume ?? queue.node.volume
}

/**
 * The share of the chosen volume to play at `elapsedMs` into a track of
 * `totalMs` (0 or less for a live stream, which only fades in).
 */
export function fadeFactor(elapsedMs: number, totalMs: number): number {
    const fadeIn = Math.min(1, Math.max(0, elapsedMs) / FADE_IN_MS)
    if (totalMs <= 0) return fadeIn
    const remaining = totalMs - elapsedMs
    const fadeOut = Math.min(1, Math.max(0, remaining) / FADE_OUT_MS)
    return Math.min(fadeIn, fadeOut)
}

function applyFade(queue: FadeQueue): boolean {
    const dsp = queue.filters.volume
    const timestamp = queue.node.getTimestamp()
    if (queue.deleted || !queue.currentTrack || !dsp || !timestamp) {
        return false
    }
    const factor = fadeFactor(
        timestamp.current.value,
        queue.currentTrack.durationMS,
    )
    dsp.setVolume(Math.round(chosenVolume(queue) * factor))
    return true
}

export function stopTransitionFade(guildId: string): void {
    const tick = ticks.get(guildId)
    if (tick === undefined) return
    clearInterval(tick)
    ticks.delete(guildId)
}

/**
 * Re-applies the current fade at once, for a /volume change mid-fade: the
 * volume it just set is the full level, which would otherwise play until
 * the next tick.
 */
export function reapplyTransitionFade(queue: GuildQueue): void {
    if (!ticks.has(queue.guild.id)) return
    try {
        applyFade(queue as unknown as FadeQueue)
    } catch (error) {
        debugLog({ message: 'transition fade reapply failed', error })
    }
}

/** Call on every track start; it replaces the previous track's ramp. */
export function startTransitionFade(queue: GuildQueue): void {
    const guildId = queue.guild.id
    stopTransitionFade(guildId)
    if (!isTransitionFadeEnabled(guildId)) return
    const fadeQueue = queue as unknown as FadeQueue
    // Silent from the first tick, so the start does not play a moment loud.
    fadeQueue.filters.volume?.setVolume(0)
    const tick = setInterval(() => {
        try {
            if (!applyFade(fadeQueue)) stopTransitionFade(guildId)
        } catch (error) {
            debugLog({ message: 'transition fade tick failed', error })
            stopTransitionFade(guildId)
        }
    }, FADE_TICK_MS)
    tick.unref?.()
    ticks.set(guildId, tick)
}
