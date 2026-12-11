const mockResolveFeedbackTranslator = jest.fn()
const mockOpenFeedbackModal = jest.fn()
const mockSubmitFeedback = jest.fn()
const mockParseFeedbackReportCustomId = jest.fn()
const mockParseFeedbackModalCustomId = jest.fn()
// The encode/decode round trips are covered by feedbackService.spec.ts; here
// the parsers are plain mocks so this file stays isolated from
// feedbackService's real dependency chain.
jest.mock('../services/feedbackService', () => ({
    openFeedbackModal: mockOpenFeedbackModal,
    parseFeedbackReportCustomId: mockParseFeedbackReportCustomId,
    parseFeedbackModalCustomId: mockParseFeedbackModalCustomId,
    resolveFeedbackTranslator: mockResolveFeedbackTranslator,
    submitFeedback: mockSubmitFeedback,
}))

const mockWarnLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    warnLog: mockWarnLog,
}))

import {
    handleFeedbackModalSubmit,
    handleFeedbackReportButton,
} from './feedbackButtonHandler'

const t = (key: string) => key

function makeButtonInteraction(
    customId: string,
    overrides: Record<string, unknown> = {},
) {
    return {
        customId,
        guildId: 'guild-1',
        user: { id: 'user-1' },
        id: 'interaction-1',
        ...overrides,
    } as any
}

function makeModalSubmit(customId: string) {
    return {
        customId,
        guildId: 'guild-1',
        user: { id: 'user-1' },
        deferReply: jest.fn().mockResolvedValue(undefined),
    } as any
}

describe('handleFeedbackReportButton', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockResolveFeedbackTranslator.mockResolvedValue(t)
    })

    it('opens the modal with the failed command name and Sentry event id as context', async () => {
        mockParseFeedbackReportCustomId.mockReturnValue({
            commandName: 'play',
            sentryEventId: 'sentry-evt-1',
        })
        const interaction = makeButtonInteraction(
            'feedback_report:play:sentry-evt-1',
        )

        await handleFeedbackReportButton(interaction)

        expect(mockOpenFeedbackModal).toHaveBeenCalledWith(interaction, t, {
            commandName: 'play',
            sentryEventId: 'sentry-evt-1',
        })
        expect(mockSubmitFeedback).not.toHaveBeenCalled()
    })

    it('does nothing when the button fires outside a guild (no DMs)', async () => {
        const interaction = makeButtonInteraction(
            'feedback_report:play:sentry-evt-1',
            { guildId: null },
        )

        await handleFeedbackReportButton(interaction)

        expect(mockOpenFeedbackModal).not.toHaveBeenCalled()
    })
})

describe('handleFeedbackModalSubmit', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockResolveFeedbackTranslator.mockResolvedValue(t)
    })

    it('defers, then submits with the context read from the modal id', async () => {
        mockParseFeedbackModalCustomId.mockReturnValue({
            commandName: 'admin_prompt',
        })
        const submit = makeModalSubmit('feedback_modal:admin_prompt:')

        await handleFeedbackModalSubmit(submit)

        expect(submit.deferReply).toHaveBeenCalledWith(
            expect.objectContaining({ flags: expect.anything() }),
        )
        expect(mockSubmitFeedback).toHaveBeenCalledWith(
            submit,
            { commandName: 'admin_prompt' },
            t,
        )
        expect(submit.deferReply.mock.invocationCallOrder[0]).toBeLessThan(
            mockSubmitFeedback.mock.invocationCallOrder[0],
        )
    })

    it('still stores the report when the defer fails', async () => {
        mockParseFeedbackModalCustomId.mockReturnValue({})
        const submit = makeModalSubmit('feedback_modal::')
        submit.deferReply.mockRejectedValue(new Error('Unknown interaction'))

        await handleFeedbackModalSubmit(submit)

        expect(mockWarnLog).toHaveBeenCalled()
        expect(mockSubmitFeedback).toHaveBeenCalledWith(submit, {}, t)
    })

    it('stops when another process already acknowledged the submit', async () => {
        mockParseFeedbackModalCustomId.mockReturnValue({})
        const submit = makeModalSubmit('feedback_modal::')
        submit.deferReply.mockRejectedValue(
            Object.assign(new Error('already acknowledged'), { code: 40060 }),
        )

        await handleFeedbackModalSubmit(submit)

        expect(mockSubmitFeedback).not.toHaveBeenCalled()
    })

    it('ignores a modal that is not the feedback form', async () => {
        mockParseFeedbackModalCustomId.mockReturnValue(null)
        const submit = makeModalSubmit('idea_form_modal')

        await handleFeedbackModalSubmit(submit)

        expect(submit.deferReply).not.toHaveBeenCalled()
        expect(mockSubmitFeedback).not.toHaveBeenCalled()
    })
})
