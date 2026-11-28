const requireGuildMock = jest.fn()
const requireCurrentTrackMock = jest.fn()
const requireSameVoiceChannelMock = jest.fn()
const interactionReplyMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const moveNowPlayingPanelMock = jest.fn()

jest.mock('../../../utils/command/commandValidations', () => ({
    requireGuild: (...a: unknown[]) => requireGuildMock(...a),
    requireCurrentTrack: (...a: unknown[]) => requireCurrentTrackMock(...a),
    requireSameVoiceChannel: (...a: unknown[]) =>
        requireSameVoiceChannelMock(...a),
}))
jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...a: unknown[]) => interactionReplyMock(...a),
}))
jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('../../../handlers/player/nowPlayingDisplay', () => ({
    moveNowPlayingPanel: (...a: unknown[]) => moveNowPlayingPanelMock(...a),
}))
jest.mock('../../../handlers/player/autoplayOutcomeTracking', () => ({
    isAutoplayTrack: (track: { auto?: boolean }) => track.auto === true,
}))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
}))

import { ChannelType, MessageFlags } from 'discord.js'
import controlCommand from './control'

const textChannel = { id: 'c-1', type: ChannelType.GuildText }

function interaction(channel: unknown = textChannel) {
    return {
        guildId: 'g-1',
        channel,
        deferReply: jest.fn().mockResolvedValue(undefined),
    } as any
}

const client = { user: { id: 'bot' } } as any
const replied = () => interactionReplyMock.mock.calls[0][0].content

describe('/control command', () => {
    const queue = { currentTrack: { title: 'Song', auto: true } }

    beforeEach(() => {
        jest.clearAllMocks()
        requireGuildMock.mockResolvedValue(true)
        requireCurrentTrackMock.mockResolvedValue(true)
        requireSameVoiceChannelMock.mockResolvedValue(true)
        resolveGuildQueueMock.mockReturnValue({ queue })
        moveNowPlayingPanelMock.mockResolvedValue('posted')
    })

    it('is a music command named control', () => {
        expect(controlCommand.data.toJSON().name).toBe('control')
        expect(controlCommand.category).toBe('music')
    })

    it('moves the panel to this channel and confirms privately', async () => {
        const i = interaction()

        await controlCommand.execute({ client, interaction: i } as any)

        expect(i.deferReply).toHaveBeenCalledWith({
            flags: MessageFlags.Ephemeral,
        })
        expect(moveNowPlayingPanelMock).toHaveBeenCalledWith(
            queue,
            textChannel,
            expect.any(Function),
        )
        const isAutoplay = moveNowPlayingPanelMock.mock.calls[0][2] as (
            track: unknown,
        ) => boolean
        expect(isAutoplay({ auto: true })).toBe(true)
        expect(isAutoplay({ auto: false })).toBe(false)
        expect(replied()).toEqual({
            content: 'music.control.posted',
            ephemeral: true,
        })
    })

    it('says which permission is missing when it cannot post', async () => {
        moveNowPlayingPanelMock.mockResolvedValue('no_access')

        await controlCommand.execute({
            client,
            interaction: interaction(),
        } as any)

        expect(replied()).toEqual({
            content: 'music.control.noAccess',
            ephemeral: true,
        })
    })

    it('says nothing is playing when the track ended meanwhile', async () => {
        moveNowPlayingPanelMock.mockResolvedValue('no_track')

        await controlCommand.execute({
            client,
            interaction: interaction(),
        } as any)

        expect(replied()).toEqual({
            content: 'music.control.nothingPlaying',
            ephemeral: true,
        })
    })

    it('stops for a member outside the voice channel', async () => {
        requireSameVoiceChannelMock.mockResolvedValue(false)
        const i = interaction()

        await controlCommand.execute({ client, interaction: i } as any)

        expect(i.deferReply).not.toHaveBeenCalled()
        expect(moveNowPlayingPanelMock).not.toHaveBeenCalled()
    })

    it('stops when nothing is playing', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        requireCurrentTrackMock.mockResolvedValue(false)

        await controlCommand.execute({
            client,
            interaction: interaction(),
        } as any)

        // requireCurrentTrack answers the user itself.
        expect(requireCurrentTrackMock).toHaveBeenCalledWith(
            null,
            expect.anything(),
        )
        expect(moveNowPlayingPanelMock).not.toHaveBeenCalled()
    })

    it('refuses a channel that cannot hold the panel', async () => {
        await controlCommand.execute({
            client,
            interaction: interaction({ id: 'dm', type: ChannelType.DM }),
        } as any)

        expect(moveNowPlayingPanelMock).not.toHaveBeenCalled()
        expect(replied().content).toBe('music.control.wrongChannel')
    })

    it('answers with an error when moving fails', async () => {
        moveNowPlayingPanelMock.mockRejectedValue(new Error('boom'))

        await controlCommand.execute({
            client,
            interaction: interaction(),
        } as any)

        expect(replied()).toEqual({
            content: 'music.control.failed',
            ephemeral: true,
        })
    })
})
