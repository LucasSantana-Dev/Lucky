// A tab opened before a deploy still points at chunk names the deploy
// deleted, so its next lazy route fails to import and the ErrorBoundary
// shows an error page (LUCKY-8K, LUCKY-9G: 4 people in 30 days). Vite
// emits vite:preloadError for that failure; reloading picks up the new
// index.html and its new chunks. The timestamp stops a reload loop when
// the chunk is missing for another reason (network down, blocked request).
//
// The event is left alone on purpose: Vite's preload helper only rethrows
// when the event is not defaultPrevented, so preventing it made the dynamic
// import resolve to undefined and React.lazy crashed reading .default.
// Letting the import reject keeps the real error; the page is
// about to reload anyway.

export const STALE_CHUNK_RELOAD_KEY = 'lucky:stale-chunk-reload-at'
const RELOAD_COOLDOWN_MS = 60_000

type ReloadDeps = {
    storage: Pick<Storage, 'getItem' | 'setItem'>
    reload: () => void
    now: () => number
}

/** Returns true when it reloaded. The import error is not swallowed. */
export function handleStaleChunk(_event: Event, deps: ReloadDeps): boolean {
    let last: number
    try {
        last = Number(deps.storage.getItem(STALE_CHUNK_RELOAD_KEY)) || 0
    } catch {
        return false
    }
    const now = deps.now()
    if (now - last < RELOAD_COOLDOWN_MS) return false
    try {
        deps.storage.setItem(STALE_CHUNK_RELOAD_KEY, String(now))
    } catch {
        return false
    }
    deps.reload()
    return true
}

export function installStaleChunkReload(): void {
    window.addEventListener('vite:preloadError', (event) => {
        handleStaleChunk(event, {
            storage: window.sessionStorage,
            reload: () => window.location.reload(),
            now: () => Date.now(),
        })
    })
}
