import { partial } from '../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'
import { MUSIC_BUTTON_IDS, PLAY_NOW_BUTTON_PREFIX } from '../types/musicButtons'

const resolveGuildQueueMock = jest.fn()
const refreshMusicComponentsMock = jest.fn((..._args: unknown[]) => [
    'refreshed-row',
])
const setFeedbackMock = jest.fn<Promise<boolean>, unknown[]>()

const markIntentionalStopMock = jest.fn()
const scheduleFollowUpCleanupMock = jest.fn()
jest.mock('../utils/music/nowPlayingEmbed', () => ({
    buildPlayResponseEmbed: (context: { kind: string; track: unknown }) => ({
        kind: context.kind,
        track: context.track,
    }),
}))
jest.mock('./player/replyCleanup', () => ({
    scheduleFollowUpCleanup: (...args: unknown[]) =>
        scheduleFollowUpCleanupMock(...args),
}))
jest.mock('../services/musicManagement/watchdog', () => ({
    musicWatchdogService: {
        markIntentionalStop: (...args: unknown[]) =>
            markIntentionalStopMock(...args),
    },
}))

const clearStatusBeforeLeavingMock = jest.fn(async (_queue: unknown) => {})
jest.mock('./player/voiceChannelStatusService', () => ({
    clearStatusBeforeLeaving: (queue: unknown) =>
        clearStatusBeforeLeavingMock(queue),
}))
const deleteSnapshotMock = jest.fn(async (_guildId: string) => undefined)
jest.mock('../services/musicRecommendation/sessionSnapshots', () => ({
    musicSessionSnapshotService: {
        deleteSnapshot: (guildId: string) => deleteSnapshotMock(guildId),
    },
}))

const clearSessionMoodCacheMock = jest.fn()
jest.mock('../services/musicRecommendation/autoplay/replenisher', () => ({
    clearSessionMoodCache: (...args: unknown[]) =>
        clearSessionMoodCacheMock(...args),
}))

const errorLogMock = jest.fn()
const expiredMock = jest.fn()
const disarmEndLeaveNoticeMock = jest.fn()
jest.mock('../services/musicManagement/leaveNotice', () => ({
    disarmEndLeaveNotice: (...args: unknown[]) =>
        disarmEndLeaveNoticeMock(...args),
}))

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
}))

jest.mock('../utils/general/expiredInteraction', () =>
    Object.assign(jest.requireActual('../utils/general/expiredInteraction'), {
        recordExpiredInteraction: (...a: unknown[]) => expiredMock(...a),
    }),
)

jest.mock('../utils/general/embeds', () => ({
    createSuccessEmbed: (title: string, description: string) => ({
        kind: 'success',
        title,
        description,
    }),
    createErrorEmbed: (title: string, description: string) => ({
        title,
        description,
    }),
}))

jest.mock('../utils/music/buttonComponents', () => ({
    createMusicControlButtons: jest.fn(() => 'control-row'),
    createMusicActionButtons: jest.fn(() => 'action-row'),
    createLeaderboardPaginationButtons: jest.fn(() => null),
    refreshMusicComponents: (...args: unknown[]) =>
        refreshMusicComponentsMock(...args),
}))

jest.mock('../functions/music/commands/queue/queueEmbed', () => ({
    createQueueEmbed: jest.fn(),
}))

jest.mock('../services/musicManagement/queueManipulation', () => ({
    shuffleQueue: jest.fn(),
}))

jest.mock('../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...args: unknown[]) => resolveGuildQueueMock(...args),
}))

const getGuildSettingsMock = jest.fn(
    async (_guildId: string): Promise<{ djRoleId?: string } | null> => null,
)
jest.mock('@lucky/shared/services', () => ({
    levelService: { getLeaderboard: jest.fn() },
    guildSettingsService: {
        getGuildSettings: (guildId: string) => getGuildSettingsMock(guildId),
    },
}))

jest.mock('../services/musicManagement/replenishSuppressionStore', () => ({
    setReplenishSuppressed: jest.fn(),
}))

const voteAskMock = jest.fn()
jest.mock('../services/topgg/voteAsk', () => ({
    voteAskAfterLike: (...args: unknown[]) => voteAskMock(...args),
}))

const resumeAutoplayMock = jest.fn()
jest.mock('./player/autoplayFailureStreak', () => ({
    resumeAutoplay: (...args: unknown[]) => resumeAutoplayMock(...args),
}))

