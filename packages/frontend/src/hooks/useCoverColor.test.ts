import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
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

describe('useCoverColor reading the cover', () => {
    type Pixels = number[]
    let pixels: Pixels | 'throw' | 'no-context'
    const images: Array<{ onload: (() => void) | null; src: string }> = []

    class FakeImage {
        onload: (() => void) | null = null
        crossOrigin = ''
        referrerPolicy = ''
        decoding = ''
        src = ''
        constructor() {
            images.push(this)
        }
    }

    beforeEach(() => {
        images.length = 0
        pixels = [10, 200, 40, 255]
        vi.stubGlobal('Image', FakeImage)
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
            (() => {
                if (pixels === 'no-context') return null
                return {
                    drawImage: vi.fn(),
                    getImageData: () => {
                        if (pixels === 'throw') throw new Error('tainted')
                        return {
                            data: Uint8ClampedArray.from(pixels as Pixels),
                        }
                    },
                }
            }) as unknown as HTMLCanvasElement['getContext'],
        )
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    function loadCover() {
        const { result, unmount } = renderHook(() =>
            useCoverColor('https://cdn.example/cover.jpg', null, 'seed'),
        )
        act(() => {
            images[0]?.onload?.()
        })
        return { result, unmount }
    }

    test('uses the average cover color once the image loads', () => {
        const { result } = loadCover()
        expect(images[0]?.src).toContain('cover.jpg')
        expect(result.current).toBe(bandFromRgb(10, 200, 40))
    })

    test('keeps the palette color when the canvas is tainted', () => {
        pixels = 'throw'
        expect(loadCover().result.current).toBe(fallbackBand('seed'))
    })

    test('keeps the palette color without a 2d context', () => {
        pixels = 'no-context'
        expect(loadCover().result.current).toBe(fallbackBand('seed'))
    })

    test('ignores fully transparent covers', () => {
        pixels = [255, 0, 0, 0]
        expect(loadCover().result.current).toBe(fallbackBand('seed'))
    })

    test('does not set a color after unmount', () => {
        const { result, unmount } = renderHook(() =>
            useCoverColor('https://cdn.example/cover.jpg', null, 'seed'),
        )
        const img = images[0]
        unmount()
        expect(img?.onload).toBeNull()
        expect(result.current).toBe(fallbackBand('seed'))
    })

    test('skips reading when there is no cover', () => {
        const { result } = renderHook(() => useCoverColor(null, null, 'x'))
        expect(images).toHaveLength(0)
        expect(result.current).toBe(fallbackBand('x'))
    })
})

describe('bandFromRgb hues', () => {
    test('green and blue dominant covers keep their hue', () => {
        expect(bandFromRgb(20, 180, 60)).toMatch(/^hsl\(135 /)
        expect(bandFromRgb(30, 60, 200)).toMatch(/^hsl\(229 /)
        expect(bandFromRgb(200, 20, 120)).toMatch(/^hsl\(327 /)
    })
})
