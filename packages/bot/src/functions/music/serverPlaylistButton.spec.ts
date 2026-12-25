import { partial } from '../../../tests/utils/partial.js'
import { MessageFlags } from 'discord.js'

const errorLogMock = jest.fn()
const telemetryLogMock = jest.fn()
const getServerPlaylistMock = jest.fn()
const findMixTracksMock = jest.fn()
const playMixMock = jest.fn()
const addTrackMock = jest.fn()
const resolveGuildQueueMock = jest.fn()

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
    SERVER_PLAYLIST_SHUFFLE_BUTTON_ID: 'server_playlist:shuffle',
}))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('./recapMixButton', () => ({
    findMixTracks: (...a: unknown[]) => findMixTracksMock(...a),
    playMix: (...a: unknown[]) => playMixMock(...a),
}))

import { handleServerPlaylistButton } from './serverPlaylistButton'
import { shuffled } from '../../utils/general/shuffled'

function interactionFor({
    inVoice = true,
    botChannel = null as string | null,
    ageMs = 1000,
    messageId = 'm1',
    customId = 'server_playlist',
} = {}) {
    const followUp = jest.fn().mockResolvedValue(undefined)
    const edit = jest.fn().mockResolvedValue(undefined)
    const interaction = {
        guildId: 'g1',
        customId,
        user: { id: 'u1' },
        client: {},
        guild: { members: { me: { voice: { channelId: botChannel } } } },
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp,
        member: { voice: { channel: inVoice ? { id: 'vc1' } : null } },
        message: { id: messageId, createdTimestamp: Date.now() - ageMs, edit },
    }
    return {
        interaction: partial(interaction),
        followUp,
        edit,
    }
}

const PLAYLIST = [
    { title: 'A', author: 'x', requests: 3, likes: 0, score: 3 },
    { title: 'B', author: 'y', requests: 2, likes: 1, score: 4 },
    { title: 'C', author: 'z', requests: 2, likes: 0, score: 2 },
]

/** One search hit per song, named after it; `missing` titles find nothing. */
function searchFinds(...missing: string[]) {
    findMixTracksMock.mockImplementation(
        async (
            _c: unknown,
            _i: unknown,
            songs: { title: string }[],
            max: number,
        ) =>
            songs
                .slice(0, max)
                .filter((song) => !missing.includes(song.title))
                .map((song) => ({ id: song.title })),
    )
}

describe('handleServerPlaylistButton', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getServerPlaylistMock.mockResolvedValue(PLAYLIST)
        searchFinds()
        playMixMock.mockResolvedValue(1)
        resolveGuildQueueMock.mockReturnValue({
            queue: { addTrack: addTrackMock },
        })
    })

    it('starts the first song at once, then queues the rest in the listed order', async () => {
        const { interaction, followUp, edit } = interactionFor()

        await handleServerPlaylistButton(interaction)

        expect(getServerPlaylistMock).toHaveBeenCalledWith('g1')
        // One search for the first song, playback, then one for the rest.
        expect(findMixTracksMock.mock.calls.map((c) => c[2].length)).toEqual([
            1, 2,
        ])
        expect(playMixMock.mock.invocationCallOrder[0]).toBeLessThan(
            findMixTracksMock.mock.invocationCallOrder[1],
        )
        const [, , , played] = playMixMock.mock.calls[0]
        expect(played).toEqual([{ id: 'A' }])
        expect(addTrackMock.mock.calls.map((c) => c[0].id)).toEqual(['B', 'C'])
        expect(addTrackMock.mock.calls[0][0].requestedBy).toEqual({ id: 'u1' })
        expect(resolveGuildQueueMock).toHaveBeenCalledWith({}, 'g1')
        expect(edit).toHaveBeenCalledWith({ components: [] })
        expect(followUp).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.queued {"count":3}',
            flags: MessageFlags.Ephemeral,
        })
        expect(telemetryLogMock).toHaveBeenCalledWith('server_playlist', {
            guildId: 'g1',
            kind: 'played',
            order: 'ranked',
            queued: '3',
        })
    })

    it('starts with the next song when the first one is not found', async () => {
        searchFinds('A')
        const { interaction } = interactionFor()

        await handleServerPlaylistButton(interaction)

        expect(playMixMock.mock.calls[0][3]).toEqual([{ id: 'B' }])
        expect(addTrackMock.mock.calls.map((c) => c[0].id)).toEqual(['C'])
    })

    it('plays the same songs shuffled from the shuffle button', async () => {
        // random() = 0 moves each last item to the front: A,B,C becomes B,C,A.
        const random = jest.spyOn(Math, 'random').mockReturnValue(0)
        const { interaction } = interactionFor({
            customId: 'server_playlist:shuffle',
        })

        await handleServerPlaylistButton(interaction)
        random.mockRestore()

        const ids = [
            ...playMixMock.mock.calls[0][3],
            ...addTrackMock.mock.calls.map((c) => c[0]),
        ].map((t: { id: string }) => t.id)
        expect(ids).toEqual(['B', 'C', 'A'])
        expect(telemetryLogMock).toHaveBeenCalledWith(
            'server_playlist',
            expect.objectContaining({ order: 'shuffled' }),
        )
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
        searchFinds()
        playMixMock.mockResolvedValue(1)
        resolveGuildQueueMock.mockReturnValue({
            queue: { addTrack: addTrackMock },
        })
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
