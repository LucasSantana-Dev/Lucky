import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Player, QueryResolver } from 'discord-player'
import { Client } from 'discord.js'
import { fetch as libraryFetch } from 'undici'
import { useSafeShortLinks } from './shortLinks'

// discord-player expands short links with this fetch. The stub below follows
// the redirect as the real one would, so no test contacts an outside host.
jest.mock('undici', () => ({
    ...jest.requireActual<object>('undici'),
    fetch: jest.fn(),
}))
jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

describe('short links in player.search', () => {
    let hits = 0
    let internal = ''
    let location = ''
    const realFetch = global.fetch
    const botFetch = jest.fn(
        async () => new Response(null, { status: 302, headers: { location } }),
    )
    const server = http.createServer((_req, res) => {
        hits += 1
        res.end()
    })
    let player: Player

    beforeAll(async () => {
        await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
        const { port } = server.address() as AddressInfo
        internal = `http://127.0.0.1:${port}/internal`
        player = new Player(new Client({ intents: [] }))
        useSafeShortLinks()
    })

    beforeEach(() => {
        hits = 0
        botFetch.mockClear()
        global.fetch = botFetch as unknown as typeof fetch
        jest.mocked(libraryFetch).mockReset()
        jest.mocked(libraryFetch).mockImplementation(async () => {
            await realFetch(location)
            return { url: location } as Awaited<ReturnType<typeof libraryFetch>>
        })
    })

    afterAll(async () => {
        global.fetch = realFetch
        server.closeAllConnections()
        server.close()
        await player.destroy()
    })

    it.each([
        'https://spotify.link/abc123',
        'https://on.soundcloud.com/abc123',
    ])('makes no request to where %s redirects internally', async (link) => {
        location = internal

        await player.search(link, { ignoreCache: true })

        expect(hits).toBe(0)
        expect(botFetch).toHaveBeenCalledTimes(1)
        expect(botFetch).toHaveBeenCalledWith(
            link,
            expect.objectContaining({ redirect: 'manual' }),
        )
    })

    it('still expands a Spotify short link to open.spotify.com', async () => {
        location = 'https://open.spotify.com/track/abc123'
        jest.mocked(libraryFetch).mockResolvedValue({
            url: 'https://spotify.link/abc123',
        } as Awaited<ReturnType<typeof libraryFetch>>)

        await expect(
            QueryResolver.preResolve('https://spotify.link/abc123'),
        ).resolves.toBe('https://open.spotify.com/track/abc123')
    })
})
