import { detectSessionLanguageMarkers } from '../../../utils/music/languageHeuristics'

export interface SessionMood {
    deepDiveArtist: string | null
    preferLong: boolean
    preferShort: boolean
    restless: boolean
    dominantLocale: 'spanish' | null
    recentSkipCount?: number
}

function parseDurationString(durationStr: string | undefined): number {
    if (!durationStr || typeof durationStr !== 'string') return 0

    const parts = durationStr.split(':').map((p) => Number.parseInt(p, 10))
    if (parts.length === 0 || parts.some((p) => Number.isNaN(p))) return 0

    if (parts.length === 2) {
        return (parts[0] * 60 + parts[1]) * 1000
    }
    if (parts.length === 3) {
        return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000
    }

    return 0
}

function getDurationMs(track: {
    durationMS?: number
    duration?: string
}): number {
    if (track.durationMS && track.durationMS > 0) {
        return track.durationMS
    }
    if (track.duration) {
        return parseDurationString(track.duration)
    }
    return 0
}

/**
 * An artist with 3+ of the given tracks. Only songs people asked for count:
 * counting autoplay's own picks turned one played-through pick into a "deep
 * dive" that fed itself (Palácio do Loló, 7/12).
 */
function findDeepDiveArtist(
    tracks: { author?: string; metadata?: unknown }[],
): string | null {
    const artistCounts = new Map<string, number>()
    for (const track of tracks) {
        const isAutoplay =
            (track.metadata as { isAutoplay?: boolean } | undefined)
                ?.isAutoplay === true
        if (!track.author || isAutoplay) continue
        const artist = track.author.toLowerCase()
        const count = (artistCounts.get(artist) ?? 0) + 1
        if (count >= 3) return artist
        artistCounts.set(artist, count)
    }
    return null
}

/** `historyTracks` is discord-player's history, newest first. */
export function detectSessionMood(
    historyTracks: {
        author?: string
        durationMS?: number
        duration?: string
        metadata?: unknown
        title?: string
    }[],
    recentSkipCount: number = 0,
): SessionMood {
    if (historyTracks.length === 0) {
        return {
            deepDiveArtist: null,
            preferLong: false,
            preferShort: false,
            restless: false,
            dominantLocale: null,
            recentSkipCount,
        }
    }

    const deepDiveArtist = findDeepDiveArtist(historyTracks.slice(0, 8))

    let preferLong = false
    let preferShort = false
    const recentForDuration = historyTracks.slice(0, 5)
    if (recentForDuration.length >= 1) {
        const durations = recentForDuration
            .map((t) => getDurationMs(t))
            .filter((d) => d > 0)

        if (durations.length >= 1) {
            const avgDuration =
                durations.reduce((a, b) => a + b, 0) / durations.length
            if (avgDuration > 5 * 60 * 1000) {
                preferLong = true
            } else if (avgDuration < 2.5 * 60 * 1000) {
                preferShort = true
            }
        }
    }

    let restless = false
    const recentForRestless = historyTracks.slice(0, 10)
    if (recentForRestless.length >= 5) {
        const autoplayCount = recentForRestless.filter(
            (t) =>
                (t.metadata as { isAutoplay?: boolean } | undefined)
                    ?.isAutoplay === true,
        ).length
        const autoplayRatio = autoplayCount / recentForRestless.length
        const uniqueArtists = new Set(
            recentForRestless
                .map((t) => t.author?.toLowerCase())
                .filter(Boolean),
        )
        if (autoplayRatio > 0.4 && uniqueArtists.size >= 3) {
            restless = true
        }
    }

    if (recentSkipCount >= 3) {
        restless = true
    }

    const recentForLocale = historyTracks.slice(0, 15)
    const sessionLanguage = detectSessionLanguageMarkers(
        recentForLocale.map((t) => ({
            title: t.title,
            author: t.author,
        })),
    )
    const dominantLocale: 'spanish' | null = sessionLanguage.hasSpanish
        ? 'spanish'
        : null

    return {
        deepDiveArtist,
        preferLong,
        preferShort,
        restless,
        dominantLocale,
        recentSkipCount,
    }
}
