import { useEffect, useMemo, useState } from 'react'
import { trackCoverCandidates } from '@/lib/trackCover'

/**
 * Dark band colors used when the cover can't be read (no cover, or a host
 * that sends no CORS header). Picked from the Lucky palette, all dark enough
 * for #ECE6F2 text at 7:1 or more.
 */
export const FALLBACK_BANDS = [
    '#3a2858',
    '#432c66',
    '#2f2a4a',
    '#1d4741',
    '#24345e',
    '#5a2440',
    '#5a4019',
    '#5c2419',
] as const

/** A stable palette color for a track, so the band doesn't jump on reload. */
export function fallbackBand(seed: string): string {
    let hash = 0
    for (let i = 0; i < seed.length; i++) {
        hash = (hash * 31 + seed.charCodeAt(i)) | 0
    }
    return FALLBACK_BANDS[Math.abs(hash) % FALLBACK_BANDS.length]
}

/**
 * Turns an average cover color into a band color: keeps the hue, caps the
 * lightness so light text stays readable, and keeps some saturation so a
 * grey cover still gives a tinted band.
 */
export function bandFromRgb(r: number, g: number, b: number): string {
    const rn = r / 255
    const gn = g / 255
    const bn = b / 255
    const max = Math.max(rn, gn, bn)
    const min = Math.min(rn, gn, bn)
    const l = (max + min) / 2
    const d = max - min
    let h = 0
    let s = 0
    if (d > 0) {
        s = d / (1 - Math.abs(2 * l - 1))
        if (max === rn) h = ((gn - bn) / d) % 6
        else if (max === gn) h = (bn - rn) / d + 2
        else h = (rn - gn) / d + 4
        h *= 60
        if (h < 0) h += 360
    }
    const sat = Math.round(Math.min(Math.max(s, 0.25), 0.6) * 100)
    const light = Math.round(Math.min(l, 0.26) * 100)
    return `hsl(${Math.round(h)} ${sat}% ${Math.max(light, 14)}%)`
}

function averageColor(img: HTMLImageElement): string | null {
    try {
        const canvas = document.createElement('canvas')
        const size = 24
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return null
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)
        let r = 0
        let g = 0
        let b = 0
        let n = 0
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 128) continue
            r += data[i]
            g += data[i + 1]
            b += data[i + 2]
            n++
        }
        if (n === 0) return null
        return bandFromRgb(r / n, g / n, b / n)
    } catch {
        // A cover from a host without CORS taints the canvas.
        return null
    }
}

/**
 * Band color for the now playing header, read from the cover in the
 * browser. Falls back to a fixed palette color while loading and whenever
 * the cover can't be read; there is no backend call.
 */
export function useCoverColor(
    thumbnail: string | null | undefined,
    url: string | null | undefined,
    seed: string,
): string {
    const fallback = fallbackBand(seed)
    const src = useMemo(
        () => trackCoverCandidates(thumbnail, url)[0],
        [thumbnail, url],
    )
    const [read, setRead] = useState<{ src: string; color: string } | null>(
        null,
    )

    useEffect(() => {
        if (!src || typeof Image === 'undefined') return
        let cancelled = false
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.referrerPolicy = 'no-referrer'
        img.decoding = 'async'
        img.onload = () => {
            if (cancelled) return
            const color = averageColor(img)
            if (color) setRead({ src, color })
        }
        img.src = src
        return () => {
            cancelled = true
            img.onload = null
        }
    }, [src])

    return read && read.src === src ? read.color : fallback
}
