import { partial } from '../../tests/utils/partial.js'
import {
    Collection,
    PermissionFlagsBits,
    PermissionsBitField,
} from 'discord.js'
import type { ChatInputCommandInteraction } from 'discord.js'
import {
    executeCommand,
    executeContextMenu,
    setCommands,
    setContextMenus,
    groupCommands,
} from './commandsHandler'
import type { CustomClient } from '../types'
import type Command from '../models/Command'

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    captureException: jest.fn(),
}))

jest.mock('@lucky/shared/utils/alerts', () => ({
    recordWithCooldown: jest.fn().mockReturnValue(false),
    emitAlert: jest.fn().mockImplementation(async () => {}),
}))

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: {
        isEnabled: jest.fn().mockResolvedValue(true),
    },
}))

const maybeAskAdminForFeedbackMock = jest.fn()
jest.mock('../services/onboarding/adminFeedbackPrompt', () => ({
    maybeAskAdminForFeedback: (...a: unknown[]) =>
        Promise.resolve(maybeAskAdminForFeedbackMock(...a)),
}))
const maybeSendTasteTipMock = jest.fn()
jest.mock('../services/onboarding/tasteTip', () => ({
    maybeSendTasteTip: (...a: unknown[]) => maybeSendTasteTipMock(...a),
}))
const scheduleMusicReplyCleanupMock = jest.fn()
jest.mock('./player/replyCleanup', () => ({
    scheduleMusicReplyCleanup: (...a: unknown[]) =>
        Promise.resolve(scheduleMusicReplyCleanupMock(...a)),
}))
jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () =>
        (
            jest.requireActual('../i18n') as typeof import('../i18n')
        ).translatorFor('en'),
}))
jest.mock('../utils/general/interactionReply', () => ({
    interactionReply: jest.fn().mockResolvedValue(undefined),
}))

jest.mock('../utils/monitoring', () => ({
    monitorCommandExecution: jest.fn(),
}))

jest.mock('../utils/monitoring/recordCommandEvent', () => ({
    recordCommandEvent: jest.fn(),
}))

jest.mock('@lucky/shared/utils/general/errorSanitizer', () => {
    const createUserFriendlyError = jest
        .fn()
        .mockReturnValue('An error occurred')
    return {
        createUserFriendlyError,
        // Unknown errors keep their own text, so the reply is that mock's text.
        classifyUserFriendlyError: (error: unknown) => ({
            key: null,
            message: createUserFriendlyError(error),
        }),
    }
})

import { errorLog, captureException } from '@lucky/shared/utils'
import { recordWithCooldown, emitAlert } from '@lucky/shared/utils/alerts'
import { featureToggleService } from '@lucky/shared/services'
import { interactionReply } from '../utils/general/interactionReply'
import { recordCommandEvent } from '../utils/monitoring/recordCommandEvent'
import { createUserFriendlyError } from '@lucky/shared/utils/general/errorSanitizer'
import { markCommandOutcome } from '../utils/monitoring/commandOutcome'
import { __setManagementSuiteForTests } from '../config/managementSuite'

function commandData(name: string): Command['data'] {
    return { name } as unknown as Command['data']
}

function createMockCommand(overrides?: Partial<Command>): Command {
    return {
        data: {
            name: 'test',
            description: 'Test command',
        },
        category: 'general',
        execute: jest.fn().mockResolvedValue(undefined),
        ...overrides,
    } as any
}

function createMockInteraction(
    overrides?: Partial<ChatInputCommandInteraction>,
): ChatInputCommandInteraction {
    return {
        commandName: 'test',
        user: { id: 'user-1' },
        guild: { id: 'guild-1' },
        ...overrides,
    } as any
}

function createMockClient(overrides?: Partial<CustomClient>): CustomClient {
    return {
        commands: new Collection(),
        ...overrides,
    } as any
}

