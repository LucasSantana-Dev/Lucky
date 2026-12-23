jest.mock('discord-player', () => ({
    QueryType: {
        AUTO: 'AUTO',
        SPOTIFY_SEARCH: 'SPOTIFY_SEARCH',
        SPOTIFY_SONG: 'SPOTIFY_SONG',
        YOUTUBE_SEARCH: 'YOUTUBE_SEARCH',
        SOUNDCLOUD_SEARCH: 'SOUNDCLOUD_SEARCH',
    },
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: jest.fn(),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createErrorEmbed: jest.fn((title: string, desc?: string) => ({
        title,
        description: desc,
    })),
    createSuccessEmbed: jest.fn((title: string, desc?: string) => ({
        title,
        description: desc,
    })),
    createWarningEmbed: jest.fn((title: string, desc?: string) => ({
        title,
        description: desc,
    })),
}))

jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: jest.fn(),
}))

jest.mock('../../../services/musicManagement/queueManipulation', () => ({
    moveUserTrackToPriority: jest.fn(),
}))

jest.mock('@lucky/shared/utils/general/errorSanitizer', () => ({
    createUserFriendlyError: jest.fn(() => 'User friendly error'),
}))

jest.mock('../../../utils/command/commandValidations', () => ({
    requireVoiceChannel: jest.fn(async () => true),
    requireDJRole: jest.fn(async () => true),
}))

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    warnLog: jest.fn(),
    getSpotifyClientToken: jest.fn(),
    searchSpotifyTracks: jest.fn(),
}))

jest.mock('@lucky/shared/utils/guards', () => ({
    assertDefined: jest.fn((value: unknown) => value),
}))

jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 30_000 } },
}))

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: { isEnabled: jest.fn(async () => true) },
}))

const followToVoiceMock = jest.fn(async (..._args: unknown[]) => false)
jest.mock('../../../handlers/player/followToVoice', () => ({
    followToVoice: (...args: unknown[]) => followToVoiceMock(...args),
}))

import artistCommand from './artist'
import { interactionReply } from '../../../utils/general/interactionReply'
import { resolveGuildQueue } from '../../../services/musicManagement/queueResolver'
import {
    warnLog,
    getSpotifyClientToken,
    searchSpotifyTracks,
} from '@lucky/shared/utils'
import { createCommandParams } from '../../../../tests/utils/music/commandFixtures.js'
import { collaborativePlaylistService } from '../../../services/musicRecommendation/collaborativePlaylist'

const createTrack = (title: string, author: string, url?: string) => ({
    title,
    author,
    url: url ?? `https://example.com/${encodeURIComponent(title)}`,
    requestedBy: undefined as unknown,
})

const createInteraction = (limit: number | null = null) => ({
    guildId: 'guild-1',
    user: { id: 'user-1', username: 'tester' },
    member: { voice: { channel: { id: 'voice-1' } } },
    channel: { id: 'text-1' },
    options: {
        getString: jest.fn(() => 'Queen'),
        getInteger: jest.fn(() => limit),
        getBoolean: jest.fn(() => null),
    },
    deferReply: jest.fn(async () => undefined),
})

