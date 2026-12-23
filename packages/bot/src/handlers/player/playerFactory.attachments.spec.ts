import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Player } from 'discord-player'
import { Client } from 'discord.js'
import { GuardedAttachmentExtractor } from './guardedAttachmentExtractor'
import { registerRemainingExtractors } from './playerFactory'

// ESM only, and Jest cannot require it. The extractor uses it for local files.
jest.mock('file-type', () => ({ fromFile: jest.fn() }))
jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))
// Not used by the registration under test, and they load the database.
jest.mock('./resilientStreamBridge', () => ({}))
jest.mock('./soundcloudMatcher', () => ({}))
jest.mock('./spotifyIsrc', () => ({}))
jest.mock('./prewarmIdentity', () => ({}))
jest.mock('./queueLogContext', () => ({}))
jest.mock('./youtubeSearchGuard', () => ({}))
jest.mock('./youtubePlaylistDetails', () => ({}))

describe('attachment links as registered by playerFactory', () => {
    let hits = 0
    const server = http.createServer((_req, res) => {
        hits += 1
        res.writeHead(200, { 'content-type': 'audio/mpeg' })
        res.end()
    })
    let player: Player

    beforeAll(async () => {
        await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
        player = new Player(new Client({ intents: [] }))
    })

    afterAll(async () => {
        server.close()
        await player.destroy()
    })

    it('uses the guarded extractor with its default address policy', async () => {
        const register = jest
            .spyOn(player.extractors, 'register')
            .mockResolvedValue(null)

        await registerRemainingExtractors(player)
        const registrations = register.mock.calls.slice()
        register.mockRestore()

        expect(registrations.at(-1)).toEqual([GuardedAttachmentExtractor, {}])
        const registered = await player.extractors.register(
            GuardedAttachmentExtractor,
            {},
        )
        const { port } = server.address() as AddressInfo
        const result = await player.search(`http://127.0.0.1:${port}/a.mp3`, {
            ignoreCache: true,
        })
        expect(registered?.identifier).toBe(
            'com.discord-player.attachmentextractor',
        )
        expect(result.tracks.map((track) => track.url)).toEqual([])
        expect(hits).toBe(0)
    })
})
