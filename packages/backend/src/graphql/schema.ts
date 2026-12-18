/**
 * Read-only GraphQL schema for the dashboard. Every field maps onto data the
 * REST API already serves, behind the same per-server RBAC (see context.ts).
 */
export const typeDefs = /* GraphQL */ `
    type Query {
        "Servers the signed-in user can open in the dashboard."
        guilds: [Guild!]!
        "One server, or null when it does not exist or the user has no access."
        guild(id: ID!): Guild
    }

    type Guild {
        "Discord server id."
        id: ID!
        name: String!
        icon: String
        owner: Boolean!
        "Requires view access to the music module; null plus a FORBIDDEN error otherwise."
        stats: Stats
        "Requires view access to the music module."
        trackHistory(limit: Int = 10, offset: Int = 0): TrackHistoryPage
        "Requires view access to the settings module, like the REST levels routes."
        leaderboard(limit: Int = 10): [LevelEntry!]
    }

    type Stats {
        totalTracks: Int!
        totalPlayTime: Int!
        topArtists: [ArtistPlays!]!
        topTracks: [TrackPlays!]!
    }

    type ArtistPlays {
        artist: String!
        plays: Int!
    }

    type TrackPlays {
        trackId: String!
        title: String!
        author: String!
        url: String!
        thumbnail: String
        plays: Int!
    }

    type TrackHistoryPage {
        total: Int!
        entries: [TrackHistory!]!
    }

    type TrackHistory {
        trackId: String!
        title: String!
        author: String!
        duration: String!
        url: String!
        thumbnail: String
        playedAt: String!
        playedBy: String
        "Display name of playedBy, null when the member is unknown."
        playedByName: String
        isAutoplay: Boolean!
        skipped: Boolean!
    }

    type LevelEntry {
        rank: Int!
        userId: String!
        displayName: String
        xp: Int!
        level: Int!
    }
`
