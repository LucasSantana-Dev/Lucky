import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomId } from './randomId'

const UUID_V4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('randomId', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('returns a UUID v4 when crypto.randomUUID is available', () => {
        expect(randomId()).toMatch(UUID_V4)
    })

    it('builds a UUID v4 from getRandomValues when randomUUID is missing', () => {
        vi.stubGlobal('crypto', {
            getRandomValues: globalThis.crypto.getRandomValues.bind(
                globalThis.crypto,
            ),
        })

        const a = randomId()
        const b = randomId()

        expect(a).toMatch(UUID_V4)
        expect(b).toMatch(UUID_V4)
        expect(a).not.toBe(b)
    })
})
