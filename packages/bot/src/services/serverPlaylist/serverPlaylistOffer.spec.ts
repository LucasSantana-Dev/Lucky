import { partial } from '../../../tests/utils/partial.js'
import {
    PermissionFlagsBits,
    PermissionsBitField,
    type Guild,
} from 'discord.js'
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
const renderCardMock = jest.fn()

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
jest.mock('@lucky/shared/services/render/recapCovers', () => ({
    sanitizeCardText: (text: string) =>
        text.replace(/[\u200B-\u200F\u202A-\u202E]/g, ''),
}))
jest.mock('./serverPlaylistCard', () => ({
    SERVER_PLAYLIST_FILE_NAME: 'server-playlist.jpg',
    unescapeMarkdown: (text: string) =>
        text.replace(/\\([\\*_~`|>#[\]()-])/g, '$1'),
    renderServerPlaylistCard: (...a: unknown[]) => renderCardMock(...a),
}))
jest.mock('../musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))

import {
    MIN_PLAYLIST_TRACKS,
    OFFER_DELAY_MS,
    OFFER_TTL_MS,
    SERVER_PLAYLIST_BUTTON_ID,
    SERVER_PLAYLIST_SHUFFLE_BUTTON_ID,
    buildServerPlaylistEmbed,
    buildServerPlaylistMessage,
    sendWithCardFallback,
    claimOffer,
    OFFER_COOLDOWN_MS,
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
    denyPermission = 0n,
    isThread = false,
}: {
    memberInVoice?: boolean
    botInVoice?: boolean
    textChannel?: boolean
    denyPermission?: bigint
    isThread?: boolean
} = {}) {
    const message = { edit: jest.fn().mockResolvedValue(undefined) }
    const send = jest.fn().mockResolvedValue(message)
    const permissions = new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.SendMessagesInThreads,
    ]).remove(denyPermission)
    const permissionsFor = jest.fn().mockReturnValue(permissions)
    const channel = {
        isSendable: () => textChannel,
        isThread: () => isThread,
        permissionsFor,
        send,
    }
    const guild = {
        id: 'g1',
        name: 'Palácio',
        iconURL: () => 'https://cdn.discordapp.com/icons/g1/a.png',
        members: {
            me: { voice: { channelId: botInVoice ? 'vc-bot' : null } },
            cache: new Map([
                ['u1', { voice: { channelId: memberInVoice ? 'vc1' : null } }],
            ]),
        },
        channels: { cache: new Map([['recap-ch', channel]]) },
    }
    return { guild: partial<Guild>(guild), send, message, permissionsFor }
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
        renderCardMock.mockResolvedValue(null)
    })

    describe('offerServerPlaylist', () => {
        it('posts the playlist with its button in the recap channel, with no pings', async () => {
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('sent')

            const payload = send.mock.calls[0][0]
            expect(payload.allowedMentions).toEqual({ parse: [] })
            expect(
                payload.components[0].components.map(
                    (b: { data: { custom_id: string } }) => b.data.custom_id,
                ),
            ).toEqual([
                SERVER_PLAYLIST_BUTTON_ID,
                SERVER_PLAYLIST_SHUFFLE_BUTTON_ID,
            ])
            expect(payload.files).toEqual([])
            expect(telemetryLogMock).toHaveBeenCalledWith('server_playlist', {
                guildId: 'g1',
                kind: 'offered',
                tracks: '8',
            })
        })

        it('attaches the rendered card to the offer', async () => {
            renderCardMock.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]))
            const { guild, send } = setup()

            await offerServerPlaylist(partial({}), guild, 'u1', NOW)

            const payload = send.mock.calls[0][0]
            expect(payload.files.map((f: { name: string }) => f.name)).toEqual([
                'server-playlist.jpg',
            ])
            expect(payload.embeds[0].data.image.url).toBe(
                'attachment://server-playlist.jpg',
            )
        })

        it('posts the text list when the channel refuses the card', async () => {
            renderCardMock.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]))
            const { guild, send } = setup()
            send.mockRejectedValueOnce(new Error('Missing Permissions'))

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('sent')

            const retry = send.mock.calls[1][0]
            expect(retry.files).toEqual([])
            expect(retry.embeds[0].toJSON().image).toBeUndefined()
            expect(retry.components).toHaveLength(1)
        })

        it.each([
            ['view', PermissionFlagsBits.ViewChannel, false],
            ['send', PermissionFlagsBits.SendMessages, false],
            ['embeds', PermissionFlagsBits.EmbedLinks, false],
            [
                'send in threads',
                PermissionFlagsBits.SendMessagesInThreads,
                true,
            ],
        ] as const)(
            'does not claim or send without %s permission',
            async (_, denyPermission, isThread) => {
                const { guild, send, permissionsFor } = setup({
                    denyPermission,
                    isThread,
                })
                send.mockRejectedValue(new Error('Missing Permissions'))

                await expect(
                    offerServerPlaylist(partial({}), guild, 'u1', NOW),
                ).resolves.toBe('no_channel')

                expect(permissionsFor).toHaveBeenCalledWith(guild.members.me)
                expect(send).not.toHaveBeenCalled()
                expect(redis.setNxPx).not.toHaveBeenCalled()
                expect(redis.del).not.toHaveBeenCalled()
                expect(errorLogMock).not.toHaveBeenCalled()
                expect(getServerPlaylistMock).not.toHaveBeenCalled()
            },
        )

        it('posts the text-only offer once when Attach Files is denied', async () => {
            renderCardMock.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]))
            const { guild, send, message } = setup({
                denyPermission: PermissionFlagsBits.AttachFiles,
            })
            send.mockImplementation(async (content: { files: unknown[] }) => {
                if (content.files.length) throw new Error('Missing Permissions')
                return message
            })

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('sent')

            expect(renderCardMock).not.toHaveBeenCalled()
            expect(send).toHaveBeenCalledTimes(1)
            const payload = send.mock.calls[0][0]
            expect(payload.files).toEqual([])
            expect(payload.embeds[0].toJSON().image).toBeUndefined()
            expect(payload.components).toHaveLength(1)
            expect(redis.setNxPx).toHaveBeenCalledTimes(1)
        })

        it('removes the button of an unclicked offer after the ttl', async () => {
            jest.useFakeTimers({ now: NOW })
            const { guild, message } = setup()

            await offerServerPlaylist(partial({}), guild, 'u1', NOW)
            jest.advanceTimersByTime(OFFER_TTL_MS - 1)
            expect(message.edit).not.toHaveBeenCalled()
            jest.advanceTimersByTime(1)
            expect(message.edit).toHaveBeenCalledWith({ components: [] })
        })

        it('offers the 30-day playlist once a month per guild', async () => {
            const { guild, send } = setup()

            await offerServerPlaylist(partial({}), guild, 'u1', NOW)
            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW + 3 * DAY_MS),
            ).resolves.toBe('already_offered')
            await expect(
                offerServerPlaylist(
                    partial({}),
                    guild,
                    'u1',
                    NOW + OFFER_COOLDOWN_MS - 1,
                ),
            ).resolves.toBe('already_offered')
            expect(send).toHaveBeenCalledTimes(1)
            expect(redis.setNxPx).toHaveBeenCalledWith(
                'server_playlist_offer:g1',
                String(NOW),
                OFFER_COOLDOWN_MS,
            )
        })

        it.each([
            ['left_voice', { memberInVoice: false }],
            ['bot_busy', { botInVoice: true }],
            ['no_channel', { textChannel: false }],
        ] as const)('returns %s without posting', async (outcome, opts) => {
            const { guild, send } = setup(opts)

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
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
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('bot_busy')
            expect(send).not.toHaveBeenCalled()
        })

        it('skips guilds that turned the recap off', async () => {
            prisma.guildSettings.findUnique.mockResolvedValue({
                recapChannelId: null,
            })
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('recap_off')
            expect(send).not.toHaveBeenCalled()
        })

        it('leaves the "continue where you left off" button alone', async () => {
            getSnapshotMock.mockResolvedValue({ tracks: [] })
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('resume_offered')
            expect(send).not.toHaveBeenCalled()
        })

        it('skips a member whose refused /play is waiting', async () => {
            hasPendingPlayMock.mockReturnValue(true)
            const { guild } = setup()

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('pending_play')
        })

        it('needs enough favorites and does not burn the day without them', async () => {
            getServerPlaylistMock.mockResolvedValue(
                tracks(MIN_PLAYLIST_TRACKS - 1),
            )
            const { guild, send } = setup()

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('not_enough_tracks')
            expect(redis.setNxPx).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('logs and reports a failed send', async () => {
            const { guild, send } = setup()
            send.mockRejectedValue(new Error('Missing Access'))

            await expect(
                offerServerPlaylist(partial({}), guild, 'u1', NOW),
            ).resolves.toBe('failed')
            expect(redis.del).toHaveBeenCalledWith('server_playlist_offer:g1')
            await expect(claimOffer('g1', NOW + 1)).resolves.toBe(true)
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'server playlist: offer failed',
                }),
            )
        })
    })

    describe('claimOffer', () => {
        it('honors a claim another instance or a previous boot made in Redis', async () => {
            redis.setNxPx.mockResolvedValue(false)
            redis.get.mockResolvedValue(String(NOW - 1000))

            await expect(claimOffer('g1', NOW)).resolves.toBe(false)
        })

        it('does not lose the offer to a failed Redis command', async () => {
            redis.setNxPx.mockResolvedValue(false)
            redis.get.mockResolvedValue(null)

            await expect(claimOffer('g1', NOW)).resolves.toBe(true)
        })

        it('falls back to memory when Redis is down', async () => {
            redis.isHealthy.mockReturnValue(false)

            await expect(claimOffer('g1', NOW)).resolves.toBe(true)
            await expect(claimOffer('g1', NOW + 1)).resolves.toBe(false)
            await expect(claimOffer('g1', NOW + DAY_MS)).resolves.toBe(false)
            await expect(
                claimOffer('g1', NOW + OFFER_COOLDOWN_MS),
            ).resolves.toBe(true)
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
                newState: partial({
                    channelId: newChannel,
                    id: 'u1',
                    guild,
                    member: { user: { bot } },
                }),
            }
        }

        it('ignores moves, leaves and bots', () => {
            const move = states('a', 'b')
            const leave = states('a', null)
            const bot = states(null, 'a', true)
            expect(
                handleServerPlaylistVoiceJoin(
                    partial({}),
                    move.oldState,
                    move.newState,
                ),
            ).toBe('not_a_join')
            expect(
                handleServerPlaylistVoiceJoin(
                    partial({}),
                    leave.oldState,
                    leave.newState,
                ),
            ).toBe('not_a_join')
            expect(
                handleServerPlaylistVoiceJoin(
                    partial({}),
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
                    partial({}),
                    first.oldState,
                    first.newState,
                ),
            ).toBe('scheduled')
            expect(
                handleServerPlaylistVoiceJoin(
                    partial({}),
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
        const t = partial((key: string, opts?: object) =>
            opts ? `${key} ${JSON.stringify(opts)}` : key,
        )

        it('lists every song numbered, escapes names and shows the likes', () => {
            const list = tracks(10)
            list[0] = { ...list[0], title: '**bold**\nline\u202E', likes: 2 }
            list[1] = { ...list[1], title: 'Song \\(Live\\) 1' }
            const embed = buildServerPlaylistEmbed(list, t)

            const description = embed.data.description ?? ''
            expect(description).toContain(
                '`01` **\\*\\*bold\\*\\* line** · Artist 0 · 👍 2',
            )
            expect(description).toContain('`02` **Song (Live) 1** · Artist 1\n')
            expect(description).not.toContain('\u202E')
            expect(description).toContain('`10` **Song 9** · Artist 9')
            expect(embed.data.image).toBeUndefined()
        })

        it('names the guild and points the image at the card', () => {
            const embed = buildServerPlaylistEmbed(
                tracks(5),
                t,
                { name: 'Palácio\u202E', iconURL: () => 'https://icon.png' },
                true,
            )

            expect(embed.data.author).toEqual({
                name: 'Palácio',
                icon_url: 'https://icon.png',
            })
            expect(embed.data.image?.url).toBe(
                'attachment://server-playlist.jpg',
            )
        })
    })

    describe('buildServerPlaylistMessage', () => {
        const t = partial((key: string) => key)

        it('attaches the rendered card and keeps the buttons off when asked', async () => {
            const jpeg = Buffer.from([0xff, 0xd8, 0xff])
            const message = await buildServerPlaylistMessage(
                { id: 'g1', name: 'Palácio' },
                tracks(5),
                t,
                { buttons: false },
                async () => jpeg,
            )

            expect(message.components).toEqual([])
            expect(message.files).toHaveLength(1)
            expect(message.files[0].name).toBe('server-playlist.jpg')
            expect(message.embeds[0].data.image?.url).toBe(
                'attachment://server-playlist.jpg',
            )
        })

        it('goes out as the text list when the card did not render', async () => {
            const message = await buildServerPlaylistMessage(
                { id: 'g1', name: 'Palácio' },
                tracks(5),
                t,
                { buttons: true },
                async () => null,
            )

            expect(message.files).toEqual([])
            expect(message.components).toHaveLength(1)
            expect(message.embeds[0].data.image).toBeUndefined()
        })
    })

    describe('sendWithCardFallback', () => {
        it('does not retry a message that had no card', async () => {
            const send = jest.fn().mockRejectedValue(new Error('gone'))

            await expect(
                sendWithCardFallback(send, {
                    embeds: [],
                    components: [],
                    files: [],
                }),
            ).rejects.toThrow('gone')
            expect(send).toHaveBeenCalledTimes(1)
        })
    })
})
