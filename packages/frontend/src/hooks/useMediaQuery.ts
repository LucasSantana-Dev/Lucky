import { useCallback, useSyncExternalStore } from 'react'

/**
 * Whether a CSS media query matches, kept in step with the window. Where
 * matchMedia does not exist (tests, old browsers) it answers `fallback`.
 */
export function useMediaQuery(query: string, fallback = true): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            if (typeof window === 'undefined' || !window.matchMedia)
                return () => {}
            const list = window.matchMedia(query)
            list.addEventListener?.('change', onChange)
            return () => list.removeEventListener?.('change', onChange)
        },
        [query],
    )
    const read = () =>
        typeof window === 'undefined' || !window.matchMedia
            ? fallback
            : window.matchMedia(query).matches
    return useSyncExternalStore(subscribe, read, () => fallback)
}
