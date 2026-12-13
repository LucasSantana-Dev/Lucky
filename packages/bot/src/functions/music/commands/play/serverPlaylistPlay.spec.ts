import { partial } from '../../../../../tests/utils/partial.js'
import type { ChatInputCommandInteraction } from 'discord.js'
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
    sendWithCardFallback: (
        send: (m: unknown) => Promise<unknown>,
        message: unknown,
    ) => send(message),
}))
jest.mock('../../serverPlaylistButton', () => ({
    startServerPlaylist: (...a: unknown[]) => startServerPlaylistMock(...a),
}))

import {
    CHOICE_LOOKUP_TIMEOUT_MS,
    playServerPlaylistFromCommand,
    resetServerPlaylistChoices,
    SERVER_PLAYLIST_QUERY,
    serverPlaylistChoice,
} from './serverPlaylistPlay'

const t = partial((key: string, opts?: { count?: number }) =>
    key === 'music.serverPlaylist.choiceMatch'
        ? 'playlist do servidor'
        : opts
          ? `${key} ${JSON.stringify(opts)}`
          : key,
)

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

    it('leaves the choice out when the read is slow, and has it next time', async () => {
        jest.useFakeTimers()
        let finish: (v: unknown) => void = () => undefined
        getServerPlaylistMock.mockReturnValue(
            new Promise((resolve) => {
                finish = resolve
            }),
        )
        const now = Date.now()

        const first = serverPlaylistChoice('g1', '', t, now)
        await jest.advanceTimersByTimeAsync(CHOICE_LOOKUP_TIMEOUT_MS)
        await expect(first).resolves.toEqual([])

        finish(songs(6))
        await jest.advanceTimersByTimeAsync(0)
        await expect(
            serverPlaylistChoice('g1', '', t, now + 1000),
        ).resolves.toHaveLength(1)
        expect(getServerPlaylistMock).toHaveBeenCalledTimes(1)
        jest.useRealTimers()
    })

    it('ignores a dropped read that finishes after its replacement', async () => {
        jest.useFakeTimers()
        let finishOld: (v: unknown) => void = () => undefined
        getServerPlaylistMock
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    finishOld = resolve
                }),
            )
            .mockResolvedValueOnce(songs(7))
        const now = Date.now()

        const first = serverPlaylistChoice('g1', '', t, now)
        await jest.advanceTimersByTimeAsync(30_000)
        await expect(first).resolves.toEqual([])

        await expect(
            serverPlaylistChoice('g1', '', t, now + 31_000),
        ).resolves.toEqual([
            expect.objectContaining({
                name: 'music.serverPlaylist.choice {"count":7}',
            }),
        ])

        finishOld(songs(2))
        await jest.advanceTimersByTimeAsync(0)
        await expect(
            serverPlaylistChoice('g1', '', t, now + 32_000),
        ).resolves.toEqual([
            expect.objectContaining({
                name: 'music.serverPlaylist.choice {"count":7}',
            }),
        ])
        expect(getServerPlaylistMock).toHaveBeenCalledTimes(2)
        jest.useRealTimers()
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
            started: true,
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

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

    it('says the songs were queued when music was already playing', async () => {
        startServerPlaylistMock.mockResolvedValue({
            ok: true,
            queued: 6,
            tracks: songs(6),
            started: false,
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'music.serverPlaylist.queued {"count":6}',
            }),
        )
    })

    it('reports a failed start', async () => {
        startServerPlaylistMock.mockResolvedValue({
            ok: false,
            reason: 'failed',
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

        expect(interaction.editReply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.failed',
        })
        expect(buildMessageMock).not.toHaveBeenCalled()
    })

    it('says so when no song was found', async () => {
        startServerPlaylistMock.mockResolvedValue({
            ok: false,
            reason: 'no_tracks',
        })
        const interaction = interactionFor()

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

        expect(interaction.editReply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noTracks',
        })
        expect(buildMessageMock).not.toHaveBeenCalled()
    })

    it('does not pull the bot out of another voice channel', async () => {
        const interaction = interactionFor({ botChannel: 'vc2' })

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

        expect(interaction.reply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.busy',
            ephemeral: true,
        })
        expect(startServerPlaylistMock).not.toHaveBeenCalled()
    })

    it('asks to join voice first', async () => {
        const interaction = interactionFor({ inVoice: false })

        await playServerPlaylistFromCommand(
            partial({}),
            partial<ChatInputCommandInteraction>(interaction),
        )

        expect(interaction.reply).toHaveBeenCalledWith({
            content: 'music.serverPlaylist.noVoice',
            ephemeral: true,
        })
    })
})
