import type { GuildQueue } from 'discord-player'
import { debugLog, errorLog } from '@lucky/shared/utils'
import { guildSettingsService } from '@lucky/shared/services'
import { rememberChosenVolume } from './chosenVolume'

/**
 * Smooth transitions between tracks: the volume ramps up at the start of a
 * track and down over its last seconds. discord-player plays one audio
 * resource per queue, so two tracks cannot overlap; this is a fade, not a
 * true crossfade.
 *
 * On for every guild. A guild turns it off with `/effects fade` (the
 * `transitionFade` guild setting), and `TRANSITION_FADE_ENABLED=false`
 * turns it off everywhere. The ramp writes the queue's volume transformer
 * directly. Every write there also lands in discord-player's filters cache
 * (the dispatcher's volume event copies it), so the cache cannot tell the
 * listener's volume from a faded one: the fade keeps the chosen volume
 * itself, taken when the track starts and again after each /volume, and
 * puts it back whenever the ramp stops early.
 */
export const FADE_IN_MS = 1500
export const FADE_OUT_MS = 3000
export const FADE_TICK_MS = 200

type Fade = {
    tick: ReturnType<typeof setInterval>
    /** The volume the listener chose, which the ramp scales. */
    volume: number
}
const fades = new Map<string, Fade>()

/**
 * Sets the volume a listener chose (from /volume or the web player): the
 * transformer, the ramp's target when a fade is running, and the level the
 * next tracks start at. Without the ramp update the next tick wrote the old
 * level back within 200 ms, so a change from the web player did nothing.
 */
export function setChosenVolume(queue: GuildQueue, volume: number): void {
    rememberChosenVolume(queue.guild.id, volume)
    queue.node.setVolume(volume)
    reapplyTransitionFade(queue)
}

/**
 * Each guild's choice, read from the database once per process. Track
 * start is synchronous, so a guild not read yet plays that one track
 * without the fade while its setting loads: a fade switched on mid-track
 * would play a moment loud first. A failed read caches nothing, so the
 * next track tries again.
 */
const preferences = new Map<string, boolean>()
const loading = new Set<string>()

/** `TRANSITION_FADE_ENABLED=false` (or `0`) turns the fade off for every guild. */
export function isTransitionFadeGloballyDisabled(): boolean {
    const raw = (process.env.TRANSITION_FADE_ENABLED ?? '').trim().toLowerCase()
    return raw === 'false' || raw === '0'
}

async function loadPreference(guildId: string): Promise<void> {
    if (loading.has(guildId)) return
    loading.add(guildId)
    try {
        // No row yet means the default (on).
        const settings = await guildSettingsService.findGuildSettings(guildId)
        if (!preferences.has(guildId))
            preferences.set(guildId, settings?.transitionFade ?? true)
    } catch (error) {
        // The next track retries, so an outage shows up once per track start.
        errorLog({
            message: 'transition fade setting read failed',
            error,
            data: { guildId },
        })
    } finally {
        loading.delete(guildId)
    }
}

export function isTransitionFadeEnabled(guildId: string): boolean {
    if (isTransitionFadeGloballyDisabled()) return false
    const preference = preferences.get(guildId)
    if (preference === undefined) {
        // A throwing logger in its catch must not become an unhandled rejection.
        loadPreference(guildId).catch(() => undefined)
        return false
    }
    return preference
}

/** Records a guild's choice once it is saved, so the next track follows it. */
export function setTransitionFadePreference(
    guildId: string,
    enabled: boolean,
): void {
    preferences.set(guildId, enabled)
}

/** For tests: forgets every guild's cached choice. */
export function clearTransitionFadePreferences(): void {
    preferences.clear()
    loading.clear()
}

type FadeQueue = Pick<GuildQueue, 'guild' | 'currentTrack' | 'node'> & {
    deleted?: boolean
    filters: {
        volume: { setVolume(volume: number): boolean } | null
    }
}

