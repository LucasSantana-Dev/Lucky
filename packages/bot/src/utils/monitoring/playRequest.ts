import type { GuildQueue, Track } from 'discord-player'
import { Counter, Histogram } from '@prometheus-io/client'
import { registry } from './botRegistry'

type Outcome = 'started' | 'cancelled' | 'failed' | 'ambiguous'
type Path = 'immediate' | 'queued'
type Result = { outcome: Outcome; at: number }

const events = new Counter<'stage'>({
    name: 'lucky_bot_play_request_events_total',
    help: 'Standard /play requests by milestone. Queued requests can later start.',
    labelNames: ['stage'],
    registers: [registry],
})
const latency = new Histogram<'path'>({
    name: 'lucky_bot_play_request_start_seconds',
    help: 'Seconds from /play handler entry to server playerStart for the first requested track.',
    labelNames: ['path'],
    buckets: [0.25, 0.5, 1, 2, 5, 10, 30, 60, 300, 900, 3600],
    registers: [registry],
})

// Match the Track instance, never its URL or a guild's next arbitrary start.
type Observer = {
    notify: (result: Result) => void
    target: Track
}
const pending = new WeakMap<Track, Observer>()
const ambiguous = new WeakSet<Track>()

function attach(observer: Observer) {
    const track = observer.target
    const other = pending.get(track)
    if (!other && !ambiguous.has(track)) {
        pending.set(track, observer)
        return
    }
    // Two unresolved requests sharing one cached object have no observable
    // order after a reorder. Account for both without guessing which started.
    ambiguous.add(track)
    pending.delete(track)
    const result = { outcome: 'ambiguous', at: Date.now() } as const
    other?.notify(result)
    observer.notify(result)
}

// Queue deletion empties tracks before notifying listeners. Index only
// unresolved observers, keeping their identity across stream recovery.
type QueueEntry = { refs: Set<WeakRef<Observer>>; ref: WeakRef<Observer> }
const byQueue = new WeakMap<GuildQueue, Set<WeakRef<Observer>>>()
// Normal outcomes detach synchronously. A silent queue mutation must not
// retain a discarded Track or accumulate dead entries in a 24/7 queue.
const discarded = new FinalizationRegistry<QueueEntry>(({ refs, ref }) => {
    refs.delete(ref)
})

function indexRequest(queue: GuildQueue, observer: Observer): QueueEntry {
    const refs = byQueue.get(queue) ?? new Set<WeakRef<Observer>>()
    const ref = new WeakRef(observer)
    refs.add(ref)
    byQueue.set(queue, refs)
    const entry = { refs, ref }
    discarded.register(observer, entry, observer)
    return entry
}

const handedOver = new WeakSet<GuildQueue>()

export function settleQueueRequests(
    queue: GuildQueue,
    continues = false,
): void {
    if (continues) handedOver.add(queue)
    const observers = byQueue.get(queue)
    if (!observers) return
    byQueue.delete(queue)
    for (const ref of observers) {
        ref.deref()?.notify({
            outcome: continues ? 'ambiguous' : 'cancelled',
            at: Date.now(),
        })
    }
}

export function notePlayOutcome(
    track: Track | undefined,
    outcome: Outcome,
): void {
    if (!track) return
    const observer = pending.get(track)
    if (!observer) return
    pending.delete(track)
    observer.notify({ outcome, at: Date.now() })
}

export function notePlaySkip(
    queue: GuildQueue,
    track: Track,
    reason?: string,
): void {
    // ERR_NO_STREAM is followed by playerError, which can rescue the request.
    if (reason === 'ERR_NO_STREAM' || !pending.has(track)) return
    // A skip of the current track can refer to a cached object queued again.
    if (queue.tracks.toArray().includes(track)) return
    notePlayOutcome(track, 'cancelled')
}

export function transferPlayRequest(original: Track, replacement: Track) {
    const observer = pending.get(original)
    if (!observer) return
    pending.delete(original)
    observer.target = replacement
    attach(observer)
    return () => {
        if (pending.get(replacement) === observer)
            notePlayOutcome(replacement, 'failed')
    }
}

export function capturePlayClear(queue: GuildQueue, stop = false) {
    const tracks = [...(queue.tracks?.toArray?.() ?? [])]
    if (stop && queue.currentTrack) tracks.push(queue.currentTrack)
    return () => {
        for (const track of tracks) notePlayOutcome(track, 'cancelled')
    }
}

// Moving a request ahead of autoplay removes and reinserts it synchronously.
export function notePlayRemoval(queue: GuildQueue, track: Track): void {
    const observer = pending.get(track)
    if (!observer) return
    queueMicrotask(() => {
        if (pending.get(track) !== observer) return
        if (queue.tracks.toArray().includes(track)) return
        notePlayOutcome(track, 'cancelled')
    })
}

export function beginPlayRequest(startedAt: number) {
    events.labels('accepted').inc()
    let candidate: Track | undefined
    let observer: Observer | undefined
    let early: Result | undefined
    let path: Path | undefined
    let done = false
    let entry: QueueEntry | undefined

    function detach() {
        if (!observer) return
        if (entry) {
            entry.refs.delete(entry.ref)
            discarded.unregister(observer)
            entry = undefined
        }
        if (pending.get(observer.target) === observer)
            pending.delete(observer.target)
    }

    function finish({ outcome, at }: Result) {
        if (done) return
        done = true
        detach()
        if (outcome === 'started' && path) {
            latency.labels(path).observe(Math.max(0, at - startedAt) / 1000)
            events
                .labels(
                    path === 'queued' ? 'started_queued' : 'started_immediate',
                )
                .inc()
        } else {
            events.labels(outcome).inc()
        }
    }

    function notify(result: Result) {
        // playerStart can precede resolution of player.play(). Wait for the
        // winning search arm before attributing any event to this request.
        if (path) finish(result)
        else early ??= result
    }

    function bind(track: Track) {
        if (done || path || candidate === track) return
        detach()
        candidate = track
        early = undefined
        observer = { target: track, notify }
        attach(observer)
    }

    return {
        bind,
        resolved(track: Track, queued: boolean, queue?: GuildQueue) {
            if (done || path) return
            if (!track) return finish({ outcome: 'ambiguous', at: Date.now() })
            bind(track)
            path = queued && !early ? 'queued' : 'immediate'
            if (path === 'queued') events.labels('queued').inc()
            if (early) return finish(early)
            if (!queue || !observer) return
            if (queue.deleted) {
                return finish({
                    outcome: handedOver.has(queue) ? 'ambiguous' : 'cancelled',
                    at: Date.now(),
                })
            }
            entry = indexRequest(queue, observer)
        },
        failed() {
            if (!path) finish({ outcome: 'failed', at: Date.now() })
        },
    }
}
