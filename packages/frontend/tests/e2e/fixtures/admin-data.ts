/**
 * Admin panel payloads for the e2e spec and its screenshots. Shapes follow
 * packages/shared/src/constants/adminMetrics.ts and the seeded backend smoke
 * run (same command names, error classes, reasons and setting keys), grown to
 * 40 servers with every health state. Times are relative to `now` so the
 * relative dates read naturally.
 */

type Health =
    | 'new'
    | 'testing'
    | 'active'
    | 'at_risk'
    | 'dormant'
    | 'inactive'
    | 'never_played'
    | 'left'

const DAY = 86_400_000
const iso = (now: number, daysAgo: number) =>
    new Date(now - daysAgo * DAY).toISOString()

/** Small deterministic generator so every run draws the same page. */
function rng(seed: number) {
    let s = seed
    return () => {
        s = (s * 1103515245 + 12345) % 2147483648
        return s / 2147483648
    }
}

const NAMES = [
    'Família Silva',
    'Resenha dos Amigos',
    'Night Owls',
    'Los Pibes del Barrio',
    'Clube do Pagode',
    'Lo-fi Study Room',
    'Comunidad Gamer MX',
    'Valorant BR Squad',
    'Café com Música',
    'The Late Shift',
    'Rincón Musical',
    'Sertanejo Raiz',
    'Pixel Art Club',
    'Galera do Rock',
    'Fiesta Latina',
    'Anime Brasil',
    'Bookworms United',
    'Turma da Faculdade',
    'Minecraft Survival PT',
    'Los Compas',
    'Funk e Trap',
    'Chill Vibes Only',
    'Servidor da Ana',
    'Tierra de Leyendas',
    'Coding Together',
    'Forró da Madrugada',
    'Gaming Legends',
    'Música para Estudar',
    'Quarteto Fantástico',
    'Radio Pirata',
    'Sala de Estar',
    'Mundo K-pop',
    'Desafío Semanal',
    'MPB e Bossa',
    'Guild of Bards',
    'Amigos de Valência',
    'Rap Nacional',
    'Retro Gamers',
    'Escuadrón Nocturno',
    'Recanto Zen',
]

const HEALTH_PLAN: Health[] = [
    ...Array<Health>(12).fill('active'),
    ...Array<Health>(5).fill('testing'),
    ...Array<Health>(3).fill('new'),
    ...Array<Health>(5).fill('at_risk'),
    ...Array<Health>(4).fill('dormant'),
    ...Array<Health>(4).fill('inactive'),
    ...Array<Health>(4).fill('never_played'),
    ...Array<Health>(3).fill('left'),
]

const SOURCES = ['topgg', 'landing', 'discordbotlist', 'direct', null]

/** The owner's and support servers: only in scope=all, as from the API. */
const INTERNAL_NAMES = ['Palácio do Loló', 'Lucky Suporte']

