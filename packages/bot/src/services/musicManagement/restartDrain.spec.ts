jest.mock('@lucky/shared/utils', () => ({ infoLog: jest.fn() }))

import {
    HOLD_GRACE_MS,
    RELEASE_MS,
    holdAtTrackStart,
    isHeldForRestart,
    isHoldGraceOver,
    isRestartRequested,
    onRestartReleased,
    releaseHeldSessions,
    requestRestartAtBoundary,
    resetRestartDrainForTests,
} from './restartDrain'

const queue = () => ({
    node: { pause: jest.fn(() => true), resume: jest.fn(() => true) },
})

describe('restartDrain', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        resetRestartDrainForTests()
    })
    afterEach(() => {
        resetRestartDrainForTests()
        jest.useRealTimers()
    })

    it('does not hold anything until a restart is requested', () => {
        const q = queue()

        expect(holdAtTrackStart('g1', q)).toBe(false)
        expect(q.node.pause).not.toHaveBeenCalled()
        expect(isHeldForRestart('g1')).toBe(false)
        expect(isRestartRequested()).toBe(false)
    })

    it('pauses a session once, at its next track, after the request', () => {
        const q = queue()
        requestRestartAtBoundary()

        expect(holdAtTrackStart('g1', q)).toBe(true)
        expect(holdAtTrackStart('g1', q)).toBe(false)
        expect(q.node.pause).toHaveBeenCalledTimes(1)
        expect(isHeldForRestart('g1')).toBe(true)
        expect(isHeldForRestart('g2')).toBe(false)
    })

    it('ends the grace period HOLD_GRACE_MS after the request', () => {
        requestRestartAtBoundary(1_000)

        expect(isHoldGraceOver(1_000 + HOLD_GRACE_MS - 1)).toBe(false)
        expect(isHoldGraceOver(1_000 + HOLD_GRACE_MS)).toBe(true)
    })

    it('a second request keeps the first request time', () => {
        requestRestartAtBoundary(1_000)
        requestRestartAtBoundary(1_000 + HOLD_GRACE_MS)

        expect(isHoldGraceOver(1_000 + HOLD_GRACE_MS)).toBe(true)
    })

    it('resumes held sessions and clears the request when no restart comes', () => {
        const q = queue()
        requestRestartAtBoundary()
        holdAtTrackStart('g1', q)

        jest.advanceTimersByTime(RELEASE_MS - 1)
        expect(q.node.resume).not.toHaveBeenCalled()

        jest.advanceTimersByTime(1)
        expect(q.node.resume).toHaveBeenCalledTimes(1)
        expect(isHeldForRestart('g1')).toBe(false)
        expect(isRestartRequested()).toBe(false)
        expect(holdAtTrackStart('g1', queue())).toBe(false)
    })

    it('a queue that throws on resume does not stop the others', () => {
        const broken = queue()
        broken.node.resume.mockImplementation(() => {
            throw new Error('destroyed')
        })
        const ok = queue()
        requestRestartAtBoundary()
        holdAtTrackStart('g1', broken)
        holdAtTrackStart('g2', ok)

        releaseHeldSessions()

        expect(ok.node.resume).toHaveBeenCalledTimes(1)
        expect(isHeldForRestart('g2')).toBe(false)
    })

    it('tells whether the call made the request', () => {
        expect(requestRestartAtBoundary()).toBe(true)
        expect(requestRestartAtBoundary()).toBe(false)
    })

    it('runs release listeners once when a request ends without a restart', () => {
        const listener = jest.fn()
        const broken = jest.fn(() => {
            throw new Error('boom')
        })
        const offBroken = onRestartReleased(broken)
        const off = onRestartReleased(listener)

        releaseHeldSessions()
        expect(listener).not.toHaveBeenCalled()

        requestRestartAtBoundary()
        jest.advanceTimersByTime(RELEASE_MS)
        expect(listener).toHaveBeenCalledTimes(1)

        off()
        offBroken()
        requestRestartAtBoundary()
        releaseHeldSessions()
        expect(listener).toHaveBeenCalledTimes(1)
    })
})
