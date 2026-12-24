import { QueryType } from 'discord-player'
import type { GuildQueue, Track } from 'discord-player'

const findDeezerMatchMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLogMock(...args),
    infoLog: jest.fn(),
    debugLog: jest.fn(),
}))

jest.mock('@lucky/shared/services', () => ({
    lastFmLinkService: { getByDiscordId: jest.fn() },
}))

jest.mock(
    '../../../functions/music/commands/play/handlers/deezerCatalogMatch',
    () => ({
        ...jest.requireActual(
            '../../../functions/music/commands/play/handlers/deezerCatalogMatch',
        ),
        findDeezerMatchInBackground: (...args: unknown[]) =>
            findDeezerMatchMock(...args),
    }),
)

import { resetSpotifySearchTracking, searchLastFmQuery } from './lastFmSeeder'
import {
    YOUTUBE_ARM_TIMEOUT_MS,
    YOUTUBE_STALL_COOLDOWN_MS,
    YOUTUBE_STALL_THRESHOLD,
    isYoutubeSearchStalled,
    recordYoutubeSearch,
    resetYoutubeSearchBreakerForTests,
} from './youtubeSearchBreaker'
import { TimeoutError } from '@lucky/shared/utils/async'

const NO_SPOTIFY = { remaining: 0 }

function upload(title: string, author: string, durationMS = 200_000): Track {
    const track: any = { title, author, durationMS, metadata: null }
    track.url = `https://example.com/${encodeURIComponent(title)}`
    track.setMetadata = jest.fn()
    return track as Track
}

/** YouTube never answers; SoundCloud answers with `onSoundcloud`. */
function silentYoutube(onSoundcloud: Track[]) {
    const search = jest.fn(
        (_query: string, options: { searchEngine: QueryType }) =>
            options.searchEngine === QueryType.SOUNDCLOUD_SEARCH
                ? Promise.resolve({ tracks: onSoundcloud })
                : new Promise(() => {}),
    )
    const queue = {
        player: { search },
        metadata: { vcMemberIds: [] },
        guild: { id: 'guild-1' },
    } as unknown as GuildQueue
    const engines = () => search.mock.calls.map((c) => c[1].searchEngine)
    return { queue, engines }
}

const stall = () => recordYoutubeSearch(new TimeoutError('search', 1))

describe('autoplay search while YouTube does not answer', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        findDeezerMatchMock.mockResolvedValue(null)
        resetSpotifySearchTracking()
        resetYoutubeSearchBreakerForTests()
        delete process.env.HOSTED_YOUTUBE_ENABLED
    })

    afterEach(() => jest.useRealTimers())

    afterAll(() => {
        if (originalEnv === undefined) delete process.env.HOSTED_YOUTUBE_ENABLED
        else process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
    })

    it('finds the song on SoundCloud once YouTube was silent for 2 s', async () => {
        const hit = upload('Clush', 'Isles & Glaciers')
        const { queue, engines } = silentYoutube([hit])

        const found = searchLastFmQuery(queue, 'Clush', null, NO_SPOTIFY)
        await jest.advanceTimersByTimeAsync(YOUTUBE_ARM_TIMEOUT_MS)

        await expect(found).resolves.toEqual([hit])
        expect(engines()).toEqual([
            QueryType.YOUTUBE_SEARCH,
            QueryType.SOUNDCLOUD_SEARCH,
        ])
    })

    it('does not wait for YouTube twice when the Deezer arm was silent', async () => {
        findDeezerMatchMock.mockResolvedValue({
            title: 'Vampira',
            artist: 'Matuê',
            durationMs: 200_000,
        })
        const hit = upload('Vampira', 'Matuê')
        const { queue, engines } = silentYoutube([hit])

        const found = searchLastFmQuery(queue, 'Vampira', null, NO_SPOTIFY)
        await jest.advanceTimersByTimeAsync(YOUTUBE_ARM_TIMEOUT_MS)

        await expect(found).resolves.toEqual([hit])
        expect(engines()).toEqual([
            QueryType.YOUTUBE_SEARCH,
            QueryType.SOUNDCLOUD_SEARCH,
        ])
    })

    it('leaves 30 s SoundCloud previews out', async () => {
        const preview = upload('Clush', 'Isles & Glaciers', 30_000)
        const full = upload('Clush', 'Isles & Glaciers')
        const { queue } = silentYoutube([preview, full])
        for (let i = 0; i < YOUTUBE_STALL_THRESHOLD; i++) stall()

        await expect(
            searchLastFmQuery(queue, 'Clush', null, NO_SPOTIFY),
        ).resolves.toEqual([full])
    })

    it('stops asking YouTube after three silent searches, then tries it again', async () => {
        const { queue, engines } = silentYoutube([upload('a', 'b')])
        for (let i = 0; i < YOUTUBE_STALL_THRESHOLD - 1; i++) stall()
        expect(isYoutubeSearchStalled()).toBe(false)
        stall()
        expect(isYoutubeSearchStalled()).toBe(true)
        expect(warnLogMock).toHaveBeenCalledTimes(1)

        await searchLastFmQuery(queue, 'q', null, NO_SPOTIFY)
        expect(engines()).toEqual([QueryType.SOUNDCLOUD_SEARCH])

        jest.advanceTimersByTime(YOUTUBE_STALL_COOLDOWN_MS)
        expect(isYoutubeSearchStalled()).toBe(false)
        stall()
        expect(isYoutubeSearchStalled()).toBe(true)
    })

    it('an empty result does not count as an answer from YouTube', async () => {
        const queue = {
            player: { search: jest.fn().mockResolvedValue({ tracks: [] }) },
            metadata: { vcMemberIds: [] },
            guild: { id: 'guild-1' },
        } as unknown as GuildQueue
        for (let i = 0; i < YOUTUBE_STALL_THRESHOLD - 1; i++) stall()
        await searchLastFmQuery(queue, 'q', null, NO_SPOTIFY)
        stall()
        expect(isYoutubeSearchStalled()).toBe(true)
    })

    it('an answer or an error from YouTube clears the count', () => {
        stall()
        stall()
        recordYoutubeSearch()
        stall()
        stall()
        recordYoutubeSearch(new Error('500'))
        stall()
        stall()
        expect(isYoutubeSearchStalled()).toBe(false)
    })
})
