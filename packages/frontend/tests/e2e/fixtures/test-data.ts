import { BOT_INVITE_PERMISSIONS } from '@lucky/shared/constants'

// Invite fixtures build their URL from the shared constant on purpose. When
// they hardcoded `permissions=8` (Administrator) the e2e flows kept passing
// against a mocked Administrator response, so they could not have caught a
// regression away from the curated scope (#1923).

export const MOCK_DISCORD_USER = {
    id: '123456789012345678',
    username: 'testuser',
    globalName: 'Test User',
    avatar: 'a_1234567890abcdef',
    email: 'test@example.com',
}

export const MOCK_OAUTH_STATE = 'mock-oauth-state'

export const MOCK_AUTH_CODE = 'mock_authorization_code_12345'

export const MOCK_ACCESS_TOKEN = 'mock_access_token_abcdef123456'
export const MOCK_REFRESH_TOKEN = 'mock_refresh_token_xyz789'

export const MOCK_TOKEN_RESPONSE = {
    access_token: MOCK_ACCESS_TOKEN,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: MOCK_REFRESH_TOKEN,
    scope: 'identify guilds',
}

export const TEST_ENV = {
    CLIENT_ID: 'test-client-id',
    WEBAPP_REDIRECT_URI: 'http://localhost:3000/api/auth/callback',
    WEBAPP_FRONTEND_URL: 'http://localhost:5173',
    WEBAPP_PORT: '3000',
}

const MANAGE_EFFECTIVE_ACCESS = {
    overview: 'manage',
    settings: 'manage',
    moderation: 'manage',
    automation: 'manage',
    music: 'manage',
    integrations: 'manage',
} as const

export const MOCK_GUILDS = [
    {
        id: '111111111111111111',
        name: 'Test Server 1',
        icon: 'a_111111111111111111',
        owner: true,
        permissions: '2147483647',
        features: ['COMMUNITY', 'NEWS'],
        hasBot: true,
        botAdded: true,
        effectiveAccess: MANAGE_EFFECTIVE_ACCESS,
        canManageRbac: true,
        botInviteUrl: undefined,
    },
    {
        id: '222222222222222222',
        name: 'Test Server 2',
        icon: null,
        owner: false,
        permissions: '268435456',
        features: [],
        hasBot: false,
        botAdded: false,
        effectiveAccess: MANAGE_EFFECTIVE_ACCESS,
        canManageRbac: true,
        botInviteUrl: `https://discord.com/api/oauth2/authorize?client_id=test-client-id&permissions=${BOT_INVITE_PERMISSIONS}&scope=bot%20applications.commands&guild_id=222222222222222222`,
    },
    {
        id: '333333333333333333',
        name: 'Test Server 3',
        icon: 'a_333333333333333333',
        owner: true,
        permissions: '2147483647',
        features: ['VERIFIED'],
        hasBot: true,
        botAdded: true,
        effectiveAccess: MANAGE_EFFECTIVE_ACCESS,
        canManageRbac: true,
        botInviteUrl: undefined,
    },
]

export const MOCK_GUILD_MEMBER_CONTEXT = {
    guildId: '111111111111111111',
    nickname: 'Server Nick',
    username: MOCK_DISCORD_USER.username,
    globalName: MOCK_DISCORD_USER.globalName,
    roleIds: ['role-mod'],
    effectiveAccess: {
        overview: 'manage',
        settings: 'manage',
        moderation: 'manage',
        automation: 'manage',
        music: 'manage',
        integrations: 'manage',
    },
    canManageRbac: true,
}

/**
 * `label` and `text` are what the card shows: the English translation of the
 * flag (locales/en.json ui.features.flags), not the backend description.
 */
export const MOCK_FEATURES = [
    {
        name: 'ARTIST_COMMAND',
        description: 'Enable /artist command',
        category: 'music',
        label: '/artist command',
        text: 'Queues the most played songs of an artist.',
    },
    {
        name: 'COLLABORATIVE_PLAYLIST',
        description: 'Enable collaborative queue mode',
        category: 'music',
        label: 'Collaborative queue',
        text: 'Lets a server turn on collaborative mode (/playlist collaborative), with a song limit per person. Switching it off only blocks turning it on.',
    },
    {
        name: 'LYRICS',
        description: 'Enable lyrics display',
        category: 'music',
        label: 'Lyrics',
        text: 'The /lyrics command, which shows the lyrics of the song playing.',
    },
    {
        name: 'ALBUM_COMMAND',
        description: 'Enable /album command',
        category: 'music',
        label: '/album command',
        text: 'Queues a whole album.',
    },
    {
        name: 'REACTION_ROLES',
        description: 'Enable reaction roles feature',
        category: 'community',
        label: 'Reaction roles',
        text: 'Messages with buttons or reactions that give roles.',
    },
    {
        name: 'ROLE_MANAGEMENT',
        description: 'Enable role management features',
        category: 'community',
        label: 'Exclusive roles',
        text: 'Groups of roles where a member can only have one at a time.',
    },
]

export const MOCK_GLOBAL_TOGGLES = {
    ARTIST_COMMAND: false,
    COLLABORATIVE_PLAYLIST: true,
    LYRICS: true,
    ALBUM_COMMAND: true,
    REACTION_ROLES: false,
    ROLE_MANAGEMENT: true,
}

export const MOCK_SERVER_TOGGLES = {
    ARTIST_COMMAND: true,
    COLLABORATIVE_PLAYLIST: false,
    LYRICS: true,
    ALBUM_COMMAND: true,
    REACTION_ROLES: true,
    ROLE_MANAGEMENT: false,
}

export const MOCK_SERVER_SETTINGS = {
    prefix: '!',
    language: 'en',
    timezone: 'UTC',
    moderation: {
        enabled: true,
        autoMod: false,
    },
}

export const MOCK_API_RESPONSES = {
    guildsList: {
        guilds: MOCK_GUILDS,
    },
    featuresList: {
        features: MOCK_FEATURES,
    },
    globalToggles: {
        toggles: MOCK_GLOBAL_TOGGLES,
    },
    serverToggles: {
        guildId: '111111111111111111',
        toggles: MOCK_SERVER_TOGGLES,
    },
    serverSettings: {
        settings: MOCK_SERVER_SETTINGS,
    },
    authStatus: {
        authenticated: true,
        user: MOCK_DISCORD_USER,
    },
    authUser: MOCK_DISCORD_USER,
    inviteUrl: {
        inviteUrl: `https://discord.com/api/oauth2/authorize?client_id=test-client-id&permissions=${BOT_INVITE_PERMISSIONS}&scope=bot%20applications.commands`,
    },
}