jest.mock('../services/musicRecommendation/feedbackService', () => ({
    recommendationFeedbackService: {
        setFeedback: (...args: unknown[]) => setFeedbackMock(...args),
        // Mirrors normalizeTrackKey's letter/number filter.
        buildTrackKey: (title: string, author: string) =>
            `${title.replace(/[^\p{L}\p{N}]/gu, '')}::${author.replace(/[^\p{L}\p{N}]/gu, '')}`,
    },
}))

const maybePromptMock = jest.fn()

jest.mock('../services/musicRecommendation/autoplayFeedbackPrompt', () => ({
    captureAutoplayTrack: (track: { title: string } | null) =>
        track ? { trackKey: `key:${track.title}`, title: track.title } : null,
    maybePromptAutoplayFeedback: (...args: unknown[]) =>
        maybePromptMock(...args),
}))

const getSongInfoMessageMock = jest.fn<
    { messageId: string; channelId: string } | undefined,
    [guildId: string]
>()
const refreshNowPlayingPanelMock = jest.fn(async (_queue: unknown) => true)
const scheduleNowPlayingRefreshMock = jest.fn()
const panelLabels = { previous: 'Previous' }
jest.mock('./player/nowPlayingDisplay', () => ({
    getSongInfoMessage: (guildId: string) => getSongInfoMessageMock(guildId),
    panelLabelsForGuild: async () => panelLabels,
    refreshNowPlayingPanel: (queue: unknown) =>
        refreshNowPlayingPanelMock(queue),
    scheduleNowPlayingRefresh: (queue: unknown) =>
        scheduleNowPlayingRefreshMock(queue),
}))

jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction:
        async () =>
        (key: string, options?: { title?: string; channel?: string }) => {
            const value = options?.title ?? options?.channel
            return value === undefined ? key : `${key}|${value}`
        },
}))

import { handleMusicButtonInteraction } from './musicButtonHandler'
import { asButtonInteraction } from '../../tests/utils/handlers/handlerFixtures'
import { rememberFinishedTrack } from '../utils/music/repeatQueuePrevious'

function createInteraction(customId: string) {
    return {
        customId,
        guildId: '111111111111111111',
        client: {},
        member: { voice: { channelId: 'vc-1', channel: { id: 'vc-1' } } },
        deferred: true,
        replied: false,
        deferUpdate: jest.fn<Promise<void>, []>().mockResolvedValue(),
        followUp: jest.fn<Promise<void>, []>().mockResolvedValue(),
        editReply: jest.fn<Promise<void>, []>().mockResolvedValue(),
    }
}

function createQueue(overrides: Record<string, unknown> = {}) {
    return {
        history: {
            previousTrack: null,
            back: jest.fn<Promise<void>, []>().mockResolvedValue(),
        },
        ...overrides,
    } as {
        history: { previousTrack: null; back: jest.Mock }
        setRepeatMode: jest.Mock
        [key: string]: unknown
    }
}

describe('handleMusicButtonInteraction — previous button (#1191)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('tells the user when there is no previous track instead of erroring', async () => {
        const queue = createQueue()
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.PREVIOUS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'music.buttons.noPrevious',
                ephemeral: true,
            }),
        )
        expect(queue.history.back).not.toHaveBeenCalled()
        expect(interaction.editReply).not.toHaveBeenCalled()
    })

    it('goes back when a previous track exists', async () => {
        const queue = createQueue()
        queue.history.previousTrack = partial({ id: 't1' })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.PREVIOUS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(queue.history.back).toHaveBeenCalledTimes(1)
        expect(interaction.followUp).not.toHaveBeenCalled()
    })

    it('goes back in a repeating queue, whose history is always empty', async () => {
        const current = { id: 'now' }
        const previous = { id: 'before' }
        const node = {
            remove: jest.fn(),
            play: jest.fn<Promise<void>, []>().mockResolvedValue(),
            insert: jest.fn(),
        }
        const queue = createQueue({
            repeatMode: 2,
            currentTrack: current,
            tracks: { toArray: () => [{ id: 'next' }, previous] },
            node,
        })
        rememberFinishedTrack(partial<GuildQueue>(queue), partial(previous))
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.PREVIOUS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(node.play).toHaveBeenCalledWith(previous, { queue: false })
        expect(node.insert).toHaveBeenCalledWith(current, 0)
        expect(queue.history.back).not.toHaveBeenCalled()
        expect(interaction.followUp).not.toHaveBeenCalled()
    })

    it('surfaces an error embed when the queue op throws (no silent desync)', async () => {
        const queue = createQueue()
        queue.history.previousTrack = partial({ id: 't1' })
        queue.history.back.mockRejectedValue(new Error('voice connection lost'))
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.PREVIOUS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({
                embeds: [
                    expect.objectContaining({ title: 'general.errors.title' }),
                ],
            }),
        )
    })

    it('counts an expired interaction (10062) instead of reporting an error', async () => {
        const queue = createQueue()
        queue.history.previousTrack = partial({ id: 't1' })
        queue.history.back.mockRejectedValue(
            Object.assign(new Error('Unknown interaction'), { code: 10062 }),
        )
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.PREVIOUS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(errorLogMock).not.toHaveBeenCalled()
        expect(expiredMock).toHaveBeenCalledTimes(1)
        expect(expiredMock).toHaveBeenCalledWith(
            'music_button',
            expect.anything(),
        )
    })
})

