import * as growth from '../services/musicGrowthExperiment'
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
        PermissionFlagsBits: { Connect: 'CONNECT', Speak: 'SPEAK' },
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
    pickStationQuery,
} from './onboardingStation'

type MockVoiceChannel = {
    permissionsFor: jest.Mock
}

function createVoiceChannel(hasPermissions: boolean): MockVoiceChannel {
    return {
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

    it('tags enrolled /247 buttons and handles them after opt-out', async () => {
        const arm = jest
            .spyOn(growth, 'musicExperimentArm')
            .mockReturnValue('control')
        const guild = { id: 'guild-1' }
        const row = await createOnboardingStationRow(guild, '247')
        const button = row.components[0] as unknown as {
            setCustomId: jest.Mock
        }
        const customId = button.setCustomId.mock.calls[0][0]
        expect(customId).toBe('station_play_247')
        arm.mockReturnValue(undefined)
        const normal = await createOnboardingStationRow(guild, '247')
        expect(normal.components[0].setCustomId).toHaveBeenCalledWith(
            'station_play',
        )
        await handleOnboardingStationButton(
            partial(
                createInteraction({
                    customId,
                    member: { voice: { channel: null } },
                }),
            ),
        )
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            guild.id,
            'station_click',
            'play:not_in_voice:247',
        )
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
            'music.station.notInVoiceDescription',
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

describe('pickStationQuery', () => {
    it('keeps the genre query when the genre has no seed songs', () => {
        expect(pickStationQuery({ query: 'lofi hip hop' })).toEqual({
            query: 'lofi hip hop',
        })
    })

    it('starts with a known song and its artist', () => {
        const seeds = [
            { title: 'Blinding Lights', artist: 'The Weeknd' },
            { title: 'Levitating', artist: 'Dua Lipa' },
        ]
        expect(pickStationQuery({ query: 'q', seeds }, () => 0.99)).toEqual({
            query: 'Levitating Dua Lipa',
            artist: 'Dua Lipa',
        })
        expect(pickStationQuery({ query: 'q', seeds }, () => 0)).toEqual({
            query: 'Blinding Lights The Weeknd',
            artist: 'The Weeknd',
        })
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

    it('starts the play button with a known song by its artist', async () => {
        const interaction = createInteraction({
            guildId: 'guild-seed-play',
            customId: `${ONBOARDING_STATION_BUTTON_PREFIX}play`,
        })
        const player = (
            interaction.client as {
                player: { play: jest.Mock; search: jest.Mock }
            }
        ).player
        // The artist is the query's tail: "<title> <artist>".
        player.search.mockImplementation(async (query: string) => ({
            tracks: [
                { title: 'Song (cover)', durationMS: 200_000, author: 'Fan' },
                {
                    title: 'Original',
                    durationMS: 200_000,
                    author: query.split(' ').slice(-2).join(' '),
                },
            ],
        }))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.search.mock.calls[0][0]).not.toBe(
            'popular music hits mix',
        )
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toEqual(
            expect.objectContaining({ title: 'Original' }),
        )
    })

    it('tries another hit when the first one only has covers', async () => {
        const interaction = createInteraction({
            guildId: 'guild-seed-retry',
            customId: `${ONBOARDING_STATION_BUTTON_PREFIX}play`,
        })
        const player = (
            interaction.client as {
                player: { play: jest.Mock; search: jest.Mock }
            }
        ).player
        player.search
            .mockResolvedValueOnce({
                tracks: [
                    { title: 'Song (8D AUDIO)', durationMS: 200_000 },
                    { title: 'Song slowed reverb', durationMS: 200_000 },
                ],
            })
            .mockResolvedValueOnce({
                tracks: [{ title: 'Original', durationMS: 200_000 }],
            })

        await handleOnboardingStationButton(partial(interaction))

        expect(player.search).toHaveBeenCalledTimes(2)
        expect(player.search.mock.calls[1][0]).not.toBe(
            player.search.mock.calls[0][0],
        )
        expect(player.play).toHaveBeenCalledTimes(1)
        expect(player.play.mock.calls[0][1]).toEqual(
            expect.objectContaining({ title: 'Original' }),
        )
    })

    it('does not retry the play button when the search fails', async () => {
        const interaction = createInteraction({
            guildId: 'guild-seed-no-retry',
            customId: `${ONBOARDING_STATION_BUTTON_PREFIX}play`,
        })
        const player = (
            interaction.client as {
                player: { play: jest.Mock; search: jest.Mock }
            }
        ).player
        player.search.mockRejectedValue(new Error('soundcloud down'))

        await handleOnboardingStationButton(partial(interaction))

        expect(player.search).toHaveBeenCalledTimes(1)
        expect(player.play).toHaveBeenCalledTimes(1)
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
