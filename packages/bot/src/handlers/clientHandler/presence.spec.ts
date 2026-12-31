import { ActivityType } from 'discord.js'
import type { CustomClient } from '../../types'

const mockGetBotPresenceStatus = jest.fn().mockReturnValue('online')
const mockGetBotPresenceRotationIntervalMs = jest.fn().mockReturnValue(45_000)
const mockGetBotPresenceActivities = jest.fn()

mockGetBotPresenceActivities.mockReturnValue([
    { type: ActivityType.Listening, template: '/play • High-fidelity music' },
    { type: ActivityType.Watching, template: '{guildCount} servers managed' },
    {
        type: ActivityType.Watching,
        template: '{memberCount} members protected',
    },
    {
        type: ActivityType.Competing,
        template: '{activeMusicSessions} active music sessions',
        fallback: 'Free music for every server',
    },
    { type: ActivityType.Playing, template: '/help • {commandCount} commands' },
])

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
}))

jest.mock('../../utils/presenceStatus', () => ({
    getBotPresenceStatus: mockGetBotPresenceStatus,
    getBotPresenceRotationIntervalMs: mockGetBotPresenceRotationIntervalMs,
    getBotPresenceActivities: mockGetBotPresenceActivities,
}))

import {
    PRESENCE_ROTATION_INTERVAL_MS,
    nextPresenceIndex,
    getTotalMemberCount,
    getActiveMusicSessions,
    buildPresenceActivities,
    setPresenceActivity,
    startPresenceRotation,
} from './presence'

function createMockGuild(memberCount: number) {
    return {
        memberCount,
    }
}

function createMockClient(overrides?: Partial<CustomClient>): CustomClient {
    const defaultClient = {
        guilds: {
            cache: {
                size: 0,
                values: () => [],
            },
        },
        commands: new Map(),
        user: null,
        player: null,
    }

    return {
        ...defaultClient,
        ...overrides,
    } as any
}

