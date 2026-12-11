const mockResolveFeedbackTranslator = jest.fn()
const mockOpenFeedbackModal = jest.fn()
jest.mock('../../../services/feedbackService', () => ({
    openFeedbackModal: mockOpenFeedbackModal,
    resolveFeedbackTranslator: mockResolveFeedbackTranslator,
}))

import feedback from './feedback'

const t = (key: string) => key

function makeInteraction(overrides: Record<string, unknown> = {}) {
    return {
        guild: { id: 'guild-1' },
        user: { id: 'user-1' },
        id: 'interaction-1',
        reply: jest.fn().mockResolvedValue(undefined),
        ...overrides,
    } as any
}

describe('/feedback command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockResolveFeedbackTranslator.mockResolvedValue(t)
        mockOpenFeedbackModal.mockResolvedValue(undefined)
    })

    it('rejects DM usage without opening the modal (no DMs, per in-bot-growth ADR)', async () => {
        const interaction = makeInteraction({ guild: null })

        await feedback.execute({ interaction, client: {} as any })

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ ephemeral: true }),
        )
        expect(mockOpenFeedbackModal).not.toHaveBeenCalled()
    })

    it('opens the modal with no context; the submit is routed on its own', async () => {
        const interaction = makeInteraction()

        await feedback.execute({ interaction, client: {} as any })

        expect(mockOpenFeedbackModal).toHaveBeenCalledWith(interaction, t)
    })
})
