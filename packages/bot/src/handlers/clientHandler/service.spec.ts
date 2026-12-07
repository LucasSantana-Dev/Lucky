import {
    Client,
    Collection,
    GatewayIntentBits,
    Partials,
    REST,
    Routes,
} from 'discord.js'
import { createClient, startClient, stopPresenceRotation } from './service'

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

// The real topggStatsScheduler (not mocked here) imports redisClient from the
// services barrel, which transitively loads the Prisma client (import.meta) that
// the bot's CJS jest transform can't parse. Mock the barrel like sibling specs do.
jest.mock('@lucky/shared/services', () => ({
    redisClient: { set: jest.fn(), get: jest.fn(), isHealthy: jest.fn() },
    featureToggleService: {
        isEnabledGlobalStrict: jest.fn().mockResolvedValue(true),
    },
}))

jest.mock('@lucky/shared/config', () => ({
    config: jest.fn().mockReturnValue({
        TOKEN: 'test-token',
        CLIENT_ID: 'test-client-id',
    }),
}))

jest.mock('./presence', () => ({
    startPresenceRotation: jest.fn().mockReturnValue({
        stop: jest.fn(),
        pause: jest.fn(),
        resume: jest.fn(),
    }),
}))

jest.mock('../../utils/general/channelPurgeScheduler', () => ({
    channelPurgeScheduler: { start: jest.fn(), stop: jest.fn() },
}))

jest.mock('../../utils/general/reminderScheduler', () => ({
    reminderScheduler: { start: jest.fn(), stop: jest.fn() },
}))

jest.mock('../../utils/moderation/modDigestScheduler', () => ({
    modDigestSchedulerService: {
        start: jest.fn(),
        stop: jest.fn(),
    },
}))

// giveawayScheduler's import chain reaches prismaClient's import.meta, which
// bot jest cannot compile — mock it so this suite loads.
jest.mock('../../utils/general/giveawayScheduler', () => ({
    giveawayScheduler: { start: jest.fn(), stop: jest.fn() },
}))

jest.mock('../../utils/general/supportSessionScheduler', () => ({
    supportSessionScheduler: { start: jest.fn(), stop: jest.fn() },
}))

// dataRetentionScheduler constructs a DatabaseService at module load, which
// transitively reaches the Prisma client import.meta the bot jest transform
// can't parse, so mock it like the sibling schedulers above.
jest.mock('../../utils/general/dataRetentionScheduler', () => ({
    dataRetentionScheduler: { start: jest.fn(), stop: jest.fn() },
}))

jest.mock('../../services/playProbe/playProbe', () => ({
    playProbeScheduler: { start: jest.fn(), stop: jest.fn() },
}))

jest.mock('../../services/recap/recapScheduler', () => ({
    recapScheduler: { start: jest.fn(), stop: jest.fn() },
}))

const handoverMock = {
    standby: false,
    activate: () => undefined as void,
    active: Promise.resolve(),
}
jest.mock('../../services/handover/activeLease', () => ({
    isStandby: () => handoverMock.standby,
    whenActive: () => handoverMock.active,
}))

