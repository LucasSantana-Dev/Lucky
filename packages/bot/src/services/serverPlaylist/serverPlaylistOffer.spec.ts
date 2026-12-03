const prisma = {
    guildSettings: { findUnique: jest.fn() },
}
const errorLogMock = jest.fn()
const telemetryLogMock = jest.fn()
const redis = {
    isHealthy: jest.fn(),
    setNxPx: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
}
const getServerPlaylistMock = jest.fn()
const getSnapshotMock = jest.fn()
const hasPendingPlayMock = jest.fn()
const resolveGuildQueueMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({ redisClient: redis }))
jest.mock('@lucky/shared/constants', () => ({ COLOR: { LUCKY_PURPLE: 1 } }))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, opts?: object) =>
        opts ? `${key} ${JSON.stringify(opts)}` : key,
}))
jest.mock('./serverPlaylist', () => ({
    getServerPlaylist: (...a: unknown[]) => getServerPlaylistMock(...a),
}))
jest.mock('../musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        getSnapshot: (...a: unknown[]) => getSnapshotMock(...a),
    },
}))
jest.mock('../onboarding/playOnVoiceJoin', () => ({
    hasPendingPlayInGuild: (...a: unknown[]) => hasPendingPlayMock(...a),
}))
jest.mock('../recap/recapCovers', () => ({
    sanitizeCardText: (text: string) =>
        text.replace(/[\u200B-\u200F\u202A-\u202E]/g, ''),
}))
jest.mock('../musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))

import {
    MIN_PLAYLIST_TRACKS,
    OFFER_DELAY_MS,
    OFFER_TTL_MS,
    SERVER_PLAYLIST_BUTTON_ID,
    buildServerPlaylistEmbed,
    claimDailyOffer,
    handleServerPlaylistVoiceJoin,
    offerServerPlaylist,
    resetServerPlaylistOfferState,
} from './serverPlaylistOffer'

const NOW = new Date('2026-12-03T20:00:00.000Z').getTime()
const DAY_MS = 24 * 60 * 60 * 1000

function tracks(n: number) {
    return Array.from({ length: n }, (_, i) => ({
        title: `Song ${i}`,
        author: `Artist ${i}`,
        requests: 3,
        likes: 0,
        score: 3,
    }))
}

function setup({
    memberInVoice = true,
    botInVoice = false,
    textChannel = true,
}: {
    memberInVoice?: boolean
    botInVoice?: boolean
    textChannel?: boolean
} = {}) {
    const message = { edit: jest.fn().mockResolvedValue(undefined) }
    const send = jest.fn().mockResolvedValue(message)
    const channel = { isSendable: () => textChannel, send }
    const guild = {
        id: 'g1',
        members: {
            me: { voice: { channelId: botInVoice ? 'vc-bot' : null } },
            cache: new Map([
                ['u1', { voice: { channelId: memberInVoice ? 'vc1' : null } }],
            ]),
        },
        channels: { cache: new Map([['recap-ch', channel]]) },
    }
    return { guild: guild as never, send, message }
}

describe('server playlist offer', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useRealTimers()
        resetServerPlaylistOfferState()
        redis.isHealthy.mockReturnValue(true)
        redis.setNxPx.mockResolvedValue(true)
        redis.get.mockResolvedValue(null)
        redis.del.mockResolvedValue(true)
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        hasPendingPlayMock.mockReturnValue(false)
        getSnapshotMock.mockResolvedValue(null)
        prisma.guildSettings.findUnique.mockResolvedValue({
            recapChannelId: 'recap-ch',
        })
        getServerPlaylistMock.mockResolvedValue(tracks(8))
    })

    describe('offerServerPlaylist', () => {
        it('posts the playlist with its button in the recap channel, with no pings', async () => {
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('sent')

            const payload = send.mock.calls[0][0]
            expect(payload.allowedMentions).toEqual({ parse: [] })
            expect(payload.components[0].components[0].data.custom_id).toBe(
                SERVER_PLAYLIST_BUTTON_ID,
            )
            expect(telemetryLogMock).toHaveBeenCalledWith('server_playlist', {
                guildId: 'g1',
                kind: 'offered',
                tracks: '8',
            })
        })

        it('removes the button of an unclicked offer after the ttl', async () => {
            jest.useFakeTimers({ now: NOW })
            const { guild, message } = setup()

            await offerServerPlaylist({} as never, guild, 'u1', NOW)
            jest.advanceTimersByTime(OFFER_TTL_MS - 1)
            expect(message.edit).not.toHaveBeenCalled()
            jest.advanceTimersByTime(1)
            expect(message.edit).toHaveBeenCalledWith({ components: [] })
        })

        it('offers once a day per guild', async () => {
            const { guild, send } = setup()

            await offerServerPlaylist({} as never, guild, 'u1', NOW)
            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW + DAY_MS - 1),
            ).resolves.toBe('already_offered')
            expect(send).toHaveBeenCalledTimes(1)
        })

        it.each([
            ['left_voice', { memberInVoice: false }],
            ['bot_busy', { botInVoice: true }],
            ['no_channel', { textChannel: false }],
        ] as const)('returns %s without posting', async (outcome, opts) => {
            const { guild, send } = setup(opts)

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe(outcome)
            expect(send).not.toHaveBeenCalled()
        })

        it('stays quiet while music is queued', async () => {
            resolveGuildQueueMock.mockReturnValue({
                queue: {
                    deleted: false,
                    currentTrack: {},
                    isEmpty: () => true,
                },
            })
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('bot_busy')
            expect(send).not.toHaveBeenCalled()
        })

        it('skips guilds that turned the recap off', async () => {
            prisma.guildSettings.findUnique.mockResolvedValue({
                recapChannelId: null,
            })
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('recap_off')
            expect(send).not.toHaveBeenCalled()
        })

        it('leaves the "continue where you left off" button alone', async () => {
            getSnapshotMock.mockResolvedValue({ tracks: [] })
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('resume_offered')
            expect(send).not.toHaveBeenCalled()
        })

        it('skips a member whose refused /play is waiting', async () => {
            hasPendingPlayMock.mockReturnValue(true)
            const { guild } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('pending_play')
        })

        it('needs enough favorites and does not burn the day without them', async () => {
            getServerPlaylistMock.mockResolvedValue(
                tracks(MIN_PLAYLIST_TRACKS - 1),
            )
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('not_enough_tracks')
            expect(redis.setNxPx).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('logs and reports a failed send', async () => {
            const { guild, send } = setup()
            send.mockRejectedValue(new Error('Missing Access'))

            await expect(
                offerServerPlaylist({} as never, guild, 'u1', NOW),
            ).resolves.toBe('failed')
            expect(redis.del).toHaveBeenCalledWith('server_playlist_offer:g1')
            await expect(claimDailyOffer('g1', NOW + 1)).resolves.toBe(true)
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'server playlist: offer failed',
                }),
            )
        })
    })

    describe('claimDailyOffer', () => {
        it('honors a claim another instance or a previous boot made in Redis', async () => {
            redis.setNxPx.mockResolvedValue(false)
            redis.get.mockResolvedValue(String(NOW - 1000))

            await expect(claimDailyOffer('g1', NOW)).resolves.toBe(false)
        })

        it('does not lose the day to a failed Redis command', async () => {
            redis.setNxPx.mockResolvedValue(false)
            redis.get.mockResolvedValue(null)

            await expect(claimDailyOffer('g1', NOW)).resolves.toBe(true)
        })

        it('falls back to memory when Redis is down', async () => {
            redis.isHealthy.mockReturnValue(false)

            await expect(claimDailyOffer('g1', NOW)).resolves.toBe(true)
            await expect(claimDailyOffer('g1', NOW + 1)).resolves.toBe(false)
            await expect(claimDailyOffer('g1', NOW + DAY_MS)).resolves.toBe(
                true,
            )
            expect(redis.setNxPx).not.toHaveBeenCalled()
        })
    })

    describe('handleServerPlaylistVoiceJoin', () => {
        function states(
            oldChannel: string | null,
            newChannel: string | null,
            bot = false,
        ) {
            const { guild } = setup()
            return {
                oldState: { channelId: oldChannel },
                newState: {
                    channelId: newChannel,
                    id: 'u1',
                    guild,
                    member: { user: { bot } },
                } as never,
            }
        }

        it('ignores moves, leaves and bots', () => {
            const move = states('a', 'b')
            const leave = states('a', null)
            const bot = states(null, 'a', true)
            expect(
                handleServerPlaylistVoiceJoin(
                    {} as never,
                    move.oldState,
                    move.newState,
                ),
            ).toBe('not_a_join')
            expect(
                handleServerPlaylistVoiceJoin(
                    {} as never,
                    leave.oldState,
                    leave.newState,
                ),
            ).toBe('not_a_join')
            expect(
                handleServerPlaylistVoiceJoin(
                    {} as never,
                    bot.oldState,
                    bot.newState,
                ),
            ).toBe('not_a_join')
        })

        it('waits before offering and schedules one offer per guild at a time', async () => {
            jest.useFakeTimers({ now: NOW })
            const first = states(null, 'vc1')
            const second = states(null, 'vc1')

            expect(
                handleServerPlaylistVoiceJoin(
                    {} as never,
                    first.oldState,
                    first.newState,
                ),
            ).toBe('scheduled')
            expect(
                handleServerPlaylistVoiceJoin(
                    {} as never,
                    second.oldState,
                    second.newState,
                ),
            ).toBe('already_offered')
            expect(prisma.guildSettings.findUnique).not.toHaveBeenCalled()

            await jest.advanceTimersByTimeAsync(OFFER_DELAY_MS - 1)
            expect(prisma.guildSettings.findUnique).not.toHaveBeenCalled()
            await jest.advanceTimersByTimeAsync(1)
            expect(prisma.guildSettings.findUnique).toHaveBeenCalledTimes(1)
        })
    })

    describe('buildServerPlaylistEmbed', () => {
        it('previews three songs, escapes names and counts the rest', () => {
            const list = tracks(5)
            list[0] = { ...list[0], title: '**bold**\nline\u202E' }
            list[1] = { ...list[1], title: 'Song \\(Live\\) 1' }
            const embed = buildServerPlaylistEmbed(list, ((
                key: string,
                opts?: object,
            ) => (opts ? `${key} ${JSON.stringify(opts)}` : key)) as never)

            const description = embed.data.description ?? ''
            expect(description).toContain('\\*\\*bold\\*\\* line')
            expect(description).toContain('Song (Live) 1')
            expect(description).not.toContain('\u202E')
            expect(description).toContain('Song 2')
            expect(description).not.toContain('Song 3')
            expect(description).toContain(
                'music.serverPlaylist.more {"count":2}',
            )
        })
    })
})
