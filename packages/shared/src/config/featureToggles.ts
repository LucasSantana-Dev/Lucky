import type {
    FeatureToggleConfig,
    FeatureToggleName,
} from '../types/featureToggle'

const defaultToggles: Record<FeatureToggleName, FeatureToggleConfig> = {
    AUTOPLAY: {
        name: 'AUTOPLAY',
        enabled: true,
        description: 'Enable autoplay functionality',
        category: 'music',
        appliesOn: 'immediately',
    },
    LYRICS: {
        name: 'LYRICS',
        enabled: false,
        description: 'Enable the /lyrics command',
        category: 'music',
        appliesOn: 'immediately',
    },
    REACTION_ROLES: {
        name: 'REACTION_ROLES',
        enabled: true,
        description:
            'Enable reaction roles with embed builders and button support',
        category: 'community',
        appliesOn: 'immediately',
    },
    ROLE_MANAGEMENT: {
        name: 'ROLE_MANAGEMENT',
        enabled: true,
        description:
            'Enable automatic role management (mutually exclusive roles)',
        category: 'community',
        appliesOn: 'immediately',
    },
    MODERATION: {
        name: 'MODERATION',
        enabled: true,
        description: 'Enable moderation commands (ban, kick, warn, mute)',
        category: 'moderation',
        appliesOn: 'immediately',
    },
    AUTOMOD: {
        name: 'AUTOMOD',
        enabled: true,
        description: 'Enable auto-moderation (spam)',
        category: 'moderation',
        appliesOn: 'immediately',
    },
    AUTO_MESSAGES: {
        name: 'AUTO_MESSAGES',
        enabled: true,
        description:
            'Enable the /automessage command (welcome and leave message setup)',
        category: 'community',
        appliesOn: 'immediately',
    },
    SERVER_LOGS: {
        name: 'SERVER_LOGS',
        enabled: false,
        description: 'Enable server audit logging (per-guild opt-in)',
        category: 'moderation',
        appliesOn: 'immediately',
    },
    TWITCH_NOTIFICATIONS: {
        name: 'TWITCH_NOTIFICATIONS',
        enabled: true,
        description: 'Enable Twitch stream notifications (requires API keys)',
        category: 'integrations',
        appliesOn: 'restart',
    },
    LASTFM_INTEGRATION: {
        name: 'LASTFM_INTEGRATION',
        enabled: true,
        description:
            'Enable the /lastfm command and scrobbling for linked listeners',
        category: 'integrations',
        appliesOn: 'immediately',
    },
    SPOTIFY_INTEGRATION: {
        name: 'SPOTIFY_INTEGRATION',
        enabled: false,
        description:
            'Enable Spotify account linking and personalized autoplay seeds',
        category: 'integrations',
        appliesOn: 'restart',
    },
    WELCOME_MESSAGES: {
        name: 'WELCOME_MESSAGES',
        enabled: true,
        description: 'Enable welcome/leave messages for new members',
        category: 'community',
        appliesOn: 'immediately',
    },
    ARTIST_COMMAND: {
        name: 'ARTIST_COMMAND',
        enabled: true,
        description:
            'Enable /artist command to queue top tracks from an artist',
        category: 'music',
        appliesOn: 'immediately',
    },
    ALBUM_COMMAND: {
        name: 'ALBUM_COMMAND',
        enabled: true,
        description: 'Enable /album command to queue all tracks from an album',
        category: 'music',
        appliesOn: 'immediately',
    },
    EMBED_BUILDER: {
        name: 'EMBED_BUILDER',
        enabled: true,
        description:
            'Enable /embed command for interactive embed template builder',
        category: 'community',
        appliesOn: 'immediately',
    },
    COLLABORATIVE_PLAYLIST: {
        name: 'COLLABORATIVE_PLAYLIST',
        enabled: true,
        description:
            'Enable turning on collaborative queue mode (/playlist collaborative)',
        category: 'music',
        appliesOn: 'immediately',
    },
    RSS_BRIDGE: {
        name: 'RSS_BRIDGE',
        enabled: true,
        description: 'Enable RSS feed polling for Criativaria guides',
        category: 'integrations',
        appliesOn: 'restart',
    },
    SONG_DNA: {
        name: 'SONG_DNA',
        enabled: false,
        description:
            'Show what the playing song samples, interpolates, covers or remixes (Genius, needs GENIUS_ACCESS_TOKEN and a Genius license)',
        category: 'music',
        appliesOn: 'immediately',
    },
    MANAGEMENT_SUITE: {
        name: 'MANAGEMENT_SUITE',
        enabled: false,
        description:
            'Server management tools (moderation, automod, server logs, roles, levels, giveaways, reminders, birthdays, tickets, Twitch, welcome and auto messages, embeds, batch jobs). Off: hidden from the bot, the dashboard and the API, and their scheduled jobs stop. Being retired: 0 uses in 30 days (decision of 2026-12-06)',
        category: 'community',
        appliesOn: 'restart',
    },
}

function parseEnvironmentToggle(
    name: FeatureToggleName,
    defaultValue: boolean,
): boolean {
    const envKey = `FEATURE_${name}`
    const envValue = process.env[envKey]

    if (envValue === undefined || envValue === '') {
        return defaultValue
    }

    const normalized = envValue.toLowerCase().trim()
    return normalized === 'true' || normalized === '1' || normalized === 'yes'
}

function loadTogglesFromEnvironment(): Record<FeatureToggleName, boolean> {
    const toggles: Partial<Record<FeatureToggleName, boolean>> = {}

    for (const [name, config] of Object.entries(defaultToggles)) {
        toggles[name as FeatureToggleName] = parseEnvironmentToggle(
            name as FeatureToggleName,
            config.enabled,
        )
    }

    return toggles as Record<FeatureToggleName, boolean>
}

export function getFeatureToggleConfig(): Record<
    FeatureToggleName,
    FeatureToggleConfig
> {
    const envToggles = loadTogglesFromEnvironment()
    const config: Partial<Record<FeatureToggleName, FeatureToggleConfig>> = {}

    for (const [name, defaultConfig] of Object.entries(defaultToggles)) {
        const toggleName = name as FeatureToggleName
        config[toggleName] = {
            ...defaultConfig,
            enabled: envToggles[toggleName] ?? defaultConfig.enabled,
        }
    }

    return config as Record<FeatureToggleName, FeatureToggleConfig>
}