describe('handleMusicButtonInteraction - thumbs buttons (#2658)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        setFeedbackMock.mockResolvedValue(true)
        voteAskMock.mockResolvedValue(null)
    })

    function thumbsInteraction(customId: string) {
        return {
            ...createInteraction(customId),
            user: { id: 'user-1', username: 'listener' },
        }
    }

    it('lets the thumbs answer leave on its own', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Song', author: 'Artist' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)
        const answer = { id: 'answer-1', components: [] }
        ;(interaction.followUp as jest.Mock).mockResolvedValueOnce(
            partial(answer),
        )

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(scheduleFollowUpCleanupMock).toHaveBeenCalledWith(
            interaction,
            answer,
        )
    })

    it.each([
        [MUSIC_BUTTON_IDS.LIKE, 'like', 'music.thumbs.liked'],
        [MUSIC_BUTTON_IDS.DISLIKE, 'dislike', 'music.thumbs.disliked'],
    ])(
        '%s stores the clicker feedback for the track playing now',
        async (customId, feedback, replyKey) => {
            const queue = createQueue({
                guild: { id: 'guild-1' },
                currentTrack: { title: 'Song', author: 'Artist' },
            })
            resolveGuildQueueMock.mockReturnValue({ queue })
            const interaction = thumbsInteraction(customId)

            await handleMusicButtonInteraction(asButtonInteraction(interaction))

            expect(setFeedbackMock).toHaveBeenCalledWith(
                'guild-1',
                'user-1',
                'listener',
                'Song::Artist',
                feedback,
            )
            expect(interaction.followUp).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: `${replyKey}|Song`,
                    ephemeral: true,
                    allowedMentions: { parse: [] },
                }),
            )
            // The reply offers to apply the vote to the whole artist.
            const calls = interaction.followUp.mock.calls as unknown as [
                {
                    components: {
                        toJSON(): { components: { custom_id: string }[] }
                    }[]
                },
            ][]
            const { components } = calls[0][0]
            expect(components[0].toJSON().components[0].custom_id).toBe(
                `taste_artist:${feedback === 'like' ? 'prefer' : 'block'}:Artist`,
            )
        },
    )

    it('adds the weekly top.gg ask to a 👍 reply when the member is due', async () => {
        const voteRow = { toJSON: () => ({ components: [] }) }
        voteAskMock.mockResolvedValue({ line: 'vote-line', row: voteRow })
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Song', author: 'Artist' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(voteAskMock).toHaveBeenCalledWith(
            expect.any(Function),
            'user-1',
            'guild-1',
        )
        const calls = interaction.followUp.mock.calls as unknown as [
            { content: string; components: unknown[] },
        ][]
        expect(calls[0][0].content).toBe('music.thumbs.liked|Song\n\nvote-line')
        expect(calls[0][0].components).toHaveLength(2)
        expect(calls[0][0].components[1]).toBe(voteRow)
    })

    it('never asks for a vote after a 👎', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Song', author: 'Artist' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.DISLIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(voteAskMock).not.toHaveBeenCalled()
    })

    it('reports a failed save instead of claiming success', async () => {
        setFeedbackMock.mockResolvedValue(false)
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Song', author: 'Artist' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'music.thumbs.failed' }),
        )
    })

    it('escapes markdown and clips long titles in the reply', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: `**bold** ${'x'.repeat(300)}`, author: 'A' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        const content = (
            interaction.followUp.mock.calls[0] as unknown as [
                { content: string },
            ]
        )[0].content
        expect(content).toContain('\\*\\*bold\\*\\*')
        expect(content).toContain('…')
        expect(content.length).toBeLessThan(260)
    })

    it('stores nothing for a track whose metadata normalizes to nothing', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: '★ ★', author: '—' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(setFeedbackMock).not.toHaveBeenCalled()
    })

    it('stores nothing for a track with neither title nor author', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: '', author: '' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.DISLIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(setFeedbackMock).not.toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'music.thumbs.noTrack' }),
        )
    })

    it('says nothing is playing and stores nothing without a current track', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: null,
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = thumbsInteraction(MUSIC_BUTTON_IDS.LIKE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(setFeedbackMock).not.toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            expect.objectContaining({
                content: 'music.thumbs.noTrack',
                ephemeral: true,
            }),
        )
    })
})