describe('artist command search fallback', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack: jest.fn() },
        })
    })

    it('falls back past an empty Spotify arm instead of reporting "no tracks found"', async () => {
        const queenTracks = [
            createTrack('Bohemian Rhapsody', 'Queen'),
            createTrack('We Will Rock You', 'Queen'),
            createTrack("Don't Stop Me Now", 'Queen'),
        ]
        // Reproduces the reported bug: SpotifyAPI.search() swallows its error
        // and yields an empty result, so the Spotify arm returns zero tracks.
        const search = jest
            .fn()
            .mockResolvedValueOnce({ tracks: [] })
            .mockResolvedValueOnce({ tracks: queenTracks })
        const play = jest.fn(async (..._a: unknown[]) => ({
            track: queenTracks[0],
        }))
        const interaction = createInteraction()

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction,
            }),
        )

        expect(search).toHaveBeenCalledTimes(2)

        // Called first: play() would start the song in the old channel.
        expect(followToVoiceMock).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ id: 'voice-1' }),
        )
        expect(followToVoiceMock.mock.invocationCallOrder[0]).toBeLessThan(
            play.mock.invocationCallOrder[0],
        )
        expect(search.mock.calls[0][1]).toMatchObject({
            searchEngine: 'SPOTIFY_SEARCH',
        })
        expect(search.mock.calls[1][1]).toMatchObject({
            searchEngine: 'YOUTUBE_SEARCH',
        })

        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].title).toBe('🎤 Queen')
        expect(reply.content.embeds[0].description).toContain('**3**')

        // The diagnostics are the point of this change: without them a
        // recurrence is invisible in Loki again.
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Artist search arm returned no tracks',
                data: expect.objectContaining({ engine: 'SPOTIFY_SEARCH' }),
            }),
        )
    })

    describe('HOSTED_YOUTUBE_ENABLED = false (#2475)', () => {
        const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

        beforeEach(() => {
            process.env.HOSTED_YOUTUBE_ENABLED = 'false'
        })

        afterEach(() => {
            if (originalEnv === undefined) {
                delete process.env.HOSTED_YOUTUBE_ENABLED
            } else {
                process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
            }
        })

        it('skips the YouTube arm and falls straight to SoundCloud', async () => {
            const queenTracks = [createTrack('Bohemian Rhapsody', 'Queen')]
            const search = jest
                .fn()
                .mockResolvedValueOnce({ tracks: [] })
                .mockResolvedValueOnce({ tracks: queenTracks })
            const play = jest.fn(async (..._a: unknown[]) => ({
                track: queenTracks[0],
            }))
            const interaction = createInteraction()

            await artistCommand.execute(
                createCommandParams({
                    client: { player: { search, play } },
                    interaction,
                }),
            )

            // Only 2 arms attempted (Spotify, SoundCloud): YouTube skipped.
            expect(search).toHaveBeenCalledTimes(2)
            expect(search.mock.calls[0][1]).toMatchObject({
                searchEngine: 'SPOTIFY_SEARCH',
            })
            expect(search.mock.calls[1][1]).toMatchObject({
                searchEngine: 'SOUNDCLOUD_SEARCH',
            })
            // youtubei's validate() claims any text, so the SoundCloud arm
            // must block it or it searches YouTube instead (#3022).
            expect(
                (search.mock.calls[1][1] as { blockExtractors: string[] })
                    .blockExtractors,
            ).toContain(
                'com.retrouser955.discord-player.discord-player-youtubei',
            )
        })
    })

    it('counts only the tracks left after the ASMR filter (#3001)', async () => {
        const asmr = createTrack('Queen ASMR whispers', 'Queen')
        const addTrack = jest.fn()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack },
        })
        const tracks = [
            createTrack('Bohemian Rhapsody', 'Queen'),
            asmr,
            createTrack('We Will Rock You', 'Queen'),
        ]
        const search = jest.fn().mockResolvedValueOnce({ tracks })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: tracks[0] }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(addTrack).toHaveBeenCalledTimes(1)
        expect(addTrack).not.toHaveBeenCalledWith(asmr)
        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].description).toContain('**2**')
    })

    it('says ASMR is blocked when every track is ASMR (#3001)', async () => {
        const search = jest.fn().mockResolvedValueOnce({
            tracks: [createTrack('Queen ASMR whispers', 'Queen')],
        })
        const play = jest.fn()

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(play).not.toHaveBeenCalled()
        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].description).toContain('ASMR')
    })

    it('keeps only the artist match even when fewer than three tracks match', async () => {
        // Production 2026-08-21: Spotify's results for "queen" included
        // "Queencard" by i-dle. The old `>= 3` threshold dropped the author
        // filter whenever under three tracks matched, so the raw search order
        // was queued and a K-pop track played after Bohemian Rhapsody.
        const search = jest.fn(async () => ({
            tracks: [
                createTrack('Bohemian Rhapsody', 'Queen'),
                createTrack('Queencard', 'i-dle'),
                createTrack('Queen of Hearts', 'Fleetwood Mac'),
                createTrack('Dancing Queen', 'ABBA'),
            ],
        }))
        const addTrack = jest.fn()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack },
        })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        // Only the one Queen track is queued; nothing by i-dle, Fleetwood Mac
        // or ABBA reaches the queue or the first-play slot.
        expect(play.mock.calls[0][1]).toContain('Bohemian%20Rhapsody')
        const queuedAuthors = addTrack.mock.calls.map(
            ([t]) => (t as { author: string }).author,
        )
        expect(queuedAuthors).toEqual([])
    })

    it('does not let a single fuzzy match hijack the queue', async () => {
        // cubic P2 on #2052: wordMatch tokenises the author, so "Prince Royce"
        // matches /artist prince on one token. Trusting one fuzzy hit would
        // confidently queue the wrong artist — the exact case the original
        // >= 3 threshold existed to prevent.
        const search = jest.fn(async () => ({
            tracks: [
                createTrack('Darte un Beso', 'Prince Royce'),
                createTrack('Unrelated', 'Someone Else'),
                createTrack('Another', 'Third Party'),
            ],
        }))
        const addTrack = jest.fn()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack },
        })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))
        const interaction = createInteraction()
        interaction.options.getString = jest.fn(() => 'Prince')

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction,
            }),
        )

        // Guards the fuzzy >= 3 threshold ONLY: one wordMatch does not promote
        // Prince Royce to the artist filter, so byArtist stays empty and the
        // raw results are used. Note what that means here — the raw order still
        // LEADS with Prince Royce, which is played first. This assertion counts
        // queued tracks (the first goes to play(), not addTrack) and does not
        // verify which artist was surfaced. See #2052 for the residual gap.
        expect(addTrack).toHaveBeenCalledTimes(2)
    })

    it('falls back to raw results only when nothing matches the artist', async () => {
        const search = jest.fn(async () => ({
            tracks: [
                createTrack('Some Song', 'Totally Different'),
                createTrack('Another', 'Also Different'),
            ],
        }))
        const addTrack = jest.fn()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack },
        })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        // No author matched, so the raw order is still used rather than
        // reporting nothing — this covers misspellings and odd metadata.
        expect(play).toHaveBeenCalled()
        expect(addTrack).toHaveBeenCalledTimes(1)
    })

    it('plays a Spotify-resolved track with SPOTIFY_SONG', async () => {
        const search = jest.fn(async () => ({
            tracks: [createTrack('Bohemian Rhapsody', 'Queen')],
        }))
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(search).toHaveBeenCalledTimes(1)
        expect(play.mock.calls[0][2]).toMatchObject({
            searchEngine: 'SPOTIFY_SONG',
        })
    })

    it('plays a non-Spotify fallback track with AUTO rather than SPOTIFY_SONG', async () => {
        const search = jest
            .fn()
            .mockResolvedValueOnce({ tracks: [] })
            .mockResolvedValueOnce({
                tracks: [createTrack('We Are The Champions', 'Queen')],
            })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(play.mock.calls[0][2]).toMatchObject({
            searchEngine: 'AUTO',
        })
    })

    it('reports no results only after every arm is exhausted', async () => {
        const search = jest.fn(async () => ({ tracks: [] }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play: jest.fn() } },
                interaction: createInteraction(),
            }),
        )

        expect(search).toHaveBeenCalledTimes(3)
        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].title).toBe('No results')
    })

    it('continues to the next arm when an arm rejects', async () => {
        const search = jest
            .fn()
            .mockRejectedValueOnce(new Error('spotify token dead'))
            .mockResolvedValueOnce({ tracks: [] })
            .mockResolvedValueOnce({
                tracks: [createTrack('Somebody To Love', 'Queen')],
            })
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(search).toHaveBeenCalledTimes(3)
        expect(search.mock.calls[2][1]).toMatchObject({
            searchEngine: 'SOUNDCLOUD_SEARCH',
        })
        expect(play).toHaveBeenCalled()
    })

    it('logs a rejecting arm as thrown, not as an empty result', async () => {
        const search = jest
            .fn()
            .mockRejectedValueOnce(new Error('spotify token dead'))
            .mockResolvedValueOnce({
                tracks: [createTrack('Somebody To Love', 'Queen')],
            })

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play: jest.fn(async () => ({})) } },
                interaction: createInteraction(),
            }),
        )

        const logged = (warnLog as jest.Mock).mock.calls.map(
            ([params]) =>
                params as { message: string; data: { engine: string } },
        )
        const spotifyLogs = logged.filter(
            (l) => l.data.engine === 'SPOTIFY_SEARCH',
        )
        expect(spotifyLogs).toHaveLength(1)
        expect(spotifyLogs[0].message).toBe('Artist search arm threw')
    })

    it('tops up a capped Spotify result via the real search API when limit exceeds the arm cap (#2304)', async () => {
        // The Spotify arm (discord-player-spotify's SpotifyAPI.search())
        // hardcodes limit=10, so a request for 15 tracks would silently cap
        // at 10 without the top-up. 5 of the initial 10 URLs are echoed back
        // by the mocked searchSpotifyTracks response to prove dedup: only
        // the 3 genuinely new URLs should be resolved into playable tracks.
        const initialTracks = Array.from({ length: 10 }, (_, i) =>
            createTrack(
                `Initial ${i}`,
                'Queen',
                `https://open.spotify.com/track/initial-${i}`,
            ),
        )
        const newRefs = Array.from({ length: 3 }, (_, i) => ({
            name: `Extra ${i}`,
            artist: 'Queen',
            url: `https://open.spotify.com/track/extra-${i}`,
        }))
        const echoedRefs = initialTracks.slice(0, 5).map((t) => ({
            name: t.title,
            artist: t.author,
            url: t.url,
        }))
        ;(searchSpotifyTracks as jest.Mock).mockResolvedValue([
            ...echoedRefs,
            ...newRefs,
        ])
        ;(getSpotifyClientToken as jest.Mock).mockResolvedValue('spotify-token')

        const search = jest.fn(
            async (query: string, opts: { searchEngine: string }) => {
                if (
                    query === 'Queen' &&
                    opts.searchEngine === 'SPOTIFY_SEARCH'
                ) {
                    return { tracks: initialTracks }
                }
                if (opts.searchEngine === 'SPOTIFY_SONG') {
                    const ref = newRefs.find((r) => r.url === query)
                    return {
                        tracks: ref
                            ? [createTrack(ref.name, ref.artist, ref.url)]
                            : [],
                    }
                }
                return { tracks: [] }
            },
        )
        const play = jest.fn(async (..._a: unknown[]) => ({
            track: initialTracks[0],
        }))
        const addTrack = jest.fn()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack },
        })

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(15),
            }),
        )

        expect(searchSpotifyTracks).toHaveBeenCalledWith(
            'spotify-token',
            'Queen',
            15,
        )
        // Only the 3 truly-new URLs get resolved — the 5 echoed duplicates
        // are filtered out before any resolve call is made.
        const resolveCalls = search.mock.calls.filter(
            ([, opts]) =>
                (opts as { searchEngine: string }).searchEngine ===
                'SPOTIFY_SONG',
        )
        expect(resolveCalls).toHaveLength(3)

        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].description).toContain('**13**')
    })

    it('does not call the Spotify top-up when the default limit is within the arm cap', async () => {
        // Ten tracks, so the pool DOES reach SPOTIFY_SEARCH_CAP. That leaves
        // `limit > cap` as the only condition holding the top-up back, which
        // is the thing this test exists to cover. With a shorter pool the
        // assertions below would still pass with the limit guard deleted.
        const search = jest.fn(async () => ({
            tracks: Array.from({ length: 10 }, (_, i) =>
                createTrack(`Queen Song ${i + 1}`, 'Queen'),
            ),
        }))
        const play = jest.fn(async (..._a: unknown[]) => ({ track: null }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(getSpotifyClientToken).not.toHaveBeenCalled()
        expect(searchSpotifyTracks).not.toHaveBeenCalled()
    })
})

