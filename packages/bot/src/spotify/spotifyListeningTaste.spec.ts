const getByDiscordIdMock = jest.fn()
const getValidAccessTokenMock = jest.fn()
const isSpotifyBlockedMock = jest.fn(() => false)
const isSpotifyIntegrationEnabledMock = jest.fn(async () => true)

jest.mock('@lucky/shared/services', () => ({
    isSpotifyIntegrationEnabled: () => isSpotifyIntegrationEnabledMock(),
    spotifyLinkService: {
        getByDiscordId: (...args: unknown[]) => getByDiscordIdMock(...args),
        getValidAccessToken: (...args: unknown[]) =>
            getValidAccessTokenMock(...args),
    },
}))

jest.mock('@lucky/shared/utils/spotify/spotifyGate', () => ({
    isSpotifyBlocked: () => isSpotifyBlockedMock(),
    withLowSpotifyPriority: <T>(fn: () => Promise<T>) => fn(),
}))

jest.mock('@lucky/shared/utils/error', () => ({ logAndSwallow: jest.fn() }))
jest.mock('@lucky/shared/utils/general/log', () => ({ debugLog: jest.fn() }))

import {
    __resetSpotifyListeningTasteForTests,
    getSpotifyListeningTaste,
    spotifyTasteOfMembers,
} from './spotifyListeningTaste'

type Route = (url: string) => { status: number; body?: unknown }

function json(status: number, body?: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        body: { cancel: async () => undefined },
    } as unknown as Response
}

function serve(route: Route): jest.Mock {
    const fetchMock = jest.fn(async (url: string) => {
        const { status, body } = route(url)
        return json(status, body)
    })
    global.fetch = fetchMock as unknown as typeof fetch
    return fetchMock
}

const fullAccount: Route = (url) => {
    if (url.includes('/me/top/artists')) {
        return {
            status: 200,
            body: { items: [{ name: 'Djavan' }, { name: '' }] },
        }
    }
    if (url.includes('/me/playlists')) {
        return {
            status: 200,
            body: {
                items: [
                    { id: 'p1', tracks: { total: 120 } },
                    { id: 'empty', tracks: { total: 0 } },
                ],
            },
        }
    }
    if (url.includes('/playlists/p1/tracks')) {
        return {
            status: 200,
            body: {
                items: [
                    {
                        track: {
                            artists: [{ name: 'Liniker' }, { name: 'Djavan' }],
                        },
                    },
                    { track: null },
                    { track: { artists: [{ name: 'Gal Costa' }] } },
                ],
            },
        }
    }
    return { status: 404 }
}

describe('getSpotifyListeningTaste', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        __resetSpotifyListeningTasteForTests()
        isSpotifyBlockedMock.mockReturnValue(false)
        getByDiscordIdMock.mockResolvedValue({ refreshToken: 'refresh-1' })
        getValidAccessTokenMock.mockResolvedValue('token')
    })

    it('reads top artists and the latest songs of recent playlists', async () => {
        const fetchMock = serve(fullAccount)

        const taste = await getSpotifyListeningTaste('u1')

        expect(taste).toEqual({
            topArtists: ['Djavan'],
            playlistArtists: ['Liniker', 'Gal Costa'],
            playlistsAllowed: true,
        })
        const urls = fetchMock.mock.calls.map(([url]) => String(url))
        expect(urls).toHaveLength(3)
        // The last 50 songs: the most recently added ones.
        expect(urls[2]).toContain('/playlists/p1/tracks?offset=70&limit=50')
    })

    it('caches per link and reads again after the person links again', async () => {
        const fetchMock = serve(fullAccount)
        await getSpotifyListeningTaste('u1')
        await getSpotifyListeningTaste('u1')
        expect(fetchMock).toHaveBeenCalledTimes(3)

        getByDiscordIdMock.mockResolvedValue({ refreshToken: 'refresh-2' })
        await getSpotifyListeningTaste('u1')
        expect(fetchMock).toHaveBeenCalledTimes(6)
    })

    it('marks a link without playlist access', async () => {
        serve((url) =>
            url.includes('/me/playlists') ? { status: 403 } : fullAccount(url),
        )
        const taste = await getSpotifyListeningTaste('u1')
        expect(taste?.playlistsAllowed).toBe(false)
        expect(taste?.topArtists).toEqual(['Djavan'])
    })

    it('is null without a link or while Spotify blocks the bot', async () => {
        const fetchMock = serve(fullAccount)
        getByDiscordIdMock.mockResolvedValueOnce(null)
        expect(await getSpotifyListeningTaste('u1')).toBeNull()

        isSpotifyBlockedMock.mockReturnValue(true)
        expect(await getSpotifyListeningTaste('u1')).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('never throws when the read fails', async () => {
        global.fetch = jest.fn(async () => {
            throw new Error('network')
        }) as unknown as typeof fetch
        expect(await getSpotifyListeningTaste('u1')).toBeNull()
    })

    it('shares one read between callers at the same time', async () => {
        const fetchMock = serve(fullAccount)
        await Promise.all([
            getSpotifyListeningTaste('u1'),
            getSpotifyListeningTaste('u1'),
        ])
        expect(fetchMock).toHaveBeenCalledTimes(3)
    })
})

describe('spotifyTasteOfMembers', () => {
    beforeEach(() => {
        __resetSpotifyListeningTasteForTests()
        getValidAccessTokenMock.mockResolvedValue('token')
        isSpotifyBlockedMock.mockReturnValue(false)
        isSpotifyIntegrationEnabledMock.mockResolvedValue(true)
    })

    it('reads nobody while the Spotify integration is off', async () => {
        isSpotifyIntegrationEnabledMock.mockResolvedValue(false)
        serve(fullAccount)
        getByDiscordIdMock.mockResolvedValue({ refreshToken: 'r' })
        await expect(spotifyTasteOfMembers(['linked'], 1000)).resolves.toEqual(
            [],
        )
        expect(getByDiscordIdMock).not.toHaveBeenCalled()
    })

    it('keeps the linked members and skips the others', async () => {
        serve(fullAccount)
        getByDiscordIdMock.mockImplementation(async (id: string) =>
            id === 'linked' ? { refreshToken: 'r' } : null,
        )
        const tastes = await spotifyTasteOfMembers(
            ['linked', 'other', ''],
            1000,
        )
        expect(tastes).toHaveLength(1)
    })

    it('stops waiting after the limit', async () => {
        jest.useFakeTimers()
        getByDiscordIdMock.mockImplementation(
            () => new Promise(() => undefined),
        )
        const pending = spotifyTasteOfMembers(['slow'], 1500)
        await jest.advanceTimersByTimeAsync(1500)
        await expect(pending).resolves.toEqual([])
        jest.useRealTimers()
    })
})