describe('handleMusicButtonInteraction - autoplay feedback prompt', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    function playingQueue(overrides: Record<string, unknown> = {}) {
        const queue: Record<string, any> = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: { title: 'Autoplay Pick' },
            node: {
                isPaused: jest.fn().mockReturnValue(false),
                pause: jest.fn(),
                resume: jest.fn(),
                skip: jest.fn(),
            },
            delete: jest.fn(),
            ...overrides,
        })
        return queue
    }

    it('skip button asks about the track that was skipped, not the next one', async () => {
        const queue = playingQueue()
        queue.node.skip.mockImplementation(() => {
            queue.currentTrack = { title: 'Next Song' }
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.SKIP)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(maybePromptMock).toHaveBeenCalledWith(interaction, {
            trackKey: 'key:Autoplay Pick',
            title: 'Autoplay Pick',
        })
    })

    it('stop button captures the track before the queue is deleted', async () => {
        const queue = playingQueue()
        queue.delete.mockImplementation(() => {
            queue.currentTrack = null
        })
        resolveGuildQueueMock.mockReturnValue({ queue })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.STOP)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(maybePromptMock).toHaveBeenCalledWith(interaction, {
            trackKey: 'key:Autoplay Pick',
            title: 'Autoplay Pick',
        })
    })

    function stopFrom(clickedMessageId: string) {
        const queue = playingQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        const nowPlaying = {
            edit: jest.fn<Promise<void>, []>().mockResolvedValue(),
        }
        const fetchMessage = jest
            .fn<Promise<typeof nowPlaying>, [id: string]>()
            .mockResolvedValue(nowPlaying)
        const fetchChannel = jest.fn<Promise<unknown>, [id: string]>()
        fetchChannel.mockResolvedValue({
            isTextBased: () => true,
            messages: { fetch: fetchMessage },
        })
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'np-1',
            channelId: 'np-channel',
        })
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.STOP),
            channelId: 'other-channel',
            client: { channels: { fetch: fetchChannel } },
            message: { id: clickedMessageId },
        }
        return { interaction, nowPlaying, fetchChannel, fetchMessage, queue }
    }

    it('stop disarms the queue-end notice before deleting the queue', async () => {
        const { interaction, queue } = stopFrom('panel-1')
        const callOrder: string[] = []
        disarmEndLeaveNoticeMock.mockImplementation(() =>
            callOrder.push('disarm'),
        )
        queue.delete.mockImplementation(() => callOrder.push('delete'))

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(disarmEndLeaveNoticeMock).toHaveBeenCalledWith(queue.guild.id)
        expect(callOrder).toEqual(['disarm', 'delete'])
    })

    it('stop clears the channel status while still in the call', async () => {
        const { interaction, queue } = stopFrom('np-1')
        const callOrder: string[] = []
        clearStatusBeforeLeavingMock.mockImplementationOnce(async () => {
            await Promise.resolve()
            callOrder.push('status cleared')
        })
        queue.delete.mockImplementation(() => callOrder.push('delete'))

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(clearStatusBeforeLeavingMock).toHaveBeenCalledWith(queue)
        expect(callOrder).toEqual(['status cleared', 'delete'])
    })

    it('stop marks the stop intentional and drops the snapshot before deleting the queue, so the watchdog does not play again', async () => {
        const { interaction, queue } = stopFrom('np-1')
        const callOrder: string[] = []
        markIntentionalStopMock.mockImplementation(() =>
            callOrder.push('intentional'),
        )
        deleteSnapshotMock.mockImplementation(async () => {
            callOrder.push('deleteSnapshot')
        })
        queue.delete.mockImplementation(() => callOrder.push('delete'))

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(markIntentionalStopMock).toHaveBeenCalledWith(queue.guild.id)
        expect(deleteSnapshotMock).toHaveBeenCalledWith(queue.guild.id)
        expect(clearSessionMoodCacheMock).toHaveBeenCalledWith(queue.guild.id)
        expect(callOrder).toEqual(['intentional', 'deleteSnapshot', 'delete'])
    })

    it('stop from another message takes the buttons off the now-playing message, in its own channel', async () => {
        const { interaction, nowPlaying, fetchChannel, fetchMessage } =
            stopFrom('panel-1')

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(fetchChannel).toHaveBeenCalledWith('np-channel')
        expect(fetchMessage).toHaveBeenCalledWith('np-1')
        expect(nowPlaying.edit).toHaveBeenCalledWith({ components: [] })
    })

    it('stop answers with a success card, like /stop', async () => {
        const { interaction } = stopFrom('np-1')

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.editReply).toHaveBeenCalledWith({
            embeds: [expect.objectContaining({ kind: 'success' })],
            components: [],
        })
    })

    it('stop on the now-playing message itself does not fetch it again', async () => {
        const { interaction, fetchChannel } = stopFrom('np-1')

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(fetchChannel).not.toHaveBeenCalled()
    })

    it('pause button asks on pause but not on resume', async () => {
        const queue = playingQueue()
        resolveGuildQueueMock.mockReturnValue({ queue })
        const pausing = createInteraction(MUSIC_BUTTON_IDS.PAUSE_RESUME)

        await handleMusicButtonInteraction(asButtonInteraction(pausing))

        expect(maybePromptMock).toHaveBeenLastCalledWith(pausing, {
            trackKey: 'key:Autoplay Pick',
            title: 'Autoplay Pick',
        })

        queue.node.isPaused.mockReturnValue(true)
        const resuming = createInteraction(MUSIC_BUTTON_IDS.PAUSE_RESUME)

        await handleMusicButtonInteraction(asButtonInteraction(resuming))

        expect(maybePromptMock).toHaveBeenLastCalledWith(resuming, null)
    })
})