describe('artist command collaborative limit (#3269)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        ;(resolveGuildQueue as jest.Mock).mockReturnValue({
            queue: { addTrack: jest.fn() },
        })
    })
    afterEach(() => collaborativePlaylistService.clearGuildState('guild-1'))

    it('refuses the artist when the user already used their requests', async () => {
        collaborativePlaylistService.setMode('guild-1', true, 1)
        collaborativePlaylistService.recordContribution('guild-1', 'user-1', 1)
        const search = jest.fn()
        const play = jest.fn()

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(search).not.toHaveBeenCalled()
        expect(play).not.toHaveBeenCalled()
        const reply = (interactionReply as jest.Mock).mock.calls.at(-1)?.[0]
        expect(reply.content.embeds[0].title).toBe('Contribution limit reached')
    })

    it('counts queued artist tracks as one request', async () => {
        collaborativePlaylistService.setMode('guild-1', true, 3)
        const tracks = [
            createTrack('Bohemian Rhapsody', 'Queen'),
            createTrack('We Will Rock You', 'Queen'),
            createTrack("Don't Stop Me Now", 'Queen'),
        ]
        const search = jest.fn(async () => ({ tracks }))
        const play = jest.fn(async () => ({ track: tracks[0] }))

        await artistCommand.execute(
            createCommandParams({
                client: { player: { search, play } },
                interaction: createInteraction(),
            }),
        )

        expect(play).toHaveBeenCalled()
        expect(
            collaborativePlaylistService.getState('guild-1').contributions,
        ).toEqual({ 'user-1': 1 })
    })
})
