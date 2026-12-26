import {
    ComponentType,
    MessageFlags,
    ModalSubmitFields,
    PermissionsBitField,
    type ButtonInteraction,
    type LabelModalData,
    type ModalBuilder,
    type ModalSubmitInteraction,
} from 'discord.js'
import type { RecapPayload } from '@lucky/shared/services'
import type { TFunction } from 'i18next'
import { partial } from '../../../tests/utils/partial.js'

const mockFeedbackCreate = jest.fn()
const mockSupportCreate = jest.fn()
const mockCheckRateLimit = jest.fn()
const mockCreateEmbed = jest.fn()
const mockInteractionReply = jest.fn()
const mockTranslator = jest.fn()
const mockLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({ userFeedback: { create: mockFeedbackCreate } }),
    createEmbed: mockCreateEmbed,
    warnLog: mockLog,
    errorLog: mockLog,
    infoLog: mockLog,
    EMBED_COLORS: { INFO: '#2196F3' },
}))
jest.mock('@lucky/shared/services', () => ({
    DatabaseService: class {
        checkRateLimit = mockCheckRateLimit
    },
    SupportReportService: class {
        create = mockSupportCreate
    },
}))
jest.mock('@lucky/shared/constants', () => ({
    COLOR: { LUCKY_PURPLE: 1 },
    TOP_GG_VOTE_URL: 'https://example.invalid/vote',
    SUPPORT_SERVER_INVITE_URL: 'https://example.invalid/support',
    SUPPORT_GUILD_ID: 'support-fixture',
    DEFAULT_BOT_LANGUAGE: 'en',
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: mockTranslator,
}))
jest.mock('../../i18n', () => ({ translatorFor: mockTranslator }))
jest.mock('../../utils/general/interactionReply', () => ({
    interactionReply: mockInteractionReply,
}))
// Only the feedback branch is exercised. Do not load music player or role
// management dependencies to serialize this recap's extra message.
jest.mock('../../functions/music/recapMixButton', () => ({
    buildRecapMixButton: jest.fn(),
}))
jest.mock('../../functions/music/recapOffButton', () => ({
    RECAP_OFF_BUTTON_ID: 'recap_off',
}))

import { Result } from '@lucky/shared/types'
import {
    handleFeedbackModalSubmit,
    handleFeedbackReportButton,
} from '../../handlers/feedbackButtonHandler'
import { buildRecapExtras } from './recapMessage'

const t = partial<TFunction>((key: string) => key)
const guildId = 'fixture-guild'
const userId = 'fixture-member'
const recap: RecapPayload = {
    schemaVersion: 1,
    guildId,
    from: '2026-12-27T18:00:00.000Z',
    to: '2027-01-03T18:00:00.000Z',
    plays: 24,
    skips: 0,
    autoplayPlays: 4,
    listenedSeconds: 1_800,
    topTracks: [{ title: 'Fixture track', author: 'Fixture artist', plays: 2 }],
    topArtists: [{ name: 'Fixture artist', plays: 2 }],
}

// Turn the serialized modal's actual field IDs and types into a submitted
// payload. Use discord.js's real ModalSubmitFields getters, not permissive
// mocks that would succeed even if the form had the wrong fields.
function submittedFields(modal: ModalBuilder): ModalSubmitFields {
    const values: Record<string, string | string[]> = {
        feedback_what_happened: 'The recap makes the weekly listening visible.',
        feedback_expected: '',
        feedback_category: ['idea'],
        feedback_notify: ['no'],
    }
    const components = modal
        .toJSON()
        .components.flatMap((label, id): LabelModalData[] => {
            if (label.type !== ComponentType.Label) return []
            const field = label.component
            if (!('custom_id' in field)) return []
            const value = values[field.custom_id]
            if (
                field.type === ComponentType.TextInput &&
                typeof value === 'string'
            ) {
                return [
                    {
                        type: ComponentType.Label,
                        id,
                        component: {
                            type: ComponentType.TextInput,
                            id,
                            customId: field.custom_id,
                            value,
                        },
                    },
                ]
            }
            if (
                field.type === ComponentType.StringSelect &&
                Array.isArray(value)
            ) {
                if (
                    !value.every((selected) =>
                        field.options.some(
                            (option) => option.value === selected,
                        ),
                    )
                ) {
                    throw new Error(
                        `Choice not offered by modal: ${field.custom_id}`,
                    )
                }
                return [
                    {
                        type: ComponentType.Label,
                        id,
                        component: {
                            type: ComponentType.StringSelect,
                            id,
                            customId: field.custom_id,
                            values: value,
                        },
                    },
                ]
            }
            return []
        })
    // Discord constructs this class from a received modal payload; its
    // constructor is private in the typings, so construct a fixture directly.
    return Reflect.construct(ModalSubmitFields, [
        components,
    ]) as ModalSubmitFields
}

