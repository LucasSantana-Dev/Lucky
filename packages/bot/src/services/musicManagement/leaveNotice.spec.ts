jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
}))

const isRestartRequested = jest.fn(() => false)
jest.mock('./restartDrain', () => ({
    isRestartRequested: () => isRestartRequested(),
}))

const translatorForInteraction = jest.fn(
    async (_: unknown) => (key: string) => `t:${key}`,
)
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (arg: unknown) => translatorForInteraction(arg),
}))

import {
    END_LEAVE_SLACK_MS,
    NOTICE_COOLDOWN_MS,
    armEndLeaveNotice,
    clearLeaveNotice,
    cooldownCountForTests,
    disarmEndLeaveNotice,
    isEmptyLeave,
    isEndLeave,
    postLeaveNotice,
    resetLeaveNoticesForTests,
    suppressLeaveNotices,
} from './leaveNotice'

const END_COOLDOWN = 300_000

function makeQueue(guildId = 'g-1', overrides: Record<string, unknown> = {}) {
    const remove = jest.fn(async () => undefined)
    const send = jest.fn(async () => ({ id: `msg-${guildId}`, delete: remove }))
    const queue = {
        guild: { id: guildId, preferredLocale: 'pt-BR' },
        metadata: { channel: { send } },
        deleted: false,
        currentTrack: null,
        tracks: { size: 0 },
        options: {
            leaveOnEmpty: true,
            leaveOnEnd: true,
            leaveOnEndCooldown: END_COOLDOWN,
        },
        ...overrides,
    }
    return { queue, send, remove }
}

