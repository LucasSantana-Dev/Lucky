const mockIsEnabled = jest.fn()
const mockReadSongDna = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: {
        isEnabled: (...args: unknown[]) => mockIsEnabled(...args),
    },
}))
jest.mock('@lucky/shared/utils', () => ({ warnLog: jest.fn() }))
jest.mock('../../services/songDna/geniusSongDna', () => ({
    readSongDna: (...args: unknown[]) => mockReadSongDna(...args),
}))

import type { TFunction } from 'i18next'
import { resetSongDnaToggleCache, songDnaLine } from './songDnaLine'

const t = ((key: string, vars: { song: string }) =>
    `${key}:${vars.song}`) as unknown as TFunction
const track = { title: 'Hollaback Girl', author: 'Gwen Stefani' }

describe('songDnaLine', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetSongDnaToggleCache()
    })

    it('is empty and skips Genius while SONG_DNA is off for the guild', async () => {
        mockIsEnabled.mockResolvedValue(false)

        await expect(songDnaLine('g1', track, t, jest.fn())).resolves.toBe('')
        expect(mockIsEnabled).toHaveBeenCalledWith('SONG_DNA', {
            guildId: 'g1',
        })
        expect(mockReadSongDna).not.toHaveBeenCalled()
    })

    it('renders the link with Genius credit when one is cached', async () => {
        mockIsEnabled.mockResolvedValue(true)
        mockReadSongDna.mockReturnValue({
            state: 'ready',
            link: {
                kind: 'samples',
                title: 'Double Dutch Bus',
                artist: 'Frankie Smith',
                url: 'https://genius.com/d',
            },
        })

        await expect(songDnaLine('g1', track, t, jest.fn())).resolves.toBe(
            '\n-# 🧬 music.songDna.samples:Double Dutch Bus (Frankie Smith) · [Genius](<https://genius.com/d>)',
        )
    })

    it('is empty while the lookup runs and redraws when it finds a link', async () => {
        mockIsEnabled.mockResolvedValue(true)
        mockReadSongDna.mockReturnValue({ state: 'pending' })
        const onFound = jest.fn()

        await expect(songDnaLine('g1', track, t, onFound)).resolves.toBe('')
        const onReady = mockReadSongDna.mock.calls[0][2] as () => void
        onReady()
        expect(onFound).toHaveBeenCalledTimes(1)
    })

    it('stays empty when the toggle check fails', async () => {
        mockIsEnabled.mockRejectedValue(new Error('db down'))

        await expect(songDnaLine('g1', track, t, jest.fn())).resolves.toBe('')
        expect(mockReadSongDna).not.toHaveBeenCalled()
    })

    it('reads the toggle once per guild while it is cached', async () => {
        mockIsEnabled.mockResolvedValue(false)

        await songDnaLine('g1', track, t, jest.fn())
        await songDnaLine('g1', track, t, jest.fn())

        expect(mockIsEnabled).toHaveBeenCalledTimes(1)
    })
})