export function adminServers(now: number, scope = 'all') {
    const r = rng(7)
    const all = [...NAMES, ...INTERNAL_NAMES].map((name, i) => {
        const internal = i >= NAMES.length
        const health: Health = internal ? 'active' : HEALTH_PLAN[i]
        // 18 digits, like a real Discord snowflake.
        const guildId = `8${String(41270000 + i * 7919).padStart(11, '0')}00${String(1000 + i * 37)}`
        const played = !['new', 'never_played'].includes(health)
        const lastPlayDays: Record<Health, number> = {
            active: r() * 2,
            testing: 1 + r() * 5,
            new: 0,
            at_risk: 7 + r() * 6,
            dormant: 15 + r() * 14,
            inactive: 31 + r() * 40,
            never_played: 0,
            left: 10 + r() * 20,
        }
        const recent = ['active', 'testing'].includes(health)
        const plays = recent
            ? Math.round(
                  (health === 'active' ? 80 : 8) +
                      r() * (health === 'active' ? 600 : 40),
              )
            : 0
        const requested = Math.round(plays * (0.55 + r() * 0.35))
        const commands = recent
            ? Math.round(plays * (0.2 + r() * 0.4))
            : Math.round(r() * 4)
        const joinedDays =
            health === 'new' ? 1 + r() * 5 : 20 + Math.round(r() * 300)
        return {
            guildId,
            name,
            iconUrl: null,
            internal,
            inGuild: health !== 'left',
            memberCount: Math.round(8 + r() * 2400),
            joinedAt: iso(now, joinedDays),
            leftAt: health === 'left' ? iso(now, 1 + r() * 6) : null,
            joinSource: SOURCES[i % SOURCES.length],
            health,
            lastPlayAt: played ? iso(now, lastPlayDays[health]) : null,
            plays,
            requestedPlays: requested,
            requesters: recent ? Math.max(1, Math.round(requested / 9)) : 0,
            skipRate: plays ? 0.05 + r() * 0.2 : 0,
            autoplayShare: plays ? 1 - requested / plays : 0,
            commands,
            commandErrors: Math.round(commands * r() * 0.05),
        }
    })
    return scope === 'external' ? all.filter((s) => !s.internal) : all
}

export type AdminServerFixture = ReturnType<typeof adminServers>[number]

function windowOf(now: number, period: string, scope: string) {
    const days = { '24h': 1, '7d': 7, '14d': 14, '30d': 30 }[period] ?? 7
    return {
        period,
        scope,
        from: iso(now, days),
        to: new Date(now).toISOString(),
        generatedAt: new Date(now - 2 * 60_000).toISOString(),
    }
}

function series(now: number, period: string, seed = 3, scale = 1) {
    const r = rng(seed)
    const hourly = period === '24h'
    const n = hourly ? 24 : ({ '7d': 7, '14d': 14, '30d': 30 }[period] ?? 7)
    const step = hourly ? 3_600_000 : DAY
    const start = now - n * step
    return Array.from({ length: n }, (_, i) => {
        const weekend = !hourly && [5, 6].includes(i % 7)
        const base = (weekend ? 260 : 170) * scale
        const plays = Math.round((base + r() * 120 * scale) / (hourly ? 7 : 1))
        const active = Math.round((14 + r() * 6) * Math.min(1, scale * 1.2))
        return {
            at: new Date(start + i * step).toISOString(),
            plays,
            activeServers: active,
            playingServers: Math.max(1, active - 2 - Math.round(r() * 3)),
            joins: r() > 0.6 ? 1 + Math.round(r() * 2) : 0,
            leaves: r() > 0.8 ? 1 : 0,
            commands: Math.round(plays * 0.45),
            commandErrors: Math.round(r() * 4),
        }
    })
}

export function adminOverview(now: number, period = '7d', scope = 'external') {
    const servers = adminServers(now, scope)
    const health = Object.fromEntries(
        [
            'new',
            'testing',
            'active',
            'at_risk',
            'dormant',
            'inactive',
            'never_played',
            'left',
        ].map((h) => [h, servers.filter((s) => s.health === h).length]),
    )
    const musicPrevious = (v: number) => (period === '30d' ? null : v)
    return {
        ...windowOf(now, period, scope),
        kpis: {
            totalServers: servers.filter((s) => s.inGuild).length,
            activeServers: { value: 19, previous: 16 },
            playingServers: { value: 15, previous: musicPrevious(14) },
            plays: { value: 1684, previous: musicPrevious(1422) },
            requestedPlays: { value: 1203, previous: musicPrevious(1088) },
            requesters: { value: 142, previous: musicPrevious(150) },
            newServers: { value: 4, previous: 2 },
            leftServers: { value: 3, previous: 1 },
            commands: { value: 913, previous: 870 },
            commandErrorRate: { value: 0.031, previous: 0.024 },
            commandP95Ms: { value: 1740, previous: 1910 },
            skipRate: { value: 0.12, previous: musicPrevious(0.15) },
            autoplayShare: { value: 0.29, previous: musicPrevious(0.24) },
        },
        series: series(now, period),
        health,
        attention: {
            supportNew: 2,
            recentLeaves: servers
                .filter((s) => s.health === 'left')
                .map((s) => ({
                    guildId: s.guildId,
                    name: s.name,
                    leftAt: s.leftAt,
                    plays: 37,
                })),
            atRisk: servers
                .filter((s) => s.health === 'at_risk')
                .map((s) => ({
                    guildId: s.guildId,
                    name: s.name,
                    lastPlayAt: s.lastPlayAt,
                })),
            failingCommands: [
                { command: 'play', errors: 14, errorRate: 0.035 },
                { command: 'lyrics', errors: 6, errorRate: 0.12 },
                { command: 'spotify', errors: 3, errorRate: 0.06 },
            ],
        },
    }
}