describe('handleMusicButtonInteraction - loop button (#2932)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('clears the autoplay failure stop when the loop reaches autoplay', async () => {
        const queue = createQueue({
            repeatMode: 2,
            setRepeatMode: jest.fn(),
            guild: { id: 'guild-loop' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })

        await handleMusicButtonInteraction(
            asButtonInteraction(createInteraction(MUSIC_BUTTON_IDS.LOOP)),
        )

        expect(queue.setRepeatMode).toHaveBeenCalledWith(3)
        expect(resumeAutoplayMock).toHaveBeenCalledWith('guild-loop')
    })

    it('leaves the failure stop alone for other loop modes', async () => {
        const queue = createQueue({
            repeatMode: 0,
            setRepeatMode: jest.fn(),
            guild: { id: 'guild-loop' },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })

        await handleMusicButtonInteraction(
            asButtonInteraction(createInteraction(MUSIC_BUTTON_IDS.LOOP)),
        )

        expect(resumeAutoplayMock).not.toHaveBeenCalled()
    })
})

describe('handleMusicButtonInteraction - compact now-playing row', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    function messageWithRows(rows: unknown[]) {
        return { components: rows }
    }

    it('More opens the full controls for the clicker only', async () => {
        const queue = createQueue({ guild: { id: 'guild-1' } })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.MORE_CONTROLS)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith({
            content: 'music.messages.controlsTitle',
            components: ['control-row', 'action-row'],
            ephemeral: true,
        })
        expect(interaction.editReply).not.toHaveBeenCalled()
    })

    it('pause keeps the layout of the message it was clicked on', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: null,
            node: {
                isPaused: jest.fn().mockReturnValue(false),
                pause: jest.fn(),
                resume: jest.fn(),
            },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const rows = [{ components: [{ customId: 'music_more_controls' }] }]
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.PAUSE_RESUME),
            message: messageWithRows(rows),
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(refreshMusicComponentsMock).toHaveBeenCalledWith(
            rows,
            queue,
            expect.any(Function),
            panelLabels,
        )
        expect(interaction.editReply).toHaveBeenCalledWith({
            components: ['refreshed-row'],
        })
    })

    it('redraws the whole panel when the click came from it', async () => {
        const queue = createQueue({
            guild: { id: 'guild-1' },
            currentTrack: null,
            node: {
                isPaused: jest.fn().mockReturnValue(false),
                pause: jest.fn(),
                resume: jest.fn(),
            },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        getSongInfoMessageMock.mockReturnValue({
            messageId: 'panel-1',
            channelId: 'c1',
        })
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.PAUSE_RESUME),
            message: { id: 'panel-1', components: [] },
        }

        try {
            await handleMusicButtonInteraction(asButtonInteraction(interaction))
        } finally {
            getSongInfoMessageMock.mockReturnValue(undefined)
        }

        expect((queue.node as { pause: jest.Mock }).pause).toHaveBeenCalled()
        expect(refreshNowPlayingPanelMock).toHaveBeenCalledWith(queue)
        expect(interaction.editReply).not.toHaveBeenCalled()
    })

    it('Queue opens the queue for the clicker only', async () => {
        const queue = createQueue({ guild: { id: 'guild-1' } })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const { createQueueEmbed } = jest.requireMock(
            '../functions/music/commands/queue/queueEmbed',
        ) as { createQueueEmbed: jest.Mock }
        createQueueEmbed.mockResolvedValue({
            embed: { title: 'queue' },
            components: ['pages'],
        })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.QUEUE)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(createQueueEmbed).toHaveBeenCalledWith(
            queue,
            undefined,
            0,
            expect.anything(),
        )
        expect(interaction.followUp).toHaveBeenCalledWith({
            embeds: [{ title: 'queue' }],
            components: ['pages'],
            ephemeral: true,
        })
    })

    it('clear autoplay keeps the layout of the message it was clicked on', async () => {
        const asked = { metadata: {} }
        const pick = { metadata: { isAutoplay: true } }
        const queue = createQueue({
            guild: { id: 'guild-1' },
            repeatMode: 3,
            tracks: { toArray: () => [asked, pick] },
            removeTrack: jest.fn(),
            setRepeatMode: jest.fn(),
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const rows = [
            { components: [{ customId: 'music_stop' }] },
            { components: [{ customId: 'queue_page_1' }] },
        ]
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.CLEAR_AUTOPLAY),
            message: messageWithRows(rows),
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(queue.setRepeatMode).toHaveBeenCalledWith(0)
        expect((queue.removeTrack as jest.Mock).mock.calls).toEqual([[pick]])
        expect(refreshMusicComponentsMock).toHaveBeenCalledWith(
            rows,
            queue,
            expect.any(Function),
            panelLabels,
        )
        expect(interaction.editReply).toHaveBeenCalledWith({
            components: ['refreshed-row'],
        })
    })
})

