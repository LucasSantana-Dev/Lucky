import { partial } from '../../../tests/utils/partial.js'
import { MessageFlags } from 'discord.js'

const telemetryLogMock = jest.fn()
const findMixTracksMock = jest.fn()
const playMixMock = jest.fn()
const addTrackMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    telemetryLog: (...a: unknown[]) => telemetryLogMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, opts?: object) =>
        opts ? `${key} ${JSON.stringify(opts)}` : key,
}))
jest.mock('../../services/christmasMix/christmasMix', () => ({
    CHRISTMAS_MIX_BUTTON_PREFIX: 'christmas_mix:',
    CHRISTMAS_MIX_TRACKS: {
        en: [
            { title: 'en1', author: 'a' },
            { title: 'en2', author: 'a' },
        ],
        es: [
            { title: 'es1', author: 'a' },
            { title: 'es2', author: 'a' },
        ],
    },
}))
jest.mock('../../services/serverPlaylist/serverPlaylist', () => ({
    getServerPlaylist: jest.fn(),
}))
jest.mock('../../services/serverPlaylist/serverPlaylistOffer', () => ({
    OFFER_TTL_MS: 15 * 60 * 1000,
    SERVER_PLAYLIST_SHUFFLE_BUTTON_ID: 'server_playlist:shuffle',
}))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: () => ({ queue: { addTrack: addTrackMock } }),
}))
jest.mock('./recapMixButton', () => ({
    findMixTracks: (...a: unknown[]) => findMixTracksMock(...a),
    playMix: (...a: unknown[]) => playMixMock(...a),
}))

import { handleChristmasMixButton } from './christmasMixButton'

function interactionFor({
    customId = 'christmas_mix:es',
    inVoice = true,
    botChannel = null as string | null,
    ageMs = 1000,
    messageId = 'm1',
} = {}) {
    const followUp = jest.fn().mockResolvedValue(undefined)
    const edit = jest.fn().mockResolvedValue(undefined)
    const interaction = partial({
        guildId: 'g1',
        customId,
        user: { id: 'u1' },
        client: {},
        guild: { members: { me: { voice: { channelId: botChannel } } } },
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp,
        member: { voice: { channel: inVoice ? { id: 'vc1' } : null } },
        message: { id: messageId, createdTimestamp: Date.now() - ageMs, edit },
    })
    return { interaction, followUp, edit }
}

const played = () =>
    [...playMixMock.mock.calls[0][3], ...addTrackMock.mock.calls.flat()].map(
        (t: { id: string }) => t.id,
    )

beforeEach(() => {
    jest.clearAllMocks()
    playMixMock.mockResolvedValue(1)
    findMixTracksMock.mockImplementation(
        async (
            _c: unknown,
            _i: unknown,
            songs: { title: string }[],
            max: number,
        ) => songs.slice(0, max).map((song) => ({ id: song.title })),
    )
})

describe('handleChristmasMixButton', () => {
    it("plays the list of the id's language and removes the button", async () => {
        const { interaction, followUp, edit } = interactionFor()

        await handleChristmasMixButton(interaction)

        expect(played()).toEqual(['es1', 'es2'])
        expect(edit).toHaveBeenCalledWith({ components: [] })
        expect(followUp).toHaveBeenCalledWith({
            content: 'music.christmasMix.queued {"count":2}',
            flags: MessageFlags.Ephemeral,
        })
        expect(telemetryLogMock.mock.calls).toEqual([
            [
                'christmas_mix',
                { guildId: 'g1', kind: 'clicked', language: 'es' },
            ],
            [
                'christmas_mix',
                { guildId: 'g1', kind: 'played', language: 'es', queued: '2' },
            ],
        ])
    })

    it('falls back to English on an unknown suffix', async () => {
        const { interaction } = interactionFor({
            customId: 'christmas_mix:xx',
        })

        await handleChristmasMixButton(interaction)

        expect(played()).toEqual(['en1', 'en2'])
    })

    it('plays once on a double click', async () => {
        await Promise.all([
            handleChristmasMixButton(interactionFor().interaction),
            handleChristmasMixButton(interactionFor().interaction),
        ])

        expect(playMixMock).toHaveBeenCalledTimes(1)
    })

    it.each([
        ['music.serverPlaylist.noVoice', { inVoice: false }],
        ['music.serverPlaylist.expired', { ageMs: 15 * 60 * 1000 }],
        ['music.serverPlaylist.busy', { botChannel: 'vc2' }],
    ])('answers %s, counts the click and plays nothing', async (key, opts) => {
        const { interaction, followUp } = interactionFor(opts)

        await handleChristmasMixButton(interaction)

        expect(followUp.mock.calls[0][0].content).toBe(key)
        expect(playMixMock).not.toHaveBeenCalled()
        expect(telemetryLogMock).toHaveBeenCalledWith(
            'christmas_mix',
            expect.objectContaining({ kind: 'clicked' }),
        )
    })

    it.each([
        ['noTracks', () => findMixTracksMock.mockResolvedValue([])],
        ['failed', () => playMixMock.mockRejectedValue(new Error('voice'))],
    ])('answers its own %s text and keeps the button', async (key, arrange) => {
        arrange()
        const { interaction, followUp, edit } = interactionFor()

        await handleChristmasMixButton(interaction)

        expect(followUp.mock.calls[0][0].content).toBe(
            `music.christmasMix.${key}`,
        )
        expect(edit).not.toHaveBeenCalled()
    })
})