jest.mock('../../services/musicManagement/sessionStartupRestore', () => ({
    restoreSessionsOnStartup: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('discord.js', () => {
    const originalModule =
        jest.requireActual<typeof import('discord.js')>('discord.js')
    return {
        ...originalModule,
        Client: jest.fn().mockImplementation(() => ({
            commands: new originalModule.Collection(),
            login: jest.fn().mockResolvedValue('client'),
            once: jest.fn(),
            guilds: {
                cache: {
                    values: jest.fn().mockReturnValue([]),
                },
            },
        })),
        REST: jest.fn().mockImplementation(() => ({
            setToken: jest.fn().mockReturnThis(),
            put: jest.fn().mockResolvedValue(undefined),
        })),
    }
})

import { debugLog, errorLog } from '@lucky/shared/utils'
import { config } from '@lucky/shared/config'

describe('service', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(config as jest.Mock).mockReturnValue({
            TOKEN: 'test-token',
            CLIENT_ID: 'test-client-id',
        })
    })

    describe('createClient', () => {
        it('should create a Discord client successfully', async () => {
            const client = await createClient()

            expect(Client).toHaveBeenCalledWith({
                intents: expect.arrayContaining([
                    GatewayIntentBits.Guilds,
                    GatewayIntentBits.DirectMessages,
                ]),
                partials: [Partials.Channel],
            })
            expect(client.commands).toBeInstanceOf(Collection)
            expect(debugLog).toHaveBeenCalledWith({
                message: 'Discord client created successfully',
            })
        })

        it('should throw when TOKEN is missing', async () => {
            ;(config as jest.Mock).mockReturnValue({
                TOKEN: '',
                CLIENT_ID: 'test-client-id',
            })

            await expect(createClient()).rejects.toThrow(
                'DISCORD_TOKEN or CLIENT_ID not configured',
            )
        })

        it('should throw when CLIENT_ID is missing', async () => {
            ;(config as jest.Mock).mockReturnValue({
                TOKEN: 'test-token',
                CLIENT_ID: '',
            })

            await expect(createClient()).rejects.toThrow(
                'DISCORD_TOKEN or CLIENT_ID not configured',
            )
        })

        it('should log error when client creation fails', async () => {
            const error = new Error('Creation failed')
            ;(Client as unknown as jest.Mock).mockImplementationOnce(() => {
                throw error
            })

            await expect(createClient()).rejects.toThrow('Creation failed')

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error creating Discord client:',
                error,
            })
        })

        it('should set player to null initially', async () => {
            const client = await createClient()

            expect(client.player).toBeNull()
        })
    })

    describe('startClient', () => {
        it('should throw when TOKEN is missing', async () => {
            ;(config as jest.Mock).mockReturnValue({
                TOKEN: '',
                CLIENT_ID: 'test-client-id',
            })

            const mockClient = {
                login: jest.fn(),
            }

            await expect(
                startClient({ client: mockClient as any }),
            ).rejects.toThrow('DISCORD_TOKEN or CLIENT_ID not configured')
        })

        it('should throw when CLIENT_ID is missing', async () => {
            ;(config as jest.Mock).mockReturnValue({
                TOKEN: 'test-token',
                CLIENT_ID: '',
            })

            const mockClient = {
                login: jest.fn(),
            }

            await expect(
                startClient({ client: mockClient as any }),
            ).rejects.toThrow('DISCORD_TOKEN or CLIENT_ID not configured')
        })

        it('should call login with token', async () => {
            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockReturnValue([]),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })

            await new Promise((resolve) => setImmediate(resolve))

            expect(mockClient.login).toHaveBeenCalledWith('test-token')

            await startPromise
        })

        // Regression guard for #1885: commands used to be registered per guild
        // from the ready-time cache, so any server that added the bot while the
        // process was running got no slash commands until the next redeploy.
        // That is what failed the Top.gg review.
        it('registers commands globally and never per guild', async () => {
            const commandJson = { name: 'play' }
            const contextMenuJson = { name: 'Track info' }
            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event: string, handler: () => void) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([commandJson]) },
                contextMenus: {
                    map: jest.fn().mockReturnValue([contextMenuJson]),
                },
                guilds: {
                    cache: {
                        values: jest
                            .fn()
                            .mockReturnValue([
                                { id: 'guild-1', name: 'Guild One' },
                            ]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise
            await new Promise((resolve) => setImmediate(resolve))

            const restResults = (REST as unknown as jest.Mock).mock.results
            const put = restResults[restResults.length - 1]?.value
                .put as jest.Mock

            // Music-only by default (#2736): the context menu is not music.
            expect(put).toHaveBeenCalledWith(
                Routes.applicationCommands('test-client-id'),
                { body: [commandJson] },
            )
            // Guild-scoped writes must not happen at boot in either direction.
            // Registering per guild is the #1885 bug. Clearing per guild here
            // would be the opposite hazard: a new global set is documented as
            // taking up to an hour to propagate, so dropping a live guild's
            // instant set in this same handler could leave it with no commands
            // at all. Cleanup is the one-off `commands:clear-guild` script
            // (#1886), run once global registration is confirmed live.
            const guildRoute = Routes.applicationGuildCommands(
                'test-client-id',
                'guild-1',
            )
            expect(put.mock.calls.some((call) => call[0] === guildRoute)).toBe(
                false,
            )
        })

        describe('hosted command surface (#2736)', () => {
            const musicJson = { name: 'play' }
            const otherJson = { name: 'vaga' }
            const operatorGuild = '111111111111111111'

            const startWith = async () => {
                const mockClient = {
                    login: jest.fn().mockResolvedValue('client'),
                    once: jest.fn((event: string, handler: () => void) => {
                        if (event === 'clientReady') {
                            Promise.resolve().then(() => handler())
                        }
                    }),
                    user: null,
                    commands: {
                        map: jest.fn().mockReturnValue([musicJson, otherJson]),
                    },
                    contextMenus: { map: jest.fn().mockReturnValue([]) },
                    guilds: {
                        cache: { values: jest.fn().mockReturnValue([]) },
                    },
                }
                const startPromise = startClient({ client: mockClient as any })
                await new Promise((resolve) => setImmediate(resolve))
                await startPromise
                await new Promise((resolve) => setImmediate(resolve))
                const restResults = (REST as unknown as jest.Mock).mock.results
                return restResults[restResults.length - 1]?.value
                    .put as jest.Mock
            }

            const originalEnv = {
                HOSTED_MUSIC_ONLY_COMMANDS:
                    process.env.HOSTED_MUSIC_ONLY_COMMANDS,
                FULL_COMMANDS_GUILD_IDS: process.env.FULL_COMMANDS_GUILD_IDS,
            }

            afterEach(() => {
                for (const [key, value] of Object.entries(originalEnv)) {
                    if (value === undefined) delete process.env[key]
                    else process.env[key] = value
                }
            })

            it('registers the rest guild-scoped only in the listed guilds', async () => {
                process.env.FULL_COMMANDS_GUILD_IDS = operatorGuild
                const put = await startWith()

                expect(put).toHaveBeenCalledWith(
                    Routes.applicationCommands('test-client-id'),
                    { body: [musicJson] },
                )
                expect(put).toHaveBeenCalledWith(
                    Routes.applicationGuildCommands(
                        'test-client-id',
                        operatorGuild,
                    ),
                    { body: [otherJson] },
                )
            })

            it('registers everything globally when music-only is off', async () => {
                process.env.HOSTED_MUSIC_ONLY_COMMANDS = 'false'
                process.env.FULL_COMMANDS_GUILD_IDS = operatorGuild
                const put = await startWith()

                expect(put).toHaveBeenCalledTimes(1)
                expect(put).toHaveBeenCalledWith(
                    Routes.applicationCommands('test-client-id'),
                    { body: [musicJson, otherJson] },
                )
            })
        })

        it('should register ready event handler', async () => {
            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockReturnValue([]),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })

            await new Promise((resolve) => setImmediate(resolve))

            expect(mockClient.once).toHaveBeenCalledWith(
                'clientReady',
                expect.any(Function),
            )

            await startPromise
        })

        it('should skip presence setup when user is null', async () => {
            const { startPresenceRotation } = await import('./presence')

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockReturnValue([]),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            ;(startPresenceRotation as jest.Mock).mockClear()

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(startPresenceRotation).not.toHaveBeenCalled()
        })

        it('stopPresenceRotation stops the active rotation and is a no-op afterward', async () => {
            const { startPresenceRotation } = await import('./presence')
            // Clear any presenceControls left set by an earlier test in this module.
            stopPresenceRotation()
            // resetMocks wipes the factory's return each test, so set it here. The
            // ready handler stores exactly this object as presenceControls.
            const controls = {
                stop: jest.fn(),
                pause: jest.fn(),
                resume: jest.fn(),
            }
            ;(startPresenceRotation as jest.Mock).mockReturnValue(controls)

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event: string, handler: () => unknown) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: { tag: 'bot#0001' },
                commands: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            // Active rotation -> stop() is invoked and presenceControls cleared.
            ;(controls.stop as jest.Mock).mockClear()
            stopPresenceRotation()
            expect(controls.stop).toHaveBeenCalled()

            // presenceControls now cleared -> a second call is a no-op.
            ;(controls.stop as jest.Mock).mockClear()
            stopPresenceRotation()
            expect(controls.stop).not.toHaveBeenCalled()
        })

        it('should handle errors in ready handler gracefully', async () => {
            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockImplementation(() => {
                        throw new Error('Test error')
                    }),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error in ready handler:',
                error: expect.any(Error),
            })
        })

        it('resolves at login as a deploy standby and runs the ready work only once it takes over', async () => {
            const { restoreSessionsOnStartup } =
                await import('../../services/musicManagement/sessionStartupRestore')
            ;(restoreSessionsOnStartup as jest.Mock).mockClear()
            const { reminderScheduler } =
                await import('../../utils/general/reminderScheduler')
            ;(reminderScheduler.start as jest.Mock).mockClear()
            ;(REST as unknown as jest.Mock).mockClear()
            handoverMock.standby = true
            handoverMock.active = new Promise<void>((resolve) => {
                handoverMock.activate = () => {
                    handoverMock.standby = false
                    resolve()
                }
            })

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                contextMenus: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            try {
                await startClient({ client: mockClient as any })
                await new Promise((resolve) => setImmediate(resolve))
                expect(restoreSessionsOnStartup).not.toHaveBeenCalled()
                expect(reminderScheduler.start).not.toHaveBeenCalled()
                expect(REST).not.toHaveBeenCalled()

                handoverMock.activate()
                await new Promise((resolve) => setImmediate(resolve))
                expect(restoreSessionsOnStartup).toHaveBeenCalledWith(
                    mockClient,
                )
                await new Promise((resolve) => setImmediate(resolve))
                expect(reminderScheduler.start).toHaveBeenCalled()
            } finally {
                handoverMock.standby = false
                handoverMock.active = Promise.resolve()
            }
        })

        // Regression guard for #1983: restoreSessionsOnStartup was fully
        // implemented and tested but never wired into any ready handler, so
        // saved voice sessions silently never came back after a redeploy.
        it('calls restoreSessionsOnStartup in the ready handler', async () => {
            const { restoreSessionsOnStartup } =
                await import('../../services/musicManagement/sessionStartupRestore')
            ;(restoreSessionsOnStartup as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(restoreSessionsOnStartup).toHaveBeenCalledWith(mockClient)
        })

        // The deploy pause: listeners hear nothing until the restore runs, so
        // it must not wait behind the command registration PUT (about 2.7 s).
        it('starts the session restore before registering commands', async () => {
            const { restoreSessionsOnStartup } =
                await import('../../services/musicManagement/sessionStartupRestore')
            const order: string[] = []
            ;(restoreSessionsOnStartup as jest.Mock).mockImplementationOnce(
                async () => {
                    order.push('restore')
                },
            )
            ;(REST as unknown as jest.Mock).mockImplementationOnce(() => ({
                setToken: jest.fn().mockReturnThis(),
                put: jest.fn(async () => {
                    order.push('put')
                }),
            }))

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                contextMenus: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise
            await new Promise((resolve) => setImmediate(resolve))

            expect(order[0]).toBe('restore')
            expect(order).toContain('put')
        })

        it('registers commands only once the session restore finished', async () => {
            const { restoreSessionsOnStartup } =
                await import('../../services/musicManagement/sessionStartupRestore')
            const order: string[] = []
            let finishRestore: () => void = () => undefined
            ;(restoreSessionsOnStartup as jest.Mock).mockImplementationOnce(
                () =>
                    new Promise<void>((resolve) => {
                        finishRestore = () => {
                            order.push('restored')
                            resolve()
                        }
                    }),
            )
            ;(REST as unknown as jest.Mock).mockImplementationOnce(() => ({
                setToken: jest.fn().mockReturnThis(),
                put: jest.fn(async () => {
                    order.push('put')
                }),
            }))

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                contextMenus: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            for (let i = 0; i < 5; i++) {
                await new Promise((resolve) => setImmediate(resolve))
            }
            expect(order).toEqual([])

            finishRestore()
            await startPromise

            expect(order).toEqual(['restored', 'put'])
        })

        it.each([
            ['with a Player', { search: jest.fn() }, 1],
            ['without a Player (skipPlayer)', null, 0],
        ])(
            'starts the play probe only %s (#2920)',
            async (_label, player, calls) => {
                const { playProbeScheduler } =
                    await import('../../services/playProbe/playProbe')
                ;(playProbeScheduler.start as jest.Mock).mockClear()

                const mockClient = {
                    login: jest.fn().mockResolvedValue('client'),
                    once: jest.fn((event, handler) => {
                        if (event === 'clientReady') {
                            Promise.resolve().then(() => handler())
                        }
                    }),
                    user: null,
                    player,
                    commands: { map: jest.fn().mockReturnValue([]) },
                    guilds: {
                        cache: { values: jest.fn().mockReturnValue([]) },
                    },
                }

                const startPromise = startClient({ client: mockClient as any })
                await new Promise((resolve) => setImmediate(resolve))
                await startPromise

                expect(playProbeScheduler.start).toHaveBeenCalledTimes(calls)
                if (player) {
                    expect(playProbeScheduler.start).toHaveBeenCalledWith(
                        player,
                    )
                }
            },
        )

        it('isolates a restoreSessionsOnStartup failure from other startup steps', async () => {
            const { restoreSessionsOnStartup } =
                await import('../../services/musicManagement/sessionStartupRestore')
            ;(restoreSessionsOnStartup as jest.Mock).mockRejectedValueOnce(
                new Error('snapshot store unreachable'),
            )
            const { modDigestSchedulerService } =
                await import('../../utils/moderation/modDigestScheduler')
            ;(modDigestSchedulerService.start as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Failed to restore music sessions on startup',
                error: expect.any(Error),
            })
            expect(modDigestSchedulerService.start).toHaveBeenCalledWith(
                mockClient,
            )
        })

        it('starts the mod digest scheduler in the ready handler', async () => {
            const { modDigestSchedulerService } =
                await import('../../utils/moderation/modDigestScheduler')
            ;(modDigestSchedulerService.start as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockReturnValue([]),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(modDigestSchedulerService.start).toHaveBeenCalledWith(
                mockClient,
            )
        })

        it('starts the support session scheduler in the ready handler', async () => {
            const { supportSessionScheduler } =
                await import('../../utils/general/supportSessionScheduler')
            ;(supportSessionScheduler.start as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: { map: jest.fn().mockReturnValue([]) },
                guilds: { cache: { values: jest.fn().mockReturnValue([]) } },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(supportSessionScheduler.start).toHaveBeenCalledWith(
                mockClient,
            )
        })

        it('starts the channel purge scheduler in the ready handler', async () => {
            const { channelPurgeScheduler } =
                await import('../../utils/general/channelPurgeScheduler')
            ;(channelPurgeScheduler.start as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockReturnValue([]),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(channelPurgeScheduler.start).toHaveBeenCalledWith(mockClient)
        })

        it('still starts the scheduler when an upstream ready step fails', async () => {
            const { modDigestSchedulerService } =
                await import('../../utils/moderation/modDigestScheduler')
            ;(modDigestSchedulerService.start as jest.Mock).mockClear()

            const mockClient = {
                login: jest.fn().mockResolvedValue('client'),
                once: jest.fn((event, handler) => {
                    if (event === 'clientReady') {
                        Promise.resolve().then(() => handler())
                    }
                }),
                user: null,
                commands: {
                    map: jest.fn().mockImplementation(() => {
                        throw new Error('upstream boom')
                    }),
                },
                guilds: {
                    cache: {
                        values: jest.fn().mockReturnValue([]),
                    },
                },
            }

            const startPromise = startClient({ client: mockClient as any })
            await new Promise((resolve) => setImmediate(resolve))
            await startPromise

            expect(modDigestSchedulerService.start).toHaveBeenCalledWith(
                mockClient,
            )
        })
    })
})
