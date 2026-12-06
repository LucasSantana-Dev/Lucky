const recordActivationEventMock = jest.fn((..._args: unknown[]) =>
    Promise.resolve(true),
)
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (...args: unknown[]) =>
        recordActivationEventMock(...args),
}))

import {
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
        recordSessionEnd(INTERNAL, 'stop')
        await flush()

        expect(recordActivationEventMock).not.toHaveBeenCalled()
        expect(lastSessionEndReason(INTERNAL)).toBe('stop')
    })
})
