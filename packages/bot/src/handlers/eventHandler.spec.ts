import {
    Events,
    ChannelType,
    type ChatInputCommandInteraction,
    type Interaction,
} from 'discord.js'
import handleEvents, { registerInteractionHandler } from './eventHandler'
import { setStandby } from '../services/handover/handoverState'
import {
    markGuildHandedOut,
    markGuildHandoverInFlight,
    markGuildReceived,
    resetGuildHandoverStateForTests,
} from '../services/handover/guildHandoverState'
import { asClient } from '../../tests/utils/handlers/handlerFixtures'

const interactionReplyMock = jest.fn()
const createUserFriendlyErrorMock = jest.fn()
const handleMessageCreateMock = jest.fn()
const handleMemberEventsMock = jest.fn()
const handleAuditEventsMock = jest.fn()
const handleReactionEventsMock = jest.fn()
const handleMusicButtonInteractionMock = jest.fn()
const handleButtonInteractionMock = jest.fn()
const handleFeedbackReportButtonMock = jest.fn()
const handleFeedbackModalSubmitMock = jest.fn()
const handleReminderStopButtonMock = jest.fn()
const createOnboardingStationRowMock = jest.fn(async () => ({}))
const handleOnboardingStationButtonMock = jest.fn()
const executeCommandMock = jest.fn()
const executeContextMenuMock = jest.fn()
const handleHelpCategorySelectMock = jest.fn()
const errorLogMock = jest.fn()
const recordExpiredInteractionMock = jest.fn()
const infoLogMock = jest.fn()
const debugLogMock = jest.fn()
const telemetryLogMock = jest.fn()
const captureExceptionMock = jest.fn()
const namedSessionListMock = jest.fn()
const findLikedTracksMock = jest.fn()
const searchSpotifyAlbumsMock = jest.fn()
const suggestTracksMock = jest.fn()
jest.mock('./trackSuggestions', () => ({
    suggestTracks: (...args: unknown[]) => suggestTracksMock(...args),
}))
const serverPlaylistChoiceMock = jest.fn(async () => [] as unknown[])
jest.mock('../functions/music/commands/play/serverPlaylistPlay', () => ({
    serverPlaylistChoice: (...args: unknown[]) =>
        serverPlaylistChoiceMock(...(args as [])),
}))
const handleChristmasMixButtonMock = jest.fn()
jest.mock('../functions/music/christmasMixButton', () => ({
    handleChristmasMixButton: (...args: unknown[]) =>
        handleChristmasMixButtonMock(...args),
}))
const cleanupGuildStateMock = jest.fn()
const recordGuildJoinMock = jest.fn(async () => undefined)
const recordGuildLeaveMock = jest.fn(async () => undefined)
const syncGuildsOnReadyMock = jest.fn(async () => undefined)
const guildJoinsTotalIncMock = jest.fn()
const guildLeavesTotalIncMock = jest.fn()

jest.mock('../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('@lucky/shared/utils/general/errorSanitizer', () => ({
    createUserFriendlyError: (...args: unknown[]) =>
        createUserFriendlyErrorMock(...args),
    // Unknown errors keep their own text, so the reply is that mock's text.
    classifyUserFriendlyError: (...args: unknown[]) => ({
        key: null,
        message: createUserFriendlyErrorMock(...args),
    }),
}))

jest.mock('./messageHandler', () => ({
    handleMessageCreate: (...args: unknown[]) =>
        handleMessageCreateMock(...args),
}))

jest.mock('./memberHandler', () => ({
    handleMemberEvents: (...args: unknown[]) => handleMemberEventsMock(...args),
}))

jest.mock('./auditHandler', () => ({
    handleAuditEvents: (...args: unknown[]) => handleAuditEventsMock(...args),
}))

jest.mock('./reactionHandler', () => ({
    handleReactionEvents: (...args: unknown[]) =>
        handleReactionEventsMock(...args),
}))

jest.mock('./musicButtonHandler', () => ({
    handleMusicButtonInteraction: (...args: unknown[]) =>
        handleMusicButtonInteractionMock(...args),
}))

jest.mock('./onboardingStation', () => ({
    createOnboardingStationRow: (
        ...args: Parameters<typeof createOnboardingStationRowMock>
    ) => createOnboardingStationRowMock(...args),
    handleOnboardingStationButton: (...args: unknown[]) =>
        handleOnboardingStationButtonMock(...args),
    ONBOARDING_STATION_BUTTON_PREFIX: 'station_',
}))

const buildOnboardingEmbedMock = jest.fn(() => ({
    toJSON: () => ({ title: 'mocked embed', description: 'mocked desc' }),
}))
jest.mock('./onboardingEmbed', () => ({
    buildOnboardingEmbed: (
        ...args: Parameters<typeof buildOnboardingEmbedMock>
    ) => buildOnboardingEmbedMock(...args),
}))

jest.mock('./commandsHandler', () => ({
    executeCommand: (...args: unknown[]) => executeCommandMock(...args),
    executeContextMenu: (...args: unknown[]) => executeContextMenuMock(...args),
}))

const recordCommandEventMock = jest.fn()
jest.mock('../utils/monitoring/recordCommandEvent', () => ({
    recordCommandEvent: (...args: unknown[]) => recordCommandEventMock(...args),
}))

jest.mock('./feedbackButtonHandler', () => ({
    handleFeedbackReportButton: (...args: unknown[]) =>
        handleFeedbackReportButtonMock(...args),
    handleFeedbackModalSubmit: (...args: unknown[]) =>
        handleFeedbackModalSubmitMock(...args),
}))

jest.mock('../functions/general/reminderStopButton', () => ({
    REMINDER_STOP_BUTTON_PREFIX: 'remind_stop:',
    handleReminderStopButton: (...args: unknown[]) =>
        handleReminderStopButtonMock(...args),
}))

jest.mock('../functions/general/commands/help', () => ({
    HELP_CATEGORY_SELECT_ID: 'help_category_select_id',
    handleHelpCategorySelect: (...args: unknown[]) =>
        handleHelpCategorySelectMock(...args),
}))

// Mock the batch worker — its real module pulls in BatchJobService → prismaClient
// (which uses import.meta) and is irrelevant to event routing.
jest.mock('../workers/batchJobWorker', () => ({
    // Plain functions (not jest.fn) so resetMocks doesn't wipe the Promise return.
    startBatchJobWorker: () => Promise.resolve(),
    stopBatchJobWorker: () => Promise.resolve(),
}))

const recordActivationEventMock = jest.fn(async (..._args: unknown[]) => true)
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...args: unknown[]) =>
        recordActivationEventMock(...args),
    reactionRolesService: {
        handleButtonInteraction: (...args: unknown[]) =>
            handleButtonInteractionMock(...args),
    },
}))

const translatorForInteractionMock = jest.fn(async () => (key: string) => key)
const handlePortraitShareButtonMock = jest.fn()
// The portrait button reads history and votes through the shared Prisma client.
jest.mock('../functions/music/recapYearMine', () => ({
    handleYearMineButton: jest.fn(),
    handleYearMineShareButton: jest.fn(),
    RECAP_YEAR_MINE_BUTTON_ID: 'recap_year_mine',
    isYearMineShareId: (id: string) =>
        id === 'recap_year_mine_share' ||
        id.startsWith('recap_year_mine_share:'),
}))
jest.mock('../functions/music/portraitShareButton', () => ({
    handlePortraitShareButton: (...args: unknown[]) =>
        handlePortraitShareButtonMock(...args),
}))
jest.mock('../functions/music/commands/portrait', () => ({
    PORTRAIT_SHARE_BUTTON_ID: 'portrait_share',
}))
jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (
        ...args: Parameters<typeof translatorForInteractionMock>
    ) => translatorForInteractionMock(...args),
}))

jest.mock('../services/likedTracks', () => ({
    findLikedTracks: (...args: unknown[]) => findLikedTracksMock(...args),
}))