describe('handleMusicButtonInteraction - voice channel guard (#3266)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('refuses a member in another voice channel than the bot', async () => {
        const queue = createQueue({
            channel: { id: 'vc-bot' },
            node: { skip: jest.fn() },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.SKIP)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith({
            embeds: [
                {
                    title: 'music.errors.notSameVoiceTitle',
                    description: 'music.errors.notSameVoice|<#vc-bot>',
                },
            ],
            ephemeral: true,
        })
        expect((queue.node as { skip: jest.Mock }).skip).not.toHaveBeenCalled()
    })

    it('refuses a member in no voice channel', async () => {
        const queue = createQueue({ node: { skip: jest.fn() } })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.SKIP),
            member: { voice: { channelId: null, channel: null } },
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(interaction.followUp).toHaveBeenCalledWith({
            embeds: [
                {
                    title: 'music.errors.notInVoiceTitle',
                    description: 'music.errors.notInVoice',
                },
            ],
            ephemeral: true,
        })
        expect((queue.node as { skip: jest.Mock }).skip).not.toHaveBeenCalled()
    })

    it('leaves XP leaderboard pages open to members outside the bot channel', async () => {
        const { levelService } = jest.requireMock('@lucky/shared/services')
        levelService.getLeaderboard.mockResolvedValue([])
        resolveGuildQueueMock.mockReturnValue({
            queue: createQueue({ channel: { id: 'vc-bot' } }),
            source: 'player',
        })
        const interaction = {
            ...createInteraction('leaderboard_page_1'),
            member: { voice: { channelId: null, channel: null } },
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(levelService.getLeaderboard).toHaveBeenCalledWith(
            '111111111111111111',
            50,
        )
        expect(resolveGuildQueueMock).not.toHaveBeenCalled()
        expect(interaction.followUp).not.toHaveBeenCalled()
    })

    it('keeps 👍/👎 for listeners even when the clicker manages the server', async () => {
        const { PermissionsBitField, PermissionFlagsBits } =
            jest.requireActual('discord.js')
        const queue = createQueue({ channel: { id: 'vc-bot' } })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.LIKE),
            memberPermissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(setFeedbackMock).not.toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            expect.objectContaining({ ephemeral: true }),
        )
    })

    it('lets a manager outside the bot channel use the controls', async () => {
        const { PermissionsBitField, PermissionFlagsBits } =
            jest.requireActual('discord.js')
        const queue = createQueue({
            channel: { id: 'vc-bot' },
            node: { skip: jest.fn() },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.SKIP),
            memberPermissions: new PermissionsBitField(
                PermissionFlagsBits.ManageGuild,
            ),
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect((queue.node as { skip: jest.Mock }).skip).toHaveBeenCalledTimes(
            1,
        )
    })

    it('lets a member in the bot voice channel skip', async () => {
        const queue = createQueue({
            channel: { id: 'vc-1' },
            node: { skip: jest.fn() },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(MUSIC_BUTTON_IDS.SKIP)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect((queue.node as { skip: jest.Mock }).skip).toHaveBeenCalledTimes(
            1,
        )
    })
})

describe('handleMusicButtonInteraction - DJ role', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getGuildSettingsMock.mockResolvedValue({ djRoleId: 'role-dj' })
    })

    function skipQueue() {
        const queue = createQueue({
            channel: { id: 'vc-1' },
            node: { skip: jest.fn() },
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        return queue
    }

    it('refuses skip to a listener without the DJ role', async () => {
        const queue = skipQueue()
        const interaction = createInteraction(MUSIC_BUTTON_IDS.SKIP)

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect((queue.node as { skip: jest.Mock }).skip).not.toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith({
            embeds: [
                { title: 'music.dj.onlyTitle', description: 'music.dj.only' },
            ],
            ephemeral: true,
        })
    })

    it('lets a listener with the DJ role skip', async () => {
        const queue = skipQueue()
        const interaction = {
            ...createInteraction(MUSIC_BUTTON_IDS.SKIP),
            member: {
                voice: { channelId: 'vc-1', channel: { id: 'vc-1' } },
                roles: ['role-dj'],
            },
        }

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect((queue.node as { skip: jest.Mock }).skip).toHaveBeenCalledTimes(
            1,
        )
    })

    it('lets anyone skip when no DJ role is set', async () => {
        getGuildSettingsMock.mockResolvedValue(null)
        const queue = skipQueue()

        await handleMusicButtonInteraction(
            asButtonInteraction(createInteraction(MUSIC_BUTTON_IDS.SKIP)),
        )

        expect((queue.node as { skip: jest.Mock }).skip).toHaveBeenCalledTimes(
            1,
        )
    })

    it('keeps 👍 open to every listener', async () => {
        resolveGuildQueueMock.mockReturnValue({
            queue: createQueue({
                guild: { id: 'guild-1' },
                channel: { id: 'vc-1' },
                currentTrack: { title: 'Song', author: 'Artist' },
            }),
            source: 'player',
        })
        setFeedbackMock.mockResolvedValue(true)
        voteAskMock.mockResolvedValue(null)

        await handleMusicButtonInteraction(
            asButtonInteraction({
                ...createInteraction(MUSIC_BUTTON_IDS.LIKE),
                user: { id: 'user-1', username: 'listener' },
            }),
        )

        expect(setFeedbackMock).toHaveBeenCalled()
    })
})