describe('scheduled recap feedback acceptance', () => {
    const savedChannel = process.env.FEEDBACK_CHANNEL_ID
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
        process.env.FEEDBACK_CHANNEL_ID = 'fixture-feedback-channel'
        mockTranslator.mockResolvedValue(t)
        mockCheckRateLimit.mockResolvedValue(Result.success(true))
        mockFeedbackCreate.mockResolvedValue({ id: 'feedback-fixture' })
        mockSupportCreate.mockResolvedValue({ id: 'support-fixture' })
        mockCreateEmbed.mockReturnValue({ mocked: 'embed' })
        mockInteractionReply.mockResolvedValue(undefined)
    })
    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        if (savedChannel === undefined) delete process.env.FEEDBACK_CHANNEL_ID
        else process.env.FEEDBACK_CHANNEL_ID = savedChannel
    })

    it('carries an ordinary member’s Jan 3 recap answer into feedback and the support inbox', async () => {
        const [, row] = buildRecapExtras({
            recap,
            t,
            guildName: 'Fixture guild',
            cardFile: null,
        })
        const buttons = row.toJSON().components
        expect(buttons).toEqual([
            expect.objectContaining({
                custom_id: 'feedback_report:recap_feedback:',
            }),
            expect.objectContaining({ custom_id: 'recap_off' }),
        ])
        const first = buttons[0]
        if (!('custom_id' in first))
            throw new Error('Feedback button must carry a custom id')
        const showModal = jest
            .fn<Promise<void>, [ModalBuilder]>()
            .mockResolvedValue(undefined)
        const member = { id: userId }
        const memberPermissions = new PermissionsBitField(0n)
        const click = partial<ButtonInteraction>({
            customId: first.custom_id,
            guildId,
            user: member,
            memberPermissions,
            showModal,
        })
        await handleFeedbackReportButton(click)
        expect(showModal).toHaveBeenCalledTimes(1)
        const modal = showModal.mock.calls[0][0]
        expect(modal.toJSON().custom_id).toBe('feedback_modal:recap_feedback:')

        const deferReply = jest.fn().mockResolvedValue(undefined)
        const send = jest.fn().mockResolvedValue(undefined)
        const fetchChannel = jest
            .fn()
            .mockResolvedValue({ isSendable: () => true, send })
        // The submit is a new interaction; no collector or admin session is
        // needed. The command attribution comes solely from the actual ID.
        const submit = partial<ModalSubmitInteraction>({
            customId: modal.toJSON().custom_id,
            guildId,
            user: member,
            memberPermissions,
            guild: { memberCount: 42 },
            locale: 'pt-BR',
            fields: submittedFields(modal),
            client: { channels: { fetch: fetchChannel } },
            deferReply,
        })
        await handleFeedbackModalSubmit(submit)
        expect(deferReply).toHaveBeenCalledWith({
            flags: MessageFlags.Ephemeral,
        })
        expect(mockFeedbackCreate).toHaveBeenCalledTimes(1)
        expect(mockFeedbackCreate).toHaveBeenCalledWith({
            data: {
                guildId,
                category: 'idea',
                text: 'The recap makes the weekly listening visible.',
                context: {
                    guildMemberCount: 42,
                    locale: 'pt-BR',
                    command: 'recap_feedback',
                },
            },
        })
        expect(deferReply.mock.invocationCallOrder[0]).toBeLessThan(
            mockFeedbackCreate.mock.invocationCallOrder[0],
        )
        // The support mirror intentionally has a submission key back to the
        // feedback row, not a separate command/source value.
        expect(mockSupportCreate).toHaveBeenCalledTimes(1)
        expect(mockSupportCreate).toHaveBeenCalledWith({
            guildId,
            context: 'The recap makes the weekly listening visible.',
            surface: 'bot',
            errorCategory: 'feedback:idea',
            correlationId: undefined,
            submissionKey: 'feedback:feedback-fixture',
        })
        expect(fetchChannel).toHaveBeenCalledWith('fixture-feedback-channel')
        expect(mockCreateEmbed).toHaveBeenCalledWith(
            expect.objectContaining({
                fields: expect.arrayContaining([
                    { name: 'Command', value: 'recap_feedback', inline: true },
                    { name: 'ID', value: 'feedback-fixture', inline: true },
                ]),
            }),
        )
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith(
            expect.objectContaining({ allowedMentions: { parse: [] } }),
        )
        expect(mockInteractionReply).toHaveBeenCalledWith({
            interaction: submit,
            content: expect.objectContaining({
                content: 'feedback.thankYou',
                ephemeral: true,
            }),
        })
    })
})