jest.mock('../services/musicManagement/namedSessions', () => ({
    namedSessionService: {
        list: (...args: unknown[]) => namedSessionListMock(...args),
    },
}))

const noteReplyActivityMock = jest.fn()
jest.mock('./player/replyCleanup', () => ({
    noteReplyActivity: (...a: unknown[]) => noteReplyActivityMock(...a),
}))
jest.mock('./player/nowPlayingDisplay', () => ({
    cleanupGuildState: (...args: unknown[]) => cleanupGuildStateMock(...args),
}))

const clearAutoplayGuildStateMock = jest.fn()
jest.mock('../services/musicRecommendation/autoplay/replenisher', () => ({
    clearAutoplayGuildState: (...args: unknown[]) =>
        clearAutoplayGuildStateMock(...args),
}))

jest.mock('@lucky/shared/utils', () => ({
    searchSpotifyAlbums: (...args: unknown[]) =>
        searchSpotifyAlbumsMock(...args),
    errorLog: (...args: unknown[]) => errorLogMock(...args),
    infoLog: (...args: unknown[]) => infoLogMock(...args),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    telemetryLog: (...args: unknown[]) => telemetryLogMock(...args),
    captureException: (...args: unknown[]) => captureExceptionMock(...args),
    // Pass-through: the eventHandler test is not about Sentry scoping or
    // AsyncLocalStorage, it only needs the interaction body to run. Isolation behaviour is
    // covered where it lives, in shared.
    runWithLogContext: <T>(_ctx: unknown, fn: () => T): T => fn(),
    withSentryRequestScope: <T>(_ctx: unknown, fn: () => T): T => fn(),
}))

jest.mock('@lucky/shared/utils/support/correlationId', () => ({
    mintCorrelationId: () => 'test-cid',
}))

const recordGuildLeaveContextMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve(undefined),
)
jest.mock('../services/guildLeaveContext', () => ({
    recordGuildLeaveContext: (...args: unknown[]) =>
        recordGuildLeaveContextMock(...args),
}))
const sendRemovalSurveyMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve('sent'),
)
const handleRemovalSurveySelectMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve(undefined),
)
jest.mock('../services/removalSurvey/removalSurvey', () => ({
    REMOVAL_SURVEY_SELECT_PREFIX: 'removal_survey:',
    sendRemovalSurvey: (...args: unknown[]) => sendRemovalSurveyMock(...args),
    handleRemovalSurveySelect: (...args: unknown[]) =>
        handleRemovalSurveySelectMock(...args),
}))
jest.mock('../services/guildMembershipService', () => ({
    recordGuildJoin: async (...args: Parameters<typeof recordGuildJoinMock>) =>
        recordGuildJoinMock(...args),
    recordGuildLeave: async (
        ...args: Parameters<typeof recordGuildLeaveMock>
    ) => recordGuildLeaveMock(...args),
    syncGuildsOnReady: async (
        ...args: Parameters<typeof syncGuildsOnReadyMock>
    ) => syncGuildsOnReadyMock(...args),
}))

jest.mock('../utils/general/expiredInteraction', () => ({
    isExpiredInteractionError: (error: { code?: unknown }) =>
        error.code === 10062,
    recordExpiredInteraction: (...args: unknown[]) =>
        recordExpiredInteractionMock(...args),
}))

jest.mock('../utils/monitoring/prometheus', () => ({
    guildJoinsTotal: {
        inc: (...args: unknown[]) => guildJoinsTotalIncMock(...args),
    },
    guildLeavesTotal: {
        inc: (...args: unknown[]) => guildLeavesTotalIncMock(...args),
    },
}))

function createMockClient() {
    const onMock = jest.fn()
    const onceMock = jest.fn()
    const client = {
        on: onMock,
        once: onceMock,
        isReady: () => false,
        commands: new Map<
            string,
            { execute: (...args: unknown[]) => Promise<void> }
        >(),
        guilds: {
            cache: { size: 0 },
        },
    }

    return { client, onMock, onceMock }
}

function getInteractionCreateHandler(
    onMock: jest.Mock,
): ((interaction: Interaction) => void) | undefined {
    const call = onMock.mock.calls.find(
        (args) => args[0] === Events.InteractionCreate,
    )
    return call?.[1] as ((interaction: Interaction) => void) | undefined
}

type AutocompleteMockOptions = {
    guildId?: string | null
    commandName?: string
    subcommand?: string | null
    focusedName?: string
    focusedValue?: string
    artist?: string | null
    provider?: string | null
    respondMock?: jest.Mock
}

function createAutocompleteInteraction(
    options: AutocompleteMockOptions = {},
): Interaction {
    const respondMock = options.respondMock ?? jest.fn()
    return {
        isAutocomplete: () => true,
        isChatInputCommand: () => false,
        user: { id: 'user-1' },
        guildId: options.guildId === undefined ? 'guild-1' : options.guildId,
        commandName: options.commandName ?? 'session',
        options: {
            getSubcommand: jest
                .fn()
                .mockReturnValue(options.subcommand ?? 'restore'),
            getFocused: jest.fn().mockReturnValue({
                name: options.focusedName ?? 'name',
                value: options.focusedValue ?? '',
            }),
            getString: jest.fn((name: string) =>
                name === 'provider'
                    ? (options.provider ?? null)
                    : (options.artist ?? null),
            ),
        },
        respond: respondMock,
    } as unknown as Interaction
}

