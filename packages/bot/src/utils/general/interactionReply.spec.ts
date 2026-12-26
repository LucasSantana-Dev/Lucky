import { partial } from '../../../tests/utils/partial.js'
import type {
    ChatInputCommandInteraction,
    ButtonInteraction,
    ModalSubmitInteraction,
    StringSelectMenuInteraction,
    Interaction,
    EmbedBuilder,
} from 'discord.js'
import {
    markCommandOutcome,
    takeCommandOutcome,
} from '../monitoring/commandOutcome'
import { interactionReply } from './interactionReply'

const mockErrorLog = jest.fn()
const mockDebugLog = jest.fn()
const mockErrorEmbed = jest.fn()
const mockInfoEmbed = jest.fn()
const mockCaptureException = jest.fn()
const mockWarnLog = jest.fn()
const mockExpiredInc = jest.fn()

jest.mock('../monitoring/prometheus', () => ({
    interactionExpiredTotal: { labels: () => ({ inc: mockExpiredInc }) },
}))

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => mockWarnLog(...args),
    errorLog: (...args: unknown[]) => mockErrorLog(...args),
    debugLog: (...args: unknown[]) => mockDebugLog(...args),
    captureException: (...args: unknown[]) => mockCaptureException(...args),
}))

jest.mock('./embeds', () => ({
    errorEmbed: (...args: unknown[]) => mockErrorEmbed(...args),
    infoEmbed: (...args: unknown[]) => mockInfoEmbed(...args),
}))

const createMockEmbed = (color?: number): EmbedBuilder => {
    return {
        toJSON: jest.fn(() => ({
            title: 'Test',
            description: 'Test description',
            color,
        })),
        setColor: jest.fn(),
        setTitle: jest.fn(),
        setDescription: jest.fn(),
    } as unknown as EmbedBuilder
}

