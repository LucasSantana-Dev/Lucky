import { partial } from '../../../../tests/utils/partial.js'
const interactionReplyMock = jest.fn()
const requireGuildMock = jest.fn()
const setArtistFeedbackMock = jest.fn()
const removeArtistFeedbackMock = jest.fn()
const getMemberTasteMock = jest.fn()
const getServerTasteMock = jest.fn()
const invalidateMock = jest.fn()
const getFrontendOriginMock = jest.fn()
const spotifyTasteMock = jest.fn()

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))

jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/command/commandValidations', () => ({
    requireGuild: (...args: unknown[]) => requireGuildMock(...args),
}))

jest.mock('../../../services/musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        setArtistFeedback: (...args: unknown[]) =>
            setArtistFeedbackMock(...args),
        removeArtistFeedback: (...args: unknown[]) =>
            removeArtistFeedbackMock(...args),
    },
}))

jest.mock('../../../services/musicTaste/tasteProfile', () => ({
    MEMBER_HISTORY_DAYS: 90,
    SERVER_HISTORY_DAYS: 30,
    getMemberTaste: (...args: unknown[]) => getMemberTasteMock(...args),
    getServerTaste: (...args: unknown[]) => getServerTasteMock(...args),
    invalidateTasteSuggestions: (...args: unknown[]) => invalidateMock(...args),
}))

jest.mock('../../../utils/general/frontendOrigin', () => ({
    getFrontendOrigin: () => getFrontendOriginMock(),
}))

jest.mock('../../../spotify/spotifyListeningTaste', () => ({
    spotifyTasteOfMembers: (...args: unknown[]) => spotifyTasteMock(...args),
}))

import tasteCommand from './taste'

type Options = {
    sub: string
    artist?: string | null
    member?: { id: string; username: string; globalName?: string } | null
}

function run({ sub, artist = null, member = null }: Options) {
    const interaction = {
        guildId: 'guild-1',
        guild: { name: 'Palácio', members: { cache: new Map() } },
        user: { id: 'user-1', username: 'luk', globalName: 'Luk' },
        deferReply: jest.fn().mockResolvedValue(undefined),
        options: {
            getSubcommand: () => sub,
            getString: () => artist,
            getUser: () => member,
        },
    }
    return tasteCommand.execute(partial({ client: {}, interaction }))
}

const replied = () => interactionReplyMock.mock.calls[0][0].content
const fields = () =>
    replied().embeds[0].toJSON().fields as { name: string; value: string }[]

