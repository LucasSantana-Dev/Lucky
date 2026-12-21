const recordActivationEventMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve(true),
)
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...args: unknown[]) =>
        recordActivationEventMock(...args),
}))

import {
    clearSessionEndMark,
    endLeaveReason,
    endSession,
    lastSessionEndAt,
    lastSessionEndReason,
    markSessionEnd,
    recordSessionEnd,
    resetSessionEndReasonsForTests,
    resolveSessionEndReason,
    takeSessionEndMark,
} from './sessionEndReason'

const EXTERNAL = '1288739680602427445'
const INTERNAL = '436677047159619594'
const none = { endLeave: false, autoplay: false, emptyLeave: false }

// recordSessionEnd loads the shared services on use.
const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('sessionEndReason', () => {
    beforeEach(() => {
        resetSessionEndReasonsForTests()
        recordActivationEventMock.mockClear()
        delete process.env.INTERNAL_GUILD_IDS
    })

    it('keeps the first mark: the disconnect a /leave causes does not overwrite it', () => {
        markSessionEnd(EXTERNAL, 'leave', 1_000)
        markSessionEnd(EXTERNAL, 'disconnected', 1_500)

        expect(takeSessionEndMark(EXTERNAL, 2_000)).toBe('leave')
        expect(takeSessionEndMark(EXTERNAL, 2_000)).toBeUndefined()
    })

    it('drops a mark no delete read within a minute', () => {
        markSessionEnd(EXTERNAL, 'stop', 0)

        expect(resolveSessionEndReason(EXTERNAL, none, 60_000)).toBe('unknown')
    })

    it('lets a fresh mark replace an expired one', () => {
        markSessionEnd(EXTERNAL, 'stop', 0)
        markSessionEnd(EXTERNAL, 'idle', 61_000)

        expect(takeSessionEndMark(EXTERNAL, 61_500)).toBe('idle')
    })

    it('drops a mark left over when a new session starts', () => {
        markSessionEnd(EXTERNAL, 'idle', 0)
        clearSessionEndMark(EXTERNAL)
        expect(takeSessionEndMark(EXTERNAL, 1)).toBeUndefined()
    })

    it('marks and deletes a live queue', () => {
        const queue = {
            guild: { id: EXTERNAL },
            deleted: false,
            delete: jest.fn(),
        }
        endSession(queue, EXTERNAL, 'stop')
        expect(queue.delete).toHaveBeenCalled()
        expect(takeSessionEndMark(EXTERNAL)).toBe('stop')
    })

    it('leaves no mark for a queue already deleted', () => {
        const queue = {
            guild: { id: EXTERNAL },
            deleted: true,
            delete: jest.fn(),
        }
        endSession(queue, EXTERNAL, 'idle')
        expect(queue.delete).not.toHaveBeenCalled()
        expect(takeSessionEndMark(EXTERNAL)).toBeUndefined()
    })

    it('takes the mark back when the delete throws', () => {
        const queue = {
            guild: { id: EXTERNAL },
            deleted: false,
            delete: () => {
                throw new Error('boom')
            },
        }
        expect(() => endSession(queue, EXTERNAL, 'recovery_failed')).toThrow(
            'boom',
        )
        expect(takeSessionEndMark(EXTERNAL)).toBeUndefined()
    })

    it('reads the leaveOnEnd disconnect as a queue end, anything else as a disconnect', () => {
        expect(endLeaveReason(true, 3)).toBe('autoplay_ran_dry')
        expect(endLeaveReason(true, 0)).toBe('queue_end')
        expect(endLeaveReason(false, 3)).toBe('disconnected')
    })

    it('does not suppress another session ending at the same instant', async () => {
        await recordSessionEnd(INTERNAL, 'stop', undefined, 'first', 1234)
        expect(lastSessionEndAt(INTERNAL, 'first')).toBe(1234)
        expect(lastSessionEndAt(INTERNAL, 'second')).toBeUndefined()
    })

    it('remembers when the last end was recorded', () => {
        recordSessionEnd(INTERNAL, 'stop', undefined, undefined, 1234)
        expect(lastSessionEndAt(INTERNAL)).toBe(1234)
    })

    it('prefers the mark over what the queue says', () => {
        markSessionEnd(EXTERNAL, 'stop')

        expect(
            resolveSessionEndReason(EXTERNAL, { ...none, endLeave: true }),
        ).toBe('stop')
    })

    it('tells an autoplay queue that ran dry from a plain queue end', () => {
        expect(
            resolveSessionEndReason(EXTERNAL, {
                ...none,
                endLeave: true,
                autoplay: true,
            }),
        ).toBe('autoplay_ran_dry')
        expect(
            resolveSessionEndReason(EXTERNAL, { ...none, endLeave: true }),
        ).toBe('queue_end')
    })

    it('reads an empty-channel leave', () => {
        expect(
            resolveSessionEndReason(EXTERNAL, { ...none, emptyLeave: true }),
        ).toBe('empty_channel')
    })

    it('records an external guild with the detail and remembers its last end', async () => {
        recordSessionEnd(EXTERNAL, 'restart', 'no_humans')
        await flush()

        expect(recordActivationEventMock).toHaveBeenCalledWith(
            EXTERNAL,
            'session_ended',
            'restart:no_humans',
        )
        expect(lastSessionEndReason(EXTERNAL)).toBe('restart')
    })

    it('remembers but does not record an internal guild', async () => {
        await expect(recordSessionEnd(INTERNAL, 'stop')).resolves.toBe(
            'internal',
        )
        await flush()

        expect(recordActivationEventMock).not.toHaveBeenCalled()
        expect(lastSessionEndReason(INTERNAL)).toBe('stop')
    })
})
