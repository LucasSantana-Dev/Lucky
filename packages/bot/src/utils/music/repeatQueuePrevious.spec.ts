import {
    playRepeatQueuePrevious,
    rememberFinishedTrack,
    repeatQueuePrevious,
} from './repeatQueuePrevious'

jest.mock('discord-player', () => ({
    QueueRepeatMode: { OFF: 0, TRACK: 1, QUEUE: 2, AUTOPLAY: 3 },
}))

function queueWith(repeatMode: number, upcoming: { id: string }[]) {
    const current = { id: 'current' }
    const tracks = [...upcoming]
    return {
        repeatMode,
        currentTrack: current,
        tracks: { toArray: () => [...tracks] },
        node: {
            remove: jest.fn((track: { id: string }) => {
                tracks.splice(tracks.indexOf(track), 1)
            }),
            play: jest.fn().mockResolvedValue(undefined),
            insert: jest.fn(),
        },
        current,
        upcoming: tracks,
    }
}

describe('repeatQueuePrevious', () => {
    it('is the finished track a repeating queue moved to its tail', () => {
        const finished = { id: 'b' }
        const queue = queueWith(2, [{ id: 'a' }, finished])
        rememberFinishedTrack(queue as never, finished as never)
        expect(repeatQueuePrevious(queue as never)).toBe(finished)
    })

    it('is null on the first pass, before any track finished', () => {
        const queue = queueWith(2, [{ id: 'a' }, { id: 'b' }])
        expect(repeatQueuePrevious(queue as never)).toBeNull()
    })

    it('is null when a shuffle moved another track to the tail', () => {
        const finished = { id: 'b' }
        const queue = queueWith(2, [finished, { id: 'a' }])
        rememberFinishedTrack(queue as never, finished as never)
        expect(repeatQueuePrevious(queue as never)).toBeNull()
    })

    it('is null outside the queue repeat mode', () => {
        for (const mode of [0, 1, 3]) {
            const finished = { id: 'a' }
            const queue = queueWith(mode, [finished])
            rememberFinishedTrack(queue as never, finished as never)
            expect(repeatQueuePrevious(queue as never)).toBeNull()
        }
    })
})

describe('playRepeatQueuePrevious', () => {
    it('plays the finished track and puts the current one at the head', async () => {
        const previous = { id: 'b' }
        const queue = queueWith(2, [{ id: 'a' }, previous])
        rememberFinishedTrack(queue as never, previous as never)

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
        // A second press before anything finishes has nothing to go back to.
        expect(repeatQueuePrevious(queue as never)).toBeNull()
    })

    it('does not queue the current track twice', async () => {
        const previous = { id: 'b' }
        const queue = queueWith(2, [{ id: 'a' }, previous])
        queue.upcoming.unshift(queue.current)
        rememberFinishedTrack(queue as never, previous as never)

        await playRepeatQueuePrevious(queue as never)

        expect(queue.node.insert).not.toHaveBeenCalled()
    })

    it('does nothing outside the queue repeat mode', async () => {
        const queue = queueWith(0, [{ id: 'a' }])
        await expect(playRepeatQueuePrevious(queue as never)).resolves.toBe(
            false,
        )
        expect(queue.node.play).not.toHaveBeenCalled()
    })
})
