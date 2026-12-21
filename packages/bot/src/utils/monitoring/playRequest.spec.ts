import { Counter } from '@prometheus-io/client'
import type { GuildQueue, Track } from 'discord-player'
import {
    endSession,
    resetSessionEndReasonsForTests,
} from '../../services/musicManagement/sessionEndReason'
import { partial } from '../../../tests/utils/partial.js'
import { registry } from './botRegistry'
import {
    beginPlayRequest,
    settleQueueRequests,
    notePlayOutcome,
    notePlayRemoval,
    notePlaySkip,
    capturePlayClear,
    transferPlayRequest,
} from './playRequest'

let defaultQueue: GuildQueue
beforeEach(() => {
    defaultQueue = cachedQueue('same')
    registry.resetMetrics()
    jest.useFakeTimers().setSystemTime(1000)
})
afterEach(() => {
    jest.useRealTimers()
})

const stage = (name: string, count = 1) =>
    `events_total{stage="${name}"} ${count}`

it('times the winning start even when it precedes play resolution', async () => {
    const request = beginPlayRequest(Date.now(), 'same')
    const first = partial<Track>({})
    const winning = partial<Track>({})
    request.bind(first)
    notePlayOutcome(first, 'failed', defaultQueue)
    request.bind(winning)
    jest.advanceTimersByTime(1250)
    notePlayOutcome(winning, 'started', defaultQueue)
    jest.advanceTimersByTime(500)
    request.resolved(winning, false, defaultQueue)
    notePlayOutcome(winning, 'failed', defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('accepted'))
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).toContain('start_seconds_sum{path="immediate"} 1.25')
    expect(metrics).not.toContain(stage('failed'))
})

it('keeps concurrent queued requests with identical URLs separate', async () => {
    const tracks = [
        partial<Track>({ url: 'private' }),
        partial<Track>({ url: 'private' }),
    ]
    for (const track of tracks)
        beginPlayRequest(Date.now(), 'same').resolved(track, true, defaultQueue)
    jest.advanceTimersByTime(12000)
    notePlayOutcome(tracks[1], 'cancelled', defaultQueue)
    notePlayOutcome(tracks[1], 'started', defaultQueue)
    notePlayOutcome(tracks[0], 'started', defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('queued', 2))
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).toContain('start_seconds_sum{path="queued"} 12')
    expect(metrics).not.toContain('private')
})

it('counts a rejected search and a queued stream failure once each', async () => {
    const request = beginPlayRequest(Date.now(), 'same')
    request.failed()
    request.failed()
    const track = partial<Track>({})
    beginPlayRequest(Date.now(), 'same').resolved(track, true, defaultQueue)
    notePlayOutcome(track, 'failed', defaultQueue)
    notePlayOutcome(track, 'failed', defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('failed', 2))
    expect(metrics).not.toContain(stage('started_queued'))
})

