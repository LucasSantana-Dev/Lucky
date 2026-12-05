const errorLogMock = jest.fn()
const getServerPlaylistMock = jest.fn()
const startServerPlaylistMock = jest.fn()
const buildMessageMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('../../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, opts?: object) =>
        opts ? `${key} ${JSON.stringify(opts)}` : key,
}))
jest.mock('../../../../services/serverPlaylist/serverPlaylist', () => ({
    getServerPlaylist: (...a: unknown[]) => getServerPlaylistMock(...a),
}))
jest.mock('../../../../services/serverPlaylist/serverPlaylistOffer', () => ({
    MIN_PLAYLIST_TRACKS: 5,
    buildServerPlaylistMessage: (...a: unknown[]) => buildMessageMock(...a),
}))
jest.mock('../../serverPlaylistButton', () => ({
    startServerPlaylist: (...a: unknown[]) => startServerPlaylistMock(...a),
}))

import {
    playServerPlaylistFromCommand,
    resetServerPlaylistChoices,
    SERVER_PLAYLIST_QUERY,
    serverPlaylistChoice,
} from './serverPlaylistPlay'

const t = ((key: string, opts?: { count?: number }) =>
    key === 'music.serverPlaylist.choiceMatch'
        ? 'playlist do servidor'
        : opts
          ? `${key} ${JSON.stringify(opts)}`
          : key) as never

function songs(n: number) {
    return Array.from({ length: n }, (_, i) => ({ title: `S${i}` }))
}

describe('serverPlaylistChoice', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        resetServerPlaylistChoices()
        getServerPlaylistMock.mockResolvedValue(songs(8))
    })

    it.each(['', 'play', 'Servidor', 'PLAYLIST DO SERV'])(
        'offers the playlist for %p',
        async (typed) => {
            await expect(serverPlaylistChoice('g1', typed, t)).resolves.toEqual(
                [
                    {
                        name: 'music.serverPlaylist.choice {"count":8}',
                        value: SERVER_PLAYLIST_QUERY,
                    },
                ],
            )
        },
    )

    it('stays out of the way of a song search', async () => {
        await expect(serverPlaylistChoice('g1', 'creep', t)).resolves.toEqual(
            [],
        )
        expect(getServerPlaylistMock).not.toHaveBeenCalled()
    })

    it('is not offered to a guild with too few favorites', async () => {
        getServerPlaylistMock.mockResolvedValue(songs(4))

        await expect(serverPlaylistChoice('g1', '', t)).resolves.toEqual([])
    })

    it('reads the playlist once per guild for a few minutes', async () => {
        const now = Date.now()
        await serverPlaylistChoice('g1', '', t, now)
        await serverPlaylistChoice('g1', 'pl', t, now + 60_000)
        expect(getServerPlaylistMock).toHaveBeenCalledTimes(1)

        await serverPlaylistChoice('g1', '', t, now + 5 * 60_000)
        expect(getServerPlaylistMock).toHaveBeenCalledTimes(2)
    })

    it('answers with nothing when the read fails', async () => {
        getServerPlaylistMock.mockRejectedValue(new Error('db'))

        await expect(serverPlaylistChoice('g1', '', t)).resolves.toEqual([])
        expect(errorLogMock).toHaveBeenCalled()
    })
})

describe('playServerPlaylistFromCommand', () => {
    function interactionFor({
        inVoice = true,
        botChannel = null as string | null,
    } = {}) {
        const interaction = {
            guildId: 'g1',
            guild: {
                id: 'g1',
                name: 'Palácio',
                members: { me: { voice: { channelId: botChannel } } },
            },
            member: { voice: { channel: inVoice ? { id: 'vc1' } : null } },
            reply: jest.fn().mockResolvedValue(undefined),
            deferReply: jest.fn().mockResolvedValue(undefined),
            editReply: jest.fn().mockResolvedValue(undefined),
        }
        return interaction
    }

    beforeEach(() => {
        jest.clearAllMocks()
        buildMessageMock.mockResolvedValue({
            embeds: ['embed'],
            components: [],
            files: ['card'],
        })
    })

    it('plays the playlist in order and answers with its card', async () => {
        const tracks = songs(6)
        startServerPlaylistMock.mockResolvedValue({
            ok: true,
            queued: 6,
            tracks,
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand({} as never, interaction as never)

        expect(interaction.deferReply).toHaveBeenCalled()
        expect(startServerPlaylistMock).toHaveBeenCalledWith(
            {},
            interaction,
            { id: 'vc1' },
            'ranked',
        )
        expect(buildMessageMock).toHaveBeenCalledWith(
            interaction.guild,
            tracks,
            expect.any(Function),
            { buttons: false },
        )
        expect(interaction.editReply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.started {"count":6}',
            embeds: ['embed'],
            components: [],
            files: ['card'],
            allowedMentions: { parse: [] },
        })
    })

    it('says so when no song was found', async () => {
        startServerPlaylistMock.mockResolvedValue({
            ok: false,
            reason: 'no_tracks',
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand({} as never, interaction as never)

        expect(interaction.editReply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noTracks',
        })
        expect(buildMessageMock).not.toHaveBeenCalled()
    })

    it('does not pull the bot out of another voice channel', async () => {
        const interaction = interactionFor({ botChannel: 'vc2' })

        await playServerPlaylistFromCommand({} as never, interaction as never)

        expect(interaction.reply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.busy',
            ephemeral: true,
        })
        expect(startServerPlaylistMock).not.toHaveBeenCalled()
    })

    it('asks to join voice first', async () => {
        const interaction = interactionFor({ inVoice: false })

        await playServerPlaylistFromCommand({} as never, interaction as never)

        expect(interaction.reply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noVoice',
            ephemeral: true,
        })
    })
})