const COMMAND_NAMES = [
    'play',
    'skip',
    'queue',
    'pause',
    'resume',
    'stop',
    'nowplaying',
    'volume',
    'lyrics',
    'autoplay',
    'shuffle',
    'loop',
    'remove',
    'seek',
    'recap',
    'help',
    'spotify',
    'lastfm',
    'config',
    'feedback',
]
const ERROR_CLASSES = [
    'LavalinkError',
    'YouTubeError',
    'DiscordAPIError',
    'TimeoutError',
]

export function adminCommands(now: number, period = '7d', scope = 'external') {
    const r = rng(11)
    const commands = COMMAND_NAMES.map((command, i) => {
        const count = Math.round(600 / (i + 1) + r() * 30)
        const errors = i % 3 === 0 ? Math.round(count * r() * 0.08) : 0
        return {
            command,
            count,
            users: Math.max(1, Math.round(count / (3 + r() * 4))),
            servers: Math.max(1, Math.round(count / (10 + r() * 20))),
            errors,
            userErrors: Math.round(count * r() * 0.04),
            denied: Math.round(r() * 3),
            errorRate: count ? errors / count : 0,
            p50Ms: Math.round(180 + r() * 900),
            p95Ms: Math.round(900 + r() * 2400),
            lastErrorClass: errors ? ERROR_CLASSES[i % 4] : null,
            lastErrorAt: errors ? iso(now, r() * 5) : null,
        }
    })
    return {
        ...windowOf(now, period, scope),
        commands,
        errorClasses: commands
            .filter((c) => c.errors > 0)
            .map((c) => ({
                errorClass: c.lastErrorClass,
                command: c.command,
                count: c.errors,
            }))
            .sort((a, b) => b.count - a.count),
    }
}

export function adminServerDetail(
    now: number,
    guildId: string,
    period = '7d',
    scope = 'external',
) {
    const server = adminServers(now).find((s) => s.guildId === guildId)
    // An unknown id is a 404, as from the API, so error handling is testable.
    if (!server) return null
    return {
        ...windowOf(now, period, scope),
        server,
        series: series(now, period, 5, 0.12),
        topTracks: [
            { title: 'Evidências', author: 'Chitãozinho & Xororó', plays: 41 },
            { title: 'Blinding Lights', author: 'The Weeknd', plays: 33 },
            { title: 'Tusa', author: 'Karol G, Nicki Minaj', plays: 27 },
            { title: 'Garota de Ipanema', author: 'Tom Jobim', plays: 19 },
            { title: 'Flowers', author: 'Miley Cyrus', plays: 15 },
        ],
        topRequesters: [
            { userId: '284771931045380096', plays: 58 },
            { userId: '412930554719682561', plays: 37 },
            { userId: '199820446102372352', plays: 22 },
            { userId: '733015998127112213', plays: 9 },
        ],
        commands: adminCommands(now).commands.slice(0, 8),
        timeline: [
            { at: iso(now, 0.1), kind: 'session_ended', detail: 'queue_end' },
            {
                at: iso(now, 0.9),
                kind: 'session_ended',
                detail: 'restart:deploy',
            },
            {
                at: iso(now, 2),
                kind: 'support_report',
                detail: 'new: playback-error',
            },
            {
                at: iso(now, 3.5),
                kind: 'session_ended',
                detail: 'empty_channel',
            },
            {
                at: server.joinedAt ?? iso(now, 60),
                kind: 'join',
                detail: server.joinSource,
            },
        ],
        settings: {
            language: 'pt',
            defaultVolume: 50,
            maxQueueSize: 100,
            autoPlayEnabled: true,
            autoplayMode: 'similar',
            repeatMode: 0,
            shuffleEnabled: false,
            stayConnected: true,
            allowSpotify: true,
            voteSkipThreshold: 50,
            djRoleSet: true,
            recapEnabled: false,
        },
    }
}