describe('eventHandler', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        createUserFriendlyErrorMock.mockReturnValue('Friendly error')
        namedSessionListMock.mockResolvedValue([])
        translatorForInteractionMock.mockResolvedValue((key: string) => key)
        buildOnboardingEmbedMock.mockReturnValue({
            toJSON: () => ({
                title: 'mocked embed',
                description: 'mocked desc',
            }),
        })
    })

    // Drain all pending microtasks so fire-and-forget async handlers
    // (the .catch() wrapper in handleEvents) fully settle before assertions.
    const flushAsyncHandlers = () =>
        new Promise<void>((resolve) => setImmediate(resolve))

    it('replies with command-not-found message when command is missing', async () => {
        const { client, onMock } = createMockClient()
        handleEvents(asClient(client))

        const interactionHandler = getInteractionCreateHandler(onMock)
        expect(interactionHandler).toBeDefined()

        interactionHandler?.({
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'unknown',
            replied: false,
            deferred: false,
        } as unknown as Interaction)

        await flushAsyncHandlers()

        expect(interactionReplyMock).toHaveBeenCalledWith({
            interaction: expect.objectContaining({ commandName: 'unknown' }),
            content: {
                content: 'This command is not available.',
                ephemeral: true,
            },
        })
        expect(recordCommandEventMock).toHaveBeenCalledWith(
            expect.objectContaining({
                kind: 'slash',
                outcome: 'user_error',
                known: false,
            }),
        )
    })

    it('stamps the unknown-command event with a start time taken before the lookup', async () => {
        let tick = 1000
        const nowSpy = jest
            .spyOn(Date, 'now')
            .mockImplementation(() => (tick += 100))
        try {
            let recordedAt = 0
            recordCommandEventMock.mockImplementationOnce(() => {
                recordedAt = Date.now()
            })
            const { client, onMock } = createMockClient()
            handleEvents(asClient(client))

            getInteractionCreateHandler(onMock)?.({
                isAutocomplete: () => false,
                isButton: () => false,
                isMessageContextMenuCommand: () => false,
                isModalSubmit: () => false,
                isChannelSelectMenu: () => false,
                isStringSelectMenu: () => false,
                isChatInputCommand: () => true,
                commandName: 'unknown',
                replied: false,
                deferred: false,
            } as unknown as Interaction)
            await flushAsyncHandlers()

            const call = recordCommandEventMock.mock.calls.at(-1)?.[0] as {
                startedAt: number
            }
            // A start time taken at record time would equal or exceed recordedAt.
            expect(call.startedAt).toBeLessThan(recordedAt)
        } finally {
            nowSpy.mockRestore()
        }
    })

    it('routes a chat-input command through executeCommand (spam-cooldown, feature-toggle and permission guard, #2483)', async () => {
        const { client, onMock } = createMockClient()
        client.commands.set('play', { execute: jest.fn() })
        handleEvents(asClient(client))

        const interactionHandler = getInteractionCreateHandler(onMock)
        const interaction = {
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'play',
            guildId: 'guild-9',
            user: { id: 'user-1' },
            replied: false,
            deferred: false,
        } as unknown as Interaction

        interactionHandler?.(interaction)
        await flushAsyncHandlers()

        // Slash commands must go through the same guard executeContextMenu
        // already goes through, not call command.execute() directly.
        expect(executeCommandMock).toHaveBeenCalledWith({ interaction, client })
    })

    it('does not call executeCommand when the command is not found', async () => {
        const { client, onMock } = createMockClient()
        handleEvents(asClient(client))
        const interactionHandler = getInteractionCreateHandler(onMock)

        interactionHandler?.({
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'unknown',
            replied: false,
            deferred: false,
        } as unknown as Interaction)

        await flushAsyncHandlers()

        expect(executeCommandMock).not.toHaveBeenCalled()
    })

    it('routes a message context-menu interaction to executeContextMenu', async () => {
        const { client, onMock } = createMockClient()
        handleEvents(asClient(client))
        const interactionHandler = getInteractionCreateHandler(onMock)

        const interaction = {
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => true,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => false,
        } as unknown as Interaction

        interactionHandler?.(interaction)
        await flushAsyncHandlers()

        expect(executeContextMenuMock).toHaveBeenCalledWith({
            interaction,
            client,
        })
    })

    it('sends user-friendly error reply when command execution fails', async () => {
        const { client, onMock } = createMockClient()
        client.commands.set('broken', { execute: jest.fn() })
        // executeCommand normally swallows command errors itself; this
        // simulates it rethrowing to exercise the generic safety-net catch
        // in runInteraction.
        executeCommandMock.mockRejectedValueOnce(new Error('raw failure'))
        handleEvents(asClient(client))

        const interactionHandler = getInteractionCreateHandler(onMock)
        expect(interactionHandler).toBeDefined()

        interactionHandler?.({
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'broken',
            replied: true,
            deferred: false,
        } as unknown as ChatInputCommandInteraction)

        await flushAsyncHandlers()

        expect(createUserFriendlyErrorMock).toHaveBeenCalledWith(
            expect.any(Error),
        )
        expect(interactionReplyMock).toHaveBeenCalledWith({
            interaction: expect.objectContaining({ commandName: 'broken' }),
            content: {
                content: 'Friendly error',
                ephemeral: true,
            },
        })
    })

    it('captures command error to Sentry and attempts to reply', async () => {
        const { client, onMock } = createMockClient()
        const originalError = new Error('original command failure')
        client.commands.set('broken', { execute: jest.fn() })
        executeCommandMock.mockRejectedValueOnce(originalError)
        const replyError = new Error('Discord API unavailable')
        interactionReplyMock.mockRejectedValueOnce(replyError)

        handleEvents(asClient(client))

        const interactionHandler = getInteractionCreateHandler(onMock)
        expect(interactionHandler).toBeDefined()

        interactionHandler?.({
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'broken',
            guildId: 'guild-123',
            user: { id: 'user-456' },
            replied: true,
            deferred: false,
        } as unknown as ChatInputCommandInteraction)

        await flushAsyncHandlers()

        // Original command error is captured in handleInteractionError
        expect(captureExceptionMock).toHaveBeenCalledWith(originalError, {
            command: 'broken',
            guildId: 'guild-123',
            userId: 'user-456',
        })
        // interactionReply is called to send user-friendly error
        expect(interactionReplyMock).toHaveBeenCalledWith({
            interaction: expect.objectContaining({
                commandName: 'broken',
                guildId: 'guild-123',
            }),
            content: {
                content: 'Friendly error',
                ephemeral: true,
            },
        })
        // Note: reply failure is now captured inside interactionReply(),
        // not in the eventHandler
    })

    it('does not crash when createUserFriendlyError throws', async () => {
        const { client, onMock } = createMockClient()
        const originalError = new Error('original command failure')
        client.commands.set('broken', { execute: jest.fn() })
        executeCommandMock.mockRejectedValueOnce(originalError)
        // Make createUserFriendlyError throw
        createUserFriendlyErrorMock.mockImplementation(() => {
            throw new Error('Failed to sanitize error')
        })

        handleEvents(asClient(client))

        const interactionHandler = getInteractionCreateHandler(onMock)
        expect(interactionHandler).toBeDefined()

        interactionHandler?.({
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'broken',
            guildId: 'guild-123',
            user: { id: 'user-456' },
            replied: true,
            deferred: false,
        } as unknown as ChatInputCommandInteraction)

        await flushAsyncHandlers()

        // Original error is still captured
        expect(captureExceptionMock).toHaveBeenCalledWith(originalError, {
            command: 'broken',
            guildId: 'guild-123',
            userId: 'user-456',
        })
        // Fallback reply is sent despite createUserFriendlyError throwing
        expect(interactionReplyMock).toHaveBeenCalledWith({
            interaction: expect.objectContaining({
                commandName: 'broken',
                guildId: 'guild-123',
            }),
            content: {
                content:
                    'An unexpected error occurred. Please try again later.',
                ephemeral: true,
            },
        })
    })

    describe('handleAutocomplete', () => {
        async function dispatchAutocomplete(
            interaction: Interaction,
        ): Promise<void> {
            const { client, onMock } = createMockClient()
            handleEvents(asClient(client))
            const handler = getInteractionCreateHandler(onMock)
            handler?.(interaction)
            await flushAsyncHandlers()
        }

        it('responds with session name choices for restore subcommand', async () => {
            namedSessionListMock.mockResolvedValue([
                { name: 'chill-vibes' },
                { name: 'workout-mix' },
            ])
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                subcommand: 'restore',
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(namedSessionListMock).toHaveBeenCalledWith('guild-1')
            expect(respondMock).toHaveBeenCalledWith([
                { name: 'chill-vibes', value: 'chill-vibes' },
                { name: 'workout-mix', value: 'workout-mix' },
            ])
        })

        it("offers the member's own liked songs for /liked remove", async () => {
            findLikedTracksMock.mockResolvedValue([
                { id: 'liked-1', title: 'Creep', author: 'Radiohead' },
            ])
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                commandName: 'liked',
                subcommand: 'remove',
                focusedName: 'song',
                focusedValue: 'cre',
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(findLikedTracksMock).toHaveBeenCalledWith(
                'user-1',
                'cre',
                25,
            )
            expect(respondMock).toHaveBeenCalledWith([
                { name: 'Creep, Radiohead', value: 'liked-1' },
            ])
        })

        it('responds with session name choices for delete subcommand', async () => {
            namedSessionListMock.mockResolvedValue([{ name: 'party' }])
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                subcommand: 'delete',
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(respondMock).toHaveBeenCalledWith([
                { name: 'party', value: 'party' },
            ])
        })

        it('caps autocomplete response to the Discord limit of 25', async () => {
            namedSessionListMock.mockResolvedValue(
                Array.from({ length: 40 }, (_, i) => ({
                    name: `session-${i}`,
                })),
            )
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            const choices = respondMock.mock.calls[0]?.[0] as unknown[]
            expect(choices).toHaveLength(25)
        })

        it('responds with an empty list when guildId is missing', async () => {
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                guildId: null,
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(respondMock).toHaveBeenCalledWith([])
            expect(namedSessionListMock).not.toHaveBeenCalled()
        })

        it('responds with an empty list for unrelated commands', async () => {
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                commandName: 'play',
                subcommand: null,
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(respondMock).toHaveBeenCalledWith([])
            expect(namedSessionListMock).not.toHaveBeenCalled()
        })

        it('answers the /search query option with track suggestions', async () => {
            const choices = [
                {
                    name: 'Creep, Radiohead',
                    value: 'https://open.spotify.com/track/t1',
                },
            ]
            suggestTracksMock.mockResolvedValue(choices)
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'search',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'creep',
                    respondMock,
                }),
            )

            expect(suggestTracksMock).toHaveBeenCalledWith('creep')
            expect(respondMock).toHaveBeenCalledWith(choices)
        })

        it('answers the /play query option with the same track suggestions', async () => {
            const choices = [
                {
                    name: 'Let It Happen, Tame Impala',
                    value: 'https://open.spotify.com/track/t2',
                },
            ]
            suggestTracksMock.mockResolvedValue(choices)
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'play',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'let it hap',
                    respondMock,
                }),
            )

            expect(suggestTracksMock).toHaveBeenCalledWith('let it hap')
            expect(respondMock).toHaveBeenCalledWith(choices)
        })

        it('puts the server playlist first among the /play suggestions', async () => {
            const playlist = {
                name: '🎶 Server playlist (10 songs)',
                value: 'lucky:server-playlist',
            }
            const track = {
                name: 'Playlist, Someone',
                value: 'https://open.spotify.com/track/t3',
            }
            serverPlaylistChoiceMock.mockResolvedValueOnce([playlist])
            suggestTracksMock.mockResolvedValue([track])
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'play',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'playlist',
                    respondMock,
                }),
            )

            expect(serverPlaylistChoiceMock).toHaveBeenCalledWith(
                expect.any(String),
                'playlist',
                expect.any(Function),
            )
            expect(respondMock).toHaveBeenCalledWith([playlist, track])
        })

        it('offers the DJ before anything else while nothing is typed', async () => {
            serverPlaylistChoiceMock.mockResolvedValueOnce([
                { name: 'Server playlist', value: 'lucky:server-playlist' },
            ])
            suggestTracksMock.mockResolvedValue([])
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'play',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: '',
                    respondMock,
                }),
            )

            expect(
                respondMock.mock.calls[0][0].map(
                    (choice: { value: string }) => choice.value,
                ),
            ).toEqual(['lucky:dj', 'lucky:server-playlist'])
        })

        it('answers "genre ro" with genres instead of songs', async () => {
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'play',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'genre ro',
                    respondMock,
                }),
            )

            expect(suggestTracksMock).not.toHaveBeenCalled()
            expect(
                respondMock.mock.calls[0][0].map(
                    (choice: { value: string }) => choice.value,
                ),
            ).toContain('lucky:genre:rock')
        })

        it('leaves the server playlist out when a provider is picked', async () => {
            suggestTracksMock.mockResolvedValue([])
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'play',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: '',
                    provider: 'youtube',
                    respondMock,
                }),
            )

            expect(serverPlaylistChoiceMock).not.toHaveBeenCalled()
            expect(respondMock).toHaveBeenCalledWith([])
        })

        it('suggests Spotify albums for the /album query option', async () => {
            searchSpotifyAlbumsMock.mockResolvedValue([
                {
                    id: 'a1',
                    name: 'Abbey Road',
                    artist: 'The Beatles',
                    url: 'https://open.spotify.com/album/a1',
                },
            ])
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'album',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'abbey',
                    artist: 'Beatles',
                    respondMock,
                }),
            )

            expect(searchSpotifyAlbumsMock).toHaveBeenCalledWith(
                'abbey Beatles',
                10,
            )
            expect(respondMock).toHaveBeenCalledWith([
                {
                    name: 'Abbey Road, The Beatles',
                    value: 'https://open.spotify.com/album/a1',
                },
            ])
        })

        it('keeps an album suggestion name within the Discord limit', async () => {
            searchSpotifyAlbumsMock.mockResolvedValue([
                {
                    id: 'a1',
                    name: 'A'.repeat(150),
                    artist: 'Someone',
                    url: 'https://open.spotify.com/album/a1',
                },
            ])
            const respondMock = jest.fn()

            await dispatchAutocomplete(
                createAutocompleteInteraction({
                    commandName: 'album',
                    subcommand: null,
                    focusedName: 'query',
                    focusedValue: 'aaaa',
                    respondMock,
                }),
            )

            const [choices] = respondMock.mock.calls[0] as [{ name: string }[]]
            expect(choices[0].name).toHaveLength(100)
        })

        it.each(['a', 'https://open.spotify.com/album/a1'])(
            'skips the album lookup for %s',
            async (focusedValue) => {
                const respondMock = jest.fn()

                await dispatchAutocomplete(
                    createAutocompleteInteraction({
                        commandName: 'album',
                        subcommand: null,
                        focusedName: 'query',
                        focusedValue,
                        respondMock,
                    }),
                )

                expect(searchSpotifyAlbumsMock).not.toHaveBeenCalled()
                expect(respondMock).toHaveBeenCalledWith([])
            },
        )

        it('answers with no album suggestions when the lookup is too slow', async () => {
            jest.useFakeTimers()
            try {
                searchSpotifyAlbumsMock.mockReturnValue(new Promise(() => {}))
                const respondMock = jest.fn()

                const pending = dispatchAutocomplete(
                    createAutocompleteInteraction({
                        commandName: 'album',
                        subcommand: null,
                        focusedName: 'query',
                        focusedValue: 'abbey road',
                        respondMock,
                    }),
                )
                await jest.advanceTimersByTimeAsync(2500)
                await pending

                expect(respondMock).toHaveBeenCalledWith([])
            } finally {
                jest.useRealTimers()
            }
        })

        it('asks Spotify once for the same album text typed twice', async () => {
            searchSpotifyAlbumsMock.mockResolvedValue([
                {
                    name: 'Revolver',
                    artist: 'The Beatles',
                    url: 'https://open.spotify.com/album/rev',
                },
            ])
            const respondMock = jest.fn()
            const ask = (focusedValue: string) =>
                dispatchAutocomplete(
                    createAutocompleteInteraction({
                        commandName: 'album',
                        subcommand: null,
                        focusedName: 'query',
                        focusedValue,
                        respondMock,
                    }),
                )

            await ask('revolver')
            await ask('  Revolver ')

            expect(searchSpotifyAlbumsMock).toHaveBeenCalledTimes(1)
            expect(respondMock).toHaveBeenCalledTimes(2)
            expect(respondMock.mock.calls[1]).toEqual(respondMock.mock.calls[0])
        })

        it('does not remember an album lookup that timed out', async () => {
            jest.useFakeTimers()
            try {
                searchSpotifyAlbumsMock.mockReturnValue(new Promise(() => {}))
                const ask = () =>
                    dispatchAutocomplete(
                        createAutocompleteInteraction({
                            commandName: 'album',
                            subcommand: null,
                            focusedName: 'query',
                            focusedValue: 'let it be',
                            respondMock: jest.fn(),
                        }),
                    )

                const first = ask()
                await jest.advanceTimersByTimeAsync(2500)
                await first
                const second = ask()
                await jest.advanceTimersByTimeAsync(2500)
                await second

                expect(searchSpotifyAlbumsMock).toHaveBeenCalledTimes(2)
            } finally {
                jest.useRealTimers()
            }
        })

        it('counts suggestions that reached Discord too late instead of logging an error', async () => {
            namedSessionListMock.mockResolvedValue([])
            const interaction = createAutocompleteInteraction({
                respondMock: jest.fn().mockRejectedValue(
                    Object.assign(new Error('Unknown interaction'), {
                        code: 10062,
                    }),
                ),
            })

            await dispatchAutocomplete(interaction)

            expect(recordExpiredInteractionMock).toHaveBeenCalledWith(
                'session:autocomplete',
                'guild-1',
            )
            expect(errorLogMock).not.toHaveBeenCalled()
        })

        it('logs and swallows errors raised by the session service', async () => {
            recordExpiredInteractionMock.mockClear()
            namedSessionListMock.mockRejectedValue(new Error('redis down'))
            const respondMock = jest.fn()
            const interaction = createAutocompleteInteraction({
                respondMock,
            })

            await dispatchAutocomplete(interaction)

            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Error handling autocomplete:',
                    error: expect.any(Error),
                }),
            )
            expect(recordExpiredInteractionMock).not.toHaveBeenCalled()
        })
    })

    describe('button interactions', () => {
        function createButtonInteraction(customId: string): Interaction {
            return {
                isAutocomplete: () => false,
                isChatInputCommand: () => false,
                isButton: () => true,
                customId,
                message: { id: 'reply-message' },
            } as unknown as Interaction
        }

        async function dispatchButton(customId: string): Promise<void> {
            const { client, onMock } = createMockClient()
            handleEvents(asClient(client))
            const handler = getInteractionCreateHandler(onMock)
            handler?.(createButtonInteraction(customId))
            await flushAsyncHandlers()
        }

        beforeEach(() => {
            handleMusicButtonInteractionMock.mockResolvedValue(undefined)
            handleButtonInteractionMock.mockResolvedValue(undefined)
            handleOnboardingStationButtonMock.mockResolvedValue(undefined)
        })

        it('routes station_ buttons to handleOnboardingStationButton (#2473)', async () => {
            await dispatchButton('station_lofi')
            expect(handleOnboardingStationButtonMock).toHaveBeenCalledTimes(1)
            expect(handleMusicButtonInteractionMock).not.toHaveBeenCalled()
            expect(handleButtonInteractionMock).not.toHaveBeenCalled()
        })

        it('keeps a music reply around while its buttons are used', async () => {
            noteReplyActivityMock.mockClear()
            await dispatchButton('queue_page_next')
            expect(noteReplyActivityMock).toHaveBeenCalledWith('reply-message')
        })

        it('routes music_ buttons to handleMusicButtonInteraction', async () => {
            await dispatchButton('music_pause_resume')
            expect(handleMusicButtonInteractionMock).toHaveBeenCalledTimes(1)
            expect(handleButtonInteractionMock).not.toHaveBeenCalled()
        })

        it('routes queue_page buttons to handleMusicButtonInteraction', async () => {
            await dispatchButton('queue_page_2')
            expect(handleMusicButtonInteractionMock).toHaveBeenCalledTimes(1)
        })

        it('routes leaderboard_page buttons to handleMusicButtonInteraction', async () => {
            await dispatchButton('leaderboard_page_0')
            expect(handleMusicButtonInteractionMock).toHaveBeenCalledTimes(1)
        })

        it('routes other buttons to reactionRolesService', async () => {
            await dispatchButton('reaction_role_123')
            expect(handleButtonInteractionMock).toHaveBeenCalledTimes(1)
            expect(handleMusicButtonInteractionMock).not.toHaveBeenCalled()
        })

        it('routes feedback_report: buttons to handleFeedbackReportButton (#2477)', async () => {
            handleFeedbackReportButtonMock.mockResolvedValue(undefined)
            await dispatchButton('feedback_report:play:sentry-evt-1')
            expect(handleFeedbackReportButtonMock).toHaveBeenCalledTimes(1)
            expect(handleButtonInteractionMock).not.toHaveBeenCalled()
            expect(handleMusicButtonInteractionMock).not.toHaveBeenCalled()
        })

        it('routes the feedback modal submit on its id, with no collector (lost reports, 11/12)', async () => {
            handleFeedbackModalSubmitMock.mockResolvedValue(undefined)
            const { client, onMock } = createMockClient()
            handleEvents(asClient(client))
            const handler = getInteractionCreateHandler(onMock)
            const submit = {
                isAutocomplete: () => false,
                isButton: () => false,
                isStringSelectMenu: () => false,
                isModalSubmit: () => true,
                isChatInputCommand: () => false,
                customId: 'feedback_modal:admin_prompt:',
            } as unknown as Interaction
            handler?.(submit)
            await flushAsyncHandlers()
            expect(handleFeedbackModalSubmitMock).toHaveBeenCalledWith(submit)
        })

        it('routes remind_stop: buttons to handleReminderStopButton (#2619)', async () => {
            handleReminderStopButtonMock.mockResolvedValue(undefined)
            await dispatchButton('remind_stop:abc123')
            expect(handleReminderStopButtonMock).toHaveBeenCalledTimes(1)
            expect(handleButtonInteractionMock).not.toHaveBeenCalled()
            expect(handleMusicButtonInteractionMock).not.toHaveBeenCalled()
        })

        it('routes the portrait share button to handlePortraitShareButton', async () => {
            handlePortraitShareButtonMock.mockResolvedValue(undefined)
            await dispatchButton('portrait_share')
            expect(handlePortraitShareButtonMock).toHaveBeenCalledTimes(1)
            expect(handleButtonInteractionMock).not.toHaveBeenCalled()
            expect(handleMusicButtonInteractionMock).not.toHaveBeenCalled()
        })
    })

    describe('component event recording (#2391)', () => {
        const flush = async (): Promise<void> => {
            await flushAsyncHandlers()
        }

        async function dispatch(interaction: Record<string, unknown>) {
            const { client, onMock } = createMockClient()
            handleEvents(asClient(client))
            const handler = getInteractionCreateHandler(onMock)
            handler?.({
                isAutocomplete: () => false,
                isChatInputCommand: () => false,
                isMessageContextMenuCommand: () => false,
                isModalSubmit: () => false,
                isButton: () => false,
                isChannelSelectMenu: () => false,
                isStringSelectMenu: () => false,
                ...interaction,
            } as unknown as Interaction)
            await flush()
        }

        const button = (customId: string) => ({
            isButton: () => true,
            customId,
            message: { id: 'reply-message' },
        })

        beforeEach(() => {
            handleMusicButtonInteractionMock.mockResolvedValue(undefined)
            handleButtonInteractionMock.mockResolvedValue(undefined)
        })

        it('records one ok component event with a family label, not the customId', async () => {
            await dispatch(button('music_pause_resume'))
            expect(recordCommandEventMock).toHaveBeenCalledTimes(1)
            const call = recordCommandEventMock.mock.calls[0]?.[0] as Record<
                string,
                unknown
            >
            expect(call).toMatchObject({
                kind: 'component',
                outcome: 'ok',
                known: true,
                commandName: 'music_button',
            })
            expect(call.errorClass).toBeUndefined()
            expect(JSON.stringify(call.commandName)).not.toContain('pause')
        })

        it('uses a bounded family for fallthrough reaction-role buttons', async () => {
            await dispatch(button('rr:123456789012345678'))
            expect(recordCommandEventMock).toHaveBeenCalledTimes(1)
            expect(recordCommandEventMock.mock.calls[0]?.[0]).toMatchObject({
                commandName: 'reaction_role_button',
            })
        })

        it('records nothing for vaga_ buttons owned by a collector', async () => {
            await dispatch(button('vaga_confirm'))
            expect(recordCommandEventMock).not.toHaveBeenCalled()
        })

        it('records an error event with errorClass and still reaches the error reply', async () => {
            class BoomError extends Error {}
            handleMusicButtonInteractionMock.mockRejectedValue(
                new BoomError('x'),
            )
            await dispatch({
                ...button('music_skip'),
                replied: false,
                deferred: false,
            })
            expect(recordCommandEventMock).toHaveBeenCalledTimes(1)
            expect(recordCommandEventMock.mock.calls[0]?.[0]).toMatchObject({
                kind: 'component',
                outcome: 'error',
                errorClass: 'BoomError',
            })
            expect(errorLogMock).toHaveBeenCalled()
        })

        it('does not break the interaction when recordCommandEvent throws', async () => {
            recordCommandEventMock.mockImplementationOnce(() => {
                throw new Error('recorder down')
            })
            await dispatch(button('music_pause_resume'))
            expect(handleMusicButtonInteractionMock).toHaveBeenCalledTimes(1)
            expect(interactionReplyMock).not.toHaveBeenCalled()
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Error recording component event:',
                }),
            )
        })

        it('records nothing when the reaction-role handler does not own the id', async () => {
            handleButtonInteractionMock.mockResolvedValue(false)
            await dispatch(button('something_unowned'))
            expect(handleButtonInteractionMock).toHaveBeenCalledTimes(1)
            expect(recordCommandEventMock).not.toHaveBeenCalled()
        })

        it('records reaction_role_button only when the service handled it', async () => {
            handleButtonInteractionMock.mockResolvedValue(true)
            await dispatch(button('reactionrole:abc'))
            expect(recordCommandEventMock).toHaveBeenCalledTimes(1)
            expect(recordCommandEventMock.mock.calls[0]?.[0]).toMatchObject({
                commandName: 'reaction_role_button',
                outcome: 'ok',
            })
        })

        it('records nothing for batch_ buttons owned by the confirmation gate', async () => {
            await dispatch(button('batch_proceed'))
            await dispatch(button('batch_cancel'))
            expect(recordCommandEventMock).not.toHaveBeenCalled()
        })

        it.each([
            [
                'station_lofi',
                handleOnboardingStationButtonMock,
                'onboarding_station_button',
            ],
            [
                'feedback_report:play:evt',
                handleFeedbackReportButtonMock,
                'feedback_report_button',
            ],
            [
                'remind_stop:abc',
                handleReminderStopButtonMock,
                'reminder_stop_button',
            ],
            [
                'christmas_mix:pt-BR',
                handleChristmasMixButtonMock,
                'christmas_mix_button',
            ],
        ])(
            'labels %s with its family and invokes its handler',
            async (customId, handlerMock, family) => {
                handlerMock.mockResolvedValue(undefined)
                await dispatch(button(customId))
                expect(handlerMock).toHaveBeenCalledTimes(1)
                expect(recordCommandEventMock).toHaveBeenCalledTimes(1)
                expect(recordCommandEventMock.mock.calls[0]?.[0]).toMatchObject(
                    {
                        kind: 'component',
                        outcome: 'ok',
                        commandName: family,
                    },
                )
            },
        )

        it('records the help category select', async () => {
            handleHelpCategorySelectMock.mockResolvedValue(undefined)
            await dispatch({
                isStringSelectMenu: () => true,
                customId: 'help_category_select_id',
                message: { id: 'reply-message' },
            })
            expect(handleHelpCategorySelectMock).toHaveBeenCalledTimes(1)
            expect(recordCommandEventMock.mock.calls[0]?.[0]).toMatchObject({
                kind: 'component',
                commandName: 'help_category_select',
            })
        })

        it('routes the removal survey menu from a DM', async () => {
            await dispatch({
                isStringSelectMenu: () => true,
                customId: 'removal_survey:1577335998763769898',
                message: { id: 'dm-message' },
            })
            expect(handleRemovalSurveySelectMock).toHaveBeenCalledTimes(1)
            expect(handleHelpCategorySelectMock).not.toHaveBeenCalled()
        })

        it('still handles the original error when the recorder also throws', async () => {
            handleMusicButtonInteractionMock.mockRejectedValue(
                new Error('boom'),
            )
            recordCommandEventMock.mockImplementationOnce(() => {
                throw new Error('recorder down')
            })
            await dispatch({
                ...button('music_skip'),
                replied: false,
                deferred: false,
            })
            expect(interactionReplyMock).toHaveBeenCalledTimes(1)
            const messages = errorLogMock.mock.calls.map(
                (c) => (c[0] as { message: string }).message,
            )
            expect(messages).toContain('Error recording component event:')
            expect(
                errorLogMock.mock.calls.some(
                    (c) =>
                        (c[0] as { error?: Error }).error?.message === 'boom',
                ),
            ).toBe(true)
        })
    })

    describe('guild and channel cleanup', () => {
        function getGuildDeleteHandler(
            onMock: jest.Mock,
        ): ((guild: unknown) => Promise<void>) | undefined {
            const call = onMock.mock.calls.find(
                (args) => args[0] === Events.GuildDelete,
            )
            return call?.[1] as ((guild: unknown) => Promise<void>) | undefined
        }

        function getChannelDeleteHandler(
            onMock: jest.Mock,
        ): ((channel: unknown) => void) | undefined {
            const call = onMock.mock.calls.find(
                (args) => args[0] === Events.ChannelDelete,
            )
            return call?.[1] as ((channel: unknown) => void) | undefined
        }

        describe('handleGuildDelete', () => {
            it('calls cleanupGuildState when guild is deleted', async () => {
                const { client, onMock } = createMockClient()
                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                expect(handler).toBeDefined()

                const mockGuild = { id: 'guild-delete-123' }
                await handler?.(mockGuild)

                expect(cleanupGuildStateMock).toHaveBeenCalledWith(
                    'guild-delete-123',
                )
            })

            it('asks the owner why on a real leave, not on an outage', async () => {
                const { client, onMock } = createMockClient()
                handleEvents(asClient(client))
                const handler = getGuildDeleteHandler(onMock)

                await handler?.({ id: 'guild-left', available: false })
                expect(sendRemovalSurveyMock).not.toHaveBeenCalled()

                const left = { id: 'guild-left', ownerId: 'owner-1' }
                await handler?.(left)
                expect(sendRemovalSurveyMock).toHaveBeenCalledWith(
                    expect.anything(),
                    left,
                )
            })

            it('clears the per-guild autoplay state (#3280)', async () => {
                const { client, onMock } = createMockClient()
                handleEvents(asClient(client))

                await getGuildDeleteHandler(onMock)?.({ id: 'guild-gone' })

                expect(clearAutoplayGuildStateMock).toHaveBeenCalledWith(
                    'guild-gone',
                )
            })

            it('handles errors during guild cleanup gracefully', async () => {
                const { client, onMock } = createMockClient()
                cleanupGuildStateMock.mockImplementation(() => {
                    throw new Error('Cleanup failed')
                })

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                const mockGuild = { id: 'guild-789' }

                await handler?.(mockGuild)

                expect(errorLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: expect.stringContaining(
                            'Error clearing history on guild delete',
                        ),
                    }),
                )
            })
        })

        describe('handleChannelDelete', () => {
            it('calls cleanupGuildState when text channel is deleted', () => {
                const { client, onMock } = createMockClient()
                handleEvents(asClient(client))

                const handler = getChannelDeleteHandler(onMock)
                expect(handler).toBeDefined()

                const mockChannel = {
                    guildId: 'guild-ch-123',
                    isDMBased: () => false,
                }

                handler?.(mockChannel)

                expect(cleanupGuildStateMock).toHaveBeenCalledWith(
                    'guild-ch-123',
                )
            })

            it('skips cleanup when channel is DM-based', () => {
                const { client, onMock } = createMockClient()
                handleEvents(asClient(client))

                const handler = getChannelDeleteHandler(onMock)
                const mockChannel = {
                    guildId: 'guild-unused',
                    isDMBased: () => true,
                }

                handler?.(mockChannel)

                expect(cleanupGuildStateMock).not.toHaveBeenCalled()
            })
        })
    })

    describe('client ready', () => {
        function getClientReadyHandler(
            onceMock: jest.Mock,
        ): ((client: unknown) => void) | undefined {
            const call = onceMock.mock.calls.find(
                (args) => args[0] === 'clientReady',
            )
            return call?.[1] as ((client: unknown) => void) | undefined
        }

        it('runs the ready work on clientReady', async () => {
            const { client, onceMock } = createMockClient()
            const mockClient = {
                ...client,
                user: { tag: 'TestBot#0001' },
            }

            handleEvents(asClient(mockClient))

            const handler = getClientReadyHandler(onceMock)
            handler?.(mockClient)

            await new Promise<void>((resolve) => setImmediate(resolve))

            expect(syncGuildsOnReadyMock).toHaveBeenCalled()
        })

        it('runs the ready work at once when registered after ready (deploy standby taking over)', async () => {
            const { client, onceMock } = createMockClient()
            const mockClient = {
                ...client,
                isReady: () => true,
                user: { tag: 'TestBot#0001' },
            }

            handleEvents(asClient(mockClient))
            await new Promise<void>((resolve) => setImmediate(resolve))

            expect(getClientReadyHandler(onceMock)).toBeUndefined()
            expect(syncGuildsOnReadyMock).toHaveBeenCalled()
        })
    })

    describe('guild telemetry', () => {
        function getGuildCreateHandler(
            onMock: jest.Mock,
        ): ((guild: unknown) => void) | undefined {
            const call = onMock.mock.calls.find(
                (args) => args[0] === Events.GuildCreate,
            )
            return call?.[1] as ((guild: unknown) => void) | undefined
        }

        function getGuildDeleteHandler(
            onMock: jest.Mock,
        ): ((guild: unknown) => Promise<void>) | undefined {
            const call = onMock.mock.calls.find(
                (args) => args[0] === Events.GuildDelete,
            )
            return call?.[1] as ((guild: unknown) => Promise<void>) | undefined
        }

        describe('handleGuildCreate', () => {
            it('logs guild join with telemetry data', () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 42 },
                } as any

                handleEvents(asClient(client))

                const handler = getGuildCreateHandler(onMock)
                expect(handler).toBeDefined()

                handler?.({
                    id: 'guild-123',
                    name: 'Test Guild',
                    memberCount: 500,
                })

                expect(infoLogMock).toHaveBeenCalledWith({
                    message: 'Guild joined',
                    data: {
                        guildId: 'guild-123',
                        guildName: 'Test Guild',
                        memberCount: 500,
                        totalGuilds: 42,
                    },
                })
            })

            it('increments guild joins counter', () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 10 },
                } as any

                handleEvents(asClient(client))

                const handler = getGuildCreateHandler(onMock)
                handler?.({
                    id: 'new-guild',
                    name: 'New Guild',
                    memberCount: 100,
                })

                expect(guildJoinsTotalIncMock).toHaveBeenCalledTimes(1)
            })

            it('records guild join in the database', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 1 },
                } as any
                recordGuildJoinMock.mockResolvedValue(undefined)

                handleEvents(asClient(client))

                const handler = getGuildCreateHandler(onMock)
                handler?.({
                    id: 'db-test-guild',
                    name: 'DB Test Guild',
                    memberCount: 250,
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(recordGuildJoinMock).toHaveBeenCalledWith({
                    id: 'db-test-guild',
                    name: 'DB Test Guild',
                    memberCount: 250,
                })
            })

            it('logs error if recording guild join fails', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 1 },
                } as any
                const dbError = new Error('Database error')
                recordGuildJoinMock.mockRejectedValueOnce(dbError)

                handleEvents(asClient(client))

                const handler = getGuildCreateHandler(onMock)
                handler?.({
                    id: 'error-guild',
                    name: 'Error Guild',
                    memberCount: 50,
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(errorLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: 'Error recording guild join',
                        error: dbError,
                    }),
                )
            })

            it('posts a utility onboarding message to a postable channel', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 5 } } as any
                const sendMock = jest
                    .fn<Promise<void>, unknown[]>()
                    .mockResolvedValue(undefined)
                const systemChannel = {
                    type: ChannelType.GuildText,
                    send: sendMock,
                    permissionsFor: jest.fn(() => ({ has: () => true })),
                }

                handleEvents(asClient(client))
                getGuildCreateHandler(onMock)?.({
                    id: 'g-onboard',
                    name: 'Onboard Guild',
                    memberCount: 9,
                    members: { me: { id: 'bot' } },
                    systemChannel,
                    channels: { cache: { find: () => undefined } },
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(sendMock).toHaveBeenCalledTimes(1)
                const sentPayload = sendMock.mock.calls[0][0] as unknown as {
                    embeds: { toJSON(): any }[]
                    components: unknown[]
                }
                const embed = sentPayload.embeds[0].toJSON()
                // verification-safety: pure utility, no invite/vote CTA
                expect(String(embed.description).toLowerCase()).not.toMatch(
                    /invite|vote/,
                )
                // #2473: the one-click station row rides along on the same message
                expect(createOnboardingStationRowMock).toHaveBeenCalledTimes(1)
                expect(sentPayload.components).toHaveLength(1)
                expect(telemetryLogMock).toHaveBeenCalledWith('onboarding', {
                    guildId: 'g-onboard',
                    delivered: true,
                    reason: 'ok',
                })
                expect(recordActivationEventMock).toHaveBeenCalledWith(
                    'g-onboard',
                    'onboarding_delivered',
                )
            })

            it('skips onboarding when the bot cannot post (no throw), and logs delivered:false', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 5 } } as any
                const sendMock = jest.fn()
                const systemChannel = {
                    type: ChannelType.GuildText,
                    send: sendMock,
                    permissionsFor: jest.fn(() => ({ has: () => false })),
                }

                handleEvents(asClient(client))
                getGuildCreateHandler(onMock)?.({
                    id: 'g-nopost',
                    name: 'No Post Guild',
                    memberCount: 9,
                    members: { me: { id: 'bot' } },
                    systemChannel,
                    channels: { cache: { find: () => undefined } },
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(sendMock).not.toHaveBeenCalled()
                expect(telemetryLogMock).toHaveBeenCalledWith('onboarding', {
                    guildId: 'g-nopost',
                    delivered: false,
                    reason: 'no_postable_channel',
                })
                expect(recordActivationEventMock).toHaveBeenCalledWith(
                    'g-nopost',
                    'onboarding_failed',
                    'no_postable_channel',
                )
            })

            it('still delivers onboarding when recording the activation event rejects', async () => {
                recordActivationEventMock.mockRejectedValueOnce(
                    new Error('db down'),
                )
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 5 } } as any
                const sendMock = jest
                    .fn<Promise<void>, unknown[]>()
                    .mockResolvedValue(undefined)
                const systemChannel = {
                    type: ChannelType.GuildText,
                    send: sendMock,
                    permissionsFor: jest.fn(() => ({ has: () => true })),
                }

                handleEvents(asClient(client))
                getGuildCreateHandler(onMock)?.({
                    id: 'g-rec-fail',
                    name: 'Rec Fail Guild',
                    memberCount: 9,
                    members: { me: { id: 'bot' } },
                    systemChannel,
                    channels: { cache: { find: () => undefined } },
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(sendMock).toHaveBeenCalledTimes(1)
                expect(errorLogMock).not.toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: 'Error sending onboarding message',
                    }),
                )
            })

            it('records onboarding_failed with missing_permissions on a Discord 50013', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 5 } } as any
                const sendMock = jest.fn<Promise<void>, []>().mockRejectedValue(
                    Object.assign(new Error('Missing Permissions'), {
                        code: 50013,
                    }),
                )
                const systemChannel = {
                    type: ChannelType.GuildText,
                    send: sendMock,
                    permissionsFor: jest.fn(() => ({ has: () => true })),
                }

                handleEvents(asClient(client))
                getGuildCreateHandler(onMock)?.({
                    id: 'g-perm',
                    name: 'Perm Guild',
                    memberCount: 9,
                    members: { me: { id: 'bot' } },
                    systemChannel,
                    channels: { cache: { find: () => undefined } },
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(recordActivationEventMock).toHaveBeenCalledWith(
                    'g-perm',
                    'onboarding_failed',
                    'missing_permissions',
                )
                expect(recordActivationEventMock).not.toHaveBeenCalledWith(
                    'g-perm',
                    'onboarding_delivered',
                )
            })

            it('logs delivered:false with reason send_failed when channel.send rejects', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 5 } } as any
                const sendMock = jest
                    .fn<Promise<void>, []>()
                    .mockRejectedValue(new Error('Missing Access'))
                const systemChannel = {
                    type: ChannelType.GuildText,
                    send: sendMock,
                    permissionsFor: jest.fn(() => ({ has: () => true })),
                }

                handleEvents(asClient(client))
                getGuildCreateHandler(onMock)?.({
                    id: 'g-send-fail',
                    name: 'Send Fail Guild',
                    memberCount: 9,
                    members: { me: { id: 'bot' } },
                    systemChannel,
                    channels: { cache: { find: () => undefined } },
                })

                await new Promise<void>((resolve) => setImmediate(resolve))

                expect(telemetryLogMock).toHaveBeenCalledWith('onboarding', {
                    guildId: 'g-send-fail',
                    delivered: false,
                    reason: 'send_failed',
                })
                expect(recordActivationEventMock).toHaveBeenCalledWith(
                    'g-send-fail',
                    'onboarding_failed',
                    'Error',
                )
                // The rejection still surfaces to the existing error-log path.
                expect(errorLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: 'Error sending onboarding message',
                    }),
                )
            })
        })

        describe('handleGuildDelete', () => {
            it('logs guild leave with telemetry data', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 41 },
                } as any

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                expect(handler).toBeDefined()

                await handler?.({
                    id: 'guild-456',
                    name: 'Departing Guild',
                    memberCount: 300,
                })

                expect(infoLogMock).toHaveBeenCalledWith({
                    message: 'Guild left',
                    data: {
                        guildId: 'guild-456',
                        guildName: 'Departing Guild',
                        memberCount: 300,
                        totalGuilds: 41,
                    },
                })
            })

            it('increments guild leaves counter', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 5 },
                } as any

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                await handler?.({
                    id: 'remove-guild',
                    name: 'Remove Guild',
                    memberCount: 100,
                })

                expect(guildLeavesTotalIncMock).toHaveBeenCalledTimes(1)
            })

            it('records guild leave in the database', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 0 },
                } as any
                recordGuildLeaveMock.mockResolvedValue(undefined)

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                await handler?.({
                    id: 'db-leave-guild',
                    name: 'DB Leave Guild',
                    memberCount: 75,
                })

                expect(recordGuildLeaveMock).toHaveBeenCalledWith(
                    'db-leave-guild',
                    'DB Leave Guild',
                )
                // How long it stayed, what it played, how its last session ended.
                expect(recordGuildLeaveContextMock).toHaveBeenCalledWith(
                    expect.objectContaining({ id: 'db-leave-guild' }),
                )
            })

            it('does not record a leave for an unavailable guild', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 1 },
                } as any
                recordGuildLeaveMock.mockClear()
                guildLeavesTotalIncMock.mockClear()
                cleanupGuildStateMock.mockClear()
                infoLogMock.mockClear()

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                await handler?.({
                    id: 'outage-guild',
                    available: false,
                    memberCount: 10,
                })

                expect(recordGuildLeaveMock).not.toHaveBeenCalled()
                expect(guildLeavesTotalIncMock).not.toHaveBeenCalled()
                expect(cleanupGuildStateMock).not.toHaveBeenCalled()
                expect(infoLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'Guild unavailable' }),
                )
                expect(infoLogMock).not.toHaveBeenCalledWith(
                    expect.objectContaining({ message: 'Guild left' }),
                )
            })

            it('ends the guild queue when the bot is removed', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 1 } } as any
                const queue = { deleted: false, delete: jest.fn() }
                const get = jest.fn().mockReturnValue(queue)
                ;(client as any).player = { nodes: { get } }

                handleEvents(asClient(client))

                await getGuildDeleteHandler(onMock)?.({
                    id: 'kicked-guild',
                    name: 'Kicked',
                    memberCount: 4,
                })

                expect(get).toHaveBeenCalledWith('kicked-guild')
                expect(queue.delete).toHaveBeenCalledTimes(1)
            })

            it('keeps the queue for an unavailable guild', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = { cache: { size: 1 } } as any
                const queue = { deleted: false, delete: jest.fn() }
                ;(client as any).player = {
                    nodes: { get: jest.fn().mockReturnValue(queue) },
                }

                handleEvents(asClient(client))

                await getGuildDeleteHandler(onMock)?.({
                    id: 'outage-guild-2',
                    available: false,
                })

                expect(queue.delete).not.toHaveBeenCalled()
            })

            it('logs error if recording guild leave fails', async () => {
                const { client, onMock } = createMockClient()
                client.guilds = {
                    cache: { size: 1 },
                } as any
                const dbError = new Error('Database connection lost')
                recordGuildLeaveMock.mockRejectedValueOnce(dbError)

                handleEvents(asClient(client))

                const handler = getGuildDeleteHandler(onMock)
                await handler?.({
                    id: 'error-leave-guild',
                    name: 'Error Leave Guild',
                    memberCount: 25,
                })

                expect(errorLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: 'Error recording guild leave',
                        error: dbError,
                    }),
                )
            })
        })
    })
})

