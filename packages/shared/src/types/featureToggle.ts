export type FeatureToggleName =
    | 'AUTOPLAY'
    | 'LYRICS'
    | 'REACTION_ROLES'
    | 'ROLE_MANAGEMENT'
    | 'MODERATION'
    | 'AUTOMOD'
    | 'AUTO_MESSAGES'
    | 'SERVER_LOGS'
    | 'TWITCH_NOTIFICATIONS'
    | 'LASTFM_INTEGRATION'
    | 'SPOTIFY_INTEGRATION'
    | 'WELCOME_MESSAGES'
    | 'ARTIST_COMMAND'
    | 'ALBUM_COMMAND'
    | 'EMBED_BUILDER'
    | 'COLLABORATIVE_PLAYLIST'
    | 'RSS_BRIDGE'
    | 'SONG_DNA'
    | 'MANAGEMENT_SUITE'

/** Kind of feature a flag controls, used to group flags in the admin panel. */
export type FeatureToggleCategory =
    'music' | 'integrations' | 'moderation' | 'community'

/**
 * When a change takes effect. `restart`: part of the feature is read only
 * when the bot starts (a background service or command registration), so a
 * switch in the panel fully applies after the next bot restart.
 */
export type FeatureToggleApplies = 'immediately' | 'restart'

export type FeatureToggleConfig = {
    name: FeatureToggleName
    enabled: boolean
    description: string
    category: FeatureToggleCategory
    appliesOn: FeatureToggleApplies
}

export type FeatureToggleSource = 'environment' | 'redis' | 'default'

export type FeatureToggleScope = 'global' | 'guild'

export type GlobalFeatureToggleProvider = 'environment' | 'database'

export type GlobalFeatureToggleState = {
    enabled: boolean
    provider: GlobalFeatureToggleProvider
    writable: boolean
}

export interface FeatureToggleContext {
    userId?: string
    guildId?: string
    scope?: FeatureToggleScope
}
