const mockUpdateMany = jest.fn()
const mockFindMany = jest.fn()
const mockInfoLog = jest.fn()
const mockWarnLog = jest.fn()
const mockErrorLog = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    getPrismaClient: () => ({
        userFeedback: { updateMany: mockUpdateMany, findMany: mockFindMany },
    }),
    infoLog: mockInfoLog,
    warnLog: mockWarnLog,
    errorLog: mockErrorLog,
}))

const mockResolveBotVersion = jest.fn()
jest.mock('../utils/general/botVersion', () => ({
    resolveBotVersion: () => mockResolveBotVersion(),
}))

jest.mock('../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest
        .fn()
        .mockResolvedValue(
            (key: string, o: { version: string; excerpt: string }) =>
                `${key}|${o.version}|${o.excerpt}`,
        ),
}))

import {
    buildFeedbackFixedButtonRow,
    handleFeedbackFixedButton,
    isLaterVersion,
    notifyFixedFeedbackAuthors,
    parseFeedbackFixedCustomId,
} from './feedbackFixNotice'

function createClient(
    options: { dmFails?: boolean | 'transient'; channel?: unknown } = {},
) {
    const dmSend = jest.fn().mockImplementation(() =>
        options.dmFails
            ? Promise.reject(
                  options.dmFails === 'transient'
                      ? Object.assign(new Error('Service unavailable'), {
                            code: 0,
                        })
                      : Object.assign(
                            new Error('Cannot send messages to this user'),
                            { code: 50007 },
                        ),
              )
            : Promise.resolve(undefined),
    )
    const channelSend = jest.fn().mockResolvedValue(undefined)
    const channel =
        options.channel === undefined
            ? { isSendable: () => true, send: channelSend }
            : options.channel
    return {
        dmSend,
        channelSend,
        client: {
            users: { fetch: jest.fn().mockResolvedValue({ send: dmSend }) },
            channels: { fetch: jest.fn().mockResolvedValue(channel) },
            guilds: { cache: { get: jest.fn().mockReturnValue(undefined) } },
        } as any,
    }
}

const pendingRow = {
    id: 'fb-1',
    guildId: 'guild-1',
    text: 'The /nowplaying command crashes\n\nExpected: a card',
    notifyUserId: 'user-1',
    notifyChannelId: 'channel-1',
    fixedOnVersion: '2.78.1',
}

