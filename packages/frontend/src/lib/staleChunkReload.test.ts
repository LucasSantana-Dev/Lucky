import { describe, expect, it, vi } from 'vitest'
import {
    STALE_CHUNK_RELOAD_KEY,
    handleStaleChunk,
    installStaleChunkReload,
} from './staleChunkReload'

function memoryStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial))
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        data,
    }
}

describe('handleStaleChunk', () => {
    it('reloads once and lets the import reject with its real error', () => {
        const storage = memoryStorage()
        const reload = vi.fn()
        const event = new Event('vite:preloadError', { cancelable: true })

        expect(
            handleStaleChunk(event, { storage, reload, now: () => 1_000_000 }),
        ).toBe(true)
        expect(reload).toHaveBeenCalledTimes(1)
        expect(event.defaultPrevented).toBe(false)
        expect(storage.data.get(STALE_CHUNK_RELOAD_KEY)).toBe('1000000')
    })

    it('does not reload again within a minute, so a missing chunk cannot loop', () => {
        const storage = memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: '1000000' })
        const reload = vi.fn()
        const event = new Event('vite:preloadError', { cancelable: true })

        expect(
            handleStaleChunk(event, { storage, reload, now: () => 1_030_000 }),
        ).toBe(false)
        expect(reload).not.toHaveBeenCalled()
        expect(event.defaultPrevented).toBe(false)
    })

    it('reloads again after the cooldown', () => {
        const storage = memoryStorage({ [STALE_CHUNK_RELOAD_KEY]: '1000000' })
        const reload = vi.fn()
        const event = new Event('vite:preloadError', { cancelable: true })

        expect(
            handleStaleChunk(event, { storage, reload, now: () => 1_061_000 }),
        ).toBe(true)
        expect(reload).toHaveBeenCalledTimes(1)
    })

    it('leaves the error alone when storage is unavailable', () => {
        const reload = vi.fn()
        const storage = {
            getItem: () => {
                throw new Error('blocked')
            },
            setItem: () => undefined,
        }
        const event = new Event('vite:preloadError', { cancelable: true })

        expect(handleStaleChunk(event, { storage, reload, now: () => 1 })).toBe(
            false,
        )
        expect(reload).not.toHaveBeenCalled()
    })

    it('leaves the error alone when the timestamp cannot be saved', () => {
        const reload = vi.fn()
        const storage = {
            getItem: () => null,
            setItem: () => {
                throw new Error('quota')
            },
        }
        const event = new Event('vite:preloadError', { cancelable: true })

        expect(handleStaleChunk(event, { storage, reload, now: () => 1 })).toBe(
            false,
        )
        expect(reload).not.toHaveBeenCalled()
        expect(event.defaultPrevented).toBe(false)
    })
})

describe('installStaleChunkReload', () => {
    it('handles vite:preloadError on window with sessionStorage', () => {
        window.sessionStorage.removeItem(STALE_CHUNK_RELOAD_KEY)
        installStaleChunkReload()
        const event = new Event('vite:preloadError', { cancelable: true })

        window.dispatchEvent(event)

        expect(event.defaultPrevented).toBe(false)
        expect(
            window.sessionStorage.getItem(STALE_CHUNK_RELOAD_KEY),
        ).not.toBeNull()
    })
})
