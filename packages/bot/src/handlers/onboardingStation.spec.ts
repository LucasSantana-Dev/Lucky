import { partial } from '../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
const infoLogMock = jest.fn()
const warnLogMock = jest.fn()
const interactionReplyMock = jest.fn()
const translatorForInteractionMock = jest.fn()
const createErrorEmbedMock = jest.fn((title: string) => ({ title }))
const createWarningEmbedMock = jest.fn((title: string) => ({ title }))
const createSuccessEmbedMock = jest.fn((title: string) => ({ title }))
const isUnknownInteractionErrorMock = jest.fn(() => false)
const resolveGuildQueueMock = jest.fn()
const runPostPlayBackgroundOpsMock = jest.fn<Promise<void>, []>()

// A fixed, distinguishable blocklist so tests can assert it flows through
// unmodified to player.play — the real list lives in resolveProvider.ts and
// exists to stop the Spotify/Attachment extractors from claiming a
// SOUNDCLOUD_SEARCH text query (documented there against #1930).
const FAKE_BLOCKED_EXTRACTORS = [
    'fake-spotify-id',
    'fake-attachment-id',
    'fake-youtubei-id',
]

const followToVoiceMock = jest.fn(async (..._args: unknown[]) => false)
jest.mock('./player/followToVoice', () => ({
    followToVoice: (...args: unknown[]) => followToVoiceMock(...args),
}))

jest.mock('discord.js', () => {
    class MockButtonBuilder {
        setCustomId = jest.fn().mockReturnThis()
        setLabel = jest.fn().mockReturnThis()
        setEmoji = jest.fn().mockReturnThis()
        setStyle = jest.fn().mockReturnThis()
    }
    class MockActionRowBuilder {
        components: unknown[] = []
        addComponents(...components: unknown[]) {
            this.components = components
            return this
        }
    }
    return {
        ActionRowBuilder: MockActionRowBuilder,
        ButtonBuilder: MockButtonBuilder,
        ButtonStyle: { Secondary: 'SECONDARY' },
        ChannelType: { GuildStageVoice: 13 },
        PermissionFlagsBits: {
            ViewChannel: 'VIEW',
            Connect: 'CONNECT',
            Speak: 'SPEAK',
            MoveMembers: 'MOVE',
        },
    }
})

jest.mock('discord-player', () => ({
    QueryType: {
        AUTO: 'auto',
        YOUTUBE_SEARCH: 'youtubeSearch',
        SOUNDCLOUD_SEARCH: 'soundcloudSearch',
    },
}))

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 20_000 } },
}))

const recordActivationEventMock = jest.fn(async (..._args: unknown[]) => true)
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...args: unknown[]) =>
        recordActivationEventMock(...args),
}))

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('../utils/general/embeds', () => ({
    createErrorEmbed: (...args: Parameters<typeof createErrorEmbedMock>) =>
        createErrorEmbedMock(...args),
    createWarningEmbed: (...args: Parameters<typeof createWarningEmbedMock>) =>
        createWarningEmbedMock(...args),
    createSuccessEmbed: (...args: Parameters<typeof createSuccessEmbedMock>) =>
        createSuccessEmbedMock(...args),
}))

jest.mock('../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../functions/music/commands/play/queryUtils', () => ({
    isUnknownInteractionError: (
        ...args: Parameters<typeof isUnknownInteractionErrorMock>
    ) => isUnknownInteractionErrorMock(...args),
}))

jest.mock('../functions/music/commands/play/handlers/resolveProvider', () => ({
    TEXT_SEARCH_BLOCKED_EXTRACTORS: ['fake-spotify-id', 'fake-attachment-id'],
    SOUNDCLOUD_FALLBACK_BLOCKED_EXTRACTORS: FAKE_BLOCKED_EXTRACTORS,
}))

jest.mock(
    '../functions/music/commands/play/handlers/postPlayBackgroundOps',
    () => ({
        runPostPlayBackgroundOps: (
            ...args: Parameters<typeof runPostPlayBackgroundOpsMock>
        ) => runPostPlayBackgroundOpsMock(...args),
    }),
)