describe('feedbackFixNotice', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockResolveBotVersion.mockReturnValue('2.79.0')
        mockUpdateMany.mockResolvedValue({ count: 1 })
        mockFindMany.mockResolvedValue([pendingRow])
        process.env.FEEDBACK_CHANNEL_ID = 'feedback-channel'
    })

    it('round-trips the button custom id', () => {
        const row = buildFeedbackFixedButtonRow('abc').toJSON() as any
        expect(parseFeedbackFixedCustomId(row.components[0].custom_id)).toBe(
            'abc',
        )
        expect(parseFeedbackFixedCustomId('feedback_report:play:')).toBeNull()
    })

    describe('handleFeedbackFixedButton', () => {
        function createButton(overrides: Record<string, unknown> = {}) {
            return {
                customId: 'feedback_fixed:fb-1',
                channelId: 'feedback-channel',
                memberPermissions: { has: jest.fn().mockReturnValue(true) },
                deferUpdate: jest.fn().mockResolvedValue(undefined),
                followUp: jest.fn().mockResolvedValue(undefined),
                editReply: jest.fn().mockResolvedValue(undefined),
                ...overrides,
            } as any
        }

        it('acks first, marks an open report fixed on the running version and disables the button', async () => {
            mockResolveBotVersion.mockReturnValue('2.78.1')
            const interaction = createButton()

            await handleFeedbackFixedButton(interaction)

            expect(interaction.deferUpdate).toHaveBeenCalled()
            expect(mockUpdateMany).toHaveBeenCalledWith({
                where: { id: 'fb-1', status: 'open' },
                data: expect.objectContaining({
                    status: 'fixed',
                    fixedOnVersion: '2.78.1',
                }),
            })
            const [[editArgs]] = interaction.editReply.mock.calls
            expect(editArgs.components[0].toJSON().components[0]).toEqual(
                expect.objectContaining({ disabled: true }),
            )
        })

        it('refuses outside the feedback channel (forged custom id)', async () => {
            const interaction = createButton({ channelId: 'other-channel' })

            await handleFeedbackFixedButton(interaction)

            expect(mockUpdateMany).not.toHaveBeenCalled()
            expect(interaction.followUp).toHaveBeenCalledWith(
                expect.objectContaining({ ephemeral: true }),
            )
        })

        it('refuses a member without Manage Messages', async () => {
            const interaction = createButton({
                memberPermissions: { has: jest.fn().mockReturnValue(false) },
            })

            await handleFeedbackFixedButton(interaction)

            expect(mockUpdateMany).not.toHaveBeenCalled()
        })

        it('says so when the report was already marked', async () => {
            mockUpdateMany.mockResolvedValue({ count: 0 })
            const interaction = createButton()

            await handleFeedbackFixedButton(interaction)

            expect(interaction.editReply).not.toHaveBeenCalled()
            expect(interaction.followUp).toHaveBeenCalled()
        })
    })

    describe('isLaterVersion', () => {
        it('orders releases numerically', () => {
            expect(isLaterVersion('2.79.0', '2.78.1')).toBe(true)
            expect(isLaterVersion('2.10.0', '2.9.9')).toBe(true)
            expect(isLaterVersion('2.78.1', '2.78.1')).toBe(false)
            expect(isLaterVersion('2.77.0', '2.78.1')).toBe(false)
            expect(isLaterVersion('unknown', '2.78.1')).toBe(false)
        })
    })

    describe('notifyFixedFeedbackAuthors', () => {
        it('only picks opted-in reports fixed on another version', async () => {
            const { client } = createClient()

            await notifyFixedFeedbackAuthors(client, { sendGapMs: 0 })

            expect(mockFindMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        status: 'fixed',
                        notifyUserId: { not: null },
                        fixedOnVersion: { not: '2.79.0' },
                    },
                }),
            )
        })

        it('claims the row, then DMs the author with the version and an excerpt', async () => {
            const { client, dmSend, channelSend } = createClient()

            const sent = await notifyFixedFeedbackAuthors(client, {
                sendGapMs: 0,
            })

            expect(sent).toBe(1)
            expect(mockUpdateMany).toHaveBeenCalledWith({
                where: { id: 'fb-1', status: 'fixed' },
                data: expect.objectContaining({
                    status: 'notified',
                    notifiedVersion: '2.79.0',
                    notifyUserId: null,
                    notifyChannelId: null,
                }),
            })
            expect(dmSend).toHaveBeenCalledWith({
                content:
                    'feedback.fixNotice|2.79.0|The /nowplaying command crashes',
                allowedMentions: { parse: [] },
            })
            expect(channelSend).not.toHaveBeenCalled()
        })

        it('falls back to a mention in the origin channel when DMs are closed, without the report text', async () => {
            const { client, channelSend } = createClient({ dmFails: true })

            await notifyFixedFeedbackAuthors(client, { sendGapMs: 0 })

            expect(channelSend).toHaveBeenCalledWith({
                content: expect.stringMatching(
                    /^<@user-1> feedback\.fixNoticeChannel\|2\.79\.0/,
                ),
                allowedMentions: { users: ['user-1'] },
            })
            const [[sendArgs]] = channelSend.mock.calls
            expect(sendArgs.content).not.toContain('nowplaying')
        })

        it('does not post in the channel on a transient DM failure', async () => {
            const { client, channelSend } = createClient({
                dmFails: 'transient',
            })

            const sent = await notifyFixedFeedbackAuthors(client, {
                sendGapMs: 0,
            })

            expect(sent).toBe(0)
            expect(channelSend).not.toHaveBeenCalled()
        })

        it('logs and moves on when nothing can be delivered', async () => {
            const { client } = createClient({ dmFails: true, channel: null })

            const sent = await notifyFixedFeedbackAuthors(client, {
                sendGapMs: 0,
            })

            expect(sent).toBe(0)
            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'feedback fix notice: undeliverable',
                }),
            )
        })

        it('never sends twice: a row another boot already claimed is skipped', async () => {
            mockUpdateMany.mockResolvedValue({ count: 0 })
            const { client, dmSend } = createClient()

            await notifyFixedFeedbackAuthors(client, { sendGapMs: 0 })

            expect(dmSend).not.toHaveBeenCalled()
        })

        it('caps the batch at 25 after the version filter, so rollback rows cannot starve eligible ones', async () => {
            const waiting = Array.from({ length: 30 }, (_, i) => ({
                ...pendingRow,
                id: `wait-${i}`,
                fixedOnVersion: '2.80.0',
            }))
            const eligible = Array.from({ length: 30 }, (_, i) => ({
                ...pendingRow,
                id: `ok-${i}`,
            }))
            mockFindMany.mockResolvedValue([...waiting, ...eligible])
            const { client, dmSend } = createClient()

            const sent = await notifyFixedFeedbackAuthors(client, {
                sendGapMs: 0,
            })

            expect(sent).toBe(25)
            expect(dmSend).toHaveBeenCalledTimes(25)
            const claimedIds = mockUpdateMany.mock.calls.map(
                ([args]) => args.where.id,
            )
            expect(claimedIds).toHaveLength(25)
            expect(claimedIds.every((id: string) => id.startsWith('ok-'))).toBe(
                true,
            )
        })

        it('skips a report when the running release is older (rollback)', async () => {
            mockResolveBotVersion.mockReturnValue('2.77.0')
            const { client, dmSend } = createClient()

            await notifyFixedFeedbackAuthors(client, { sendGapMs: 0 })

            expect(mockUpdateMany).not.toHaveBeenCalled()
            expect(dmSend).not.toHaveBeenCalled()
        })

        it('does nothing when the running version is unknown', async () => {
            mockResolveBotVersion.mockReturnValue(null)
            const { client } = createClient()

            await notifyFixedFeedbackAuthors(client, { sendGapMs: 0 })

            expect(mockFindMany).not.toHaveBeenCalled()
        })
    })
})
