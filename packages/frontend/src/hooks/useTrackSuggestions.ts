import { useEffect, useState } from 'react'
import { api } from '@/services/api'
import type { TrackSuggestion } from '@/types'

export const SUGGEST_DEBOUNCE_MS = 250
const MIN_TYPED = 2
const CACHE_MAX = 100

// Shared by both search boxes, so typing the same thing twice asks once.
const cache = new Map<string, TrackSuggestion[]>()
const NONE: TrackSuggestion[] = []

/** Test helper: forget cached suggestions. */
export function resetTrackSuggestionCache(): void {
    cache.clear()
}

function cacheKey(query: string): string | null {
    const search = query.trim()
    if (search.length < MIN_TYPED || /^https?:\/\//i.test(search)) return null
    return search.toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Songs matching `query`, asked for once typing pauses. A pasted link or a
 * query under two letters gets none, a newer query cancels the older request,
 * and a failed lookup leaves the list empty so the typed text still plays.
 */
export function useTrackSuggestions(query: string, enabled = true) {
    const key = enabled ? cacheKey(query) : null
    const [result, setResult] = useState<{
        key: string | null
        tracks: TrackSuggestion[]
    }>({ key: null, tracks: NONE })

    useEffect(() => {
        if (!key || cache.has(key)) return
        const controller = new AbortController()
        const timer = setTimeout(() => {
            api.music
                .searchTracks(query.trim(), controller.signal)
                .then((res) => {
                    const tracks = res.data?.tracks ?? []
                    if (tracks.length > 0) {
                        if (cache.size >= CACHE_MAX) {
                            const oldest = cache.keys().next().value
                            if (oldest !== undefined) cache.delete(oldest)
                        }
                        cache.set(key, tracks)
                    }
                    setResult({ key, tracks })
                })
                .catch(() => {
                    if (!controller.signal.aborted)
                        setResult({ key, tracks: [] })
                })
        }, SUGGEST_DEBOUNCE_MS)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
        // Re-run per normalized key: "Queen" and "queen " ask once.
    }, [key])

    if (!key) return { tracks: NONE, isLoading: false }
    const cached = cache.get(key)
    if (cached) return { tracks: cached, isLoading: false }
    if (result.key === key) return { tracks: result.tracks, isLoading: false }
    return { tracks: NONE, isLoading: true }
}