export function adminAcquisition(
    now: number,
    period = '7d',
    scope = 'external',
) {
    return {
        ...windowOf(now, period, scope),
        funnel: { clicks: 214, joins: 31, firstPlay: 19, returned: 11 },
        sources: [
            { source: 'topgg', clicks: 96, joins: 14, firstPlay: 9 },
            { source: 'landing', clicks: 58, joins: 8, firstPlay: 6 },
            { source: 'discordbotlist', clicks: 34, joins: 4, firstPlay: 2 },
            { source: 'direct', clicks: 26, joins: 3, firstPlay: 2 },
            { source: 'unknown', clicks: 0, joins: 2, firstPlay: 0 },
        ],
        leaveReasons: [
            { reason: 'unknown', count: 4 },
            { reason: 'empty_channel', count: 2 },
            { reason: 'none', count: 1 },
        ],
        sessionEndReasons: [
            { reason: 'queue_end', count: 61 },
            { reason: 'idle', count: 44 },
            { reason: 'empty_channel', count: 39 },
            { reason: 'stop', count: 23 },
            { reason: 'restart', count: 6 },
        ],
    }
}

export function adminSystem(now: number) {
    return {
        generatedAt: new Date(now - 30_000).toISOString(),
        backend: {
            version: '2.102.0',
            release: '4dae4ad9c1f2e7b3',
            uptimeSeconds: 3 * 86400 + 7 * 3600 + 12 * 60,
            nodeVersion: 'v22.23.5',
            environment: 'production',
        },
        checks: [
            { name: 'postgres', ok: true, detail: null, latencyMs: 3 },
            { name: 'redis', ok: true, detail: null, latencyMs: 1 },
            { name: 'discord_gateway', ok: true, detail: null, latencyMs: 82 },
            {
                name: 'lavalink',
                ok: false,
                detail: 'node eu-1 unreachable',
                latencyMs: 2000,
            },
            { name: 'live_snapshot', ok: true, detail: null, latencyMs: null },
        ],
        liveSnapshotAgeSeconds: 42,
        errorSource: 'sentry',
        globalToggles: { total: 12, enabled: 9 },
    }
}