const suggestVoiceChannelIdMock = jest.fn<string | null, []>(() => null)
jest.mock('../utils/command/commandValidations', () => ({
    suggestVoiceChannelId: () => suggestVoiceChannelIdMock(),
}))

jest.mock('../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) =>
        translatorForInteractionMock(...args),
}))

import {
    createOnboardingStationRow,
    handleOnboardingStationButton,
    ONBOARDING_STATION_BUTTON_PREFIX,
    pickStationSeed,
    pickCleanSeed,
} from './onboardingStation'
import { handlePendingPlayVoiceJoin } from '../services/onboarding/playOnVoiceJoin'

type MockVoiceChannel = {
    id: string
    permissionsFor: jest.Mock
}

function createVoiceChannel(hasPermissions: boolean): MockVoiceChannel {
    return {
        id: 'voice-1',
        permissionsFor: jest.fn().mockReturnValue({
            has: jest.fn().mockReturnValue(hasPermissions),
        }),
    }
}

function createInteraction(
    overrides: Record<string, unknown> = {},
): Record<string, unknown> {
    const playMock = jest
        .fn()
        .mockResolvedValue({ track: { title: 'Fake Track' } })
    return {
        customId: `${ONBOARDING_STATION_BUTTON_PREFIX}lofi`,
        guildId: 'guild-1',
        guild: { members: { me: { id: 'bot-id' } } },
        channel: { id: 'channel-1' },
        channelId: 'channel-1',
        user: { id: 'user-1' },
        member: { voice: { channel: createVoiceChannel(true) } },
        client: {
            player: {
                play: playMock,
                search: jest.fn().mockResolvedValue({ tracks: [] }),
            },
        },
        deferred: false,
        replied: false,
        deferReply: jest.fn().mockResolvedValue(undefined),
        ...overrides,
    }
}

describe('createOnboardingStationRow', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        translatorForInteractionMock.mockResolvedValue((key: string) => key)
    })

    it('builds a single play button with station_play customId', async () => {
        const row = (await createOnboardingStationRow({
            id: 'guild-1',
            preferredLocale: 'en-US',
        })) as unknown as { components: { setCustomId: jest.Mock }[] }

        expect(row.components).toHaveLength(1)
        const customId = row.components[0].setCustomId.mock.calls[0][0]
        expect(customId).toBe('station_play')
    })
})

