import { partial } from '../../tests/utils/partial.js'
import type {
    ChatInputCommandInteraction,
    VoiceChannel,
    GuildMember,
} from 'discord.js'
import type { GuildQueue } from 'discord-player'
import type { CustomClient } from '../types'
import { createQueue, queueConnect } from './queueHandler'

// The real module reads guild settings from Postgres.
jest.mock('../services/musicManagement/queueLeaveOptions', () => {
    const options = {
        leaveOnEmpty: true,
        leaveOnEmptyCooldown: 30_000,
        leaveOnEnd: true,
        leaveOnEndCooldown: 300_000,
    }
    return {
        QUEUE_LEAVE_OPTIONS: options,
        queueLeaveOptionsFor: async () => options,
    }
})

function createMockInteraction(
    overrides?: Partial<ChatInputCommandInteraction>,
): ChatInputCommandInteraction {
    return {
        guild: {
            id: 'guild-1',
        },
        user: {
            id: 'user-1',
        },
        channel: {
            id: 'channel-1',
        },
        member: {
            voice: {
                channel: {
                    id: 'voice-channel-1',
                },
            },
        },
        ...overrides,
    } as any
}

function createMockClient(overrides?: Partial<CustomClient>): CustomClient {
    return {
        player: {
            nodes: {
                create: jest.fn().mockReturnValue({
                    setRepeatMode: jest.fn(),
                    connection: null,
                    connect: jest.fn().mockResolvedValue(undefined),
                }),
            },
        },
        ...overrides,
    } as any
}

function createMockQueue(overrides?: Partial<GuildQueue>): GuildQueue {
    return {
        connection: null,
        connect: jest.fn().mockResolvedValue(undefined),
        setRepeatMode: jest.fn(),
        ...overrides,
    } as any
}

describe('queueHandler', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    describe('createQueue', () => {
        it('should create a queue successfully', async () => {
            const interaction = createMockInteraction()
            const client = createMockClient()

            const queue = await createQueue({ client, interaction })

            expect(client.player.nodes.create).toHaveBeenCalledWith(
                interaction.guild,
                expect.objectContaining({
                    leaveOnEnd: true,
                    leaveOnEndCooldown: 300_000,
                }),
            )
            expect(queue).toBeDefined()
        })

        it('should enable autoplay by default', async () => {
            const interaction = createMockInteraction()
            const mockQueue = createMockQueue()
            const client = createMockClient({
                player: {
                    nodes: {
                        create: jest.fn().mockReturnValue(mockQueue),
                    },
                },
            } as any)

            await createQueue({ client, interaction })

            expect(mockQueue.setRepeatMode).toHaveBeenCalledWith(3)
        })

        it('should throw ValidationError when guild is missing', async () => {
            const interaction = createMockInteraction(partial({ guild: null }))
            const client = createMockClient()

            await expect(createQueue({ client, interaction })).rejects.toThrow(
                'Guild not found in interaction',
            )
        })

        it('should include details in ValidationError', async () => {
            const interaction = createMockInteraction(partial({ guild: null }))
            const client = createMockClient()

            await expect(
                createQueue({ client, interaction }),
            ).rejects.toMatchObject({
                name: 'ValidationError',
                details: { userId: 'user-1', channelId: 'channel-1' },
            })
        })

        it('should handle interaction without user', async () => {
            const interaction = createMockInteraction(
                partial({
                    guild: null,
                    user: undefined,
                }),
            )
            const client = createMockClient()

            const error = await createQueue({ client, interaction }).catch(
                (e: unknown) => e,
            )
            expect(error).toMatchObject({ name: 'ValidationError' })
            expect(
                (error as { details: { userId?: string } }).details.userId,
            ).toBeUndefined()
        })

        it('should handle interaction without channel', async () => {
            const interaction = createMockInteraction(
                partial({
                    guild: null,
                    channel: undefined,
                }),
            )
            const client = createMockClient()

            const error = await createQueue({ client, interaction }).catch(
                (e: unknown) => e,
            )
            expect(error).toMatchObject({ name: 'ValidationError' })
            expect(
                (error as { details: { channelId?: string } }).details
                    .channelId,
            ).toBeUndefined()
        })
    })

    describe('queueConnect', () => {
        it('should connect queue to voice channel', async () => {
            const mockVoiceChannel = { id: 'voice-channel-1' } as VoiceChannel
            const interaction = createMockInteraction(
                partial({
                    member: {
                        voice: {
                            channel: mockVoiceChannel,
                        },
                    } as GuildMember,
                }),
            )
            const queue = createMockQueue()

            await queueConnect({ queue, interaction })

            expect(queue.connect).toHaveBeenCalledWith(mockVoiceChannel)
        })

        it('should not connect if queue already has connection', async () => {
            const mockConnection = { id: 'connection-1' }
            const queue = createMockQueue({
                connection: mockConnection as any,
            })
            const interaction = createMockInteraction()

            await queueConnect({ queue, interaction })

            expect(queue.connect).not.toHaveBeenCalled()
        })

        it('should handle multiple connection attempts', async () => {
            const queue = createMockQueue()
            const interaction = createMockInteraction()

            await queueConnect({ queue, interaction })
            ;(queue as { connection: unknown }).connection = {
                id: 'connection-1',
            } as any
            await queueConnect({ queue, interaction })

            expect(queue.connect).toHaveBeenCalledTimes(1)
        })

        it('should extract voice channel from member', async () => {
            const mockVoiceChannel = {
                id: 'voice-channel-1',
                name: 'General',
            } as VoiceChannel
            const mockMember = {
                voice: {
                    channel: mockVoiceChannel,
                },
            } as GuildMember
            const interaction = createMockInteraction(
                partial({
                    member: mockMember,
                }),
            )
            const queue = createMockQueue()

            await queueConnect({ queue, interaction })

            expect(queue.connect).toHaveBeenCalledWith(mockVoiceChannel)
        })
    })

    describe('ValidationError', () => {
        it('should create error with message and details', async () => {
            const interaction = createMockInteraction(partial({ guild: null }))
            const client = createMockClient()

            const error = await createQueue({ client, interaction }).catch(
                (e: unknown) => e,
            )
            expect(error).toBeInstanceOf(Error)
            expect(error).toMatchObject({
                name: 'ValidationError',
                message: 'Guild not found in interaction',
                details: { userId: 'user-1', channelId: 'channel-1' },
            })
        })

        it('should work without details', async () => {
            const interaction = createMockInteraction(partial({ guild: null }))
            const client = createMockClient()

            await expect(
                createQueue({ client, interaction }),
            ).rejects.toMatchObject({
                name: 'ValidationError',
                details: expect.any(Object),
            })
        })
    })
})