it('ignores synchronous priority moves and counts a real removal', async () => {
    const moved = partial<Track>({})
    const removed = partial<Track>({})
    const upcoming: Track[] = []
    const queue = cachedQueue('same', upcoming)
    for (const track of [moved, removed]) {
        beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
        notePlayRemoval(queue, track)
    }
    upcoming.push(moved)
    jest.runAllTicks()
    notePlayOutcome(moved, 'started', queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
})

it('reports overlapping cached occurrences as ambiguous instead of stealing a start', async () => {
    const shared = partial<Track>({})
    beginPlayRequest(Date.now(), 'same').resolved(shared, true, defaultQueue)
    beginPlayRequest(Date.now(), 'same').resolved(shared, true, defaultQueue)
    notePlayOutcome(shared, 'started', defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('ambiguous', 2))
    expect(metrics).not.toContain(stage('started_queued'))
})

it('does not cancel the next cached occurrence on skip of the playing one', async () => {
    const shared = partial<Track>({})
    const queue = cachedQueue('same', [shared])
    beginPlayRequest(Date.now(), 'same').resolved(shared, false, queue)
    notePlayOutcome(shared, 'started', queue)
    beginPlayRequest(Date.now(), 'same').resolved(shared, true, queue)
    notePlaySkip(queue, shared, 'MANUAL')
    notePlayOutcome(shared, 'started', queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).not.toContain(stage('cancelled'))
})

it.each([true, false])(
    'captures silent removals before clear, stop=%s',
    async (stop) => {
        const currentTrack = partial<Track>({})
        const tracks = [partial<Track>({})]
        const queue = cachedQueue('same', tracks, currentTrack)
        beginPlayRequest(Date.now(), 'same').resolved(
            currentTrack,
            false,
            queue,
        )
        for (const track of tracks)
            beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
        const cancelled = capturePlayClear(queue, stop)
        tracks.length = 0
        cancelled()
        notePlayOutcome(currentTrack, 'started', queue)
        expect(await registry.metrics()).toContain(
            stage('cancelled', stop ? 2 : 1),
        )
    },
)

it('transfers a request before a synchronous recovery playerStart', async () => {
    const original = partial<Track>({})
    const replacement = partial<Track>({})
    const request = beginPlayRequest(Date.now(), 'same')
    request.bind(original)
    notePlaySkip(defaultQueue, original, 'ERR_NO_STREAM')
    transferPlayRequest(original, replacement, defaultQueue)
    jest.advanceTimersByTime(3000)
    notePlayOutcome(replacement, 'started', defaultQueue)
    notePlayOutcome(original, 'failed', defaultQueue)
    request.resolved(original, false, defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain('start_seconds_sum{path="immediate"} 3')
    expect(metrics).not.toContain(stage('failed'))
})

it('settles a rejected replacement once', async () => {
    const track = partial<Track>({})
    beginPlayRequest(Date.now(), 'same').resolved(track, true, defaultQueue)
    const fail = transferPlayRequest(track, partial({}), defaultQueue)
    fail?.()
    fail?.()
    expect(await registry.metrics()).toContain(stage('failed'))
})

it.each(['panel', 'button', 'leave'])(
    'settles only the deleted queue after %s teardown',
    async (source) => {
        const track = partial<Track>({})
        const other = partial<Track>({})
        const upcoming = [track]
        const guild = { id: 'same' }
        const clear = () => {
            upcoming.length = 0
        }
        const queue = partial<GuildQueue>({
            guild,
            tracks: { toArray: () => upcoming },
            clear,
            delete: () => {
                // discord-player clears the queue before emitting queueDelete.
                clear()
                settleQueueRequests(queue)
            },
        })
        const nextQueue = partial<GuildQueue>({ guild })
        beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
        beginPlayRequest(Date.now(), 'same').resolved(other, true, nextQueue)
        if (source === 'panel') queue.clear()
        if (source === 'button') endSession(queue, guild.id, 'stop')
        else queue.delete()
        resetSessionEndReasonsForTests()
        settleQueueRequests(queue)
        notePlayOutcome(track, 'started', queue)
        const beforeOtherStart = await registry.metrics()
        expect(beforeOtherStart).toContain(stage('cancelled'))
        expect(beforeOtherStart).not.toContain(stage('started_queued'))
        notePlayOutcome(other, 'started', nextQueue)
        const metrics = await registry.metrics()
        expect(metrics).toContain(stage('cancelled'))
        expect(metrics).toContain(stage('started_queued'))
    },
)

it('cancels a transferred observer once and leaves completed requests alone', async () => {
    const queue = partial<GuildQueue>({})
    const original = partial<Track>({})
    const replacement = partial<Track>({})
    beginPlayRequest(Date.now(), 'same').resolved(original, true, queue)
    const fail = transferPlayRequest(original, replacement, queue)
    beginPlayRequest(Date.now(), 'same').resolved(original, true, queue)
    notePlayOutcome(original, 'started', queue)
    settleQueueRequests(queue)
    fail?.()
    notePlayOutcome(replacement, 'started', queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).not.toContain(stage('failed'))
})

it('handles queue deletion before resolution without losing a prior start', async () => {
    const queue = partial<GuildQueue>({ deleted: true, guild: { id: 'same' } })
    const started = partial<Track>({})
    const request = beginPlayRequest(Date.now(), 'same')
    request.bind(started)
    notePlayOutcome(started, 'started', queue)
    request.resolved(started, false, queue)
    beginPlayRequest(Date.now(), 'same').resolved(partial({}), false, queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_immediate'))
})

it('marks pending and late resolutions ambiguous when the session continues', async () => {
    const queue = partial<GuildQueue>({ deleted: false })
    const track = partial<Track>({})
    beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
    Object.assign(queue, { deleted: true })
    settleQueueRequests(queue, true)
    beginPlayRequest(Date.now(), 'same').resolved(partial({}), false, queue)
    notePlayOutcome(track, 'started', queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('ambiguous', 2))
    expect(metrics).not.toContain(stage('cancelled'))
})

function cachedQueue(id: string, tracks: Track[] = [], currentTrack?: Track) {
    return partial<GuildQueue>({
        guild: { id },
        tracks: { toArray: () => tracks },
        currentTrack,
    })
}

it('stopping the playing copy cannot cancel the same Track queued elsewhere', async () => {
    const track = partial<Track>({})
    const playing = cachedQueue('one', [], track)
    const waiting = cachedQueue('two', [track])
    beginPlayRequest(Date.now(), 'one').resolved(track, false, playing)
    notePlayOutcome(track, 'started', playing)
    beginPlayRequest(Date.now(), 'two').resolved(track, true, waiting)
    capturePlayClear(playing, true)()
    settleQueueRequests(playing)
    notePlayOutcome(track, 'started', waiting)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).not.toContain(stage('cancelled'))
})

it('separates pending copies even in different queues of the same Guild', async () => {
    const track = partial<Track>({})
    const first = cachedQueue('same')
    const second = cachedQueue('same')
    beginPlayRequest(Date.now(), 'same').resolved(track, true, first)
    beginPlayRequest(Date.now(), 'same').resolved(track, true, second)
    notePlayOutcome(track, 'failed', first)
    settleQueueRequests(first)
    notePlayOutcome(track, 'started', second)
    settleQueueRequests(second)
    const third = cachedQueue('same')
    beginPlayRequest(Date.now(), 'same').resolved(track, true, third)
    notePlayOutcome(track, 'started', third)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('failed'))
    expect(metrics).toContain(stage('started_queued', 2))
    expect(metrics).not.toContain(stage('ambiguous'))
})

it('matches early starts only to the returned queue and Guild', async () => {
    const track = partial<Track>({})
    const first = cachedQueue('one')
    const second = cachedQueue('two')
    const stale = cachedQueue('two')
    const a = beginPlayRequest(Date.now(), 'one')
    const b = beginPlayRequest(Date.now(), 'two')
    a.bind(track)
    b.bind(track)
    notePlayOutcome(track, 'failed', first)
    notePlayOutcome(track, 'started', stale)
    jest.advanceTimersByTime(2500)
    notePlayOutcome(track, 'started', second)
    b.resolved(track, false, second)
    a.resolved(track, false, first)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('failed'))
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).toContain('start_seconds_sum{path="immediate"} 2.5')
    expect(metrics).not.toContain(stage('ambiguous'))
})

