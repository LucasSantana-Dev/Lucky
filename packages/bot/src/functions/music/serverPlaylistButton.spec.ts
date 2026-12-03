import { MessageFlags } from 'discord.js'

const errorLogMock = jest.fn()
const telemetryLogMock = jest.fn()
const getServerPlaylistMock = jest.fn()
const findMixTracksMock = jest.fn()
const playMixMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, opts?: object) =>
        opts ? `${key} ${JSON.stringify(opts)}` : key,
}))
jest.mock('../../services/serverPlaylist/serverPlaylist', () => ({
    getServerPlaylist: (...a: unknown[]) => getServerPlaylistMock(...a),
}))
jest.mock('../../services/serverPlaylist/serverPlaylistOffer', () => ({
    OFFER_TTL_MS: 15 * 60 * 1000,
}))
jest.mock('./recapMixButton', () => ({
    findMixTracks: (...a: unknown[]) => findMixTracksMock(...a),
    playMix: (...a: unknown[]) => playMixMock(...a),
}))

import { handleServerPlaylistButton, shuffled } from './serverPlaylistButton'

function interactionFor({
    inVoice = true,
    botChannel = null as string | null,
    ageMs = 1000,
    messageId = 'm1',
} = {}) {
    const followUp = jest.fn().mockResolvedValue(undefined)
    const edit = jest.fn().mockResolvedValue(undefined)
    const interaction = {
        guildId: 'g1',
        client: {},
        guild: { members: { me: { voice: { channelId: botChannel } } } },
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp,
        member: { voice: { channel: inVoice ? { id: 'vc1' } : null } },
        message: { id: messageId, createdTimestamp: Date.now() - ageMs, edit },
    }
    return { interaction: interaction as never, followUp, edit }
}

const PLAYLIST = [
    { title: 'A', author: 'x', requests: 3, likes: 0, score: 3 },
    { title: 'B', author: 'y', requests: 2, likes: 1, score: 4 },
]

describe('handleServerPlaylistButton', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getServerPlaylistMock.mockResolvedValue(PLAYLIST)
        findMixTracksMock.mockResolvedValue([{ id: 't1' }, { id: 't2' }])
        playMixMock.mockResolvedValue(2)
    })

    it('plays every favorite, removes the button and confirms privately', async () => {
        const { interaction, followUp, edit } = interactionFor()

        await handleServerPlaylistButton(interaction)

        const [, , searched, max] = findMixTracksMock.mock.calls[0]
        expect(searched).toEqual(expect.arrayContaining(PLAYLIST))
        expect(searched).toHaveLength(PLAYLIST.length)
        expect(max).toBe(2)
        expect(getServerPlaylistMock).toHaveBeenCalledWith('g1')
        expect(edit).toHaveBeenCalledWith({ components: [] })
        expect(followUp).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.queued {"count":2}',
            flags: MessageFlags.Ephemeral,
        })
        expect(telemetryLogMock).toHaveBeenCalledWith('server_playlist', {
            guildId: 'g1',
            kind: 'played',
        })
    })

    it('asks the clicker to join voice first', async () => {
        const { interaction, followUp } = interactionFor({ inVoice: false })

        await handleServerPlaylistButton(interaction)

        expect(followUp).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noVoice',
            flags: MessageFlags.Ephemeral,
        })
        expect(playMixMock).not.toHaveBeenCalled()
    })

    it('says so when no song could be found', async () => {
        findMixTracksMock.mockResolvedValue([])
        const { interaction, followUp, edit } = interactionFor()

        await handleServerPlaylistButton(interaction)

        expect(followUp).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noTracks',
            flags: MessageFlags.Ephemeral,
        })
        expect(edit).not.toHaveBeenCalled()
    })

    it('keeps the button when playing fails', async () => {
        playMixMock.mockRejectedValue(new Error('voice'))
        const { interaction, followUp, edit } = interactionFor()

        await handleServerPlaylistButton(interaction)

        expect(followUp).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.failed',
            flags: MessageFlags.Ephemeral,
        })
        expect(edit).not.toHaveBeenCalled()
        expect(errorLogMock).toHaveBeenCalled()
    })
})

describe('handleServerPlaylistButton guards', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getServerPlaylistMock.mockResolvedValue(PLAYLIST)
        findMixTracksMock.mockResolvedValue([{ id: 't1' }])
        playMixMock.mockResolvedValue(1)
    })

    it('expires an offer older than 15 minutes, even after a restart', async () => {
        const { interaction, followUp, edit } = interactionFor({
            ageMs: 15 * 60 * 1000,
        })

        await handleServerPlaylistButton(interaction)

        expect(edit).toHaveBeenCalledWith({ components: [] })
        expect(followUp.mock.calls[0][0].content).toBe(
            'music.serverPlaylist.expired',
        )
        expect(playMixMock).not.toHaveBeenCalled()
    })

    it('does not pull the bot out of another voice channel', async () => {
        const { interaction, followUp } = interactionFor({ botChannel: 'vc2' })

        await handleServerPlaylistButton(interaction)

        expect(followUp.mock.calls[0][0].content).toBe(
            'music.serverPlaylist.busy',
        )
        expect(playMixMock).not.toHaveBeenCalled()
    })

    it('queues the list once when the button is clicked twice at the same time', async () => {
        const first = interactionFor({ messageId: 'm9' })
        const second = interactionFor({ messageId: 'm9' })

        await Promise.all([
            handleServerPlaylistButton(first.interaction),
            handleServerPlaylistButton(second.interaction),
        ])

        expect(playMixMock).toHaveBeenCalledTimes(1)
    })
})

describe('shuffled', () => {
    it('returns a permutation and leaves the input untouched', () => {
        const input = [1, 2, 3, 4]
        const output = shuffled(input, () => 0)
        expect(output).toEqual([2, 3, 4, 1])
        expect(input).toEqual([1, 2, 3, 4])
    })
})
