import { partial } from '../../../tests/utils/partial.js'
import {
    PermissionFlagsBits,
    PermissionsBitField,
    type Guild,
    type VoiceState,
} from 'discord.js'

const prisma = { guildSettings: { findUnique: jest.fn() } }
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
const languageMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => prisma,
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
}))
jest.mock('@lucky/shared/services', () => ({ redisClient: redis }))
jest.mock('../../i18n/index', () => ({
    translatorFor: (language: string) => (key: string) => `${language}:${key}`,
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    languageForInteraction: (...a: unknown[]) => languageMock(...a),
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../serverPlaylist/serverPlaylist', () => ({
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
    sanitizeCardText: (text: string) => text,
}))
jest.mock('../serverPlaylist/serverPlaylistCard', () => ({
    SERVER_PLAYLIST_FILE_NAME: 'server-playlist.jpg',
    unescapeMarkdown: (text: string) => text,
    renderServerPlaylistCard: async () => null,
}))
jest.mock('../musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))

import {
    CHRISTMAS_MIX_TRACKS,
    isChristmasMixOpen,
    offerChristmasMix,
    resetChristmasMixState,
} from './christmasMix'
import {
    OFFER_DELAY_MS,
    OFFER_TTL_MS,
    handleServerPlaylistVoiceJoin,
    claimOffer,
    resetServerPlaylistOfferState,
} from '../serverPlaylist/serverPlaylistOffer'

const START = Date.parse('2026-12-24T03:00:00.000Z')
const END = Date.parse('2026-12-26T03:00:00.000Z')
const INSIDE = START + 60 * 60 * 1000
const KEY = 'christmas_mix_offer:2026:g1'

function setup({
    memberInVoice = true,
    botInVoice = false,
    textChannel = true,
    denyPermission = 0n,
    isThread = false,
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
    const guild = partial<Guild>({
        id: 'g1',
        name: 'Palácio',
        members: {
            me: { voice: { channelId: botInVoice ? 'vc-bot' : null } },
            cache: new Map([
                ['u1', { voice: { channelId: memberInVoice ? 'vc1' : null } }],
            ]),
        },
        channels: { cache: new Map([['recap-ch', channel]]) },
    })
    return { guild, send, message, permissionsFor }
}

const offer = (guild: Guild, now = INSIDE) =>
    offerChristmasMix(partial({}), guild, 'u1', now)

function join(guild: Guild) {
    return handleServerPlaylistVoiceJoin(
        partial({}),
        { channelId: null },
        partial<VoiceState>({
            channelId: 'vc1',
            id: 'u1',
            guild,
            member: { user: { bot: false } },
        }),
    )
}

beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers({ now: INSIDE })
    resetChristmasMixState()
    resetServerPlaylistOfferState()
    redis.isHealthy.mockReturnValue(true)
    redis.setNxPx.mockResolvedValue(true)
    redis.get.mockResolvedValue(null)
    redis.del.mockResolvedValue(true)
    resolveGuildQueueMock.mockReturnValue({ queue: null })
    hasPendingPlayMock.mockReturnValue(false)
    getSnapshotMock.mockResolvedValue(null)
    languageMock.mockResolvedValue('pt-BR')
    prisma.guildSettings.findUnique.mockResolvedValue({
        recapChannelId: 'recap-ch',
    })
    getServerPlaylistMock.mockResolvedValue(
        Array.from({ length: 8 }, (_, i) => ({
            title: `Song ${i}`,
            author: 'x',
            likes: 0,
        })),
    )
})

afterEach(() => {
    jest.useRealTimers()
})

describe('christmas mix window and lists', () => {
    it.each([
        [START - 1, false],
        [START, true],
        [END - 1, true],
        [END, false],
    ])('at %d the window is open: %s', (now, open) => {
        expect(isChristmasMixOpen(now)).toBe(open)
    })

    it.each(['pt-BR', 'en', 'es'] as const)(
        '%s has 10 unique songs',
        (lang) => {
            const titles = CHRISTMAS_MIX_TRACKS[lang].map((s) => s.title)
            expect(titles).toHaveLength(10)
            expect(new Set(titles).size).toBe(10)
        },
    )

    it('puts the local songs where each language wants them', () => {
        const at = (lang: 'pt-BR' | 'en' | 'es', i: number) =>
            CHRISTMAS_MIX_TRACKS[lang][i].title
        expect([at('pt-BR', 0), at('pt-BR', 5)]).toEqual([
            'Então É Natal',
            'Boas Festas',
        ])
        expect([at('es', 0), at('es', 5)]).toEqual([
            'Mi Burrito Sabanero',
            'Los Peces en el Río',
        ])
        expect([at('en', 8), at('en', 9)]).toEqual([
            'White Christmas',
            'Have Yourself a Merry Little Christmas',
        ])
    })
})

