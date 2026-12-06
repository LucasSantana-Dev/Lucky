import type { Player } from 'discord-player'

// The extractor registration of each player. createPlayer() fires it without
// awaiting, so the startup restore waits on it here instead of racing a
// half-registered player: the restore runs at ready, before command
// registration, to keep the deploy pause short.
const registrations = new WeakMap<Player, Promise<unknown>>()

export const trackExtractorRegistration = (
    player: Player,
    registration: Promise<unknown>,
): void => {
    registrations.set(player, registration)
}

/**
 * Resolves true once the player's extractors are registered, or false after
 * timeoutMs, whichever comes first. Never rejects: a slow registration must
 * not keep a session from coming back, it plays through what is registered.
 */
export const whenExtractorsReady = async (
    player: Player,
    timeoutMs: number,
): Promise<boolean> => {
    const registration = registrations.get(player)
    if (!registration) return true
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs)
    })
    try {
        return await Promise.race([
            registration.then(
                () => true,
                () => true,
            ),
            timeout,
        ])
    } finally {
        if (timer) clearTimeout(timer)
    }
}
