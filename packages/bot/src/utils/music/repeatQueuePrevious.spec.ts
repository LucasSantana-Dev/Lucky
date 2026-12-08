import {
    playRepeatQueuePrevious,
    repeatQueuePrevious,
} from './repeatQueuePrevious'

jest.mock('discord-player', () => ({
    QueueRepeatMode: { OFF: 0, TRACK: 1, QUEUE: 2, AUTOPLAY: 3 },
}))

function queueWith(repeatMode: number, upcoming: { id: string }[]) {
    const current = { id: 'current' }
    return {
        repeatMode,
        currentTrack: current,
        tracks: { toArray: () => [...upcoming] },
        node: {
            remove: jest.fn(),
            play: jest.fn().mockResolvedValue(undefined),
            insert: jest.fn(),
        },
        current,
    }
}

describe('repeatQueuePrevious', () => {
    it('is the last track of a repeating queue', () => {
        const queue = queueWith(2, [{ id: 'a' }, { id: 'b' }])
        expect(repeatQueuePrevious(queue as never)).toEqual({ id: 'b' })
    })

    it('is null outside the queue repeat mode', () => {
        for (const mode of [0, 1, 3]) {
            const queue = queueWith(mode, [{ id: 'a' }])
            expect(repeatQueuePrevious(queue as never)).toBeNull()
        }
    })

    it('is null when the repeating queue is empty', () => {
        expect(repeatQueuePrevious(queueWith(2, []) as never)).toBeNull()
    })
})

describe('playRepeatQueuePrevious', () => {
    it('plays the last track and puts the current one at the head', async () => {
        const previous = { id: 'b' }
        const queue = queueWith(2, [{ id: 'a' }, previous])

        await expect(playRepeatQueuePrevious(queue as never)).resolves.toBe(
            true,
        )

        expect(queue.node.remove).toHaveBeenCalledWith(previous)
        expect(queue.node.play).toHaveBeenCalledWith(previous, {
            queue: false,
        })
        expect(queue.node.insert).toHaveBeenCalledWith(queue.current, 0)
        expect(queue.node.remove.mock.invocationCallOrder[0]).toBeLessThan(
            queue.node.play.mock.invocationCallOrder[0],
        )
    })

    it('does nothing outside the queue repeat mode', async () => {
        const queue = queueWith(0, [{ id: 'a' }])
        await expect(playRepeatQueuePrevious(queue as never)).resolves.toBe(
            false,
        )
        expect(queue.node.play).not.toHaveBeenCalled()
    })
})
