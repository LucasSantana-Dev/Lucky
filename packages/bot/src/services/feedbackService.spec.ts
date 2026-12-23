const mockGetPrismaClient = jest.fn()
const mockCreateEmbed = jest.fn().mockReturnValue({ mocked: 'embed' })
const mockWarnLog = jest.fn()
const mockErrorLog = jest.fn()
const mockInfoLog = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: mockGetPrismaClient,
    createEmbed: mockCreateEmbed,
    warnLog: mockWarnLog,
    errorLog: mockErrorLog,
    infoLog: mockInfoLog,
    EMBED_COLORS: { INFO: '#2196F3' },
}))

const mockCheckRateLimit = jest.fn()
jest.mock('@lucky/shared/services', () => ({
    DatabaseService: class {
        checkRateLimit = mockCheckRateLimit
    },
}))

jest.mock('@lucky/shared/constants', () => ({
    SUPPORT_SERVER_INVITE_URL: 'https://discord.gg/test-support',
    DEFAULT_BOT_LANGUAGE: 'en',
}))

const mockRecordFeedbackInInbox = jest.fn()
jest.mock('./supportInbox', () => ({
    recordFeedbackInInbox: mockRecordFeedbackInInbox,
}))

const mockInteractionReply = jest.fn()
jest.mock('../utils/general/interactionReply', () => ({
    interactionReply: mockInteractionReply,
}))

const mockTranslatorForInteraction = jest.fn()
jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: mockTranslatorForInteraction,
}))

const mockTranslatorFor = jest.fn()
jest.mock('../i18n', () => ({
    translatorFor: mockTranslatorFor,
}))

import { Result } from '@lucky/shared/types'
import {
    submitFeedback,
    deliverFeedback,
    buildFeedbackReportCustomId,
    parseFeedbackReportCustomId,
    resolveFeedbackTranslator,
    FEEDBACK_REPORT_BUTTON_PREFIX,
    buildFeedbackModalCustomId,
    parseFeedbackModalCustomId,
    openFeedbackModal,
} from './feedbackService'

const t = ((key: string, options?: { url?: string }) => {
    if (key === 'feedback.thankYou') return `thanks ${options?.url}`
    return key
}) as any

const mockUserFeedbackCreate = jest.fn()
const mockUserFeedbackUpdate = jest.fn().mockResolvedValue({})
const mockChannelSend = jest.fn()
const mockChannelsFetch = jest.fn()

function createMockModalSubmit(overrides: Record<string, unknown> = {}) {
    return {
        guildId: 'guild-1',
        user: { id: 'user-999' },
        guild: { memberCount: 42 },
        locale: 'en-US',
        fields: {
            getStringSelectValues: jest.fn().mockReturnValue(['bug']),
            getTextInputValue: jest.fn().mockImplementation((id: string) => {
                if (id === 'feedback_what_happened') return 'It broke'
                return ''
            }),
        },
        client: {
            channels: { fetch: mockChannelsFetch },
        },
        ...overrides,
    } as any
}