export function adminOperations(now: number) {
    const servers = adminServers(now)
        .filter((s) => s.health === 'active')
        .slice(0, 6)
    const tracks = [
        'Evidências',
        'Blinding Lights',
        'Tusa',
        'Lofi Beats Vol. 3',
        'Pagode Ao Vivo',
        'Despacito',
    ]
    const sessions = servers.map((s, i) => ({
        guildId: s.guildId,
        guildName: s.name,
        external: i !== 4,
        status: i === 2 ? 'paused' : 'playing',
        minutesActive: 12 + i * 23,
        listeners: [5, 2, 3, 8, 1, 4][i],
        peakListeners: [7, 3, 3, 9, 2, 6][i],
        tracks: [14, 6, 9, 31, 3, 12][i],
        autoplayPct: [20, 50, 0, 35, 100, 10][i],
        skips: [2, 0, 1, 4, 0, 1][i],
        errors: i === 3 ? 1 : 0,
        queued: [6, 1, 4, 10, 0, 3][i],
        currentTrack: tracks[i],
    }))
    return {
        live: {
            available: true,
            snapshot: {
                generatedAt: new Date(now - 40_000).toISOString(),
                totalGuilds: 37,
                externalGuilds: 34,
                activeSessions: sessions.length,
                externalSessions: sessions.filter((s) => s.external).length,
                internalSessions: sessions.filter((s) => !s.external).length,
                listeners: sessions.reduce((a, s) => a + s.listeners, 0),
                externalListeners: sessions
                    .filter((s) => s.external)
                    .reduce((a, s) => a + s.listeners, 0),
                sessions,
            },
        },
        errors: {
            source: 'sentry',
            available: true,
            issues: [
                {
                    id: '9001',
                    shortId: 'LUCKY-8K',
                    title: 'LavalinkError: node eu-1 unreachable',
                    culprit: 'player.play',
                    level: 'error',
                    count: 14,
                    userCount: 6,
                    firstSeen: iso(now, 0.8),
                    lastSeen: iso(now, 0.05),
                    permalink: 'https://sentry.io/issues/9001/',
                },
            ],
        },
    }
}

export function adminSupportList(now: number) {
    return [
        {
            id: 'rep_1',
            createdAt: iso(now, 0.2),
            context: 'A música parou do nada no meio da fila',
            imageMimeType: null,
            correlationId: 'C0FFEE12',
            guildId: adminServers(now)[0].guildId,
            surface: 'web',
            errorCategory: 'playback-error',
            status: 'new',
        },
        {
            id: 'rep_2',
            createdAt: iso(now, 1.3),
            context: '/lyrics no encuentra la letra',
            imageMimeType: null,
            correlationId: null,
            guildId: adminServers(now)[3].guildId,
            surface: 'discord',
            errorCategory: null,
            status: 'new',
        },
    ]
}

/** The real flag catalog (shared/config/featureToggles.ts), as /api/features sends it. */
export function adminFlagCatalog() {
    const flag = (
        name: string,
        category: string,
        defaultEnabled: boolean,
        appliesOn: 'immediately' | 'restart' = 'immediately',
    ) => ({ name, description: name, category, appliesOn, defaultEnabled })
    return {
        features: [
            flag('AUTOPLAY', 'music', true),
            flag('LYRICS', 'music', false),
            flag('ARTIST_COMMAND', 'music', true),
            flag('ALBUM_COMMAND', 'music', true),
            flag('COLLABORATIVE_PLAYLIST', 'music', true),
            flag('SONG_DNA', 'music', false),
            flag('LASTFM_INTEGRATION', 'integrations', true),
            flag('SPOTIFY_INTEGRATION', 'integrations', false, 'restart'),
            flag('TWITCH_NOTIFICATIONS', 'integrations', true, 'restart'),
            flag('RSS_BRIDGE', 'integrations', true, 'restart'),
            flag('MODERATION', 'moderation', true),
            flag('AUTOMOD', 'moderation', true),
            flag('SERVER_LOGS', 'moderation', false),
            flag('REACTION_ROLES', 'community', true),
            flag('ROLE_MANAGEMENT', 'community', true),
            flag('AUTO_MESSAGES', 'community', true),
            flag('WELCOME_MESSAGES', 'community', true),
            flag('EMBED_BUILDER', 'community', true),
        ],
    }
}

/** Global state with LYRICS turned on in the panel (a saved override). */
export function adminFlagStates() {
    const catalog = adminFlagCatalog().features
    const toggles = Object.fromEntries(
        catalog.map((f) => [f.name, f.name === 'LYRICS' || f.defaultEnabled]),
    )
    return {
        toggles,
        provider: 'database',
        writable: true,
        sources: Object.fromEntries(
            catalog.map((f) => [
                f.name,
                f.name === 'LYRICS' ? 'database' : 'environment',
            ]),
        ),
    }
}
