import type { GuildQueue } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import { playQueuedNow } from './playQueuedNow'

function queueWith(ids: string[], playing = 'playing') {
    const tracks = ids.map((id) => ({ id }))
    const calls: string[] = []
    const queue = partial<GuildQueue>({
        currentTrack: partial({ id: playing }),
        tracks: partial({
            toArray: () => [...tracks],
            at: (i: number) => tracks[i],
        } as never),
        node: partial({
            remove: (track: { id: string }) => calls.push(`remove ${track.id}`),
            skip: () => calls.push('skip'),
        } as never),
        insertTrack: ((track: { id: string }, index: number) =>
            calls.push(`insert ${track.id} at ${index}`)) as never,
    })
    return { queue, tracks, calls }
}

describe('playQueuedNow', () => {
    it('moves the song to the front, then skips', async () => {
        const { queue, tracks, calls } = queueWith(['a', 'b', 'asked'])

        await expect(playQueuedNow(queue, 'asked')).resolves.toBe(tracks[2])

        expect(calls).toEqual(['remove asked', 'insert asked at 0', 'skip'])
    })

    it('leaves a song that is already next in place, to keep its preload', async () => {
        const { queue, calls } = queueWith(['asked', 'b'])

        await playQueuedNow(queue, 'asked')

        expect(calls).toEqual(['skip'])
    })

    it('does not skip the song when it is already the one playing', async () => {
        const { queue, calls } = queueWith(['b'], 'asked')

        await expect(playQueuedNow(queue, 'asked')).resolves.toEqual({
            id: 'asked',
        })

        expect(calls).toEqual([])
    })

    describe('a press before the song entered the queue', () => {
        beforeEach(() => jest.useFakeTimers())
        afterEach(() => jest.useRealTimers())

        it('waits a moment for it', async () => {
            const { queue, tracks, calls } = queueWith(['b'])
            const pressed = playQueuedNow(queue, 'asked')
            tracks.push({ id: 'asked' })
            await jest.advanceTimersByTimeAsync(1500)

            await expect(pressed).resolves.toEqual({ id: 'asked' })
            expect(calls).toContain('skip')
        })

        it('gives up when it never shows', async () => {
            const { queue, calls } = queueWith(['b'])
            const pressed = playQueuedNow(queue, 'asked')
            await jest.advanceTimersByTimeAsync(1500)

            await expect(pressed).resolves.toBeNull()
            expect(calls).toEqual([])
        })
    })
})