describe('interaction handler during a per-guild deploy handover', () => {
    const unknownCommand = (guildId: string | null) =>
        ({
            guildId,
            isAutocomplete: () => false,
            isButton: () => false,
            isMessageContextMenuCommand: () => false,
            isModalSubmit: () => false,
            isChannelSelectMenu: () => false,
            isStringSelectMenu: () => false,
            isChatInputCommand: () => true,
            commandName: 'unknown',
            replied: false,
            deferred: false,
        }) as unknown as Interaction
    const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

    beforeEach(() => jest.clearAllMocks())
    afterEach(() => {
        resetGuildHandoverStateForTests()
        setStandby(false)
    })

    it('registers once per client, so the standby activation adds no second handler', () => {
        const { client, onMock } = createMockClient()
        registerInteractionHandler(asClient(client))
        handleEvents(asClient(client))
        const registrations = onMock.mock.calls.filter(
            (args) => args[0] === Events.InteractionCreate,
        )
        expect(registrations).toHaveLength(1)
    })

    it('the old bot ignores a guild it handed over and answers the rest', async () => {
        const { client, onMock } = createMockClient()
        registerInteractionHandler(asClient(client))
        const handler = getInteractionCreateHandler(onMock)
        markGuildHandedOut('g-moved')

        handler?.(unknownCommand('g-moved'))
        await flush()
        expect(interactionReplyMock).not.toHaveBeenCalled()

        handler?.(unknownCommand('g-here'))
        await flush()
        expect(interactionReplyMock).toHaveBeenCalledTimes(1)
    })

    it('the old bot tells the user to retry for a guild it is moving right now', async () => {
        const { client, onMock } = createMockClient()
        registerInteractionHandler(asClient(client))
        const handler = getInteractionCreateHandler(onMock)
        markGuildHandedOut('g-moving')
        markGuildHandoverInFlight('g-moving')
        const reply = jest.fn(async () => undefined)
        const interaction = Object.assign(unknownCommand('g-moving'), {
            isRepliable: () => true,
            reply,
        })

        handler?.(interaction as unknown as Interaction)
        await flush()

        expect(reply).toHaveBeenCalledWith({
            content: 'music.restartNotice.moving',
            ephemeral: true,
        })
        expect(interactionReplyMock).not.toHaveBeenCalled()
    })

    it('the old bot stays silent for a guild already moved', async () => {
        const { client, onMock } = createMockClient()
        registerInteractionHandler(asClient(client))
        const handler = getInteractionCreateHandler(onMock)
        markGuildHandedOut('g-moved')
        const reply = jest.fn(async () => undefined)
        const interaction = Object.assign(unknownCommand('g-moved'), {
            isRepliable: () => true,
            reply,
        })

        handler?.(interaction as unknown as Interaction)
        await flush()

        expect(reply).not.toHaveBeenCalled()
    })

    it('a standby answers only the guilds it received, and no DMs', async () => {
        const { client, onMock } = createMockClient()
        registerInteractionHandler(asClient(client))
        const handler = getInteractionCreateHandler(onMock)
        setStandby(true)
        markGuildReceived('g-moved')

        handler?.(unknownCommand('g-other'))
        handler?.(unknownCommand(null))
        await flush()
        expect(interactionReplyMock).not.toHaveBeenCalled()

        handler?.(unknownCommand('g-moved'))
        await flush()
        expect(interactionReplyMock).toHaveBeenCalledTimes(1)
    })
})