describe('/taste', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        getFrontendOriginMock.mockReturnValue('https://lucky.example')
        spotifyTasteMock.mockResolvedValue([])
        getMemberTasteMock.mockResolvedValue({
            preferred: ['Frank Ocean', 'SZA'],
            blocked: ['miseryswin'],
            topRequested: [{ name: 'Djavan', count: 12 }],
        })
        getServerTasteMock.mockResolvedValue({
            topArtists: [{ name: 'Tim Maia', count: 20 }],
            topRequesters: ['user-1', 'user-2'],
        })
    })

    it('is a hosted public command with the five subcommands', () => {
        const json = tasteCommand.data.toJSON()
        expect(json.name).toBe('taste')
        expect(
            (json.options ?? []).map((o: { name: string }) => o.name),
        ).toEqual(['view', 'server', 'more', 'less', 'remove'])
    })

    it('view shows your taste, your private less list and a panel link', async () => {
        await run({ sub: 'view' })

        expect(getMemberTasteMock).toHaveBeenCalledWith('guild-1', 'user-1')
        expect(replied().ephemeral).toBe(true)
        const embed = replied().embeds[0].toJSON()
        expect(embed.title).toBe("🎧 Luk's music taste")
        expect(fields().map((f) => f.value)).toEqual([
            'Frank Ocean, SZA',
            '1. Djavan (12)',
            'miseryswin',
        ])
        const button = replied().components[0].toJSON().components[0]
        expect(button.url).toBe('https://lucky.example/music/artists')
    })

    it('view shows your own Spotify artists, top ones first', async () => {
        spotifyTasteMock.mockResolvedValue([
            {
                topArtists: ['Djavan', 'Gal Costa'],
                playlistArtists: ['Liniker', 'Liniker', 'Djavan', 'Tim Maia'],
                playlistsAllowed: true,
            },
        ])
        await run({ sub: 'view' })

        expect(spotifyTasteMock).toHaveBeenCalledWith(['user-1'], 3000)
        const spotify = fields().find((f) => f.name === 'From your Spotify')
        expect(spotify?.value).toBe('Djavan, Gal Costa, Liniker, Tim Maia')
        expect(JSON.stringify(fields())).not.toContain('Link Spotify again')
    })

    it('view asks to link Spotify again when playlists are not allowed', async () => {
        spotifyTasteMock.mockResolvedValue([
            {
                topArtists: ['SZA'],
                playlistArtists: [],
                playlistsAllowed: false,
            },
        ])
        await run({ sub: 'view' })

        const hint = fields().find((f) => f.name === 'Your playlists too')
        expect(hint?.value).toContain('Link Spotify again in the dashboard')
    })

    it('view of someone else hides their less list', async () => {
        await run({
            sub: 'view',
            member: { id: 'user-2', username: 'ana', globalName: 'Ana' },
        })

        expect(getMemberTasteMock).toHaveBeenCalledWith('guild-1', 'user-2')
        expect(spotifyTasteMock).not.toHaveBeenCalled()
        expect(fields()).toHaveLength(2)
        expect(JSON.stringify(fields())).not.toContain('miseryswin')
    })

    it('view explains how to start when the profile is empty', async () => {
        getMemberTasteMock.mockResolvedValue({
            preferred: [],
            blocked: [],
            topRequested: [],
        })
        await run({ sub: 'view' })

        expect(fields()[0].value).toContain('/taste more')
        expect(fields()[1].value).toBe('No requests here yet.')
    })

    it('leaves the panel button out when the dashboard URL is unknown', async () => {
        getFrontendOriginMock.mockReturnValue(null)
        await run({ sub: 'view' })

        expect(replied().components).toEqual([])
    })

    it('server lists the top artists and requesters', async () => {
        await run({ sub: 'server' })

        const embed = replied().embeds[0].toJSON()
        expect(embed.title).toBe('🎧 What Palácio listens to')
        expect(fields()[0].value).toBe('1. Tim Maia (20)')
        expect(fields()[1].value).toBe('<@user-1>, <@user-2>')
    })

    it.each([
        ['more', 'prefer', 'autoplay will bring more **Frank Ocean**'],
        ['less', 'block', "autoplay won't play **Frank Ocean**"],
    ])('%s saves the artist as %s', async (sub, preference, text) => {
        await run({ sub, artist: '  Frank Ocean ' })

        expect(setArtistFeedbackMock).toHaveBeenCalledWith(
            'guild-1',
            'user-1',
            'Frank Ocean',
            preference,
        )
        expect(invalidateMock).toHaveBeenCalledWith('guild-1', 'user-1')
        expect(replied().content).toContain(text)
    })

    it('remove clears the preference', async () => {
        await run({ sub: 'remove', artist: 'SZA' })

        expect(removeArtistFeedbackMock).toHaveBeenCalledWith(
            'guild-1',
            'user-1',
            'SZA',
        )
        expect(replied().content).toContain('**SZA** is back to normal')
    })

    it('refuses a name with no letters or digits', async () => {
        await run({ sub: 'more', artist: '!!!' })

        expect(setArtistFeedbackMock).not.toHaveBeenCalled()
        expect(replied().content).toContain("couldn't find that artist")
    })

    it('says so when saving fails', async () => {
        setArtistFeedbackMock.mockRejectedValueOnce(new Error('db'))
        await run({ sub: 'less', artist: 'SZA' })

        expect(replied().content).toBe(
            "Couldn't save that right now. Try again in a moment.",
        )
    })
})
