const countMock = jest.fn<Promise<number>, [args?: unknown]>()
const errorLogMock = jest.fn()
const getStoredClientMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({
        guild: { count: (args?: unknown) => countMock(args) },
    }),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

jest.mock('../../bot/clientStore', () => ({
    getStoredClient: () => getStoredClientMock(),
}))

import {
    GUILD_COUNT_TTL_MS,
    registry,
    renderMetrics,
    resetGuildCountForTests,
    commandsTotal,
    commandDurationSeconds,
    commandEventsDroppedTotal,
    playStageSeconds,
} from './prometheus'
import {
    HOLD_GRACE_MS,
    holdAtTrackStart,
    requestRestartAtBoundary,
    resetRestartDrainForTests,
} from '../../services/musicManagement/restartDrain'

describe('prometheus registry', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        countMock.mockReset()
        resetGuildCountForTests()
        getStoredClientMock.mockReset()
    })

    it('exposes lucky_bot_guilds_total with active and left labels on scrape', async () => {
        countMock.mockImplementation(async (args) => {
            const arg = args as { where?: { leftAt?: null } }
            if (arg?.where?.leftAt === null) return 42
            return 3
        })

        const text = await renderMetrics()

        expect(text).toContain('# HELP lucky_bot_guilds_total')
        expect(text).toMatch(
            /lucky_bot_guilds_total\{[^}]*state="active"[^}]*\}\s+42/,
        )
        expect(text).toMatch(
            /lucky_bot_guilds_total\{[^}]*state="left"[^}]*\}\s+3/,
        )
        expect(text).toMatch(/service="lucky-bot"/)
    })

    it('exports every extraction failure type at 0 before any failure (#2864)', async () => {
        countMock.mockResolvedValue(0)

        const text = await renderMetrics()

        for (const type of [
            'forbidden',
            'botcheck',
            'empty',
            'timeout',
            'other',
        ]) {
            expect(text).toMatch(
                new RegExp(
                    `lucky_bot_extraction_failures_total\\{[^}]*type="${type}"[^}]*\\}\\s+0`,
                ),
            )
        }
    })

    it('counts only guilds the bot actually joined', async () => {
        countMock.mockResolvedValue(0)

        await renderMetrics()

        expect(countMock).toHaveBeenCalledTimes(2)
        for (const [args] of countMock.mock.calls) {
            expect(args).toMatchObject({
                where: { joinedAt: { not: null } },
            })
        }
    })

    it('counts the guilds once per window and keeps the value in between', async () => {
        const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
        try {
            countMock.mockResolvedValue(42)
            await renderMetrics()
            now.mockReturnValue(1_000_000 + GUILD_COUNT_TTL_MS - 1)
            const text = await renderMetrics()
            expect(countMock).toHaveBeenCalledTimes(2)
            expect(text).toMatch(
                /lucky_bot_guilds_total\{[^}]*state="active"[^}]*\}\s+42/,
            )

            now.mockReturnValue(1_000_000 + GUILD_COUNT_TTL_MS)
            await renderMetrics()
            expect(countMock).toHaveBeenCalledTimes(4)
        } finally {
            now.mockRestore()
        }
    })

    it('counts again on the next scrape after a failure', async () => {
        countMock.mockRejectedValueOnce(new Error('db down'))
        countMock.mockResolvedValue(77)
        await renderMetrics()
        const text = await renderMetrics()
        expect(text).toMatch(
            /lucky_bot_guilds_total\{[^}]*state="active"[^}]*\}\s+77/,
        )
    })

    it('logs but does not throw when Prisma fails', async () => {
        countMock.mockRejectedValue(new Error('db down'))
        const text = await renderMetrics()
        expect(text).toContain('lucky_bot_guilds_total')
        expect(errorLogMock).toHaveBeenCalled()
    })

    it('registers default Node process metrics', async () => {
        countMock.mockResolvedValue(0)
        const text = await renderMetrics()
        expect(text).toContain('process_cpu_user_seconds_total')
        expect(text).toContain('nodejs_eventloop_lag_seconds')
    })

    it('registry contentType is the Prometheus text exposition format', () => {
        expect(registry.contentType).toMatch(/^text\/plain.*version=0\.0\.4/i)
    })

    it('reports lucky_bot_gateway_connected=1 when the client is ready', async () => {
        countMock.mockResolvedValue(0)
        getStoredClientMock.mockReturnValue({ isReady: () => true })

        const text = await renderMetrics()

        expect(text).toMatch(/lucky_bot_gateway_connected(\{[^}]*\})?\s+1/)
    })

    it('reports lucky_bot_gateway_connected=0 when the client is not ready', async () => {
        countMock.mockResolvedValue(0)
        getStoredClientMock.mockReturnValue({ isReady: () => false })

        const text = await renderMetrics()

        expect(text).toMatch(/lucky_bot_gateway_connected(\{[^}]*\})?\s+0/)
    })

    it('command metrics use bounded labels and no guild/user labels (#2391)', async () => {
        countMock.mockResolvedValue(0)
        commandsTotal.inc({ command: 'play', kind: 'slash', outcome: 'ok' })
        commandDurationSeconds.observe({ command: 'play' }, 0.2)
        commandEventsDroppedTotal.inc({ reason: 'overflow' })

        const text = await renderMetrics()

        const line = (name: string) =>
            text.split('\n').find((l) => l.startsWith(name)) ?? ''
        expect(line('lucky_bot_commands_total{')).toMatch(/command="play"/)
        expect(line('lucky_bot_commands_total{')).toMatch(/kind="slash"/)
        expect(line('lucky_bot_commands_total{')).toMatch(/outcome="ok"/)
        expect(line('lucky_bot_command_duration_seconds_bucket{')).toMatch(
            /command="play"/,
        )
        expect(line('lucky_bot_command_events_dropped_total{')).toMatch(
            /reason="overflow"/,
        )
        expect(text).not.toMatch(/lucky_bot_command\w*\{[^}]*(guild|user)/)
    })

    it('play stage histogram exposes stage and outcome labels only', async () => {
        countMock.mockResolvedValue(0)
        playStageSeconds.observe({ stage: 'ytdlp_url', outcome: 'fail' }, 5.2)
        playStageSeconds.observe({ stage: 'soundcloud', outcome: 'ok' }, 0.8)

        const text = await renderMetrics()
        const lines = text
            .split('\n')
            .filter((l) => l.startsWith('lucky_bot_play_stage_seconds_bucket{'))

        expect(lines.some((l) => /stage="ytdlp_url"/.test(l))).toBe(true)
        expect(lines.some((l) => /outcome="fail"/.test(l))).toBe(true)
        expect(lines.some((l) => /stage="soundcloud"/.test(l))).toBe(true)
        expect(text).not.toMatch(/lucky_bot_play_stage\w*\{[^}]*(guild|user)/)
    })

    describe('lucky_bot_active_listener_sessions (#2872)', () => {
        type FakeQueue = {
            guild?: { id: string }
            currentTrack: unknown
            node: { isPlaying: () => boolean; isPaused: () => boolean }
            channel: {
                members: { some: (fn: (m: unknown) => boolean) => boolean }
            } | null
        }
        const member = (bot: boolean) => ({ user: { bot } })
        const queue = (opts: {
            track?: boolean
            playing?: boolean
            paused?: boolean
            members?: boolean[] | null
        }): FakeQueue => ({
            currentTrack: opts.track === false ? null : { title: 't' },
            node: {
                isPlaying: () => opts.playing ?? true,
                isPaused: () => opts.paused ?? false,
            },
            channel:
                opts.members === null
                    ? null
                    : {
                          members: {
                              some: (fn) =>
                                  (opts.members ?? []).map(member).some(fn),
                          },
                      },
        })
        const withQueues = (queues: FakeQueue[]) =>
            getStoredClientMock.mockReturnValue({
                isReady: () => true,
                player: {
                    nodes: {
                        cache: new Map(queues.map((q, i) => [String(i), q])),
                    },
                },
            })
        const value = (text: string) =>
            text.match(
                /^lucky_bot_active_listener_sessions(?:\{[^}]*\})?\s+(-?\d+)/m,
            )?.[1]

        beforeEach(() => countMock.mockResolvedValue(0))

        it('counts playing and paused sessions with a human in the channel', async () => {
            withQueues([
                queue({ members: [true, false] }),
                queue({ playing: false, paused: true, members: [false] }),
            ])
            expect(value(await renderMetrics())).toBe('2')
        })

        it('ignores bot-only channels, idle queues and queues without a track', async () => {
            withQueues([
                queue({ members: [true] }),
                queue({ playing: false, paused: false, members: [false] }),
                queue({ track: false, members: [false] }),
                queue({ members: null }),
            ])
            expect(value(await renderMetrics())).toBe('0')
        })

        it("does not count the owner's admin servers", async () => {
            const saved = process.env.DEVELOPER_USER_IDS
            process.env.DEVELOPER_USER_IDS = '222222222222222222'
            try {
                withQueues([
                    {
                        ...queue({ members: [false] }),
                        guild: { id: '436677047159619594' },
                    },
                    {
                        ...queue({ members: [false] }),
                        guild: { id: 'owned', ownerId: '222222222222222222' },
                    } as FakeQueue,
                    { ...queue({ members: [false] }), guild: { id: 'ext' } },
                ])
                expect(value(await renderMetrics())).toBe('1')
            } finally {
                if (saved === undefined) delete process.env.DEVELOPER_USER_IDS
                else process.env.DEVELOPER_USER_IDS = saved
            }
        })

        describe('restart between songs', () => {
            const pausable = () => ({
                node: { pause: () => true, resume: () => true },
            })
            afterEach(() => resetRestartDrainForTests())

            it('does not count a session held at a track boundary', async () => {
                withQueues([
                    { ...queue({ members: [false] }), guild: { id: 'held' } },
                    { ...queue({ members: [false] }), guild: { id: 'live' } },
                ])
                requestRestartAtBoundary()
                holdAtTrackStart('held', pausable())

                expect(value(await renderMetrics())).toBe('1')
            })

            it('reports 0 once the hold grace is over, even mid-song', async () => {
                withQueues([
                    { ...queue({ members: [false] }), guild: { id: 'live' } },
                ])
                requestRestartAtBoundary(Date.now() - HOLD_GRACE_MS)

                expect(value(await renderMetrics())).toBe('0')
            })

            it('exposes the support gauge the deploy checks before signaling', async () => {
                expect(await renderMetrics()).toMatch(
                    /^lucky_bot_restart_drain_supported(?:\{[^}]*\})?\s+1$/m,
                )
            })

            it('exposes the handover gauges the deploy reads before and after a standby swap', async () => {
                const { setStandby, setLeaseHeld } =
                    await import('../../services/handover/handoverState')
                setStandby(true)
                setLeaseHeld(true)
                try {
                    const text = await renderMetrics()
                    expect(text).toMatch(
                        /^lucky_bot_handover_supported(?:\{[^}]*\})?\s+1$/m,
                    )
                    expect(text).toMatch(
                        /^lucky_bot_standby(?:\{[^}]*\})?\s+1$/m,
                    )
                } finally {
                    setStandby(false)
                    setLeaseHeld(false)
                }
                const after = await renderMetrics()
                expect(after).toMatch(/^lucky_bot_standby(?:\{[^}]*\})?\s+0$/m)
                // Without the lease (no Redis) a standby would not wait.
                expect(after).toMatch(
                    /^lucky_bot_handover_supported(?:\{[^}]*\})?\s+0$/m,
                )
            })
        })

        it('reports 0 before the client is stored', async () => {
            getStoredClientMock.mockReturnValue(null)
            expect(value(await renderMetrics())).toBe('0')
        })

        it('reports the swap plan as unreadable before the client is stored', async () => {
            getStoredClientMock.mockReturnValue(null)
            const text = await renderMetrics()
            expect(text).toMatch(
                /^lucky_bot_swap_blocking_sessions(?:\{[^}]*\})?\s+-1$/m,
            )
            expect(text).toMatch(
                /^lucky_bot_swap_protected_mid_track_sessions(?:\{[^}]*\})?\s+-1$/m,
            )
        })

        it('reports -1 when the queues cannot be read', async () => {
            const broken = queue({ members: [false] })
            broken.node.isPlaying = () => {
                throw new Error('boom')
            }
            withQueues([broken])
            expect(value(await renderMetrics())).toBe('-1')
            expect(errorLogMock).toHaveBeenCalled()
        })
    })

    it('reports lucky_bot_gateway_connected=0 when no client is stored yet', async () => {
        countMock.mockResolvedValue(0)
        getStoredClientMock.mockReturnValue(null)

        const text = await renderMetrics()

        expect(text).toMatch(/lucky_bot_gateway_connected(\{[^}]*\})?\s+0/)
    })

    it('exports every recap fallback reason at 0 before any fallback', async () => {
        countMock.mockResolvedValue(0)

        const text = await renderMetrics()

        for (const reason of [
            'disabled',
            'no_attach_permission',
            'timeout',
            'http_error',
            'bad_response',
            'network',
        ]) {
            expect(text).toMatch(
                new RegExp(
                    `lucky_bot_render_fallback_total\\{[^}]*reason="${reason}"[^}]*\\}\\s+0`,
                ),
            )
        }
    })

    it('exports every spotify cache result at 0 from boot', async () => {
        countMock.mockResolvedValue(0)

        const text = await renderMetrics()

        for (const result of ['hit', 'miss', 'negative']) {
            expect(text).toMatch(
                new RegExp(
                    `lucky_bot_spotify_cache_total\\{[^}]*result="${result}"[^}]*\\}\\s+0`,
                ),
            )
        }
    })

    it('exports every session restore outcome and the history replay counter at 0 from boot (#3151)', async () => {
        countMock.mockResolvedValue(0)

        const text = await renderMetrics()

        for (const outcome of [
            'restored',
            'empty',
            'late_restored',
            'late_empty',
            'late_failed',
            'failed',
        ]) {
            expect(text).toMatch(
                new RegExp(
                    `lucky_bot_session_restore_total\\{[^}]*outcome="${outcome}"[^}]*\\}\\s+0`,
                ),
            )
        }
        expect(text).toMatch(
            /lucky_bot_autoplay_history_replay_tracks_total\{[^}]*\}\s+0/,
        )
    })
})

