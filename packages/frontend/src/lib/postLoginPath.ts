/**
 * Where to land after the Discord login.
 *
 * A signed-out visitor who opens a dashboard link (the /lastfm page, the
 * recap's link to /music) is sent to the login page. Before this, the path
 * was dropped and everyone landed on the player after login, so a friend
 * sent to link Last.fm had to find the page again on their own. The path is
 * kept for the tab only (sessionStorage) and read once by the dashboard's
 * root route after the OAuth round trip.
 */
const KEY = 'lucky.postLoginPath'

/** Only same-site paths: "/x" but not "//host" or "/\host". */
function isSafePath(value: string | null): value is string {
    return (
        typeof value === 'string' &&
        value.startsWith('/') &&
        !value.startsWith('//') &&
        !value.startsWith('/\\')
    )
}

export function rememberPostLoginPath(path: string): void {
    if (!isSafePath(path)) return
    try {
        sessionStorage.setItem(KEY, path)
    } catch {
        // Storage blocked (private mode): the login still works, it just
        // lands on the player.
    }
}

export function peekPostLoginPath(): string | null {
    try {
        const value = sessionStorage.getItem(KEY)
        return isSafePath(value) ? value : null
    } catch {
        return null
    }
}

export function clearPostLoginPath(): void {
    try {
        sessionStorage.removeItem(KEY)
    } catch {
        // Nothing to clear.
    }
}
