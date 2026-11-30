import { MessageFlags } from 'discord.js'
import type { ButtonInteraction } from 'discord.js'
import type { GuildQueue } from 'discord-player'

const infoLogMock = jest.fn()
const errorLogMock = jest.fn()
const getSnapshotMock = jest.fn()
const restoreSnapshotMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const getSongInfoMessageMock = jest.fn()
const registerRecoveryControllerMock = jest.fn()
const releaseMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: (...a: unknown[]) => infoLogMock(...a),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
}))
jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 5000 } },
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../utils/command/commandValidations', () => ({
    voiceChannelRefusal: (interaction: ButtonInteraction) =>
        (interaction.member as { voice?: { channel?: unknown } })?.voice
            ?.channel
            ? null
            : { reason: 'notInVoice' },
    voiceChannelRefusalEmbed: (_t: unknown, refusal: { reason: string }) => ({
        refusal: refusal.reason,
    }),
}))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('../../services/musicManagement/queueLeaveOptions', () => ({
    queueLeaveOptionsFor: async () => ({ leaveOnEmpty: true }),
}))
jest.mock('../../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        getSnapshot: (...a: unknown[]) => getSnapshotMock(...a),
        restoreSnapshot: (...a: unknown[]) => restoreSnapshotMock(...a),
    },
}))
jest.mock('../../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        registerRecoveryController: (...a: unknown[]) =>
            registerRecoveryControllerMock(...a),
    },
}))
jest.mock('./nowPlayingDisplay', () => ({
    getSongInfoMessage: (...a: unknown[]) => getSongInfoMessageMock(...a),
}))

import {
    handleSessionResumeButton,
    offerSessionResume,
    SESSION_RESUME_BUTTON_ID,
} from './sessionResume'

const ephemeral = (content: string) => ({
    content,
    flags: MessageFlags.Ephemeral,
})

function makeQueueForOffer(opts: { channel?: unknown } = {}) {
    const edit = jest.fn().mockResolvedValue(undefined)
    const fetch = jest.fn().mockResolvedValue({ edit })
    const channel =
        'channel' in opts
            ? opts.channel
            : { isTextBased: () => true, messages: { fetch } }
    const queue = {
        guild: {
            id: 'g-1',
            channels: { cache: { get: jest.fn().mockReturnValue(channel) } },
        },
    } as unknown as GuildQueue
    return { queue, edit, fetch }
}

describe('offerSessionResume', () => {
    beforeEach(() => jest.clearAllMocks())

    it('swaps the panel controls for one resume button', async () => {
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'm-1',
            channelId: 'c-1',
        })
        const { queue, edit, fetch } = makeQueueForOffer()

        await expect(offerSessionResume(queue)).resolves.toBe(true)

        expect(fetch).toHaveBeenCalledWith('m-1')
        const { components } = edit.mock.calls[0][0]
        expect(components).toHaveLength(1)
        const buttons = components[0].toJSON().components
        expect(buttons).toHaveLength(1)
        expect(buttons[0].custom_id).toBe(SESSION_RESUME_BUTTON_ID)
        expect(buttons[0].label).toBe('music.sessionResume.button')
    })

    it('does nothing when there is no panel to edit', async () => {
        getSongInfoMessageMock.mockReturnValue(undefined)
        const { queue, edit } = makeQueueForOffer()

        await expect(offerSessionResume(queue)).resolves.toBe(false)
        expect(edit).not.toHaveBeenCalled()
    })

    it('does nothing when the panel channel is gone', async () => {
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'm-1',
            channelId: 'c-1',
        })
        const { queue } = makeQueueForOffer({ channel: undefined })

        await expect(offerSessionResume(queue)).resolves.toBe(false)
    })

    it('swallows a failed edit', async () => {
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'm-1',
            channelId: 'c-1',
        })
        const { queue, fetch } = makeQueueForOffer()
        fetch.mockRejectedValue(new Error('Unknown Message'))

        await expect(offerSessionResume(queue)).resolves.toBe(false)
    })
})