describe('commandsHandler', () => {
    beforeEach(() => {
        __setManagementSuiteForTests(true)
        jest.clearAllMocks()
        ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(true)
        ;(recordWithCooldown as jest.Mock).mockReturnValue(false)
        ;(emitAlert as jest.Mock).mockImplementation(async () => {})
    })

    describe('executeCommand', () => {
        it('should execute a command successfully', async () => {
            const command = createMockCommand()
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(command.execute).toHaveBeenCalledWith({
                interaction,
                client,
            })
        })

        it('should block command when feature toggle is disabled', async () => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const command = createMockCommand({ category: 'moderation' })
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: 'This feature is turned off right now.',
                    ephemeral: true,
                },
            })
            expect(command.execute).not.toHaveBeenCalled()
        })

        it.each(['ban', 'giveaway', 'vaga'])(
            'answers /%s as turned off while the management suite is off',
            async (name) => {
                __setManagementSuiteForTests(false)
                const command = createMockCommand({ category: 'moderation' })
                const interaction = createMockInteraction(
                    partial({
                        commandName: name,
                    }),
                )
                const client = createMockClient()
                client.commands.set(name, command)

                await executeCommand({ interaction, client })

                expect(interactionReply).toHaveBeenCalledWith({
                    interaction,
                    content: {
                        content: 'This feature is turned off right now.',
                        ephemeral: true,
                    },
                })
                expect(command.execute).not.toHaveBeenCalled()
            },
        )

        it('does not gate management commands behind AUTO_MESSAGES', async () => {
            const command = createMockCommand({ category: 'management' })
            const interaction = createMockInteraction(
                partial({
                    commandName: 'settings',
                }),
            )
            const client = createMockClient()
            client.commands.set('settings', command)

            await executeCommand({ interaction, client })

            expect(featureToggleService.isEnabled).not.toHaveBeenCalled()
            expect(command.execute).toHaveBeenCalled()
        })

        it.each([
            ['automessage', 'AUTO_MESSAGES'],
            ['embed', 'EMBED_BUILDER'],
            ['lastfm', 'LASTFM_INTEGRATION'],
        ])('gates /%s behind %s', async (name, flag) => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const command = createMockCommand({ category: 'management' })
            const interaction = createMockInteraction(
                partial({
                    commandName: name,
                }),
            )
            const client = createMockClient()
            client.commands.set(name, command)

            await executeCommand({ interaction, client })

            expect(featureToggleService.isEnabled).toHaveBeenCalledWith(
                flag,
                expect.objectContaining({ guildId: 'guild-1' }),
            )
            expect(command.execute).not.toHaveBeenCalled()
        })

        it.each([
            ['embed', 'list'],
            ['embed', 'delete'],
            ['automessage', 'list'],
            ['lastfm', 'status'],
        ])('keeps /%s %s usable while its flag is off', async (name, sub) => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const command = createMockCommand({ category: 'management' })
            const interaction = createMockInteraction(
                partial({
                    commandName: name,
                    isChatInputCommand: () => true,
                    options: { getSubcommand: () => sub },
                }),
            )
            const client = createMockClient()
            client.commands.set(name, command)

            await executeCommand({ interaction, client })

            expect(featureToggleService.isEnabled).not.toHaveBeenCalled()
            expect(command.execute).toHaveBeenCalled()
        })

        it('still gates /embed create while EMBED_BUILDER is off', async () => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const command = createMockCommand({ category: 'management' })
            const interaction = createMockInteraction(
                partial({
                    commandName: 'embed',
                    isChatInputCommand: () => true,
                    options: { getSubcommand: () => 'create' },
                }),
            )
            const client = createMockClient()
            client.commands.set('embed', command)

            await executeCommand({ interaction, client })

            expect(command.execute).not.toHaveBeenCalled()
        })

        it('should handle command execution errors', async () => {
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockRejectedValue(
                new Error('Command failed'),
            )
            ;(createUserFriendlyError as jest.Mock).mockReturnValue(
                'An error occurred',
            )
            // Sentry enabled and returning a real event id — asserts the
            // event-id propagation into the button's custom id, not just the
            // Sentry-disabled default path.
            ;(captureException as jest.Mock).mockReturnValue('evt-abc123')
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error executing test:',
                error: expect.any(Error),
            })
            expect(captureException).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({
                    context: 'command-execution-failure',
                    command: 'test',
                }),
            )
            expect(createUserFriendlyError).toHaveBeenCalledWith(
                expect.any(Error),
            )
            // #2477: the error reply carries a "Report this" button so the
            // user can turn the failure straight into feedback.
            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: 'An error occurred',
                    ephemeral: true,
                    components: [expect.any(Object)],
                },
            })
            const [[{ content }]] = (interactionReply as jest.Mock).mock.calls
            const row = content.components[0].toJSON()
            expect(row.components[0].custom_id).toBe(
                'feedback_report:test:evt-abc123',
            )
            expect(row.components[0].label).toBe('Report this')
        })

        it('omits the "Report this" button for a DM interaction (no guild)', async () => {
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockRejectedValue(
                new Error('Command failed'),
            )
            const interaction = createMockInteraction(partial({ guild: null }))
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: expect.objectContaining({ components: [] }),
            })
        })

        it('should handle error reply failures', async () => {
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockRejectedValue(
                new Error('Command failed'),
            )
            ;(interactionReply as jest.Mock).mockRejectedValue(
                new Error('Reply failed'),
            )
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error executing test:',
                error: expect.any(Error),
            })
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error sending error message:',
                error: expect.any(Error),
            })
        })

        it('wraps a non-Error rejection before capturing it', async () => {
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockRejectedValue('boom')
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(captureException).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({
                    context: 'command-execution-failure',
                }),
            )
        })

        it('should check bot permissions and block command if missing', async () => {
            const command = createMockCommand({
                botPermissions: [PermissionFlagsBits.BanMembers],
            })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: new PermissionsBitField(),
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: expect.stringContaining('missing'),
                    ephemeral: true,
                },
            })
            expect(command.execute).not.toHaveBeenCalled()
        })

        it('should allow command if bot has required permissions', async () => {
            const command = createMockCommand({
                botPermissions: [PermissionFlagsBits.BanMembers],
            })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: new PermissionsBitField(
                        PermissionFlagsBits.BanMembers,
                    ),
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(command.execute).toHaveBeenCalledWith({
                interaction,
                client,
            })
            expect(interactionReply).not.toHaveBeenCalled()
        })

        it('should allow command without botPermissions check', async () => {
            const command = createMockCommand({ botPermissions: undefined })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: new PermissionsBitField(),
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(command.execute).toHaveBeenCalledWith({
                interaction,
                client,
            })
        })

        it('should handle null appPermissions defensively', async () => {
            const command = createMockCommand({
                botPermissions: [PermissionFlagsBits.BanMembers],
            })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: null as never,
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: expect.stringContaining('missing'),
                    ephemeral: true,
                },
            })
            expect(command.execute).not.toHaveBeenCalled()
        })

        it('should check multiple bot permissions and block if any missing', async () => {
            const command = createMockCommand({
                botPermissions: [
                    PermissionFlagsBits.BanMembers,
                    PermissionFlagsBits.KickMembers,
                ],
            })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: new PermissionsBitField(
                        PermissionFlagsBits.BanMembers,
                    ),
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: expect.stringContaining('missing'),
                    ephemeral: true,
                },
            })
            expect(command.execute).not.toHaveBeenCalled()
        })

        it('should include permission names in the reply message', async () => {
            const command = createMockCommand({
                botPermissions: [PermissionFlagsBits.BanMembers],
            })
            const interaction = createMockInteraction(
                partial({
                    appPermissions: new PermissionsBitField(),
                }),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(interactionReply).toHaveBeenCalledWith({
                interaction,
                content: {
                    content: expect.stringContaining('BanMembers'),
                    ephemeral: true,
                },
            })
        })
    })

    describe('command event recording (#2391)', () => {
        beforeEach(() => {
            // earlier suites leave rejecting implementations behind
            ;(interactionReply as jest.Mock).mockResolvedValue(undefined)
        })

        const recorded = () =>
            (recordCommandEvent as jest.Mock).mock.calls.map(
                (c) => c[0] as Record<string, unknown>,
            )

        it('records one ok slash event on success', async () => {
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', createMockCommand())

            await executeCommand({ interaction, client })

            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({
                kind: 'slash',
                outcome: 'ok',
                known: true,
                interaction,
            })
            expect(maybeAskAdminForFeedbackMock).toHaveBeenCalledWith(
                interaction,
            )
        })

        it('offers the taste tip only when the admin question did not go out', async () => {
            const client = createMockClient()
            client.commands.set('test', createMockCommand())

            maybeAskAdminForFeedbackMock.mockReturnValueOnce(false)
            const first = createMockInteraction()
            await executeCommand({ interaction: first, client })
            await new Promise((resolve) => setImmediate(resolve))
            expect(maybeSendTasteTipMock).toHaveBeenCalledWith(first)

            maybeSendTasteTipMock.mockClear()
            maybeAskAdminForFeedbackMock.mockReturnValueOnce(true)
            await executeCommand({
                interaction: createMockInteraction(),
                client,
            })
            await new Promise((resolve) => setImmediate(resolve))
            expect(maybeSendTasteTipMock).not.toHaveBeenCalled()
        })

        it('schedules reply cleanup only for a known music slash command', async () => {
            const client = createMockClient()
            client.commands.set(
                'test',
                createMockCommand({ category: 'music' } as Partial<Command>),
            )
            const interaction = createMockInteraction()
            await executeCommand({ interaction, client })
            expect(scheduleMusicReplyCleanupMock).toHaveBeenCalledWith(
                interaction,
            )

            scheduleMusicReplyCleanupMock.mockClear()
            client.commands.set('test', createMockCommand())
            await executeCommand({
                interaction: createMockInteraction(),
                client,
            })
            await executeCommand({
                interaction: createMockInteraction({
                    commandName: 'missing',
                } as Partial<ChatInputCommandInteraction>),
                client,
            })
            expect(scheduleMusicReplyCleanupMock).not.toHaveBeenCalled()
        })

        it('records an unknown command as user_error with known=false', async () => {
            await executeCommand({
                interaction: createMockInteraction(
                    partial({
                        commandName: 'zzz',
                    }),
                ),
                client: createMockClient(),
            })
            expect(maybeAskAdminForFeedbackMock).not.toHaveBeenCalled()
            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({
                outcome: 'user_error',
                known: false,
            })
        })

        it('records feature disabled as user_error', async () => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const client = createMockClient()
            client.commands.set(
                'test',
                createMockCommand({ category: 'moderation' }),
            )
            await executeCommand({
                interaction: createMockInteraction(),
                client,
            })
            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({ outcome: 'user_error' })
        })

        it('records missing bot permissions as denied', async () => {
            const client = createMockClient()
            client.commands.set(
                'test',
                createMockCommand({
                    botPermissions: [PermissionFlagsBits.BanMembers],
                }),
            )
            await executeCommand({
                interaction: createMockInteraction({
                    appPermissions: new PermissionsBitField(),
                } as any),
                client,
            })
            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({ outcome: 'denied' })
        })

        it.each([
            ['error', 'error'],
            ['user_error', 'denied'],
        ] as const)(
            'resolves a permission gate with a marked %s',
            async (outcome, expected) => {
                const client = createMockClient()
                client.commands.set(
                    'test',
                    createMockCommand({
                        botPermissions: [PermissionFlagsBits.BanMembers],
                    }),
                )
                const interaction = createMockInteraction({
                    appPermissions: new PermissionsBitField(),
                } as any)
                ;(interactionReply as jest.Mock).mockImplementationOnce(
                    async () => {
                        markCommandOutcome(
                            interaction,
                            outcome === 'error'
                                ? {
                                      outcome,
                                      errorClass: 'InteractionReplyFailed',
                                  }
                                : { outcome },
                        )
                    },
                )
                await executeCommand({ interaction, client })
                expect(recorded()).toHaveLength(1)
                expect(recorded()[0]).toMatchObject({
                    outcome: expected,
                    errorClass:
                        expected === 'error'
                            ? 'InteractionReplyFailed'
                            : undefined,
                })
            },
        )

        it('records a thrown error with its class and still replies', async () => {
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockRejectedValue(
                new RangeError('bad'),
            )
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({
                interaction: createMockInteraction(),
                client,
            })

            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({
                outcome: 'error',
                errorClass: 'RangeError',
            })
            expect(interactionReply).toHaveBeenCalled()
        })

        it('records the outcome a handler marked when it replied without throwing', async () => {
            const interaction = createMockInteraction()
            const command = createMockCommand()
            ;(command.execute as jest.Mock).mockImplementation(async () => {
                markCommandOutcome(interaction, {
                    outcome: 'error',
                    errorClass: 'StreamStartFailed',
                })
            })
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({
                outcome: 'error',
                errorClass: 'StreamStartFailed',
            })
        })

        it.each(['user_error', 'error'] as const)(
            'lets a thrown error win over a marked %s',
            async (outcome) => {
                const interaction = createMockInteraction()
                const command = createMockCommand()
                ;(command.execute as jest.Mock).mockImplementation(async () => {
                    markCommandOutcome(interaction, {
                        outcome,
                        errorClass: 'NoResultError',
                    })
                    throw new RangeError('bad')
                })
                const client = createMockClient()
                client.commands.set('test', command)

                await executeCommand({ interaction, client })

                expect(recorded()).toHaveLength(1)
                expect(recorded()[0]).toMatchObject({
                    outcome: 'error',
                    errorClass: 'RangeError',
                })
            },
        )

        it('records one context event', async () => {
            const client = createMockClient({
                contextMenus: new Collection(),
            } as any)
            const execute = jest.fn().mockResolvedValue(undefined)
            client.contextMenus.set(
                'Move message',
                partial({
                    category: 'general',
                    execute,
                }),
            )
            await executeContextMenu({
                interaction: {
                    commandName: 'Move message',
                    user: { id: 'u' },
                    guild: { id: 'g' },
                } as any,
                client,
            })
            expect(execute).toHaveBeenCalled()
            expect(recorded()).toHaveLength(1)
            expect(recorded()[0]).toMatchObject({
                kind: 'context',
                outcome: 'ok',
            })
        })

        it('a throwing recorder neither errors nor replies for a successful command', async () => {
            ;(recordCommandEvent as jest.Mock).mockImplementationOnce(() => {
                throw new Error('recorder bug')
            })
            const command = createMockCommand()
            const client = createMockClient()
            client.commands.set('test', command)

            await expect(
                executeCommand({
                    interaction: createMockInteraction(),
                    client,
                }),
            ).resolves.toBeUndefined()

            expect(command.execute).toHaveBeenCalledTimes(1)
            expect(recordCommandEvent).toHaveBeenCalledTimes(1)
            expect(interactionReply).not.toHaveBeenCalled()
        })
    })

    describe('spam detection', () => {
        it('fires spam alert when recordWithCooldown threshold is crossed', async () => {
            ;(recordWithCooldown as jest.Mock).mockReturnValue(true)
            const command = createMockCommand()
            const interaction = createMockInteraction()
            const client = createMockClient()
            client.commands.set('test', command)

            await executeCommand({ interaction, client })

            expect(emitAlert).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: '⚠️ Command spam detected',
                    color: 'warning',
                }),
            )
        })
    })

    describe('setCommands', () => {
        it('should set commands in client collection', async () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                createMockCommand({ data: commandData('help') }),
                createMockCommand({ data: commandData('stats') }),
            ]
            const client = createMockClient()

            await setCommands({ client, commands })

            expect(client.commands.size).toBe(3)
            expect(client.commands.has('ping')).toBe(true)
            expect(client.commands.has('help')).toBe(true)
            expect(client.commands.has('stats')).toBe(true)
        })

        it('should skip commands without name', async () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                createMockCommand({ data: commandData('') }),
                createMockCommand({ data: commandData('help') }),
            ]
            const client = createMockClient()

            await setCommands({ client, commands })

            expect(client.commands.size).toBe(2)
            expect(client.commands.has('ping')).toBe(true)
            expect(client.commands.has('help')).toBe(true)
        })

        it('should clear existing commands before setting new ones', async () => {
            const client = createMockClient()
            client.commands.set('old', createMockCommand())

            const commands = [createMockCommand({ data: commandData('new') })]

            await setCommands({ client, commands })

            expect(client.commands.size).toBe(1)
            expect(client.commands.has('old')).toBe(false)
            expect(client.commands.has('new')).toBe(true)
        })

        it('should handle errors during command setting', async () => {
            const commands = [
                {
                    data: {
                        get name() {
                            throw new Error('Name getter error')
                        },
                    },
                    execute: jest.fn(),
                },
            ] as any
            const client = createMockClient()

            await expect(setCommands({ client, commands })).rejects.toThrow(
                'Name getter error',
            )

            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error setting commands:',
                error: expect.any(Error),
            })
        })

        it('should handle empty commands array', async () => {
            const client = createMockClient()

            await setCommands({ client, commands: [] })

            expect(client.commands.size).toBe(0)
        })
    })

    describe('groupCommands', () => {
        it('should return valid commands', () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                createMockCommand({ data: commandData('help') }),
            ]

            const result = groupCommands({ commands })

            expect(result).toHaveLength(2)
            expect(result).toEqual(commands)
        })

        it('should filter out commands without name', () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                createMockCommand({ data: commandData('') }),
                createMockCommand({ data: commandData('help') }),
            ]

            const result = groupCommands({ commands })

            expect(result).toHaveLength(2)
            expect(result[0].data.name).toBe('ping')
            expect(result[1].data.name).toBe('help')
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Invalid command found during grouping: unknown',
            })
        })

        it('should filter out commands without execute function', () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                { data: { name: 'invalid' }, category: 'general' },
                createMockCommand({ data: commandData('help') }),
            ] as any

            const result = groupCommands({ commands })

            expect(result).toHaveLength(2)
            expect(result[0].data.name).toBe('ping')
            expect(result[1].data.name).toBe('help')
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Invalid command found during grouping: invalid',
            })
        })

        it('should handle commands with null data', () => {
            const commands = [
                createMockCommand({ data: commandData('ping') }),
                { data: null, category: 'general', execute: jest.fn() },
                createMockCommand({ data: commandData('help') }),
            ] as any

            const result = groupCommands({ commands })

            expect(result).toHaveLength(2)
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Invalid command found during grouping: unknown',
            })
        })

        it('should handle errors during grouping', () => {
            const commands = [createMockCommand({ data: commandData('ping') })]

            Object.defineProperty(commands, 'filter', {
                get: () => {
                    throw new Error('Filter error')
                },
            })

            const result = groupCommands({ commands })

            expect(result).toEqual([])
            expect(errorLog).toHaveBeenCalledWith({
                message: 'Error grouping commands:',
                error: expect.any(Error),
            })
        })

        it('should return empty array for empty input', () => {
            const result = groupCommands({ commands: [] })

            expect(result).toEqual([])
        })

        it('should filter out completely invalid command objects', () => {
            const commands = [
                createMockCommand({ data: commandData('valid') }),
                null,
                undefined,
                {},
            ] as any

            const result = groupCommands({ commands })

            expect(result).toHaveLength(1)
            expect(result[0].data.name).toBe('valid')
        })
    })

    describe('executeContextMenu', () => {
        const makeContextMenu = (overrides?: Record<string, unknown>) =>
            ({
                data: { name: 'Move message' },
                category: 'moderation',
                execute: jest.fn().mockResolvedValue(undefined),
                ...overrides,
            }) as any

        const makeCtxInteraction = (overrides?: Record<string, unknown>) =>
            ({
                commandName: 'Move message',
                user: { id: 'user-1' },
                guild: { id: 'guild-1' },
                appPermissions: { has: () => true },
                ...overrides,
            }) as any

        const makeClient = (menu?: unknown) => {
            const client = createMockClient({
                contextMenus: new Collection(),
            } as any)
            if (menu) client.contextMenus.set('Move message', partial(menu))
            return client
        }

        it('executes a context menu successfully', async () => {
            const menu = makeContextMenu()
            const interaction = makeCtxInteraction()
            const client = makeClient(menu)

            await executeContextMenu({ interaction, client })

            expect(menu.execute).toHaveBeenCalledWith({ interaction, client })
        })

        it('never schedules reply cleanup for a context menu', async () => {
            const menu = makeContextMenu({ category: 'music' })
            await executeContextMenu({
                interaction: makeCtxInteraction(),
                client: makeClient(menu),
            })
            expect(menu.execute).toHaveBeenCalled()
            expect(scheduleMusicReplyCleanupMock).not.toHaveBeenCalled()
        })

        it('returns quietly when the context menu is not found', async () => {
            const interaction = makeCtxInteraction()
            const client = makeClient()

            await expect(
                executeContextMenu({ interaction, client }),
            ).resolves.toBeUndefined()
        })

        it('blocks when the category feature is disabled', async () => {
            ;(featureToggleService.isEnabled as jest.Mock).mockResolvedValue(
                false,
            )
            const menu = makeContextMenu()
            const interaction = makeCtxInteraction()
            const client = makeClient(menu)

            await executeContextMenu({ interaction, client })

            expect(menu.execute).not.toHaveBeenCalled()
            expect(interactionReply).toHaveBeenCalled()
        })

        it('blocks when the bot is missing a declared permission', async () => {
            const menu = makeContextMenu({ botPermissions: [8192n] })
            const interaction = makeCtxInteraction({
                appPermissions: { has: () => false },
            })
            const client = makeClient(menu)

            await executeContextMenu({ interaction, client })

            expect(menu.execute).not.toHaveBeenCalled()
        })

        it('reports an error when the context menu throws', async () => {
            const menu = makeContextMenu({
                execute: jest.fn().mockRejectedValue(new Error('boom')),
            })
            const interaction = makeCtxInteraction()
            const client = makeClient(menu)

            await executeContextMenu({ interaction, client })

            expect(captureException).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({
                    context: 'context-menu-execution-failure',
                }),
            )
        })
    })

    describe('setContextMenus', () => {
        it('loads named context menus into the client collection', async () => {
            const client = createMockClient({
                contextMenus: new Collection(),
            } as any)
            const menu = { data: { name: 'Move message' } } as any

            await setContextMenus({ client, contextMenus: [menu] })

            expect(client.contextMenus.get('Move message')).toBe(menu)
        })
    })
})
