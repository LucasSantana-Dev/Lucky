import { capSessionHistory, SESSION_HISTORY_MAX } from './sessionHistoryCap'

function fakeQueue(maxHistorySize: number) {
    const queue = {
        maxHistorySize,
        setMaxHistorySize: jest.fn((size: number) => {
            queue.maxHistorySize = size
        }),
    }
    return queue
}

describe('capSessionHistory', () => {
    it('caps the unbounded default history of a new queue', () => {
        const queue = fakeQueue(Infinity)
        capSessionHistory(queue)
        expect(queue.setMaxHistorySize).toHaveBeenCalledWith(
            SESSION_HISTORY_MAX,
        )
        expect(queue.maxHistorySize).toBe(SESSION_HISTORY_MAX)
    })

    it('keeps a size a caller chose on purpose', () => {
        const queue = fakeQueue(50)
        capSessionHistory(queue)
        expect(queue.setMaxHistorySize).not.toHaveBeenCalled()
    })
})
