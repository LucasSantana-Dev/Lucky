import { featureToggleService } from '../FeatureToggleService'
import { warnLog } from '../../utils/general/log'

/**
 * Whether people can link Spotify and have the bot read their account
 * (SPOTIFY_INTEGRATION, off by default). Playing Spotify links does not
 * depend on it. An unreadable flag counts as off: the integration stays
 * hidden rather than showing up by accident.
 */
export async function isSpotifyIntegrationEnabled(): Promise<boolean> {
    try {
        return await featureToggleService.isEnabledGlobalStrict(
            'SPOTIFY_INTEGRATION',
        )
    } catch (error: unknown) {
        warnLog({
            message: 'Failed to read SPOTIFY_INTEGRATION; treating it as off',
            error,
        })
        return false
    }
}
