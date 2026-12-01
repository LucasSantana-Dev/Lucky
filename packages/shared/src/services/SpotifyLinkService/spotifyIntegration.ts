import { featureToggleService } from '../FeatureToggleService'
import { warnLog } from '../../utils/general/log'

/** How long one read of the flag is reused (token lookups run per refill). */
const FLAG_TTL_MS = 30_000

let cached: { value: boolean; at: number } | null = null

/**
 * Whether people can link Spotify and have the bot read their account
 * (SPOTIFY_INTEGRATION, off by default). Playing Spotify links does not
 * depend on it. An unreadable flag counts as off: the integration stays
 * hidden rather than showing up by accident. A read is reused for 30 s.
 */
export async function isSpotifyIntegrationEnabled(): Promise<boolean> {
    const now = Date.now()
    if (cached && now - cached.at < FLAG_TTL_MS) return cached.value
    let value = false
    try {
        value = await featureToggleService.isEnabledGlobalStrict(
            'SPOTIFY_INTEGRATION',
        )
    } catch (error: unknown) {
        try {
            warnLog({
                message:
                    'Failed to read SPOTIFY_INTEGRATION; treating it as off',
                error,
            })
        } catch {
            // Logging must not turn a closed flag into a rejection.
        }
    }
    cached = { value, at: now }
    return value
}

// Test-only: forget the cached read.
export function __resetSpotifyIntegrationCacheForTests(): void {
    cached = null
}