describe('handleMusicButtonInteraction - Play now on a queued song', () => {
    const asked = { id: 'asked', title: 'Asked', requestedBy: { tag: 'ana' } }

    beforeEach(() => {
        jest.clearAllMocks()
        getGuildSettingsMock.mockResolvedValue(null)
    })

    function press(tracks: unknown[]) {
        const node = { skip: jest.fn(), remove: jest.fn() }
        const queue = createQueue({
            guild: { id: 'guild-1' },
            channel: { id: 'vc-1' },
            currentTrack: { id: 'playing' },
            tracks: { toArray: () => tracks, at: (i: number) => tracks[i] },
            node,
            insertTrack: jest.fn(),
        })
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        const interaction = createInteraction(`${PLAY_NOW_BUTTON_PREFIX}asked`)
        return { node, interaction }
    }

    it('plays the song and turns the reply into a now-playing one', async () => {
        const { node, interaction } = press([asked])

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(node.skip).toHaveBeenCalledTimes(1)
        expect(interaction.editReply).toHaveBeenCalledWith({
            embeds: [{ kind: 'nowPlaying', track: asked }],
            components: [],
        })
    })

    it('says the song is gone, takes the button off and skips nothing', async () => {
        const { node, interaction } = press([{ id: 'other' }])

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(node.skip).not.toHaveBeenCalled()
        expect(interaction.editReply).toHaveBeenCalledWith({ components: [] })
        expect(interaction.followUp).toHaveBeenCalledWith({
            content: 'music.buttons.playNowGone',
            ephemeral: true,
        })
    })

    it('refuses a listener without the DJ role', async () => {
        getGuildSettingsMock.mockResolvedValue({ djRoleId: 'role-dj' })
        const { node, interaction } = press([asked])

        await handleMusicButtonInteraction(asButtonInteraction(interaction))

        expect(node.skip).not.toHaveBeenCalled()
        expect(interaction.editReply).not.toHaveBeenCalled()
    })
})