describe('offerChristmasMix', () => {
    it('posts the card with the language in the button id and no pings', async () => {
        const { guild, send } = setup()

        await expect(offer(guild)).resolves.toBe('sent')

        const payload = send.mock.calls[0][0]
        expect(payload.allowedMentions).toEqual({ parse: [] })
        expect(payload.files).toBeUndefined()
        expect(payload.components[0].components[0].data.custom_id).toBe(
            'christmas_mix:pt-BR',
        )
        const { description, image, title } = payload.embeds[0].data
        expect(title).toBe('pt-BR:music.christmasMix.title')
        expect(description).toContain('`01` **Então É Natal** · Simone')
        expect(description).toContain('`10` **Happy Xmas (War Is Over)**')
        expect(image).toBeUndefined()
        expect(telemetryLogMock).toHaveBeenCalledWith('christmas_mix', {
            guildId: 'g1',
            kind: 'offered',
            language: 'pt-BR',
        })
    })

    it('removes the button after the ttl', async () => {
        const { guild, message } = setup()

        await offer(guild)
        jest.advanceTimersByTime(OFFER_TTL_MS - 1)
        expect(message.edit).not.toHaveBeenCalled()
        jest.advanceTimersByTime(1)

        expect(message.edit).toHaveBeenCalledWith({ components: [] })
    })

    it('posts once per guild, with a claim that outlives the window', async () => {
        const { guild, send } = setup()

        await offer(guild, START)
        await expect(offer(guild, END - 1)).resolves.toBe('already_offered')

        expect(send).toHaveBeenCalledTimes(1)
        const [key, , ttl] = redis.setNxPx.mock.calls[0]
        expect(key).toBe(KEY)
        expect(ttl).toBeGreaterThan(END - START)
    })

    it('honors a claim already in Redis', async () => {
        redis.setNxPx.mockResolvedValue(false)
        redis.get.mockResolvedValue('1')
        const { guild, send } = setup()

        await expect(offer(guild)).resolves.toBe('already_offered')
        expect(send).not.toHaveBeenCalled()
    })

    it('caps in memory when Redis is down', async () => {
        redis.isHealthy.mockReturnValue(false)
        const { guild, send } = setup()

        await offer(guild)
        await expect(offer(guild)).resolves.toBe('already_offered')

        expect(send).toHaveBeenCalledTimes(1)
        expect(redis.setNxPx).not.toHaveBeenCalled()
    })

    it.each([
        ['view', PermissionFlagsBits.ViewChannel],
        ['send', PermissionFlagsBits.SendMessages],
        ['embeds', PermissionFlagsBits.EmbedLinks],
    ] as const)(
        'does not claim or send without %s permission',
        async (_, denyPermission) => {
            const { guild, send, permissionsFor } = setup({ denyPermission })
            send.mockRejectedValue(new Error('Missing Permissions'))

            await expect(offer(guild)).resolves.toBe('no_channel')

            expect(permissionsFor).toHaveBeenCalledWith(guild.members.me)
            expect(send).not.toHaveBeenCalled()
            expect(redis.setNxPx).not.toHaveBeenCalled()
            expect(redis.del).not.toHaveBeenCalled()
            expect(errorLogMock).not.toHaveBeenCalled()
        },
    )

    it('gives the claim back when sending fails', async () => {
        const { guild, send } = setup()
        send.mockRejectedValueOnce(new Error('Missing Access'))

        await expect(offer(guild)).resolves.toBe('failed')
        expect(redis.del).toHaveBeenCalledWith(KEY)
        await expect(offer(guild)).resolves.toBe('sent')
        expect(errorLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'christmas mix: offer failed' }),
        )
    })

    it.each([
        ['left_voice', { memberInVoice: false }],
        ['bot_busy', { botInVoice: true }],
        ['no_channel', { textChannel: false }],
    ])('returns %s without claiming', async (outcome, opts) => {
        const { guild, send } = setup(opts)

        await expect(offer(guild)).resolves.toBe(outcome)
        expect(send).not.toHaveBeenCalled()
        expect(redis.setNxPx).not.toHaveBeenCalled()
    })

    it.each([
        ['pending_play', () => hasPendingPlayMock.mockReturnValue(true)],
        [
            'recap_off',
            () =>
                prisma.guildSettings.findUnique.mockResolvedValue({
                    recapChannelId: null,
                }),
        ],
        ['resume_offered', () => getSnapshotMock.mockResolvedValue({})],
    ])('returns %s without claiming', async (outcome, arrange) => {
        arrange()
        const { guild, send } = setup()

        await expect(offer(guild)).resolves.toBe(outcome)
        expect(send).not.toHaveBeenCalled()
        expect(redis.setNxPx).not.toHaveBeenCalled()
    })
})

describe('voice join around the window', () => {
    const ids = (send: jest.Mock) =>
        send.mock.calls.map(
            (c) => c[0].components[0].components[0].data.custom_id,
        )

    it('offers only the Christmas mix while open, even with the playlist cap used', async () => {
        await claimOffer('g1', INSIDE)
        const { guild, send } = setup()

        expect(join(guild)).toBe('scheduled')
        await jest.advanceTimersByTimeAsync(OFFER_DELAY_MS)

        expect(ids(send)).toEqual(['christmas_mix:pt-BR'])
        expect(getServerPlaylistMock).not.toHaveBeenCalled()
    })

    it('stops early on later joins, without the database, and offers no playlist', async () => {
        const { guild, send } = setup()
        join(guild)
        await jest.advanceTimersByTimeAsync(OFFER_DELAY_MS)
        jest.clearAllMocks()

        expect(join(guild)).toBe('already_offered')

        expect(prisma.guildSettings.findUnique).not.toHaveBeenCalled()
        expect(send).not.toHaveBeenCalled()
    })

    it.each([
        ['before', START - 60_000],
        ['after', END],
    ])('offers the server playlist %s the window', async (_, now) => {
        jest.setSystemTime(now)
        const { guild, send } = setup()

        join(guild)
        await jest.advanceTimersByTimeAsync(OFFER_DELAY_MS)

        expect(ids(send)).toEqual(['server_playlist'])
    })

    it('posts no Christmas card when the window closes during the wait', async () => {
        jest.setSystemTime(END - 5000)
        const { guild, send } = setup()

        join(guild)
        await jest.advanceTimersByTimeAsync(OFFER_DELAY_MS)

        expect(ids(send)).toEqual(['server_playlist'])
    })
})