describe('handleOnboardingStationButton', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        // Minimal interpolation so the "started" test can prove the genre
        // label actually reaches the embed, not just that t() was called.
        translatorForInteractionMock.mockResolvedValue(
            (key: string, opts?: { genre?: string }) =>
                opts?.genre ? `${key}:${opts.genre}` : key,
        )
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        runPostPlayBackgroundOpsMock.mockResolvedValue(undefined)
    })

    it('still replies when recording the activation event rejects', async () => {
        recordActivationEventMock.mockRejectedValueOnce(new Error('db down'))
        const interaction = createInteraction({
            member: { voice: { channel: null } },
        })

        await expect(
            handleOnboardingStationButton(partial(interaction)),
        ).resolves.toBeUndefined()

        expect(interactionReplyMock).toHaveBeenCalled()
    })

    it('replies ephemerally asking to join a voice channel when not in one', async () => {
        const interaction = createInteraction({
            member: { voice: { channel: null } },
        })

        await handleOnboardingStationButton(partial(interaction))

        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.objectContaining({ ephemeral: true }),
            }),
        )
        expect(createWarningEmbedMock).toHaveBeenCalledWith(
            'music.station.notInVoiceTitle',
            'music.errors.notInVoiceAutoStartAny',
        )
        expect(
            (interaction.client as { player: { play: jest.Mock } }).player.play,
        ).not.toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    event: 'onboarding_station',
                    guildId: 'guild-1',
                    genre: 'lofi',
                    started: false,
                    reason: 'not_in_voice',
                }),
            }),
        )
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'guild-1',
            'station_click',
            'lofi:not_in_voice',
        )
    })

    describe('when the member joins a voice channel after the click', () => {
        async function clickThenJoin(): Promise<any> {
            const interaction: any = createInteraction({
                member: { voice: { channel: null } },
            })
            await handleOnboardingStationButton(partial(interaction))
            // Discord accepts a single first answer: the refusal was it.
            interaction.replied = true
            interaction.member.voice.channel = createVoiceChannel(true)
            interactionReplyMock.mockClear()
            return interaction
        }
        const join = () =>
            handlePendingPlayVoiceJoin(
                { channelId: null },
                {
                    channelId: 'voice-1',
                    id: 'user-1',
                    guild: { id: 'guild-1' },
                },
            )

        it('starts the station without a second click', async () => {
            resolveGuildQueueMock.mockReturnValue({ queue: null })
            const interaction = await clickThenJoin()

            await expect(join()).resolves.toBe(true)

            expect(interaction.client.player.play).toHaveBeenCalledTimes(1)
            expect(interaction.deferReply).not.toHaveBeenCalled()
            expect(createSuccessEmbedMock).toHaveBeenCalled()
        })

        it('leaves the music someone else started meanwhile alone', async () => {
            const interaction = await clickThenJoin()
            resolveGuildQueueMock.mockReturnValue({
                queue: { currentTrack: { title: 'Other' } },
            })

            await join()

            expect(interaction.client.player.play).not.toHaveBeenCalled()
            expect(interactionReplyMock).not.toHaveBeenCalled()
        })
    })

    it('points to a voice channel the member can join', async () => {
        suggestVoiceChannelIdMock.mockReturnValueOnce('voice-9')
        const t = jest.fn((key: string) => key)
        translatorForInteractionMock.mockResolvedValueOnce(t)

        await handleOnboardingStationButton(
            partial(
                createInteraction({ member: { voice: { channel: null } } }),
            ),
        )

        expect(t).toHaveBeenCalledWith('music.errors.notInVoiceAutoStart', {
            channel: '<#voice-9>',
        })
    })

    it('replies ephemerally when Connect/Speak permissions are missing', async () => {
        const interaction = createInteraction({
            member: { voice: { channel: createVoiceChannel(false) } },
        })

        await handleOnboardingStationButton(partial(interaction))

        expect(createWarningEmbedMock).toHaveBeenCalledWith(
            'music.station.missingPermissionsTitle',
            'music.station.missingPermissionsDescription',
        )
        expect(
            (interaction.client as { player: { play: jest.Mock } }).player.play,
        ).not.toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: false,
                    reason: 'missing_permissions',
                }),
            }),
        )
    })

    it('says the channel is full instead of starting a station nobody hears', async () => {
        const interaction = createInteraction({
            member: {
                voice: {
                    channel: {
                        id: 'voice-1',
                        full: true,
                        permissionsFor: () => ({
                            has: (asked: unknown) => asked !== 'MOVE',
                        }),
                    },
                },
            },
        })

        await handleOnboardingStationButton(partial(interaction))

        expect(createWarningEmbedMock).toHaveBeenCalledWith(
            'music.errors.voiceFullTitle',
            'music.errors.voiceFull',
        )
        expect(
            (interaction.client as { player: { play: jest.Mock } }).player.play,
        ).not.toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: false,
                    reason: 'full',
                }),
            }),
        )
    })

    it('queues the station once when a second click lands mid-start (#2922)', async () => {
        let finishPlay!: (v: unknown) => void
        const interaction = createInteraction()
        const play = (interaction.client as { player: { play: jest.Mock } })
            .player.play
        play.mockReturnValueOnce(
            new Promise((resolve) => {
                finishPlay = resolve
            }),
        )
        const second = createInteraction()
        const secondPlay = (second.client as { player: { play: jest.Mock } })
            .player.play

        const first = handleOnboardingStationButton(partial(interaction))
        await handleOnboardingStationButton(partial(second))
        finishPlay({ track: { title: 'Fake Track' } })
        await first

        expect(play).toHaveBeenCalledTimes(1)
        expect(secondPlay).not.toHaveBeenCalled()
        expect(createWarningEmbedMock).toHaveBeenCalledWith(
            'music.station.alreadyStartingTitle',
            'music.station.alreadyStartingDescription',
        )
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: false,
                    reason: 'already_playing',
                }),
            }),
        )

        // The lock is released afterwards: a later click plays again.
        const later = createInteraction()
        await handleOnboardingStationButton(partial(later))
        expect(
            (later.client as { player: { play: jest.Mock } }).player.play,
        ).toHaveBeenCalledTimes(1)
    })

    it('keeps a newer click locked when an expired start finishes (#2922)', async () => {
        const nowSpy = jest.spyOn(Date, 'now')
        try {
            let finishFirst!: (v: unknown) => void
            let finishSecond!: (v: unknown) => void
            const first = createInteraction()
            const firstPlay = (first.client as { player: { play: jest.Mock } })
                .player.play
            firstPlay.mockReturnValueOnce(
                new Promise((resolve) => {
                    finishFirst = resolve
                }),
            )
            const second = createInteraction()
            const secondPlay = (
                second.client as { player: { play: jest.Mock } }
            ).player.play
            secondPlay.mockReturnValueOnce(
                new Promise((resolve) => {
                    finishSecond = resolve
                }),
            )
            const third = createInteraction()
            const thirdPlay = (third.client as { player: { play: jest.Mock } })
                .player.play

            nowSpy.mockReturnValue(1_000)
            const p1 = handleOnboardingStationButton(partial(first))
            await new Promise((resolve) => setImmediate(resolve))
            // The first start outlives the lock, so a second click takes over.
            nowSpy.mockReturnValue(1_000 + 31_000)
            const p2 = handleOnboardingStationButton(partial(second))
            await new Promise((resolve) => setImmediate(resolve))
            finishFirst({ track: { title: 'Fake Track' } })
            await p1

            await handleOnboardingStationButton(partial(third))
            expect(thirdPlay).not.toHaveBeenCalled()

            finishSecond({ track: { title: 'Fake Track' } })
            await p2
        } finally {
            nowSpy.mockRestore()
        }
    })

    it('starts playback from SoundCloud (never YouTube) when in voice with permissions', async () => {
        const fakeQueue = { id: 'queue-1' }
        resolveGuildQueueMock
            .mockReturnValueOnce({ queue: null }) // hadQueueBeforePlay check: fresh guild
            .mockReturnValueOnce({ queue: fakeQueue }) // post-play lookup
        const interaction = createInteraction()

        await handleOnboardingStationButton(partial(interaction))

        const client = interaction.client as { player: { play: jest.Mock } }
        expect(interaction.deferReply).toHaveBeenCalledWith({
            ephemeral: true,
        })
        expect(client.player.play).toHaveBeenCalledTimes(1)
        // Called first: play() would start the song in the old channel.
        expect(followToVoiceMock.mock.invocationCallOrder[0]).toBeLessThan(
            (client.player.play as jest.Mock).mock.invocationCallOrder[0],
        )
        const [voiceChannel, query, playOptions] = client.player.play.mock
            .calls[0] as [unknown, string, Record<string, unknown>]
        expect(voiceChannel).toBe(
            (interaction.member as { voice: { channel: unknown } }).voice
                .channel,
        )
        expect(typeof query).toBe('string')
        expect(playOptions.searchEngine).toBe('soundcloudSearch')
        expect(playOptions.searchEngine).not.toBe('youtubeSearch')
        expect(playOptions.searchEngine).not.toBe('auto')
        expect(playOptions.blockExtractors).toBe(FAKE_BLOCKED_EXTRACTORS)

        // #2473 hand-off: without this call the seed track plays once and
        // stops, since trackEventHandlers only replenishes the queue in
        // QueueRepeatMode.AUTOPLAY and a fresh queue defaults to OFF.
        expect(runPostPlayBackgroundOpsMock).toHaveBeenCalledWith({
            queue: fakeQueue,
            guildId: 'guild-1',
            track: { title: 'Fake Track' },
            hadQueueBeforePlay: false,
            isPlaylist: false,
            // #2738: a station click counts as the guild's first play.
            recapTarget: {
                guild: { members: { me: { id: 'bot-id' } } },
                channelId: 'channel-1',
            },
        })

        expect(createSuccessEmbedMock).toHaveBeenCalledWith(
            'music.station.startedTitle',
            'music.station.startedDescription:music.station.genres.lofi',
        )
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: true,
                    reason: 'ok',
                    genre: 'lofi',
                }),
            }),
        )
    })

    it('logs interaction_expired and does not start playback when the defer races the interaction timing out', async () => {
        isUnknownInteractionErrorMock.mockReturnValueOnce(true)
        const interaction = createInteraction({
            deferReply: jest
                .fn()
                .mockRejectedValue(new Error('Unknown interaction')),
        })

        await handleOnboardingStationButton(partial(interaction))

        const client = interaction.client as { player: { play: jest.Mock } }
        expect(client.player.play).not.toHaveBeenCalled()
        expect(interactionReplyMock).not.toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: false,
                    reason: 'interaction_expired',
                }),
            }),
        )
    })

    it('shows a friendly error and logs a failure when playback throws', async () => {
        const interaction = createInteraction()
        ;(
            interaction.client as { player: { play: jest.Mock } }
        ).player.play.mockRejectedValueOnce(new Error('no results'))

        await handleOnboardingStationButton(partial(interaction))

        expect(createErrorEmbedMock).toHaveBeenCalledWith(
            'music.station.failedTitle',
            'music.station.failedDescription',
        )
        expect(warnLogMock).toHaveBeenCalled()
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    started: false,
                    reason: 'playback_error',
                }),
            }),
        )
    })
})

