import type { GuildQueue } from 'discord-player'

const refillMock = jest.fn()
const normalAutoplayMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('@lucky/shared/services', () => ({
    premiumService: { isPremium: jest.fn().mockResolvedValue(false) },
}))
// The first step of the normal autoplay.
jest.mock('./sessionMood', () => ({
    detectSessionMood: (...a: unknown[]) => normalAutoplayMock(...a),
}))
jest.mock('./focusRefill', () => ({
    refillFromFocus: (...a: unknown[]) => refillMock(...a),
}))

import { replenishQueue } from './replenisher'
import { setSessionFocus, type SessionFocus } from './sessionFocus'

let guild = 0
function focusedQueue(focus: SessionFocus): GuildQueue {
    const queue = {
        guild: { id: `focus-guild-${guild++}` },
        currentTrack: { title: 'Song', author: 'Band', url: 'u' },
        tracks: { size: 0, toArray: () => [] },
        history: { tracks: { toArray: () => [], data: [] } },
    } as unknown as GuildQueue
    setSessionFocus(queue, focus)
    return queue
}

describe('replenishQueue in a focused session', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        normalAutoplayMock.mockImplementation(() => {
            throw new Error('normal autoplay ran')
        })
    })

    it('stops at the songs of the focus', async () => {
        refillMock.mockResolvedValue(2)
        const queue = focusedQueue({ kind: 'dj' })

        await expect(replenishQueue(queue)).resolves.toBe(true)

        expect(normalAutoplayMock).not.toHaveBeenCalled()
    })

    it.each([
        { kind: 'artist' as const, name: 'Queen' },
        { kind: 'genre' as const, name: 'rock' },
    ])('never fills a $kind session from elsewhere', async (focus) => {
        refillMock.mockResolvedValue(0)

        await expect(replenishQueue(focusedQueue(focus))).resolves.toBe(false)

        expect(normalAutoplayMock).not.toHaveBeenCalled()
    })

    it('lets the normal autoplay help a DJ session with no song', async () => {
        refillMock.mockResolvedValue(0)

        await replenishQueue(focusedQueue({ kind: 'dj' }))

        expect(normalAutoplayMock).toHaveBeenCalled()
    })

    it('makes a search stale when the focus changes meanwhile', async () => {
        const queue = focusedQueue({ kind: 'artist', name: 'Queen' })
        const wantedAfterChange: boolean[] = []
        refillMock.mockImplementation(async (...args: unknown[]) => {
            const isWanted = args[4] as () => boolean
            wantedAfterChange.push(isWanted())
            setSessionFocus(queue, { kind: 'genre', name: 'rock' })
            wantedAfterChange.push(isWanted())
            return 0
        })

        await replenishQueue(queue)

        expect(wantedAfterChange).toEqual([true, false])
    })
})