/** Past the stated end by this much, the duration is wrong: no fade out. */
const OVERRUN_MS = 1000

/**
 * The share of the chosen volume to play at `elapsedMs` into a track of
 * `totalMs`. A live stream (0 or less), a duration too short for both
 * ramps, or one the playback has clearly passed only fades in, so wrong
 * metadata cannot mute the rest of a track.
 */
export function fadeFactor(elapsedMs: number, totalMs: number): number {
    const fadeIn = Math.min(1, Math.max(0, elapsedMs) / FADE_IN_MS)
    const trusted =
        totalMs >= FADE_IN_MS + FADE_OUT_MS && elapsedMs <= totalMs + OVERRUN_MS
    if (!trusted) return fadeIn
    const remaining = totalMs - elapsedMs
    const fadeOut = Math.min(1, Math.max(0, remaining) / FADE_OUT_MS)
    return Math.min(fadeIn, fadeOut)
}

/**
 * One step of the ramp. Returns false when the fade should end: the queue
 * is gone or has no track or volume transformer. A missing timestamp (the
 * resource is not playing yet) only skips the step.
 */
function applyFade(queue: FadeQueue, volume: number): boolean {
    const dsp = queue.filters.volume
    if (queue.deleted || !queue.currentTrack || !dsp) return false
    const timestamp = queue.node.getTimestamp()
    if (!timestamp) return true
    const factor = fadeFactor(
        timestamp.current.value,
        queue.currentTrack.durationMS,
    )
    dsp.setVolume(Math.round(volume * factor))
    return true
}

function restoreVolume(queue: FadeQueue, volume: number): void {
    if (queue.deleted) return
    try {
        queue.filters.volume?.setVolume(volume)
    } catch (error) {
        debugLog({ message: 'transition fade restore failed', error })
    }
}

/** Ends the ramp; with a queue, also puts the chosen volume back. */
export function stopTransitionFade(guildId: string, queue?: GuildQueue): void {
    const fade = fades.get(guildId)
    if (fade === undefined) return
    clearInterval(fade.tick)
    fades.delete(guildId)
    if (queue) restoreVolume(queue as unknown as FadeQueue, fade.volume)
}

/**
 * Call right after /volume set a new level mid-fade: it becomes the level
 * the ramp scales, and the current step is applied at once so the full
 * level does not play until the next tick.
 */
export function reapplyTransitionFade(queue: GuildQueue): void {
    const fade = fades.get(queue.guild.id)
    if (fade === undefined) return
    fade.volume = queue.node.volume
    try {
        applyFade(queue as unknown as FadeQueue, fade.volume)
    } catch (error) {
        debugLog({ message: 'transition fade reapply failed', error })
    }
}

/**
 * Call on every track start, after the start volume is set; it replaces
 * the previous track's ramp.
 */
export function startTransitionFade(queue: GuildQueue): void {
    const guildId = queue.guild.id
    stopTransitionFade(guildId)
    if (!isTransitionFadeEnabled(guildId)) return
    const fadeQueue = queue as unknown as FadeQueue
    const volume = queue.node.volume
    if (!fadeQueue.filters.volume || volume <= 0) return
    const tick = setInterval(() => {
        const fade = fades.get(guildId)
        if (fade?.tick !== tick) return
        let keepGoing = false
        try {
            keepGoing = applyFade(fadeQueue, fade.volume)
        } catch (error) {
            debugLog({ message: 'transition fade tick failed', error })
        }
        if (!keepGoing) stopTransitionFade(guildId, queue)
    }, FADE_TICK_MS)
    tick.unref?.()
    fades.set(guildId, { tick, volume })
    // Silent until the first step, so the start does not play a moment loud.
    try {
        fadeQueue.filters.volume.setVolume(0)
    } catch (error) {
        stopTransitionFade(guildId, queue)
        throw error
    }
}
