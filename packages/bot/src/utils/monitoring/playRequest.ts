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

// A metrics failure must not escape into the audio event handlers.
function record(stage: string, path?: Path, seconds?: number) {
    try {
        events.labels(stage).inc()
        if (path && seconds !== undefined) latency.labels(path).observe(seconds)
    } catch {
        // Playback continues even when the registry is unavailable.
    }
}

export function snapshotPlayTracks(queue: GuildQueue): Track[] {
    try {
        return queue?.tracks?.toArray?.() ?? []
    } catch {
        return []
    }
}

// QueryCache can share one Track across queues. Only a queue and a Track
// together identify a pending play. A collision lasts until those copies drain.
type Observer = {
    target: Track
    early?: Result
    notify?: (result: Result) => void
}
type Pending = Observer | 'ambiguous'
const pending = new WeakMap<GuildQueue, WeakMap<Track, Pending>>()

function notify(observer: Observer, result: Result) {
    if (observer.notify) observer.notify(result)
    else observer.early ??= result
}

function attach(queue: GuildQueue, observer: Observer) {
    const tracks = pending.get(queue) ?? new WeakMap<Track, Pending>()
    pending.set(queue, tracks)
    const other = tracks.get(observer.target)
    if (!other) {
        tracks.set(observer.target, observer)
        return
    }
    tracks.set(observer.target, 'ambiguous')
    const result = { outcome: 'ambiguous', at: Date.now() } as const
    if (other !== 'ambiguous') notify(other, result)
    notify(observer, result)
}

// A search result is known before play() returns its queue. Record early
// events for the matching Guild, then keep only the queue play() returned.
type Search = {
    guildId: string
    track: Track
    queues: Map<GuildQueue, Observer>
}
const searching = new WeakMap<Track, Set<Search>>()

function lookup(queue: GuildQueue, track: Track) {
    const known = pending.get(queue)?.get(track)
    const candidates = searching.get(track)
    if (known || !candidates) return known
    for (const search of candidates) {
        if (search.guildId !== queue.guild?.id || search.queues.has(queue))
            continue
        const observer = { target: track }
        search.queues.set(queue, observer)
        attach(queue, observer)
    }
    return pending.get(queue)?.get(track)
}

function release(search?: Search, track?: Track, resolvedQueue?: GuildQueue) {
    if (!search) return
    const keep =
        track === search.track && resolvedQueue
            ? search.queues.get(resolvedQueue)
            : undefined
    const candidates = searching.get(search.track)
    candidates?.delete(search)
    if (candidates?.size === 0) searching.delete(search.track)
    for (const [queue, observer] of search.queues) {
        const tracks = pending.get(queue)
        if (observer !== keep && tracks?.get(observer.target) === observer)
            tracks.delete(observer.target)
    }
    search.queues.clear()
    return keep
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
    pending.delete(queue)
    const observers = byQueue.get(queue)
    if (!observers) return
    byQueue.delete(queue)
    for (const ref of observers) {
        ref.deref()?.notify?.({
            outcome: continues ? 'ambiguous' : 'cancelled',
            at: Date.now(),
        })
    }
}

export function notePlayOutcome(
    track: Track | undefined,
    outcome: Outcome,
    queue: GuildQueue,
): void {
    if (!track) return
    const observer = lookup(queue, track)
    if (!observer) return
    if (observer === 'ambiguous' && snapshotPlayTracks(queue).includes(track))
        return
    pending.get(queue)?.delete(track)
    if (observer !== 'ambiguous') notify(observer, { outcome, at: Date.now() })
}

export function notePlaySkip(
    queue: GuildQueue,
    track: Track,
    reason?: string,
): void {
    // ERR_NO_STREAM is followed by playerError, which can rescue the request.
    if (reason === 'ERR_NO_STREAM' || !lookup(queue, track)) return
    // A skip of the current track can refer to a cached object queued again.
    if (snapshotPlayTracks(queue).includes(track)) return
    notePlayOutcome(track, 'cancelled', queue)
}

export function transferPlayRequest(
    original: Track,
    replacement: Track,
    queue: GuildQueue,
) {
    const observer = lookup(queue, original)
    if (!observer || observer === 'ambiguous') return
    pending.get(queue)?.delete(original)
    observer.target = replacement
    attach(queue, observer)
    return () => {
        if (pending.get(queue)?.get(replacement) === observer)
            notePlayOutcome(replacement, 'failed', queue)
    }
}

export function capturePlayClear(queue: GuildQueue, stop = false) {
    const tracks = [...snapshotPlayTracks(queue)]
    if (stop && queue.currentTrack) tracks.push(queue.currentTrack)
    return () => {
        for (const track of tracks) notePlayOutcome(track, 'cancelled', queue)
    }
}

// Moving a request ahead of autoplay removes and reinserts it synchronously.
export function notePlayRemoval(queue: GuildQueue, track: Track): void {
    const observer = lookup(queue, track)
    if (!observer) return
    queueMicrotask(() => {
        if (pending.get(queue)?.get(track) !== observer) return
        if (snapshotPlayTracks(queue).includes(track)) return
        notePlayOutcome(track, 'cancelled', queue)
    })
}

export function beginPlayRequest(startedAt: number, guildId: string) {
    record('accepted')
    let search: Search | undefined
    let path: Path | undefined
    let done = false
    let entry: QueueEntry | undefined
    let observer: Observer | undefined

    function finish({ outcome, at }: Result) {
        if (done) return
        done = true
        if (entry && observer) {
            entry.refs.delete(entry.ref)
            discarded.unregister(observer)
        }
        if (outcome === 'started' && path) {
            record(
                path === 'queued' ? 'started_queued' : 'started_immediate',
                path,
                Math.max(0, at - startedAt) / 1000,
            )
        } else {
            record(outcome)
        }
    }

    function bind(track: Track) {
        if (done || path || search?.track === track) return
        release(search)
        search = { guildId, track, queues: new Map() }
        const candidates = searching.get(track) ?? new Set<Search>()
        candidates.add(search)
        searching.set(track, candidates)
    }

    function watch(queue: GuildQueue, track: Track, matched?: Observer) {
        observer = matched ?? { target: track }
        observer.notify = finish
        if (!matched) attach(queue, observer)
        if (!done) entry = indexRequest(queue, observer)
    }

    return {
        bind,
        resolved(track: Track, queued: boolean, queue: GuildQueue) {
            if (done || path) return
            const matched = release(search, track, queue)
            search = undefined
            if (!track || !queue)
                return finish({ outcome: 'ambiguous', at: Date.now() })
            path = queued && !matched?.early ? 'queued' : 'immediate'
            if (path === 'queued') record('queued')
            if (matched?.early) return finish(matched.early)
            if (queue.deleted) {
                return finish({
                    outcome: handedOver.has(queue) ? 'ambiguous' : 'cancelled',
                    at: Date.now(),
                })
            }
            watch(queue, track, matched)
        },
        failed() {
            if (path || done) return
            release(search)
            search = undefined
            finish({ outcome: 'failed', at: Date.now() })
        },
    }
}
