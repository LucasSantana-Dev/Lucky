export interface Feature {
    name: FeatureToggleName
    description: string
    isGlobal?: boolean
    /** Global state of the flag, as `/api/features` reports it. */
    enabled?: boolean
    /** Kind of feature, used to group the flags (`/api/features`). */
    category?: FeatureCategory
    /** `restart`: part of it is read when the bot starts. */
    appliesOn?: 'immediately' | 'restart'
    /** Value with no override saved in the panel. */
    defaultEnabled?: boolean
}

export type FeatureCategory =
    'music' | 'integrations' | 'moderation' | 'community'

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

export type FeatureToggleState = Record<FeatureToggleName, boolean>

export type GlobalFeatureToggleProvider = 'environment' | 'database'

export interface GlobalFeatureToggleResponse {
    toggles: FeatureToggleState
    provider?: GlobalFeatureToggleProvider
    writable?: boolean
    sources?: Partial<Record<FeatureToggleName, GlobalFeatureToggleProvider>>
}
