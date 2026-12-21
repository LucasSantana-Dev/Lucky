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

beforeEach(() => {
    registry.resetMetrics()
    jest.useFakeTimers().setSystemTime(1000)
})
afterEach(() => {
    jest.useRealTimers()
})

const stage = (name: string, count = 1) =>
    `events_total{stage="${name}"} ${count}`

it('times the winning start even when it precedes play resolution', async () => {
    const request = beginPlayRequest(Date.now())
    const first = partial<Track>({})
    const winning = partial<Track>({})
    request.bind(first)
    notePlayOutcome(first, 'failed')
    request.bind(winning)
    jest.advanceTimersByTime(1250)
    notePlayOutcome(winning, 'started')
    jest.advanceTimersByTime(500)
    request.resolved(winning, false)
    notePlayOutcome(winning, 'failed')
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
        beginPlayRequest(Date.now()).resolved(track, true)
    jest.advanceTimersByTime(12000)
    notePlayOutcome(tracks[1], 'cancelled')
    notePlayOutcome(tracks[1], 'started')
    notePlayOutcome(tracks[0], 'started')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('queued', 2))
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).toContain('start_seconds_sum{path="queued"} 12')
    expect(metrics).not.toContain('private')
})

it('counts a rejected search and a queued stream failure once each', async () => {
    const request = beginPlayRequest(Date.now())
    request.failed()
    request.failed()
    const track = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(track, true)
    notePlayOutcome(track, 'failed')
    notePlayOutcome(track, 'failed')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('failed', 2))
    expect(metrics).not.toContain(stage('started_queued'))
})

it('ignores synchronous priority moves and counts a real removal', async () => {
    const moved = partial<Track>({})
    const removed = partial<Track>({})
    const upcoming: Track[] = []
    const queue = partial({ tracks: { toArray: () => upcoming } })
    for (const track of [moved, removed]) {
        beginPlayRequest(Date.now()).resolved(track, true)
        notePlayRemoval(queue, track)
    }
    upcoming.push(moved)
    jest.runAllTicks()
    notePlayOutcome(moved, 'started')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
})

it('reports overlapping cached occurrences as ambiguous instead of stealing a start', async () => {
    const shared = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(shared, true)
    beginPlayRequest(Date.now()).resolved(shared, true)
    notePlayOutcome(shared, 'started')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('ambiguous', 2))
    expect(metrics).not.toContain(stage('started_queued'))
})

it('does not cancel the next cached occurrence on skip of the playing one', async () => {
    const shared = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(shared, false)
    notePlayOutcome(shared, 'started')
    beginPlayRequest(Date.now()).resolved(shared, true)
    notePlaySkip(
        partial({ tracks: { toArray: () => [shared] } }),
        shared,
        'MANUAL',
    )
    notePlayOutcome(shared, 'started')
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
        beginPlayRequest(Date.now()).resolved(currentTrack, false)
        for (const track of tracks)
            beginPlayRequest(Date.now()).resolved(track, true)
        const cancelled = capturePlayClear(
            partial({ currentTrack, tracks: { toArray: () => tracks } }),
            stop,
        )
        tracks.length = 0
        cancelled()
        notePlayOutcome(currentTrack, 'started')
        expect(await registry.metrics()).toContain(
            stage('cancelled', stop ? 2 : 1),
        )
    },
)

it('transfers a request before a synchronous recovery playerStart', async () => {
    const original = partial<Track>({})
    const replacement = partial<Track>({})
    const request = beginPlayRequest(Date.now())
    request.bind(original)
    notePlaySkip(partial({}), original, 'ERR_NO_STREAM')
    transferPlayRequest(original, replacement)
    jest.advanceTimersByTime(3000)
    notePlayOutcome(replacement, 'started')
    notePlayOutcome(original, 'failed')
    request.resolved(original, false)
    const metrics = await registry.metrics()
    expect(metrics).toContain('start_seconds_sum{path="immediate"} 3')
    expect(metrics).not.toContain(stage('failed'))
})

it('settles a rejected replacement once', async () => {
    const track = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(track, true)
    const fail = transferPlayRequest(track, partial({}))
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
        beginPlayRequest(Date.now()).resolved(track, true, queue)
        beginPlayRequest(Date.now()).resolved(other, true, nextQueue)
        if (source === 'panel') queue.clear()
        if (source === 'button') endSession(queue, guild.id, 'stop')
        else queue.delete()
        resetSessionEndReasonsForTests()
        settleQueueRequests(queue)
        notePlayOutcome(track, 'started')
        const beforeOtherStart = await registry.metrics()
        expect(beforeOtherStart).toContain(stage('cancelled'))
        expect(beforeOtherStart).not.toContain(stage('started_queued'))
        notePlayOutcome(other, 'started')
        const metrics = await registry.metrics()
        expect(metrics).toContain(stage('cancelled'))
        expect(metrics).toContain(stage('started_queued'))
    },
)

it('cancels a transferred observer once and leaves completed requests alone', async () => {
    const queue = partial<GuildQueue>({})
    const original = partial<Track>({})
    const replacement = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(original, true, queue)
    const fail = transferPlayRequest(original, replacement)
    beginPlayRequest(Date.now()).resolved(original, true, queue)
    notePlayOutcome(original, 'started')
    settleQueueRequests(queue)
    fail?.()
    notePlayOutcome(replacement, 'started')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_queued'))
    expect(metrics).not.toContain(stage('failed'))
})

it('handles queue deletion before resolution without losing a prior start', async () => {
    const queue = partial<GuildQueue>({ deleted: true })
    const started = partial<Track>({})
    const request = beginPlayRequest(Date.now())
    request.bind(started)
    notePlayOutcome(started, 'started')
    request.resolved(started, false, queue)
    beginPlayRequest(Date.now()).resolved(partial({}), false, queue)
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('cancelled'))
    expect(metrics).toContain(stage('started_immediate'))
})

it('marks pending and late resolutions ambiguous when the session continues', async () => {
    const queue = partial<GuildQueue>({ deleted: false })
    const track = partial<Track>({})
    beginPlayRequest(Date.now()).resolved(track, true, queue)
    Object.assign(queue, { deleted: true })
    settleQueueRequests(queue, true)
    beginPlayRequest(Date.now()).resolved(partial({}), false, queue)
    notePlayOutcome(track, 'started')
    const metrics = await registry.metrics()
    expect(metrics).toContain(stage('ambiguous', 2))
    expect(metrics).not.toContain(stage('cancelled'))
})