describe('pickStationSeed', () => {
    const track = (title: string, durationMS: number) =>
        partial({ title, durationMS })

    it('skips hour-long compilations and picks the first song-length track', () => {
        const picked = pickStationSeed([
            track('Top 100 Hits Mashup', 3_600_000),
            track('Short intro', 30_000),
            track('A real song', 200_000),
            track('Another song', 180_000),
        ])
        expect(picked).toEqual(
            expect.objectContaining({ title: 'A real song' }),
        )
    })

    it('returns null when nothing looks like a song', () => {
        expect(pickStationSeed([track('Mix', 3_600_000)])).toBeNull()
        expect(pickStationSeed([])).toBeNull()
    })

    it('prefers the upload by the seed artist over a cover listed first', () => {
        const picked = pickStationSeed(
            partial([
                {
                    title: 'Blinding Lights (cover)',
                    durationMS: 200_000,
                    author: 'Some Fan',
                },
                {
                    title: 'Blinding Lights',
                    durationMS: 200_000,
                    author: 'TheWeeknd',
                },
            ]),
            'The Weeknd',
        )
        expect(picked).toEqual(expect.objectContaining({ author: 'TheWeeknd' }))
    })

    it('keeps the first song when no upload is by the artist', () => {
        const picked = pickStationSeed(
            partial([
                { title: 'Song', durationMS: 200_000, author: 'Someone' },
                { title: 'Later song', durationMS: 200_000, author: 'Another' },
            ]),
            'The Weeknd',
        )
        expect(picked).toEqual(expect.objectContaining({ author: 'Someone' }))
    })

    it('does not take a fan account named after the artist', () => {
        const picked = pickStationSeed(
            partial([
                {
                    title: 'Blinding Lights',
                    durationMS: 200_000,
                    author: 'The Weeknd Cover',
                },
                {
                    title: 'Blinding Lights',
                    durationMS: 200_000,
                    author: 'The Weeknd',
                },
            ]),
            'The Weeknd',
        )
        expect(picked).toEqual(
            expect.objectContaining({ author: 'The Weeknd' }),
        )
    })

    it('skips covers, 8D and slowed uploads when no upload is by the artist', () => {
        const picked = pickStationSeed(
            partial([
                {
                    title: 'Bad Guy (8D AUDIO)',
                    durationMS: 200_000,
                    author: 'x',
                },
                {
                    title: 'Uptown Funk (MAX & Mike Tompkins Cover)',
                    durationMS: 200_000,
                    author: 'MAX',
                },
                {
                    title: 'the weeknd - starboy (slowed + reverb)',
                    durationMS: 200_000,
                    author: 'y',
                },
                { title: 'Starboy', durationMS: 230_000, author: 'z' },
            ]),
            'The Weeknd',
            'Starboy The Weeknd',
        )
        expect(picked).toEqual(expect.objectContaining({ title: 'Starboy' }))
    })

    it('returns null when every song is an altered version', () => {
        expect(
            pickStationSeed(
                partial([
                    { title: 'Levitating (Nightcore)', durationMS: 200_000 },
                    { title: 'Levitating sped up', durationMS: 150_000 },
                ]),
                'Dua Lipa',
                'Levitating Dua Lipa',
            ),
        ).toBeNull()
    })

    it('keeps the artist upload when the artist name has a version word', () => {
        const picked = pickStationSeed(
            partial([
                { title: 'Song', durationMS: 200_000, author: 'Remix Kings' },
            ]),
            'Remix Kings',
            'Song Remix Kings',
        )
        expect(picked).toEqual(expect.objectContaining({ title: 'Song' }))
    })

    it('keeps a version the query asks for', () => {
        const picked = pickStationSeed(
            [track('chill lofi beat', 200_000)],
            undefined,
            'lofi hip hop beats to relax',
        )
        expect(picked).toEqual(
            expect.objectContaining({ title: 'chill lofi beat' }),
        )
    })
})

