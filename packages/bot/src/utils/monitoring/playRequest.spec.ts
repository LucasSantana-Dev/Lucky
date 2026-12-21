import type { Track } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import { registry } from './botRegistry'
import {
    beginPlayRequest,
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
