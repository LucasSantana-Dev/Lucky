import type {
    AdminAcquisition,
    AdminCommandRow,
    AdminCommandsResponse,
    AdminOverview,
    AdminServerDetail,
    AdminServerRow,
    AdminServersResponse,
    AdminSystem,
    AdminWindow,
} from '@lucky/shared/constants'

/** Small, readable admin payloads for unit tests. */
export const windowOf = (over: Partial<AdminWindow> = {}): AdminWindow => ({
    period: '7d',
    scope: 'external',
    from: '2026-11-29T00:00:00.000Z',
    to: '2026-12-06T00:00:00.000Z',
    generatedAt: '2026-12-06T12:00:00.000Z',
    ...over,
})

export const serverRow = (
    over: Partial<AdminServerRow> = {},
): AdminServerRow => ({
    guildId: '100',
    name: 'Game Room',
    iconUrl: null,
    internal: false,
    inGuild: true,
    memberCount: 120,
    joinedAt: '2026-10-01T00:00:00.000Z',
    leftAt: null,
    joinSource: 'topgg',
    health: 'active',
    lastPlayAt: '2026-12-05T20:00:00.000Z',
    plays: 50,
    requestedPlays: 30,
    requesters: 6,
    skipRate: 0.1,
    autoplayShare: 0.4,
    commands: 80,
    commandErrors: 2,
    ...over,
})

export const servers = (): AdminServersResponse => ({
    ...windowOf(),
    servers: [
        serverRow(),
        serverRow({
            guildId: '200',
            name: 'Café da Manhã',
            health: 'at_risk',
            plays: 5,
            joinSource: null,
            lastPlayAt: '2026-11-26T00:00:00.000Z',
        }),
        serverRow({
            guildId: '300',
            name: 'Zona Libre',
            health: 'left',
            inGuild: false,
            leftAt: '2026-12-01T00:00:00.000Z',
            plays: 0,
            lastPlayAt: null,
            joinSource: 'site',
        }),
    ],
})

export const commandRow = (
    over: Partial<AdminCommandRow> = {},
): AdminCommandRow => ({
    command: 'play',
    count: 400,
    users: 50,
    servers: 20,
    errors: 8,
    userErrors: 12,
    denied: 1,
    errorRate: 0.02,
    p50Ms: 320,
    p95Ms: 1800,
    lastErrorClass: 'YouTubeError',
    lastErrorAt: '2026-12-05T10:00:00.000Z',
    ...over,
})

export const commands = (): AdminCommandsResponse => ({
    ...windowOf(),
    commands: [
        commandRow(),
        commandRow({
            command: 'queue',
            count: 90,
            errors: 0,
            errorRate: 0,
            lastErrorClass: null,
            lastErrorAt: null,
        }),
    ],
    errorClasses: [{ errorClass: 'YouTubeError', count: 8, command: 'play' }],
})

const series = () =>
    [1, 2, 3].map((d) => ({
        at: `2026-12-0${d}T00:00:00.000Z`,
        plays: d * 10,
        activeServers: d * 3,
        playingServers: d * 2,
        joins: d,
        leaves: d - 1,
        commands: d * 20,
        commandErrors: d,
    }))

export const overview = (): AdminOverview => ({
    ...windowOf(),
    kpis: {
        totalServers: 37,
        activeServers: { value: 20, previous: 16 },
        playingServers: { value: 14, previous: 14 },
        plays: { value: 900, previous: 1000 },
        requestedPlays: { value: 500, previous: 400 },
        requesters: { value: 70, previous: null },
        newServers: { value: 5, previous: 2 },
        leftServers: { value: 3, previous: 1 },
        commands: { value: 2000, previous: 1800 },
        commandErrorRate: { value: 0.03, previous: 0.02 },
        commandP95Ms: { value: 1500, previous: 1800 },
        skipRate: { value: 0.12, previous: 0.15 },
        autoplayShare: { value: 0.4, previous: 0.3 },
    },
    series: series(),
    health: {
        new: 2,
        testing: 3,
        active: 10,
        at_risk: 4,
        dormant: 5,
        inactive: 6,
        never_played: 7,
        left: 11,
    },
    attention: {
        supportNew: 2,
        recentLeaves: [
            {
                guildId: '300',
                name: 'Zona Libre',
                leftAt: '2026-12-01T00:00:00.000Z',
                plays: 12,
            },
        ],
        atRisk: [
            {
                guildId: '200',
                name: 'Café da Manhã',
                lastPlayAt: '2026-11-26T00:00:00.000Z',
            },
        ],
        failingCommands: [{ command: 'play', errors: 8, errorRate: 0.02 }],
    },
})

export const serverDetail = (): AdminServerDetail => ({
    ...windowOf(),
    server: serverRow(),
    series: series(),
    topTracks: [{ title: 'Song A', author: 'Artist', plays: 9 }],
    topRequesters: [{ userId: '555000111', plays: 7 }],
    commands: [commandRow()],
    timeline: [{ at: '2026-10-01T00:00:00.000Z', kind: 'join', detail: null }],
    settings: { autoplay: true, volume: 80, djRole: null },
})

export const acquisition = (): AdminAcquisition => ({
    ...windowOf(),
    funnel: { clicks: 200, joins: 50, firstPlay: 25, returned: 10 },
    // Rows add up to the funnel, as the backend builds them.
    sources: [
        { source: 'topgg', clicks: 120, joins: 30, firstPlay: 15 },
        { source: 'direct', clicks: 80, joins: 0, firstPlay: 0 },
        { source: 'unknown', clicks: 0, joins: 20, firstPlay: 10 },
    ],
    leaveReasons: [{ reason: 'kicked', count: 3 }],
    sessionEndReasons: [{ reason: 'queue_end', count: 40 }],
})

export const system = (over: Partial<AdminSystem> = {}): AdminSystem => ({
    generatedAt: '2026-12-06T12:00:00.000Z',
    backend: {
        version: '2.102.0',
        release: 'abcdef1234567890',
        uptimeSeconds: 3 * 86400 + 4 * 3600,
        nodeVersion: 'v22.11.0',
        environment: 'production',
    },
    checks: [
        { name: 'postgres', ok: false, detail: 'timeout', latencyMs: 3000 },
        { name: 'redis', ok: true, detail: null, latencyMs: 2 },
        { name: 'live_snapshot', ok: true, detail: null, latencyMs: null },
    ],
    liveSnapshotAgeSeconds: 45,
    errorSource: 'sentry',
    globalToggles: { total: 10, enabled: 7 },
    ...over,
})