describe('pickCleanSeed', () => {
    const shape = { title: 'Shape of You', artist: 'Ed Sheeran' }
    const upload = (title: string, author = 'someone', durationMS = 200_000) =>
        partial({ title, author, durationMS })

    // First songs of real station starts, 11 to 23/12.
    it.each([
        [
            'Ed Sheeran & Sia - Shape of You / The Greatest / Cheap Thrills',
            shape,
        ],
        [
            'Dua Lipa - Levitating (Fixed Version)',
            { title: 'Levitating', artist: 'Dua Lipa' },
        ],
        [
            'The Weeknd - Blinding Lights (Fideles Edit)',
            { title: 'Blinding Lights', artist: 'The Weeknd' },
        ],
        [
            'The Weeknd Starboy 16D AUDIO',
            { title: 'Starboy', artist: 'The Weeknd' },
        ],
        ['Ed Sheeran - Shape of You feat. Someone - Club Edit', shape],
    ])('refuses "%s"', (title, seed) => {
        expect(pickCleanSeed([upload(title)], seed)).toBeNull()
    })

    it.each([
        ['Shape of You', 'Ed Sheeran'],
        ['Ed Sheeran - Shape of You', 'someone'],
        ['Ed Sheeran - Shape Of You [Official Lyric Video]', 'someone'],
        ['Shape of You (feat. Another Name)', 'edsheeranVEVO'],
    ])('accepts "%s" by %s', (title, author) => {
        expect(pickCleanSeed([upload(title, author)], shape)).toEqual(
            expect.objectContaining({ title }),
        )
    })

    it('refuses the right title when nothing names the artist', () => {
        expect(pickCleanSeed([upload('Shape of You')], shape)).toBeNull()
    })

    it('refuses another song by the artist', () => {
        expect(
            pickCleanSeed([upload('Ed Sheeran', 'Ed Sheeran')], shape),
        ).toBeNull()
    })

    it('refuses a preview and an hour-long loop', () => {
        expect(
            pickCleanSeed(
                [
                    upload('Shape of You', 'Ed Sheeran', 30_000),
                    upload('Shape of You', 'Ed Sheeran', 3_600_000),
                ],
                shape,
            ),
        ).toBeNull()
    })
})