describe('leaveNotice', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        isRestartRequested.mockReturnValue(false)
        resetLeaveNoticesForTests()
    })

    describe('postLeaveNotice', () => {
        it('posts one line in the player chat, in the guild language, with no mentions', async () => {
            const { queue, send } = makeQueue()

            await expect(postLeaveNotice(queue, 'empty')).resolves.toBe(true)

            expect(send).toHaveBeenCalledWith({
                content: 't:music.leaveNotice.empty',
                allowedMentions: { parse: [] },
            })
            expect(translatorForInteraction).toHaveBeenCalledWith({
                guildId: 'g-1',
                guild: queue.guild,
            })
        })

        it('uses the end text for a leave after the queue ended', async () => {
            const { queue, send } = makeQueue()

            await postLeaveNotice(queue, 'end')

            expect(send).toHaveBeenCalledWith(
                expect.objectContaining({
                    content: 't:music.leaveNotice.end',
                }),
            )
        })

        it('posts at most once per guild within the cooldown', async () => {
            const { queue, send } = makeQueue()

            await postLeaveNotice(queue, 'empty', 1_000)
            await postLeaveNotice(queue, 'end', 1_000 + NOTICE_COOLDOWN_MS - 1)
            expect(send).toHaveBeenCalledTimes(1)

            await postLeaveNotice(queue, 'end', 1_000 + NOTICE_COOLDOWN_MS)
            expect(send).toHaveBeenCalledTimes(2)
        })

        it('posts one line when two leave events race for the same guild', async () => {
            const { queue, send } = makeQueue()

            const results = await Promise.all([
                postLeaveNotice(queue, 'empty', 1_000),
                postLeaveNotice(queue, 'end', 1_000),
            ])

            expect(send).toHaveBeenCalledTimes(1)
            expect(results.filter(Boolean)).toHaveLength(1)
        })

        it('frees the guild for the next leave after a racing send fails', async () => {
            const { queue, send } = makeQueue()
            send.mockRejectedValueOnce(new Error('Missing Access'))

            await Promise.all([
                postLeaveNotice(queue, 'empty', 1_000),
                postLeaveNotice(queue, 'empty', 1_000),
            ])
            expect(send).toHaveBeenCalledTimes(1)

            await expect(postLeaveNotice(queue, 'empty', 2_000)).resolves.toBe(
                true,
            )
            expect(send).toHaveBeenCalledTimes(2)
        })

        it('keeps the cooldown per guild', async () => {
            const a = makeQueue('g-a')
            const b = makeQueue('g-b')

            await postLeaveNotice(a.queue, 'empty')
            await postLeaveNotice(b.queue, 'empty')

            expect(a.send).toHaveBeenCalledTimes(1)
            expect(b.send).toHaveBeenCalledTimes(1)
        })

        it('stays silent while a deploy restart is in progress', async () => {
            isRestartRequested.mockReturnValue(true)
            const { queue, send } = makeQueue()

            await expect(postLeaveNotice(queue, 'empty')).resolves.toBe(false)
            expect(send).not.toHaveBeenCalled()
        })

        it('stays silent once the process is shutting down', async () => {
            suppressLeaveNotices()
            const { queue, send } = makeQueue()

            await expect(postLeaveNotice(queue, 'end')).resolves.toBe(false)
            expect(send).not.toHaveBeenCalled()
        })

        it('does nothing without a text channel on the queue', async () => {
            const { queue } = makeQueue('g-1', { metadata: { channel: null } })

            await expect(postLeaveNotice(queue, 'empty')).resolves.toBe(false)
        })

        it('a failed attempt does not start the cooldown', async () => {
            const { queue, send } = makeQueue()
            send.mockRejectedValueOnce(new Error('Missing Permissions'))

            await postLeaveNotice(queue, 'empty', 1_000)
            await expect(postLeaveNotice(queue, 'end', 2_000)).resolves.toBe(
                true,
            )
            expect(send).toHaveBeenCalledTimes(2)
        })

        it('a failed translation does not start the cooldown either', async () => {
            const { queue, send } = makeQueue()
            translatorForInteraction.mockRejectedValueOnce(new Error('db down'))

            await expect(postLeaveNotice(queue, 'empty', 1_000)).resolves.toBe(
                false,
            )
            await expect(postLeaveNotice(queue, 'empty', 2_000)).resolves.toBe(
                true,
            )
            expect(send).toHaveBeenCalledTimes(1)
        })

        it('never throws when the chat refuses the message', async () => {
            const { queue, send } = makeQueue()
            send.mockRejectedValueOnce(new Error('Missing Permissions'))

            await expect(postLeaveNotice(queue, 'empty')).resolves.toBe(false)
        })
    })

    describe('clearLeaveNotice', () => {
        it('keeps the posted notice in the chat', async () => {
            const { queue, remove } = makeQueue()
            await postLeaveNotice(queue, 'empty')

            clearLeaveNotice('g-1')

            expect(remove).not.toHaveBeenCalled()
        })

        it('disarms a queue-end leave armed after the notice', async () => {
            const { queue } = makeQueue()
            await postLeaveNotice(queue, 'empty', 0)
            armEndLeaveNotice(queue, 0)
            expect(isEndLeave(queue, END_COOLDOWN)).toBe(true)

            clearLeaveNotice('g-1')

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })
    })

    describe('cooldown memory', () => {
        it('drops expired cooldowns so the map does not grow forever', async () => {
            await postLeaveNotice(makeQueue('g-a').queue, 'empty', 0)
            await postLeaveNotice(makeQueue('g-b').queue, 'empty', 1_000)
            expect(cooldownCountForTests()).toBe(2)

            await postLeaveNotice(
                makeQueue('g-c').queue,
                'empty',
                NOTICE_COOLDOWN_MS + 500,
            )

            // g-a expired and is gone; g-b is still cooling down; g-c is new.
            expect(cooldownCountForTests()).toBe(2)
        })
    })

    describe('isEmptyLeave', () => {
        it('is a leave when leaveOnEmpty deleted the queue', () => {
            const { queue } = makeQueue('g-1', { deleted: true })
            expect(isEmptyLeave(queue)).toBe(true)
        })

        it('is not a leave in 24/7 mode, where the queue stays', () => {
            const { queue } = makeQueue('g-1', {
                deleted: false,
                options: { leaveOnEmpty: false },
            })
            expect(isEmptyLeave(queue)).toBe(false)
        })

        it('is not a leave for a queue without options', () => {
            expect(isEmptyLeave({ guild: { id: 'g-1' }, deleted: true })).toBe(
                false,
            )
        })
    })

    describe('isEndLeave', () => {
        it('recognises the teardown at the end of the leaveOnEnd cooldown', () => {
            const { queue } = makeQueue()
            armEndLeaveNotice(queue, 0)

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(true)
            expect(isEndLeave(queue, END_COOLDOWN - END_LEAVE_SLACK_MS)).toBe(
                true,
            )
        })

        it('ignores an earlier teardown: a /stop, /leave or kick', () => {
            const { queue } = makeQueue()
            armEndLeaveNotice(queue, 0)

            expect(isEndLeave(queue, 60_000)).toBe(false)
        })

        it('is never armed when leaveOnEnd is off (24/7 mode)', () => {
            const { queue } = makeQueue('g-1', {
                options: { leaveOnEnd: false },
            })
            armEndLeaveNotice(queue, 0)

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })

        it('is not an end leave once 24/7 was turned on during the countdown', () => {
            const { queue } = makeQueue()
            armEndLeaveNotice(queue, 0)
            // applyLeaveOptionsToQueue flips the live option; the timer that
            // discord-player already started still disconnects.
            queue.options = { ...queue.options, leaveOnEnd: false }

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })

        it('is disarmed when something plays or the idle timeout leaves', () => {
            const { queue } = makeQueue()
            armEndLeaveNotice(queue, 0)
            disarmEndLeaveNotice('g-1')

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })

        it('is not an end leave while the queue still holds tracks', () => {
            const { queue } = makeQueue('g-1', { tracks: { size: 2 } })
            armEndLeaveNotice(queue, 0)

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })

        it('posting the notice disarms it, so one leave gets one line', async () => {
            const { queue } = makeQueue()
            armEndLeaveNotice(queue, 0)

            await postLeaveNotice(queue, 'end', END_COOLDOWN)

            expect(isEndLeave(queue, END_COOLDOWN)).toBe(false)
        })
    })
})