describe('per-guild handover gauges', () => {
    afterEach(async () => {
        const { resetGuildHandoverStateForTests } =
            await import('../../services/handover/guildHandoverState')
        resetGuildHandoverStateForTests()
    })

    const pending = (text: string) =>
        text.match(
            /^lucky_bot_guild_handover_pending(?:\{[^}]*\})?\s+(-?\d+)$/m,
        )?.[1]

    it('always reports support, and -1 pending outside a migration', async () => {
        getStoredClientMock.mockReturnValue(null)
        const text = await renderMetrics()
        expect(text).toMatch(
            /^lucky_bot_guild_handover_supported(?:\{[^}]*\})?\s+1$/m,
        )
        expect(pending(text)).toBe('-1')
    })

    it('counts the queues not yet handed over during a migration', async () => {
        const state = await import('../../services/handover/guildHandoverState')
        state.setGuildMigrationActive(true)
        state.markGuildHandedOut('g2')
        const queues = new Map([
            ['g1', { guild: { id: 'g1' } }],
            ['g2', { guild: { id: 'g2' } }],
            ['g3', { guild: { id: 'g3' } }],
        ])
        getStoredClientMock.mockReturnValue({
            isReady: () => true,
            guilds: { cache: new Map() },
            player: { nodes: { cache: queues } },
        })
        expect(pending(await renderMetrics())).toBe('2')

        queues.delete('g1')
        queues.delete('g3')
        expect(pending(await renderMetrics())).toBe('0')
    })

    it('counts a guild whose handover is still running after its queue left', async () => {
        const state = await import('../../services/handover/guildHandoverState')
        state.setGuildMigrationActive(true)
        state.markGuildHandedOut('g1')
        state.markGuildHandoverInFlight('g1')
        getStoredClientMock.mockReturnValue({
            isReady: () => true,
            guilds: { cache: new Map() },
            player: { nodes: { cache: new Map() } },
        })
        expect(pending(await renderMetrics())).toBe('1')

        state.clearGuildHandoverInFlight('g1')
        expect(pending(await renderMetrics())).toBe('0')
    })
})