describe('station seed', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        translatorForInteractionMock.mockResolvedValue((key: string) => key)
        runPostPlayBackgroundOpsMock.mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({ queue: null })
    })

    it('plays the song-length seed instead of the raw query', async () => {
        const song = { title: 'A real song', durationMS: 200_000 }
        const interaction = createInteraction({ guildId: 'guild-seed-1' })
        const player = (
            interaction.client as {
                player: { play: jest.Mock; search: jest.Mock }
            }
        ).player
        player.search.mockResolvedValue({
            tracks: [{ title: 'Mashup', durationMS: 3_600_000 }, song],
        })

        await handleOnboardingStationButton(partial(interaction))

        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toBe(song)
    })

    const playButton = (guildId: string) => {
        const interaction = createInteraction({
            guildId,
            customId: `${ONBOARDING_STATION_BUTTON_PREFIX}play`,
        })
        const { player } = interaction.client as {
            player: { play: jest.Mock; search: jest.Mock }
        }
        return { interaction, player }
    }
    const remix = (query: string) => ({
        title: `${query} Remix`,
        durationMS: 200_000,
        author: 'Fan',
    })
    const original = (query: string) => ({
        title: query,
        durationMS: 200_000,
        author: 'Fan',
    })

    it('searches three hits at once and plays a clean upload', async () => {
        const { interaction, player } = playButton('guild-seed-play')
        const queries: string[] = []
        player.search.mockImplementation(async (query: string) => {
            queries.push(query)
            const last = queries.length === 3
            return {
                tracks: [remix(query), ...(last ? [original(query)] : [])],
            }
        })

        await handleOnboardingStationButton(partial(interaction))

        expect(new Set(queries).size).toBe(3)
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toEqual(original(queries[2]))
    })

    it('searches while Discord confirms the click, after sending the confirmation', async () => {
        const { interaction, player } = playButton('guild-seed-parallel')
        let confirm: () => void = () => undefined
        const deferReply = interaction.deferReply as jest.Mock
        deferReply.mockReturnValueOnce(
            new Promise<void>((resolve) => {
                confirm = resolve
            }),
        )
        player.search.mockImplementation(async (query: string) => ({
            tracks: [original(query)],
        }))

        const click = handleOnboardingStationButton(partial(interaction))
        await new Promise((resolve) => setImmediate(resolve))

        expect(player.search).toHaveBeenCalledTimes(3)
        expect(deferReply.mock.invocationCallOrder[0]).toBeLessThan(
            player.search.mock.invocationCallOrder[0],
        )
        expect(player.play).not.toHaveBeenCalled()

        confirm()
        await click
        expect(player.play).toHaveBeenCalledTimes(1)
    })

    it('does not wait for a slow search once a clean upload is found', async () => {
        const { interaction, player } = playButton('guild-seed-fast')
        player.search
            .mockReturnValueOnce(new Promise(() => undefined))
            .mockImplementation(async (query: string) => ({
                tracks: [original(query)],
            }))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.play.mock.calls[0][1]).toEqual(
            original(player.search.mock.calls[1][0]),
        )
    })

    it('tries other hits when the first ones only have other versions', async () => {
        const { interaction, player } = playButton('guild-seed-retry')
        let calls = 0
        player.search.mockImplementation(async (query: string) => ({
            tracks: [++calls > 3 ? original(query) : remix(query)],
        }))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.search).toHaveBeenCalledTimes(6)
        expect(player.play.mock.calls[0][1]).toEqual(
            original(player.search.mock.calls[3][0]),
        )
    })

    it('plays the closest upload when no hit has a clean one', async () => {
        const { interaction, player } = playButton('guild-seed-closest')
        const edit = (query: string) => ({
            title: `${query} (Someone Edit)`,
            durationMS: 200_000,
            author: 'Fan',
        })
        player.search.mockImplementation(async (query: string) => ({
            tracks: [remix(query), edit(query)],
        }))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.play.mock.calls[0][1]).toEqual(
            edit(player.search.mock.calls[0][0]),
        )
    })

    it('does not repeat the searches when all of them fail', async () => {
        const { interaction, player } = playButton('guild-seed-no-retry')
        player.search.mockRejectedValue(new Error('soundcloud down'))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.search).toHaveBeenCalledTimes(3)
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toBe(
            player.search.mock.calls[0][0],
        )
    })

    it('falls back to the query when the seed search throws', async () => {
        const interaction = createInteraction({ guildId: 'guild-seed-2' })
        const player = (
            interaction.client as {
                player: { play: jest.Mock; search: jest.Mock }
            }
        ).player
        player.search.mockRejectedValue(new Error('soundcloud down'))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toBe('lofi hip hop beats to relax')
    })

    it('falls back to the query when the seed search stalls', async () => {
        jest.useFakeTimers()
        try {
            const interaction = createInteraction({ guildId: 'guild-seed-3' })
            const player = (
                interaction.client as {
                    player: { play: jest.Mock; search: jest.Mock }
                }
            ).player
            player.search.mockReturnValue(new Promise(() => undefined))

            const pending = handleOnboardingStationButton(partial(interaction))
            await jest.advanceTimersByTimeAsync(5_000)
            await pending

            expect(player.play).toHaveBeenCalledTimes(1)
            expect(player.play.mock.calls[0][1]).toBe(
                'lofi hip hop beats to relax',
            )
        } finally {
            jest.useRealTimers()
        }
    })
})