describe('handleMusicButtonInteraction - acts before Discord confirms the press', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getGuildSettingsMock.mockResolvedValue(null)
    })

    const settle = () => new Promise((resolve) => setImmediate(resolve))

    /** Presses a button whose confirmation is still on its way. */
    function press(customId: string, queue: unknown) {
        resolveGuildQueueMock.mockReturnValue({ queue, source: 'player' })
        let confirm: () => void = () => {}
        let refuse: (error: Error) => void = () => {}
        const interaction = createInteraction(customId)
        interaction.deferUpdate.mockReturnValue(
            new Promise<void>((resolve, reject) => {
                confirm = resolve
                refuse = reject
            }),
        )
        const done = handleMusicButtonInteraction(
            asButtonInteraction(interaction),
        )
        return {
            interaction,
            done,
            confirm: () => confirm(),
            refuse: (error: Error) => refuse(error),
        }
    }

    function playing() {
        return createQueue({
            guild: { id: 'guild-1' },
            channel: { id: 'vc-1' },
            currentTrack: { title: 'Song' },
            node: {
                isPaused: jest.fn().mockReturnValue(false),
                pause: jest.fn(),
                resume: jest.fn(),
                skip: jest.fn(),
            },
            delete: jest.fn(),
        }) as any
    }

    function expectSilent(interaction: ReturnType<typeof createInteraction>) {
        expect(interaction.editReply).not.toHaveBeenCalled()
        expect(interaction.followUp).not.toHaveBeenCalled()
        expect(maybePromptMock).not.toHaveBeenCalled()
        expect(refreshNowPlayingPanelMock).not.toHaveBeenCalled()
    }

    it.each([
        ['skip', MUSIC_BUTTON_IDS.SKIP, (q: any) => q.node.skip],
        ['pause', MUSIC_BUTTON_IDS.PAUSE_RESUME, (q: any) => q.node.pause],
        ['stop', MUSIC_BUTTON_IDS.STOP, (q: any) => q.delete],
    ])(
        '%s takes effect at once and writes to Discord only after it',
        async (_name, customId, action) => {
            const queue = playing()
            const { interaction, done, confirm } = press(customId, queue)

            await settle()
            expect(action(queue)).toHaveBeenCalledTimes(1)
            expectSilent(interaction)

            confirm()
            await done
            expect(maybePromptMock).toHaveBeenCalledTimes(1)
        },
    )

    it('leaves the other buttons waiting for the confirmation', async () => {
        const queue = createQueue()
        queue.history.previousTrack = partial({ id: 't1' })
        const { done, confirm } = press(MUSIC_BUTTON_IDS.PREVIOUS, queue)

        await settle()
        expect(queue.history.back).not.toHaveBeenCalled()

        confirm()
        await done
        expect(queue.history.back).toHaveBeenCalledTimes(1)
    })

    it.each([
        [
            'another voice channel',
            () => ({ ...playing(), channel: { id: 'x' } }),
        ],
        ['no queue', () => null],
        [
            'no DJ role',
            () => {
                getGuildSettingsMock.mockResolvedValue({ djRoleId: 'role-dj' })
                return playing()
            },
        ],
    ])('refuses only after the confirmation: %s', async (_name, queueOf) => {
        const { interaction, done, confirm } = press(
            MUSIC_BUTTON_IDS.SKIP,
            queueOf(),
        )

        await settle()
        expectSilent(interaction)

        confirm()
        await done
        expect(interaction.followUp).toHaveBeenCalledTimes(1)
    })

    it('reports a failed action after the confirmation', async () => {
        const queue = playing()
        queue.node.skip.mockImplementation(() => {
            throw new Error('boom')
        })
        const { interaction, done, confirm } = press(
            MUSIC_BUTTON_IDS.SKIP,
            queue,
        )

        await settle()
        expectSilent(interaction)

        confirm()
        await done
        expect(interaction.editReply).toHaveBeenCalledTimes(1)
    })

    it('counts a press Discord had already expired', async () => {
        const { interaction, done, refuse } = press(
            MUSIC_BUTTON_IDS.SKIP,
            playing(),
        )

        refuse(Object.assign(new Error('Unknown interaction'), { code: 10062 }))
        await done
        expect(expiredMock).toHaveBeenCalledTimes(1)
        expectSilent(interaction)
    })
})
