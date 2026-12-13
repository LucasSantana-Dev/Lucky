import { describe, expect, test } from 'vitest'
import { renderHook } from '@testing-library/react'
import {
    FALLBACK_BANDS,
    bandFromRgb,
    fallbackBand,
    useCoverColor,
} from './useCoverColor'

describe('useCoverColor', () => {
    test('fallback is stable for the same track and from the palette', () => {
        const a = fallbackBand('Lanterna dos Afogados')
        expect(fallbackBand('Lanterna dos Afogados')).toBe(a)
        expect(FALLBACK_BANDS).toContain(a)
    })

    test('band keeps the hue but stays dark', () => {
        expect(bandFromRgb(250, 250, 250)).toBe('hsl(0 25% 26%)')
        expect(bandFromRgb(232, 176, 75)).toMatch(/^hsl\(39 60% 26%\)$/)
        expect(bandFromRgb(0, 0, 0)).toBe('hsl(0 25% 14%)')
    })

    test('uses the palette color while the cover is not readable', () => {
        const { result } = renderHook(() =>
            useCoverColor('https://i.ytimg.com/x.jpg', null, 'seed'),
        )
        expect(result.current).toBe(fallbackBand('seed'))
    })
})