describe('handleSessionResumeButton', () => {
    const create = jest.fn()
    let createdQueue: {
        connection: unknown
        deleted: boolean
        currentTrack: unknown
        tracks: { size: number }
        node: { isPlaying: jest.Mock }
        setRepeatMode: jest.Mock
        connect: jest.Mock
        delete: jest.Mock
    }

    function makeInteraction(inVoice: boolean) {
        return {
            customId: SESSION_RESUME_BUTTON_ID,
            guildId: 'g-1',
            guild: { id: 'g-1' },
            channel: { id: 'text-1' },
            user: { id: 'u-1' },
            member: {
                voice: inVoice
                    ? { channel: { id: 'vc-1', members: new Map() } }
                    : { channel: null },
            },
            client: { player: { nodes: { create } } },
            deferUpdate: jest.fn().mockResolvedValue(undefined),
            editReply: jest.fn().mockResolvedValue(undefined),
            followUp: jest.fn().mockResolvedValue(undefined),
        }
    }

    const asButton = (i: ReturnType<typeof makeInteraction>) =>
        i as unknown as ButtonInteraction

    const lastOutcome = () =>
        infoLogMock.mock.calls.find(
            ([arg]) => arg.message === 'session resume: clicked',
        )?.[0].data

    beforeEach(() => {
        jest.clearAllMocks()
        createdQueue = {
            connection: null,
            deleted: false,
            currentTrack: null,
            tracks: { size: 0 },
            node: { isPlaying: jest.fn().mockReturnValue(false) },
            setRepeatMode: jest.fn(),
            connect: jest.fn().mockResolvedValue(undefined),
            delete: jest.fn(),
        }
        create.mockReturnValue(createdQueue)
        resolveGuildQueueMock.mockReturnValue({ queue: null })
        getSnapshotMock.mockResolvedValue({
            currentTrack: { title: 'a' },
            upcomingTracks: [],
        })
        restoreSnapshotMock.mockResolvedValue({ restoredCount: 2 })
        registerRecoveryControllerMock.mockReturnValue({
            controller: new AbortController(),
            release: releaseMock,
        })
    })

    it('refuses a member who is not in a voice channel and keeps the button', async () => {
        const interaction = makeInteraction(false)

        await handleSessionResumeButton(asButton(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith({
            embeds: [{ refusal: 'notInVoice' }],
            flags: MessageFlags.Ephemeral,
        })
        expect(interaction.editReply).not.toHaveBeenCalled()
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(lastOutcome()).toEqual({
            guildId: 'g-1',
            outcome: 'not_in_voice',
        })
    })

    it('tells the member something is already playing and removes the button', async () => {
        resolveGuildQueueMock.mockReturnValue({
            queue: {
                currentTrack: { title: 'live' },
                tracks: { size: 0 },
                node: { isPlaying: () => true },
            },
        })
        const interaction = makeInteraction(true)

        await handleSessionResumeButton(asButton(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.sessionResume.alreadyPlaying'),
        )
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(restoreSnapshotMock).not.toHaveBeenCalled()
        expect(lastOutcome().outcome).toBe('already_playing')
    })

    it('says the queue is gone when the snapshot expired, and removes the button', async () => {
        getSnapshotMock.mockResolvedValue(null)
        const interaction = makeInteraction(true)

        await handleSessionResumeButton(asButton(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.sessionResume.gone'),
        )
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(create).not.toHaveBeenCalled()
        expect(lastOutcome().outcome).toBe('snapshot_gone')
    })

    it('says the queue is gone when nothing could be restored, and leaves voice', async () => {
        restoreSnapshotMock.mockResolvedValue({ restoredCount: 0 })
        const interaction = makeInteraction(true)

        await handleSessionResumeButton(asButton(interaction))

        expect(createdQueue.delete).toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.sessionResume.gone'),
        )
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(lastOutcome().outcome).toBe('snapshot_gone')
    })

    it('restores the snapshot into the member channel and removes the button', async () => {
        const interaction = makeInteraction(true)

        await handleSessionResumeButton(asButton(interaction))

        expect(interaction.deferUpdate).toHaveBeenCalled()
        expect(createdQueue.connect).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'vc-1' }),
        )
        expect(restoreSnapshotMock).toHaveBeenCalledWith(
            createdQueue,
            interaction.user,
            expect.objectContaining({ keepAutoplay: true }),
        )
        expect(releaseMock).toHaveBeenCalled()
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.sessionResume.resumed'),
        )
        expect(lastOutcome()).toEqual({ guildId: 'g-1', outcome: 'restored' })
    })

    it('keeps the button and reports a failure when the restore throws', async () => {
        restoreSnapshotMock.mockRejectedValue(new Error('boom'))
        const interaction = makeInteraction(true)

        await handleSessionResumeButton(asButton(interaction))

        expect(createdQueue.delete).toHaveBeenCalled()
        expect(releaseMock).toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.sessionResume.failed'),
        )
        expect(interaction.editReply).not.toHaveBeenCalled()
        expect(lastOutcome().outcome).toBe('failed')
    })
})
