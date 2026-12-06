/**
 * Wire contract of the admin panel's metric endpoints (/api/admin/*). The
 * backend builds these from Postgres (track_history, command_events,
 * guild_membership_events, guilds, guild_join_sources, invite_clicks,
 * activation_events, support_reports) and the frontend draws them. Types only.
 *
 * Definitions (keep in step with the Grafana dashboards and docs/admin-metrics.md):
 * - scope `external` drops the owner's servers (INTERNAL_GUILD_IDS, default
 *   Job and Palácio do Loló) and the support server; `all` keeps everything.
 * - a play is one track_history row (autoplay included); a requested play is
 *   one with isAutoplay false.
 * - an active server played at least one track in the window.
 * - requesters are distinct track_history.playedBy (people who asked for music).
 * - every rate is 0..1, every duration is in milliseconds, every time is ISO.
 */

export const ADMIN_PERIODS = ['24h', '7d', '30d', '90d'] as const
export type AdminPeriod = (typeof ADMIN_PERIODS)[number]

export const ADMIN_SCOPES = ['external', 'all'] as const
export type AdminScope = (typeof ADMIN_SCOPES)[number]

/** A number for the chosen window next to the same-length window before it. */
export type AdminMetric = { value: number; previous: number }

export type AdminWindow = {
    period: AdminPeriod
    scope: AdminScope
    from: string
    to: string
    generatedAt: string
}

/** One bucket of a time series: an hour for 24h, a day otherwise. */
export type AdminSeriesPoint = {
    at: string
    plays: number
    activeServers: number
    joins: number
    leaves: number
    commands: number
    commandErrors: number
}

export type AdminServerHealth =
    | 'active'
    | 'new'
    | 'at_risk'
    | 'dormant'
    | 'never_played'
    | 'left'

export type AdminOverview = AdminWindow & {
    kpis: {
        totalServers: number
        activeServers: AdminMetric
        plays: AdminMetric
        requestedPlays: AdminMetric
        requesters: AdminMetric
        newServers: AdminMetric
        leftServers: AdminMetric
        commands: AdminMetric
        commandErrorRate: AdminMetric
        commandP95Ms: AdminMetric
        skipRate: AdminMetric
        autoplayShare: AdminMetric
    }
    series: AdminSeriesPoint[]
    health: Record<AdminServerHealth, number>
    attention: {
        supportNew: number
        recentLeaves: Array<{
            guildId: string
            name: string
            leftAt: string
            plays: number
        }>
        atRisk: Array<{ guildId: string; name: string; lastPlayAt: string }>
        failingCommands: Array<{
            command: string
            errors: number
            errorRate: number
        }>
    }
}

export type AdminServerRow = {
    guildId: string
    name: string
    iconUrl: string | null
    internal: boolean
    inGuild: boolean
    memberCount: number | null
    joinedAt: string | null
    leftAt: string | null
    joinSource: string | null
    health: AdminServerHealth
    lastPlayAt: string | null
    plays: number
    requestedPlays: number
    requesters: number
    skipRate: number
    autoplayShare: number
    commands: number
    commandErrors: number
}

export type AdminServersResponse = AdminWindow & { servers: AdminServerRow[] }

export type AdminTimelineEvent = {
    at: string
    kind: string
    detail: string | null
}

export type AdminServerDetail = AdminWindow & {
    server: AdminServerRow
    series: AdminSeriesPoint[]
    topTracks: Array<{ title: string; author: string; plays: number }>
    topRequesters: Array<{ userId: string; plays: number }>
    commands: AdminCommandRow[]
    timeline: AdminTimelineEvent[]
    settings: Record<string, string | number | boolean | null>
}

export type AdminCommandRow = {
    command: string
    count: number
    users: number
    servers: number
    errors: number
    userErrors: number
    denied: number
    errorRate: number
    p50Ms: number
    p95Ms: number
    lastErrorClass: string | null
    lastErrorAt: string | null
}

export type AdminCommandsResponse = AdminWindow & {
    commands: AdminCommandRow[]
    errorClasses: Array<{ errorClass: string; count: number; command: string }>
}

export type AdminAcquisition = AdminWindow & {
    funnel: {
        clicks: number
        joins: number
        firstPlay: number
        returned: number
    }
    sources: Array<{
        source: string
        clicks: number
        joins: number
        firstPlay: number
    }>
    leaveReasons: Array<{ reason: string; count: number }>
    sessionEndReasons: Array<{ reason: string; count: number }>
}

export type AdminCheck = {
    name: string
    ok: boolean
    detail: string | null
    latencyMs: number | null
}

export type AdminSystem = {
    generatedAt: string
    backend: {
        version: string
        release: string | null
        uptimeSeconds: number
        nodeVersion: string
        environment: string
    }
    checks: AdminCheck[]
    liveSnapshotAgeSeconds: number | null
    errorSource: string
    globalToggles: { total: number; enabled: number }
}