describe('interactionReply', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockErrorEmbed.mockReturnValue(createMockEmbed(0xff0000))
        mockInfoEmbed.mockReturnValue(createMockEmbed(0x0099ff))
    })

    describe('non-replyable interactions', () => {
        it('logs debug message and returns early for non-replyable interaction', async () => {
            const mockInteraction = {
                isChatInputCommand: jest.fn(() => false),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
            } as unknown as Interaction

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockDebugLog).toHaveBeenCalledWith({
                message: 'Interaction does not support reply methods',
            })
            expect(mockErrorLog).not.toHaveBeenCalled()
        })
    })

    describe('chat input command interactions', () => {
        let mockInteraction: ChatInputCommandInteraction

        beforeEach(() => {
            mockInteraction = {
                isChatInputCommand: jest.fn(() => true),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ChatInputCommandInteraction
        })

        it('answers in one call when nothing was sent yet', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test message' },
            })

            expect(mockInteraction.reply).toHaveBeenCalledTimes(1)
            expect(mockInteraction.deferReply).not.toHaveBeenCalled()
            expect(mockInteraction.editReply).not.toHaveBeenCalled()
        })

        it('sets ephemeral flag when ephemeral is true', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'secret', ephemeral: true },
            })

            expect(mockInteraction.reply).toHaveBeenCalledWith(
                expect.objectContaining({ flags: 64 }),
            )
        })

        it('calls followUp when already replied', async () => {
            mockInteraction.replied = true

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'follow up message' },
            })

            expect(mockInteraction.followUp).toHaveBeenCalled()
            expect(
                (mockInteraction as unknown as { editReply: jest.Mock })
                    .editReply,
            ).not.toHaveBeenCalled()
        })

        it('converts plain text error message to error embed', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'error occurred' },
            })

            expect(mockErrorEmbed).toHaveBeenCalledWith(
                'Error',
                'error occurred',
            )
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds).toBeDefined()
            expect(callArgs.embeds?.length).toBeGreaterThan(0)
        })

        it('converts plain text info message to info embed', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'some info' },
            })

            expect(mockInfoEmbed).toHaveBeenCalledWith('Info', 'some info')
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds).toBeDefined()
        })

        it('does not convert empty content string', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: '' },
            })

            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds?.length || 0).toBe(0)
        })

        it('does not convert when embeds already provided', async () => {
            const mockEmbed = {
                toJSON: jest.fn(() => ({ title: 'Custom' })),
            } as unknown as EmbedBuilder

            await interactionReply({
                interaction: mockInteraction,
                content: {
                    content: 'should be ignored',
                    embeds: [mockEmbed],
                },
            })

            expect(mockErrorEmbed).not.toHaveBeenCalled()
            expect(mockInfoEmbed).not.toHaveBeenCalled()
        })

        it('converts JSONEncodable embeds to plain APIEmbed objects', async () => {
            const mockEmbed = {
                toJSON: jest.fn(() => ({ title: 'Custom' })),
            } as unknown as EmbedBuilder

            await interactionReply({
                interaction: mockInteraction,
                content: { embeds: [mockEmbed] },
            })

            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds?.[0]).toEqual({ title: 'Custom' })
        })

        it('handles deferred but not replied state', async () => {
            mockInteraction.deferred = true
            mockInteraction.replied = false

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockInteraction.deferReply).not.toHaveBeenCalled()
            expect(
                (mockInteraction as unknown as { editReply: jest.Mock })
                    .editReply,
            ).toHaveBeenCalled()
        })

        it('handles a failed first answer gracefully', async () => {
            mockInteraction.reply = jest
                .fn()
                .mockRejectedValue(new Error('Defer failed'))

            await expect(
                interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                }),
            ).resolves.toBeUndefined()
        })

        it('handles error during editReply gracefully', async () => {
            mockInteraction.deferred = true
            mockInteraction.editReply = jest
                .fn()
                .mockRejectedValue(new Error('Edit failed'))

            await expect(
                interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                }),
            ).resolves.toBeUndefined()
        })

        it('drops the deprecated ephemeral key, which discord.js warns about', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test', ephemeral: true },
            })

            const callArgs = jest.mocked(mockInteraction.reply).mock.calls[0][0]
            expect(callArgs).not.toHaveProperty('ephemeral')
        })
    })

    describe('button interactions', () => {
        let mockInteraction: ButtonInteraction

        beforeEach(() => {
            mockInteraction = {
                isChatInputCommand: jest.fn(() => false),
                isButton: jest.fn(() => true),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ButtonInteraction
        })

        it('handles button interaction and sends message content', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button clicked' },
            })

            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds).toBeDefined()
        })

        it('handles ephemeral button responses with correct flags', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'secret', ephemeral: true },
            })

            expect(mockInteraction.reply).toHaveBeenCalledWith(
                expect.objectContaining({ flags: 64 }),
            )
            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
        })

        it('wraps a failed first answer with the real error as cause', async () => {
            const deferError = new Error('Interaction expired')
            mockInteraction.reply = jest.fn().mockRejectedValue(deferError)

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button' },
            })

            expect(mockCaptureException).toHaveBeenCalled()
            const capturedError = mockCaptureException.mock.calls[0][0]
            expect(capturedError.cause).toBe(deferError)
        })

        it('treats an expired interaction (10062) as expected, not an error', async () => {
            mockInteraction.reply = jest.fn().mockRejectedValue(
                Object.assign(new Error('Unknown interaction'), {
                    code: 10062,
                }),
            )

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button' },
            })

            expect(mockCaptureException).not.toHaveBeenCalled()
            expect(mockErrorLog).not.toHaveBeenCalled()
            expect(mockWarnLog).toHaveBeenCalledTimes(1)
            expect(mockExpiredInc).toHaveBeenCalledTimes(1)
        })

        it('still reports a 10062 from editReply after a successful defer', async () => {
            mockInteraction.deferred = true
            mockInteraction.editReply = jest.fn().mockRejectedValue(
                Object.assign(new Error('Unknown interaction'), {
                    code: 10062,
                }),
            )

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button' },
            })

            expect(mockCaptureException).toHaveBeenCalledTimes(1)
            expect(mockExpiredInc).not.toHaveBeenCalled()
        })

        it('propagates the raw error when editReply fails', async () => {
            mockInteraction.deferred = true
            const editError = new Error('Discord API error')
            mockInteraction.editReply = jest.fn().mockRejectedValue(editError)

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button' },
            })

            expect(mockCaptureException).toHaveBeenCalled()
            expect(mockCaptureException.mock.calls[0][0]).toBe(editError)
        })

        it('uses followUp when the button interaction was already replied', async () => {
            mockInteraction.replied = true

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'button' },
            })

            expect(mockInteraction.followUp).toHaveBeenCalled()
            expect(
                (mockInteraction as unknown as { editReply: jest.Mock })
                    .editReply,
            ).not.toHaveBeenCalled()
        })
    })

    describe('modal submit interactions', () => {
        let mockInteraction: ModalSubmitInteraction

        beforeEach(() => {
            mockInteraction = {
                isChatInputCommand: jest.fn(() => false),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => true),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ModalSubmitInteraction
        })

        it('handles modal submit interaction and sends response', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'modal submitted' },
            })

            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds).toBeDefined()
        })
    })

    describe('select menu interactions', () => {
        it('handles string select menu interaction', async () => {
            const mockInteraction = {
                isChatInputCommand: jest.fn(() => false),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => true),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as Interaction

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'string selected' },
            })

            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds).toBeDefined()
        })
    })

    describe('content handling', () => {
        let mockInteraction: ChatInputCommandInteraction

        beforeEach(() => {
            mockInteraction = {
                isChatInputCommand: jest.fn(() => true),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ChatInputCommandInteraction
        })

        it('handles undefined content gracefully', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: {},
            })

            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds || callArgs.content).toBeDefined()
        })

        it('handles null-like content fields gracefully', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: undefined, embeds: undefined },
            })

            expect(
                (mockInteraction as unknown as { reply: jest.Mock }).reply,
            ).toHaveBeenCalled()
        })

        it('preserves embed array with mixed types', async () => {
            const mockEmbed1 = {
                toJSON: jest.fn(() => ({ title: 'Embed1' })),
            }
            const mockEmbed2 = { title: 'Embed2' }

            await interactionReply({
                interaction: mockInteraction,
                content: { embeds: partial([mockEmbed1, mockEmbed2]) },
            })

            const callArgs = (
                mockInteraction as unknown as { reply: jest.Mock }
            ).reply.mock.calls[0][0]
            expect(callArgs.embeds?.length).toBe(2)
        })

        it('case-insensitive error detection in content', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'ERROR: Something went wrong' },
            })

            expect(mockErrorEmbed).toHaveBeenCalledWith(
                'Error',
                expect.any(String),
            )
        })

        it('case-insensitive error detection with lowercase', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'This is an error message' },
            })

            expect(mockErrorEmbed).toHaveBeenCalled()
        })
    })

    describe('edge cases', () => {
        let mockInteraction: ChatInputCommandInteraction

        beforeEach(() => {
            mockInteraction = {
                isChatInputCommand: jest.fn(() => true),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: true,
                replied: true,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ChatInputCommandInteraction
        })

        it('prefers followUp when already deferred and replied', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'follow up' },
            })

            expect(mockInteraction.deferReply).not.toHaveBeenCalled()
            expect(mockInteraction.followUp).toHaveBeenCalled()
            expect(
                (mockInteraction as unknown as { editReply: jest.Mock })
                    .editReply,
            ).not.toHaveBeenCalled()
        })

        it('handles a first answer that fails silently', async () => {
            mockInteraction.deferred = false
            mockInteraction.replied = false
            mockInteraction.reply = jest.fn().mockRejectedValue(new Error())

            await expect(
                interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                }),
            ).resolves.toBeUndefined()
        })

        it('handles followUp that fails silently', async () => {
            mockInteraction.followUp = jest
                .fn()
                .mockRejectedValue(new Error('Expired'))

            await expect(
                interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                }),
            ).resolves.toBeUndefined()
        })
    })

    describe('Sentry capture on reply failure', () => {
        let mockInteraction: ChatInputCommandInteraction

        beforeEach(() => {
            jest.clearAllMocks()
            mockErrorEmbed.mockReturnValue(createMockEmbed(0xff0000))
            mockInfoEmbed.mockReturnValue(createMockEmbed(0x0099ff))

            mockInteraction = {
                isChatInputCommand: jest.fn(() => true),
                isButton: jest.fn(() => false),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                commandName: 'test-command',
                guildId: 'guild-123',
                user: { id: 'user-456' },
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockRejectedValue(new Error('Reply failed')),
                editReply: jest
                    .fn()
                    .mockRejectedValue(new Error('Edit failed')),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as ChatInputCommandInteraction
        })

        it.each([
            [false, 50013, 'InteractionReplyFailed'],
            [true, 10062, 'InteractionReplyFailed'],
            [false, 10062, 'InteractionExpired'],
        ] as const)(
            'reports failed delivery (deferred=%s, code=%s) once',
            async (deferred, code, errorClass) => {
                mockInteraction.deferred = deferred
                const fail = jest
                    .fn()
                    .mockRejectedValue(
                        Object.assign(new Error('failed'), { code }),
                    )
                mockInteraction.reply = fail
                mockInteraction.editReply = fail

                await interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                })

                expect(takeCommandOutcome(mockInteraction)).toEqual({
                    outcome: 'error',
                    errorClass,
                })
                expect(takeCommandOutcome(mockInteraction)).toBeUndefined()
            },
        )

        it.each(['user_error', 'denied', 'ok'] as const)(
            'reports a rejected initial edit over an earlier %s',
            async (outcome) => {
                mockInteraction.deferred = true
                markCommandOutcome(mockInteraction, { outcome })
                await interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                })
                expect(takeCommandOutcome(mockInteraction)).toEqual({
                    outcome: 'error',
                    errorClass: 'InteractionReplyFailed',
                })
            },
        )

        it.each(['user_error', 'denied', 'ok'] as const)(
            'keeps a failed first reply over a later %s',
            async (outcome) => {
                await interactionReply({
                    interaction: mockInteraction,
                    content: { content: 'test' },
                })
                markCommandOutcome(mockInteraction, { outcome })
                expect(takeCommandOutcome(mockInteraction)).toEqual({
                    outcome: 'error',
                    errorClass: 'InteractionReplyFailed',
                })
            },
        )

        it('lets a specific playback failure replace a delivery failure', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })
            markCommandOutcome(mockInteraction, {
                outcome: 'error',
                errorClass: 'StreamStartFailed',
            })
            expect(takeCommandOutcome(mockInteraction)?.errorClass).toBe(
                'StreamStartFailed',
            )
        })

        it('preserves the original playback failure if its reply also fails', async () => {
            markCommandOutcome(mockInteraction, {
                outcome: 'error',
                errorClass: 'StreamStartFailed',
            })
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'failed' },
            })
            expect(takeCommandOutcome(mockInteraction)?.errorClass).toBe(
                'StreamStartFailed',
            )
        })

        it('keeps a delivered answer successful when a follow-up fails', async () => {
            mockInteraction.replied = true
            mockInteraction.followUp = jest
                .fn()
                .mockRejectedValue(new Error('follow-up failed'))
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'more' },
            })
            expect(takeCommandOutcome(mockInteraction)).toBeUndefined()
        })

        it('captures Error instance with interaction context to Sentry', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockCaptureException).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({
                    context: 'interaction-reply-failure',
                    command: 'test-command',
                    guildId: 'guild-123',
                    userId: 'user-456',
                }),
            )
        })

        it('captures non-Error values by wrapping them in Error', async () => {
            mockInteraction.reply = jest.fn().mockRejectedValue('String error')

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockCaptureException).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({
                    context: 'interaction-reply-failure',
                }),
            )

            const capturedError = mockCaptureException.mock.calls[0][0]
            expect(capturedError).toBeInstanceOf(Error)
        })

        it('handles missing interaction context gracefully', async () => {
            const minimalMockInteraction = {
                isChatInputCommand: jest.fn(() => false),
                isButton: jest.fn(() => true),
                isModalSubmit: jest.fn(() => false),
                isStringSelectMenu: jest.fn(() => false),
                isUserSelectMenu: jest.fn(() => false),
                isChannelSelectMenu: jest.fn(() => false),
                isRoleSelectMenu: jest.fn(() => false),
                isMentionableSelectMenu: jest.fn(() => false),
                deferred: false,
                replied: false,
                deferReply: jest.fn().mockResolvedValue(undefined),
                reply: jest.fn().mockRejectedValue(new Error('Reply failed')),
                editReply: jest.fn().mockRejectedValue(new Error('Failed')),
                followUp: jest.fn().mockResolvedValue(undefined),
            } as unknown as Interaction

            await interactionReply({
                interaction: minimalMockInteraction,
                content: { content: 'test' },
            })

            expect(mockCaptureException).toHaveBeenCalled()
            const extras = mockCaptureException.mock.calls[0][1]
            expect(extras).toHaveProperty(
                'context',
                'interaction-reply-failure',
            )
        })

        it('logs error to console and captures to Sentry', async () => {
            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockErrorLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Error sending interaction reply:',
                    error: expect.any(Error),
                }),
            )
            expect(mockCaptureException).toHaveBeenCalled()
        })

        it('attaches the real error as cause when the first answer fails', async () => {
            const deferError = new Error('Interaction expired')
            mockInteraction.deferred = false
            mockInteraction.replied = false
            mockInteraction.reply = jest.fn().mockRejectedValue(deferError)

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockCaptureException).toHaveBeenCalled()
            const capturedError = mockCaptureException.mock.calls[0][0]
            expect(capturedError).toBeInstanceOf(Error)
            expect(capturedError.cause).toBe(deferError)
        })

        it('propagates the raw error to Sentry when editReply fails', async () => {
            mockInteraction.deferred = true
            const editError = new Error('Discord API error')
            mockInteraction.editReply = jest.fn().mockRejectedValue(editError)

            await interactionReply({
                interaction: mockInteraction,
                content: { content: 'test' },
            })

            expect(mockCaptureException).toHaveBeenCalled()
            const capturedError = mockCaptureException.mock.calls[0][0]
            expect(capturedError).toBe(editError)
        })
    })
})