describe('feedbackService', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetPrismaClient.mockReturnValue({
            userFeedback: {
                create: mockUserFeedbackCreate,
                update: mockUserFeedbackUpdate,
            },
        })
        mockUserFeedbackCreate.mockResolvedValue({ id: 'fb-1' })
        mockCheckRateLimit.mockResolvedValue(Result.success(true))
        mockChannelsFetch.mockResolvedValue({
            isSendable: () => true,
            send: mockChannelSend,
        })
        mockChannelSend.mockResolvedValue(undefined)
        mockInteractionReply.mockResolvedValue(undefined)
        delete process.env.FEEDBACK_CHANNEL_ID
    })

    describe('buildFeedbackReportCustomId / parseFeedbackReportCustomId', () => {
        it('round-trips a command name and sentry event id', () => {
            const customId = buildFeedbackReportCustomId('play', 'abc123')
            expect(customId.startsWith(FEEDBACK_REPORT_BUTTON_PREFIX)).toBe(
                true,
            )
            expect(parseFeedbackReportCustomId(customId)).toEqual({
                commandName: 'play',
                sentryEventId: 'abc123',
            })
        })

        it('round-trips without a sentry event id (Sentry disabled)', () => {
            const customId = buildFeedbackReportCustomId('play', undefined)
            expect(parseFeedbackReportCustomId(customId)).toEqual({
                commandName: 'play',
                sentryEventId: undefined,
            })
        })

        it('returns null for a customId with a different prefix', () => {
            expect(parseFeedbackReportCustomId('vaga_publish')).toBeNull()
        })
    })

    describe('buildFeedbackModalCustomId / parseFeedbackModalCustomId', () => {
        it('carries the command name and Sentry event id inside the modal id', () => {
            const id = buildFeedbackModalCustomId({
                commandName: 'admin_prompt',
                sentryEventId: 'a'.repeat(32),
            })

            expect(id.length).toBeLessThanOrEqual(100)
            expect(parseFeedbackModalCustomId(id)).toEqual({
                commandName: 'admin_prompt',
                sentryEventId: 'a'.repeat(32),
            })
        })

        it('round-trips an empty context (/feedback)', () => {
            expect(
                parseFeedbackModalCustomId(buildFeedbackModalCustomId()),
            ).toEqual({})
        })

        it('drops the Sentry id rather than exceed the 100 character limit', () => {
            const id = buildFeedbackModalCustomId({
                commandName: 'c'.repeat(40),
                sentryEventId: 's'.repeat(60),
            })

            expect(id.length).toBeLessThanOrEqual(100)
            expect(parseFeedbackModalCustomId(id)).toEqual({
                commandName: 'c'.repeat(40),
            })
        })

        it('leaves the old id form to the old process collector (no double report)', () => {
            expect(
                parseFeedbackModalCustomId('feedback_modal_123456'),
            ).toBeNull()
        })

        it('returns null for another modal', () => {
            expect(parseFeedbackModalCustomId('idea_form_modal')).toBeNull()
            expect(parseFeedbackModalCustomId('feedback_modalx')).toBeNull()
        })
    })

    describe('openFeedbackModal', () => {
        it('shows the modal with the context in its id and does not wait for the submit', async () => {
            const source = {
                guildId: 'guild-1',
                showModal: jest.fn().mockResolvedValue(undefined),
            } as any

            await openFeedbackModal(source, t, { commandName: 'play' })

            const modal = source.showModal.mock.calls[0][0]
            expect(modal.data.custom_id).toBe('feedback_modal:play:')
            expect(source.awaitModalSubmit).toBeUndefined()
            expect(mockInfoLog).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'feedback: modal opened' }),
            )
        })

        it('asks the admin only the question on the prompt button, with no bug form', async () => {
            const source = {
                guildId: 'guild-1',
                showModal: jest.fn().mockResolvedValue(undefined),
            } as any

            await openFeedbackModal(source, t, { commandName: 'admin_prompt' })

            const modal = source.showModal.mock.calls[0][0].toJSON()
            expect(modal.custom_id).toBe('feedback_modal:admin_prompt:')
            expect(modal.components).toHaveLength(1)
            expect(modal.components[0]).toMatchObject({
                label: 'music.adminPrompt.feedbackButton',
                component: { custom_id: 'feedback_what_happened' },
            })
        })
    })

    describe('resolveFeedbackTranslator', () => {
        beforeEach(() => {
            jest.useFakeTimers()
        })

        afterEach(() => {
            jest.useRealTimers()
        })

        it('returns the interaction translator when it resolves before the deadline', async () => {
            const fastTranslator = (() => 'fast') as any
            mockTranslatorForInteraction.mockResolvedValue(fastTranslator)

            const result = await resolveFeedbackTranslator({
                guildId: 'guild-1',
            } as any)

            expect(result).toBe(fastTranslator)
            expect(mockTranslatorFor).not.toHaveBeenCalled()
        })

        it('falls back to the default-language translator when resolution exceeds the deadline (#2477 review: showModal has a ~3s budget)', async () => {
            const fallbackTranslator = (() => 'fallback') as any
            mockTranslatorFor.mockReturnValue(fallbackTranslator)
            // Never resolves — simulates a slow cold-cache guild-settings read.
            mockTranslatorForInteraction.mockReturnValue(new Promise(() => {}))

            const resultPromise = resolveFeedbackTranslator({
                guildId: 'guild-1',
            } as any)
            await jest.advanceTimersByTimeAsync(1500)
            const result = await resultPromise

            expect(result).toBe(fallbackTranslator)
            expect(mockTranslatorFor).toHaveBeenCalledWith('en')
        })
    })

    describe('submitFeedback', () => {
        it('logs each delivered report so a lost one can be told from an abandoned form', async () => {
            process.env.FEEDBACK_CHANNEL_ID = 'feedback-channel'

            await submitFeedback(
                createMockModalSubmit(),
                { commandName: 'admin_prompt' },
                t,
            )

            expect(mockInfoLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'feedback: submitted',
                    data: expect.objectContaining({
                        source: 'admin_prompt',
                        category: 'bug',
                    }),
                }),
            )
        })

        it('happy path: persists, posts to the feedback channel, and thanks the user', async () => {
            process.env.FEEDBACK_CHANNEL_ID = 'channel-123'
            const modalSubmit = createMockModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    guildId: 'guild-1',
                    category: 'bug',
                    text: 'It broke',
                }),
            })
            expect(mockChannelsFetch).toHaveBeenCalledWith('channel-123')
            expect(mockChannelSend).toHaveBeenCalledWith(
                expect.objectContaining({
                    embeds: [{ mocked: 'embed' }],
                    allowedMentions: { parse: [] },
                }),
            )
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content: 'thanks https://discord.gg/test-support',
                    ephemeral: true,
                }),
            })
        })

        it('carries command name and sentry event id from the error-button path into context', async () => {
            const modalSubmit = createMockModalSubmit()

            await submitFeedback(
                modalSubmit,
                { commandName: 'play', sentryEventId: 'sentry-evt-1' },
                t,
            )

            expect(mockUserFeedbackCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    context: expect.objectContaining({
                        command: 'play',
                        sentryEventId: 'sentry-evt-1',
                    }),
                }),
            })
        })

        it('mirrors the submission into the dashboard support inbox', async () => {
            await submitFeedback(
                createMockModalSubmit(),
                { sentryEventId: 'sentry-evt-1' },
                t,
            )

            expect(mockRecordFeedbackInInbox).toHaveBeenCalledWith({
                feedbackId: 'fb-1',
                guildId: 'guild-1',
                category: 'bug',
                text: 'It broke',
                sentryEventId: 'sentry-evt-1',
            })
        })

        it('appends the optional "what did you expect" field when provided', async () => {
            const modalSubmit = createMockModalSubmit({
                fields: {
                    getStringSelectValues: jest.fn().mockReturnValue(['idea']),
                    getTextInputValue: jest
                        .fn()
                        .mockImplementation((id: string) =>
                            id === 'feedback_what_happened'
                                ? 'It broke'
                                : 'It should not break',
                        ),
                },
            })

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    text: 'It broke\n\nExpected: It should not break',
                    category: 'idea',
                }),
            })
        })

        it('does not persist or store any user id anywhere in the row', async () => {
            const modalSubmit = createMockModalSubmit({
                user: { id: 'user-should-never-appear' },
            })

            await submitFeedback(modalSubmit, {}, t)

            const [[createArgs]] = mockUserFeedbackCreate.mock.calls
            expect(JSON.stringify(createArgs)).not.toContain(
                'user-should-never-appear',
            )
            expect(createArgs.data).not.toHaveProperty('userId')
            expect(createArgs.data).not.toHaveProperty('discordUserId')
        })

        function optedInModalSubmit(overrides: Record<string, unknown> = {}) {
            return createMockModalSubmit({
                user: { id: 'user-opted-in' },
                channelId: 'origin-channel',
                fields: {
                    getStringSelectValues: jest
                        .fn()
                        .mockImplementation((id: string) =>
                            id === 'feedback_notify' ? ['yes'] : ['bug'],
                        ),
                    getTextInputValue: jest
                        .fn()
                        .mockImplementation((id: string) =>
                            id === 'feedback_what_happened' ? 'It broke' : '',
                        ),
                },
                ...overrides,
            })
        }

        it('stores the author and origin channel only when they opt in to the fix notice', async () => {
            process.env.FEEDBACK_CHANNEL_ID = 'channel-123'
            const modalSubmit = optedInModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    notifyUserId: 'user-opted-in',
                    notifyChannelId: 'origin-channel',
                }),
            })
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content:
                        'thanks https://discord.gg/test-support\nfeedback.fixNoticePromise',
                }),
            })
        })

        it('does not promise a notice when the report never reached the feedback channel', async () => {
            const modalSubmit = optedInModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackUpdate).toHaveBeenCalledWith({
                where: { id: 'fb-1' },
                data: { notifyUserId: null, notifyChannelId: null },
            })
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content: 'thanks https://discord.gg/test-support',
                }),
            })
        })

        it('stores no author or channel when they pick "No need"', async () => {
            const modalSubmit = createMockModalSubmit({
                channelId: 'origin-channel',
                fields: {
                    getStringSelectValues: jest
                        .fn()
                        .mockImplementation((id: string) =>
                            id === 'feedback_notify' ? ['no'] : ['bug'],
                        ),
                    getTextInputValue: jest.fn().mockReturnValue('It broke'),
                },
            })

            await submitFeedback(modalSubmit, {}, t)

            const [[createArgs]] = mockUserFeedbackCreate.mock.calls
            expect(createArgs.data).not.toHaveProperty('notifyUserId')
            expect(createArgs.data).not.toHaveProperty('notifyChannelId')
        })

        it('treats an empty notify field (throwing getter) as no opt-in', async () => {
            const modalSubmit = createMockModalSubmit({
                fields: {
                    getStringSelectValues: jest
                        .fn()
                        .mockImplementation((id: string) => {
                            if (id === 'feedback_notify')
                                throw new Error('empty')
                            return ['bug']
                        }),
                    getTextInputValue: jest.fn().mockReturnValue('It broke'),
                },
            })

            await submitFeedback(modalSubmit, {}, t)

            const [[createArgs]] = mockUserFeedbackCreate.mock.calls
            expect(createArgs.data).not.toHaveProperty('notifyUserId')
            expect(createArgs.data).not.toHaveProperty('notifyChannelId')
        })

        it('adds the feedback id and a "Mark fixed" button to the channel post', async () => {
            process.env.FEEDBACK_CHANNEL_ID = 'channel-123'
            await submitFeedback(optedInModalSubmit(), {}, t)

            const [[sendArgs]] = mockChannelSend.mock.calls
            expect(sendArgs.components).toHaveLength(1)
            const button = sendArgs.components[0].toJSON().components[0]
            expect(button.custom_id).toBe('feedback_fixed:fb-1')
            expect(mockCreateEmbed).toHaveBeenCalledWith(
                expect.objectContaining({
                    fields: expect.arrayContaining([
                        { name: 'ID', value: 'fb-1', inline: true },
                        { name: 'Fix notice', value: 'yes', inline: true },
                    ]),
                }),
            )
        })

        it('no-ops the channel post and warns when FEEDBACK_CHANNEL_ID is unset', async () => {
            const modalSubmit = createMockModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockChannelsFetch).not.toHaveBeenCalled()
            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining('FEEDBACK_CHANNEL_ID'),
                }),
            )
            // Persistence and the thank-you reply still happen — a missing
            // channel must never block the rest of the pipeline.
            expect(mockUserFeedbackCreate).toHaveBeenCalled()
            expect(mockInteractionReply).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: expect.objectContaining({ ephemeral: true }),
                }),
            )
        })

        it('rejects a category outside bug/idea/other before the Prisma write (forged interaction)', async () => {
            const modalSubmit = createMockModalSubmit({
                fields: {
                    getStringSelectValues: jest
                        .fn()
                        .mockReturnValue(['not-a-real-category']),
                    getTextInputValue: jest
                        .fn()
                        .mockImplementation((id: string) =>
                            id === 'feedback_what_happened' ? 'It broke' : '',
                        ),
                },
            })

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).not.toHaveBeenCalled()
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content: 'feedback.errors.invalidCategory',
                    ephemeral: true,
                }),
            })
        })

        // discord.js throws on every getter for a field the form does not have.
        function oneFieldModalSubmit() {
            return createMockModalSubmit({
                fields: {
                    getStringSelectValues: jest.fn(() => {
                        throw new Error('no such field')
                    }),
                    getTextInputValue: jest.fn((id: string) => {
                        if (id === 'feedback_what_happened') return 'More bass'
                        throw new Error('no such field')
                    }),
                },
            })
        }

        it('stores the one-question admin answer as an idea', async () => {
            await submitFeedback(
                oneFieldModalSubmit(),
                { commandName: 'admin_prompt' },
                t,
            )

            const [[createArgs]] = mockUserFeedbackCreate.mock.calls
            expect(createArgs.data).toMatchObject({
                category: 'idea',
                text: 'More bass',
            })
            expect(createArgs.data).not.toHaveProperty('notifyUserId')
        })

        it('does not guess a category for any other form', async () => {
            await expect(
                submitFeedback(
                    oneFieldModalSubmit(),
                    { commandName: 'play' },
                    t,
                ),
            ).rejects.toThrow('no such field')
            expect(mockUserFeedbackCreate).not.toHaveBeenCalled()
        })

        it('blocks submission and replies with the rate-limit message when over the limit', async () => {
            mockCheckRateLimit.mockResolvedValue(Result.success(false))
            const modalSubmit = createMockModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockCheckRateLimit).toHaveBeenCalledWith(
                'feedback:user-999',
                3,
                60 * 60 * 1000,
            )
            expect(mockUserFeedbackCreate).not.toHaveBeenCalled()
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content: 'feedback.errors.rateLimited',
                    ephemeral: true,
                }),
            })
        })

        it('fails open (still submits) when the rate limit check itself errors', async () => {
            mockCheckRateLimit.mockResolvedValue(
                Result.failure(new Error('db down')),
            )
            const modalSubmit = createMockModalSubmit()

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).toHaveBeenCalled()
            expect(mockErrorLog).toHaveBeenCalled()
        })

        it('replies with a guild-only error and does not persist when guildId is missing', async () => {
            const modalSubmit = createMockModalSubmit({ guildId: null })

            await submitFeedback(modalSubmit, {}, t)

            expect(mockUserFeedbackCreate).not.toHaveBeenCalled()
            expect(mockInteractionReply).toHaveBeenCalledWith({
                interaction: modalSubmit,
                content: expect.objectContaining({
                    content: 'feedback.errors.guildOnly',
                    ephemeral: true,
                }),
            })
        })
    })

    describe('deliverFeedback', () => {
        const client = { channels: { fetch: mockChannelsFetch } } as any
        const payload = {
            guildId: 'guild-1',
            category: 'other' as const,
            text: '[dormant DM] pause',
            context: { source: 'dormant_dm' },
        }

        it('stores the row, mirrors it to the inbox and posts it without a fix notice', async () => {
            process.env.FEEDBACK_CHANNEL_ID = 'channel-123'

            await expect(deliverFeedback(client, payload)).resolves.toBe(true)

            expect(mockUserFeedbackCreate).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    guildId: 'guild-1',
                    text: '[dormant DM] pause',
                }),
            })
            const data = mockUserFeedbackCreate.mock.calls[0][0].data
            expect(data.notifyUserId).toBeUndefined()
            expect(mockRecordFeedbackInInbox).toHaveBeenCalledWith(
                expect.objectContaining({ feedbackId: 'fb-1' }),
            )
            expect(mockChannelSend).toHaveBeenCalled()
        })

        it('never throws when the database fails', async () => {
            mockUserFeedbackCreate.mockRejectedValue(new Error('db down'))

            await expect(deliverFeedback(client, payload)).resolves.toBe(false)
            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Failed to deliver feedback',
                }),
            )
        })
    })
})