describe('presence', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetBotPresenceRotationIntervalMs.mockReturnValue(45_000)
        mockGetBotPresenceActivities.mockReturnValue([
            {
                type: ActivityType.Listening,
                template: '/play • High-fidelity music',
            },
            {
                type: ActivityType.Watching,
                template: '{guildCount} servers managed',
            },
            {
                type: ActivityType.Watching,
                template: '{memberCount} members protected',
            },
            {
                type: ActivityType.Competing,
                template: '{activeMusicSessions} active music sessions',
                fallback: 'Free music for every server',
            },
            {
                type: ActivityType.Playing,
                template: '/help • {commandCount} commands',
            },
        ])
    })

    describe('PRESENCE_ROTATION_INTERVAL_MS', () => {
        it('should be 45 seconds', () => {
            expect(PRESENCE_ROTATION_INTERVAL_MS).toBe(45_000)
        })
    })

    describe('nextPresenceIndex', () => {
        it('should increment index', () => {
            expect(nextPresenceIndex(0, 5)).toBe(1)
            expect(nextPresenceIndex(1, 5)).toBe(2)
        })

        it('should wrap around at end', () => {
            expect(nextPresenceIndex(4, 5)).toBe(0)
        })

        it('should handle single activity', () => {
            expect(nextPresenceIndex(0, 1)).toBe(0)
        })
    })

    describe('getTotalMemberCount', () => {
        it('should return 0 for no guilds', () => {
            const client = createMockClient()
            expect(getTotalMemberCount(client)).toBe(0)
        })

        it('should sum member counts across guilds', () => {
            const client = createMockClient({
                guilds: {
                    cache: {
                        values: jest
                            .fn()
                            .mockReturnValue([
                                createMockGuild(100),
                                createMockGuild(200),
                                createMockGuild(50),
                            ]),
                    },
                },
            } as any)

            expect(getTotalMemberCount(client)).toBe(350)
        })

        it('should handle guilds with undefined memberCount', () => {
            const client = createMockClient({
                guilds: {
                    cache: {
                        values: jest
                            .fn()
                            .mockReturnValue([
                                { memberCount: 100 },
                                { memberCount: undefined },
                                { memberCount: 50 },
                            ]),
                    },
                },
            } as any)

            expect(getTotalMemberCount(client)).toBe(150)
        })
    })

    describe('getActiveMusicSessions', () => {
        it('should return 0 when player nodes are undefined', () => {
            const client = createMockClient({ player: null } as any)
            expect(getActiveMusicSessions(client)).toBe(0)
        })

        it('should return 0 when cache is undefined', () => {
            const client = createMockClient({
                player: { nodes: {} },
            } as any)
            expect(getActiveMusicSessions(client)).toBe(0)
        })

        it('counts only sessions with someone listening', () => {
            const queue = (
                members: Array<{ bot: boolean; deaf?: boolean }>,
                currentTrack: object | null = { title: 'Song' },
            ) => ({
                currentTrack,
                connection: {},
                channel: {
                    members: new Map(
                        members.map(({ bot, deaf = false }, i) => [
                            String(i),
                            { user: { bot }, voice: { deaf } },
                        ]),
                    ),
                },
                node: { isPlaying: () => currentTrack !== null },
                tracks: { size: 0 },
            })
            const lucky = { bot: true }
            const queues = new Map(
                [
                    queue([lucky, { bot: false }]),
                    queue([lucky, { bot: false }, { bot: false }]),
                    queue([lucky]),
                    queue([lucky, { bot: false, deaf: true }]),
                    queue([lucky, { bot: false }], null),
                ].map((entry, i) => [String(i), entry]),
            )
            const client = createMockClient({
                player: { nodes: { cache: queues } },
            } as any)

            expect(getActiveMusicSessions(client)).toBe(2)
        })
    })

    describe('buildPresenceActivities', () => {
        it('should build 5 activities', () => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 500,
                commandCount: 50,
                activeMusicSessions: 3,
            })

            expect(activities).toHaveLength(5)
        })

        it('should include guild count in activities', () => {
            const activities = buildPresenceActivities({
                guildCount: 42,
                memberCount: 500,
                commandCount: 50,
                activeMusicSessions: 0,
            })

            expect(activities[1].name).toBe('42 servers managed')
        })

        it('should include member count in activities', () => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 1234,
                commandCount: 50,
                activeMusicSessions: 0,
            })

            expect(activities[2].name).toBe('1234 members protected')
        })

        it('should show active music sessions when > 0', () => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 500,
                commandCount: 50,
                activeMusicSessions: 7,
            })

            expect(activities[3].name).toBe('7 active music sessions')
        })

        it.each([
            [0, 'Free music for every server'],
            [4, 'Free music for every server'],
            [5, '5 active music sessions'],
        ])('with %i sessions shows "%s"', (activeMusicSessions, name) => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 500,
                commandCount: 50,
                activeMusicSessions,
            })

            expect(activities[3].name).toBe(name)
        })

        it('should include command count', () => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 500,
                commandCount: 75,
                activeMusicSessions: 0,
            })

            expect(activities[4].name).toBe('/help • 75 commands')
        })

        it('should set correct activity types', () => {
            const activities = buildPresenceActivities({
                guildCount: 10,
                memberCount: 500,
                commandCount: 50,
                activeMusicSessions: 0,
            })

            expect(activities[0].type).toBe(ActivityType.Listening)
            expect(activities[1].type).toBe(ActivityType.Watching)
            expect(activities[2].type).toBe(ActivityType.Watching)
            expect(activities[3].type).toBe(ActivityType.Competing)
            expect(activities[4].type).toBe(ActivityType.Playing)
        })

        it('should render custom templates with tokens and fallback', () => {
            mockGetBotPresenceActivities.mockReturnValue([
                {
                    type: ActivityType.Playing,
                    template: 'Servers {guildCount}',
                },
                {
                    type: ActivityType.Competing,
                    template: 'Music {activeMusicSessions}',
                    fallback: 'No music',
                },
            ])

            const activities = buildPresenceActivities({
                guildCount: 14,
                memberCount: 900,
                commandCount: 20,
                activeMusicSessions: 0,
            })

            expect(activities).toEqual([
                { type: ActivityType.Playing, name: 'Servers 14' },
                { type: ActivityType.Competing, name: 'No music' },
            ])
        })

        it('should truncate rendered names to Discord limits', () => {
            mockGetBotPresenceActivities.mockReturnValue([
                {
                    type: ActivityType.Playing,
                    template: 'A'.repeat(200),
                },
            ])

            const activities = buildPresenceActivities({
                guildCount: 1,
                memberCount: 2,
                commandCount: 3,
                activeMusicSessions: 4,
            })

            expect(activities[0].name.length).toBe(128)
            expect(activities[0].name.endsWith('…')).toBe(true)
        })
    })

    describe('setPresenceActivity', () => {
        it('should return index when client.user is null', () => {
            const client = createMockClient({ user: null })
            const result = setPresenceActivity(client, 2)
            expect(result).toBe(2)
        })

        it('should set presence and return next index with valid client', () => {
            const setPresence = jest.fn()
            const client = createMockClient({
                user: { setPresence },
                guilds: { cache: { size: 5, values: () => [] } },
                commands: new Map(),
            } as any)

            const result = setPresenceActivity(client, 0)

            expect(setPresence).toHaveBeenCalled()
            expect(result).toBe(1)
        })

        // #2736: the picker on a normal server only has the hosted set.
        it('counts only the commands a normal server can see', () => {
            const original = process.env.HOSTED_MUSIC_ONLY_COMMANDS
            process.env.HOSTED_MUSIC_ONLY_COMMANDS = 'true'
            const setPresence = jest.fn()
            const client = createMockClient({
                user: { setPresence },
                guilds: { cache: { size: 5, values: () => [] } },
                commands: new Map([
                    ['play', {}],
                    ['ban', {}],
                ]),
            } as any)

            try {
                setPresenceActivity(client, 4)
            } finally {
                if (original === undefined) {
                    delete process.env.HOSTED_MUSIC_ONLY_COMMANDS
                } else {
                    process.env.HOSTED_MUSIC_ONLY_COMMANDS = original
                }
            }

            expect(setPresence).toHaveBeenCalledWith(
                expect.objectContaining({
                    activities: [
                        expect.objectContaining({
                            name: '/help • 1 commands',
                        }),
                    ],
                }),
            )
        })

        it('should handle index wraparound correctly', () => {
            const setPresence = jest.fn()
            const client = createMockClient({
                user: { setPresence },
                guilds: { cache: { size: 5, values: () => [] } },
                commands: new Map(),
            } as any)

            const result1 = setPresenceActivity(client, -1)
            const result2 = setPresenceActivity(client, 100)

            expect(setPresence).toHaveBeenCalledTimes(2)
            expect(result1).toBeGreaterThanOrEqual(0)
            expect(result2).toBeLessThan(5)
        })
    })

    describe('startPresenceRotation', () => {
        beforeEach(() => {
            jest.useFakeTimers()
        })

        afterEach(() => {
            jest.useRealTimers()
        })

        it('should return controls object', () => {
            const client = createMockClient({
                user: { setPresence: jest.fn() },
                guilds: { cache: { size: 5, values: () => [] } },
                commands: new Map(),
            } as any)

            const controls = startPresenceRotation(client)

            expect(controls).toHaveProperty('stop')
            expect(controls).toHaveProperty('pause')
            expect(controls).toHaveProperty('resume')
            expect(typeof controls.stop).toBe('function')
            expect(typeof controls.pause).toBe('function')
            expect(typeof controls.resume).toBe('function')

            controls.stop()
        })

        it('should return controls with stop/pause/resume methods', () => {
            const setPresence = jest.fn()
            const client = createMockClient({
                user: { setPresence },
                guilds: { cache: { size: 5, values: () => [] } },
                commands: new Map(),
            } as any)

            const controls = startPresenceRotation(client)

            expect(setPresence).toHaveBeenCalled()
            const initialCallCount = setPresence.mock.calls.length

            jest.advanceTimersByTime(45_000)
            expect(setPresence.mock.calls.length).toBeGreaterThan(
                initialCallCount,
            )
            const afterRotateCount = setPresence.mock.calls.length

            controls.pause()
            jest.advanceTimersByTime(45_000)
            expect(setPresence.mock.calls.length).toBe(afterRotateCount)

            controls.resume()
            expect(setPresence.mock.calls.length).toBeGreaterThan(
                afterRotateCount,
            )

            controls.stop()
        })
    })
})
