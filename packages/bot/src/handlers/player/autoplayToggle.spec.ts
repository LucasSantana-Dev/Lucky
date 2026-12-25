import type { GuildQueue, Track } from 'discord-player'
import { QueueRepeatMode } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import {
    clearReplenishSuppressionCache,
    setReplenishSuppressed,
} from '../../services/musicManagement/replenishSuppressionStore'

const invalidatePrewarmMock = jest.fn()
const resumeAutoplayMock = jest.fn()

jest.mock('./prewarmIdentity', () => ({
    invalidatePrewarm: (...args: unknown[]) => invalidatePrewarmMock(...args),
}))
jest.mock('./autoplayFailureStreak', () => ({
    resumeAutoplay: (...args: unknown[]) => resumeAutoplayMock(...args),
}))
jest.mock('./autoplayOutcomeTracking', () => ({
    isRecommendationAutoplay: (track: Track) =>
        (track.metadata as { isAutoplay?: boolean }).isAutoplay === true,
}))

import {
    getSessionFocus,
    setSessionFocus,
} from '../../services/musicRecommendation/autoplay/sessionFocus'
import {
    autoplayWantsTracks,
    turnAutoplayOff,
    turnAutoplayOn,
} from './autoplayToggle'

function track(title: string, isAutoplay: boolean): Track {
    return partial<Track>({ title, metadata: { isAutoplay } })
}

function makeQueue(
    tracks: Track[],
    repeatMode: QueueRepeatMode = QueueRepeatMode.AUTOPLAY,
) {
    const queue = {
        guild: { id: 'guild-1' },
        repeatMode,
        setRepeatMode: (mode: QueueRepeatMode) => {
            queue.repeatMode = mode
        },
        tracks: { toArray: () => [...tracks] },
        removeTrack: (removed: Track) => {
            tracks.splice(tracks.indexOf(removed), 1)
        },
    }
    return queue as unknown as GuildQueue
}

describe('autoplayToggle', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearReplenishSuppressionCache()
    })

    it('ends a /play artist session when autoplay is turned off', () => {
        const queue = makeQueue([])
        setSessionFocus(queue, { kind: 'artist', name: 'Queen' })

        turnAutoplayOff(queue)

        expect(getSessionFocus(queue)).toBeUndefined()
    })

    it('drops the queued picks and keeps the songs people asked for', () => {
        const tracks = [
            track('pick 1', true),
            track('asked', false),
            track('pick 2', true),
        ]
        const queue = makeQueue(tracks)

        expect(turnAutoplayOff(queue)).toBe(2)

        expect(tracks.map((t) => t.title)).toEqual(['asked'])
        expect(queue.repeatMode).toBe(QueueRepeatMode.OFF)
        expect(invalidatePrewarmMock).toHaveBeenCalledWith(queue)
    })

    it('leaves a song or queue loop running', () => {
        const queue = makeQueue([], QueueRepeatMode.QUEUE)

        expect(turnAutoplayOff(queue)).toBe(0)

        expect(queue.repeatMode).toBe(QueueRepeatMode.QUEUE)
        expect(invalidatePrewarmMock).not.toHaveBeenCalled()
    })

    it('turns on and lifts the block left by failed refills', () => {
        const queue = makeQueue([], QueueRepeatMode.OFF)

        turnAutoplayOn(queue)

        expect(queue.repeatMode).toBe(QueueRepeatMode.AUTOPLAY)
        expect(resumeAutoplayMock).toHaveBeenCalledWith('guild-1')
    })

    it('wants tracks only while autoplay is on and not suppressed', () => {
        const queue = makeQueue([])
        expect(autoplayWantsTracks(queue)).toBe(true)

        setReplenishSuppressed('guild-1', 30_000)
        expect(autoplayWantsTracks(queue)).toBe(false)

        setReplenishSuppressed('guild-1', 0)
        turnAutoplayOff(queue)
        expect(autoplayWantsTracks(queue)).toBe(false)
    })
})