it('transfers an early recovery only in the recovering queue', async () => {
    const track = partial<Track>({})
    const replacement = partial<Track>({})
    const first = cachedQueue('first')
    const second = cachedQueue('second')
    const request = beginPlayRequest(Date.now(), 'first')
    request.bind(track)
    beginPlayRequest(Date.now(), 'second').resolved(track, true, second)
    const fail = transferPlayRequest(track, replacement, first)
    notePlayOutcome(replacement, 'started', first)
    request.resolved(track, false, first)
    fail?.()
    notePlayOutcome(track, 'started', second)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).not.toContain(stage('ambiguous'))
})

it('keeps ambiguity only while indistinguishable queued copies remain', async () => {
    const track = partial<Track>({})
    const tracks = [track, track]
    const queue = cachedQueue('one', tracks)
    const enqueue = () =>
        beginPlayRequest(Date.now(), 'one').resolved(track, true, queue)
    enqueue()
    enqueue()
    tracks.shift()
    notePlayOutcome(track, 'started', queue)
    tracks.push(track)
    enqueue()
    const cleared = capturePlayClear(queue)
    tracks.length = 0
    cleared()
    tracks.push(track)
    enqueue()
    tracks.shift()
    notePlayOutcome(track, 'started', queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('ambiguous', 3))
    expect(metrics).toContain(stage('started_queued'))
})

it('releases both a failed search and an early replacement before reuse', async () => {
    const track = partial<Track>({})
    const replacement = partial<Track>({})
    const first = cachedQueue('same')
    const aborted = beginPlayRequest(Date.now(), 'same')
    aborted.bind(track)
    transferPlayRequest(track, replacement, first)
    aborted.failed()
    beginPlayRequest(Date.now(), 'same').resolved(replacement, true, first)
    notePlayOutcome(replacement, 'started', first)
    const later = beginPlayRequest(Date.now(), 'same')
    later.bind(track)
    notePlayOutcome(track, 'started', defaultQueue)
    later.resolved(track, false, defaultQueue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('failed'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).toContain(stage('started_immediate'))
    expect(metrics).not.toContain(stage('ambiguous'))
})

it('does not interrupt a start if the queue snapshot is unavailable', async () => {
    const track = partial<Track>({})
    const queue = partial<GuildQueue>({
        guild: { id: 'same' },
        tracks: {
            toArray: () => {
                throw new Error('queue unavailable')
            },
        },
    })
    beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
    beginPlayRequest(Date.now(), 'same').resolved(track, true, queue)
    notePlayOutcome(track, 'started', queue)
    capturePlayClear(queue)()
    expect(await registry.metrics()).toContain(stage('ambiguous', 2))
})

it('continues measuring a start after a counter rejects a write', async () => {
    const track = partial<Track>({})
    const labels = jest
        .spyOn(Counter.prototype, 'labels')
        .mockImplementationOnce(() => {
            throw new Error('metric unavailable')
        })
    try {
        const request = beginPlayRequest(Date.now(), 'same')
        request.resolved(track, true, defaultQueue)
        notePlayOutcome(track, 'started', defaultQueue)
        expect(await registry.metrics()).toContain(stage('started_queued'))
    } finally {
        labels.mockRestore()
    }
})
