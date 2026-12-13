import { partial } from '../../../tests/utils/partial.js'
const warnLogMock = jest.fn()
const requestRecapCardMock = jest.fn()
const renderEnabledMock = jest.fn()
const fetchCoversMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))
jest.mock('../../config/featureFlags', () => ({
    isRecapRenderEnabled: () => renderEnabledMock(),
}))
jest.mock('@lucky/shared/services/render/recapCovers', () => ({
    fetchCovers: (...a: unknown[]) => fetchCoversMock(...a),
    sanitizeCardText: jest.requireActual(
        '@lucky/shared/services/render/recapCovers',
    ).sanitizeCardText,
}))
jest.mock('@lucky/shared/services/render/recapRenderClient', () => ({
    requestRecapCard: (...a: unknown[]) => requestRecapCardMock(...a),
}))

import {
    buildServerPlaylistCardPayload,
    renderServerPlaylistCard,
} from './serverPlaylistCard'

const NOW = new Date('2026-12-05T16:00:00.000Z')
const t = partial((key: string) => key)
const GUILD = { id: 'g1', name: 'Palácio\u202E do Loló' }

function song(i: number, requests: number, likes: number) {
    return {
        title: `Song ${i}`,
        author: `Artist ${i}`,
        requests,
        likes,
        score: requests + 2 * likes,
        thumbnail: i % 2 === 0 ? `https://i.ytimg.com/${i}.jpg` : null,
    }
}

describe('server playlist card', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        renderEnabledMock.mockReturnValue(true)
        fetchCoversMock.mockImplementation(async (urls: (string | null)[]) =>
            urls.map((url) => (url ? `b64:${url}` : null)),
        )
    })

    it('sends the playlist as tracks with requests and likes, covers only for the mosaic', async () => {
        const tracks = [0, 1, 2, 3, 4, 5].map((i) => song(i, i, 6 - i))

        const payload = await buildServerPlaylistCardPayload(
            GUILD,
            tracks,
            t,
            NOW,
        )

        expect(fetchCoversMock).toHaveBeenCalledWith([
            'https://i.ytimg.com/0.jpg',
            null,
            'https://i.ytimg.com/2.jpg',
            null,
        ])
        expect(payload.heading).toBe('music.serverPlaylist.cardHeading')
        expect(payload.from).toBe('2026-11-05T16:00:00.000Z')
        expect(payload.to).toBe(NOW.toISOString())
        expect(payload.topTracks[0]).toEqual({
            title: 'Song 0',
            author: 'Artist 0',
            plays: 0,
            likes: 6,
            cover: 'b64:https://i.ytimg.com/0.jpg',
        })
        expect(payload.topTracks[1]).not.toHaveProperty('cover')
        expect(payload.topTracks[4]).not.toHaveProperty('cover')
        expect(payload.playlist).toEqual({
            name: 'Palácio do Loló',
            kicker: 'music.serverPlaylist.cardKicker',
            stats: [
                { value: '6', label: 'music.serverPlaylist.cardSongs' },
                { value: '15', label: 'music.serverPlaylist.cardRequests' },
                { value: '21', label: 'music.serverPlaylist.cardLikes' },
            ],
            tracksLabel: 'music.serverPlaylist.cardTracks',
        })
    })

    it('shows stored titles without their Markdown escapes', async () => {
        const payload = await buildServerPlaylistCardPayload(
            GUILD,
            [{ ...song(0, 3, 0), title: 'Song \\(Live\\)' }],
            t,
            NOW,
        )

        expect(payload.topTracks[0].title).toBe('Song (Live)')
    })

    it('leaves out a number that is zero', async () => {
        const payload = await buildServerPlaylistCardPayload(
            GUILD,
            [song(0, 3, 0), song(1, 2, 0)],
            t,
            NOW,
        )

        expect(payload.playlist.stats.map((s) => s.label)).toEqual([
            'music.serverPlaylist.cardSongs',
            'music.serverPlaylist.cardRequests',
        ])
    })

    it('returns the rendered jpeg', async () => {
        const jpeg = Buffer.from([0xff, 0xd8, 0xff])
        requestRecapCardMock.mockResolvedValue({ ok: true, jpeg })

        await expect(
            renderServerPlaylistCard(GUILD, [song(0, 3, 1)], t),
        ).resolves.toBe(jpeg)
    })

    it('returns null and logs when the render fails', async () => {
        requestRecapCardMock.mockResolvedValue({ ok: false, reason: 'timeout' })

        await expect(
            renderServerPlaylistCard(GUILD, [song(0, 3, 1)], t),
        ).resolves.toBeNull()
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { guildId: 'g1', reason: 'timeout' },
            }),
        )
    })

    it('returns null without calling the sidecar when rendering is off', async () => {
        renderEnabledMock.mockReturnValue(false)

        await expect(
            renderServerPlaylistCard(GUILD, [song(0, 3, 1)], t),
        ).resolves.toBeNull()
        expect(requestRecapCardMock).not.toHaveBeenCalled()
    })

    it('never throws when building the request fails', async () => {
        fetchCoversMock.mockRejectedValue(new Error('cdn'))

        await expect(
            renderServerPlaylistCard(GUILD, [song(0, 3, 1)], t),
        ).resolves.toBeNull()
        expect(warnLogMock).toHaveBeenCalled()
    })
})
