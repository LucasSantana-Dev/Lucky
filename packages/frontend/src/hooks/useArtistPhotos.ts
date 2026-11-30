import { useEffect, useMemo, useState } from 'react'
import { api } from '@/services/api'
import { safeImageSrc } from '@/lib/safeImageSrc'

// Matches the backend limit for one request.
const BATCH = 20

// Photos already asked for in this tab. Rankings repeat the same names on
// every page (Histórico, Esta semana), so each name is looked up once.
// null means "asked, no photo": the avatar shows initials.
const known = new Map<string, string | null>()
const pending = new Map<string, Promise<void>>()

async function fetchBatch(names: string[]): Promise<void> {
    try {
        const res = await api.artists.getPhotos(names)
        for (const photo of res?.data?.photos ?? []) {
            known.set(
                photo.name,
                photo.imageUrl
                    ? safeImageSrc(photo.imageUrl, ['https:'])
                    : null,
            )
        }
    } catch {
        // A failed lookup is not remembered, so the next page load retries.
    } finally {
        for (const name of names) pending.delete(name)
    }
}

function request(names: string[]): Promise<void> {
    const waits: Promise<void>[] = []
    const missing: string[] = []
    for (const name of names) {
        const inFlight = pending.get(name)
        if (inFlight) waits.push(inFlight)
        else if (!known.has(name)) missing.push(name)
    }
    for (let i = 0; i < missing.length; i += BATCH) {
        const chunk = missing.slice(i, i + BATCH)
        const p = fetchBatch(chunk)
        for (const name of chunk) pending.set(name, p)
        waits.push(p)
    }
    return Promise.all(waits).then(() => undefined)
}

function snapshot(names: readonly string[]): Record<string, string | null> {
    const out: Record<string, string | null> = {}
    for (const name of names) {
        if (known.has(name)) out[name] = known.get(name) ?? null
    }
    return out
}

/**
 * Spotify photos for the artists of a ranking, by the name as shown. A name
 * is missing from the result while its lookup runs and null when Spotify has
 * no photo; either way the avatar shows initials.
 */
export function useArtistPhotos(
    names: readonly string[],
): Record<string, string | null> {
    const key = useMemo(
        () => [...new Set(names.filter(Boolean))].join('\u0000'),
        [names],
    )
    const [photos, setPhotos] = useState(() => snapshot(names))

    useEffect(() => {
        const list = key ? key.split('\u0000') : []
        setPhotos(snapshot(list))
        if (list.length === 0) return
        let active = true
        void request(list).then(() => {
            if (active) setPhotos(snapshot(list))
        })
        return () => {
            active = false
        }
    }, [key])

    return photos
}

/** Test helper: forget every photo looked up so far. */
export function resetArtistPhotosForTests(): void {
    known.clear()
    pending.clear()
}
