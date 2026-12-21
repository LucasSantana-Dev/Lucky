/** In-memory identity for the shadow sample. Queue and Track references never reach telemetry. */
type Queue = {
    guild?: { id?: string }
    tracks: {
        at(index: number): unknown
        store?: unknown[]
        toArray?(): unknown[]
    }
    deleted?: boolean
}

export type PrewarmGeneration = {
    queue: WeakRef<Queue>
    guildId?: string
    startedAt: number
    resumed: boolean
    stale: boolean
    target?: PrewarmOccurrence
    head?: WeakRef<object>
    headStableSince?: number
    headAmbiguous: boolean
}
export type PrewarmOccurrence = {
    generation: PrewarmGeneration
    track: WeakRef<object>
    stale: boolean
    dispatched: boolean
    ambiguous: boolean
    headStableMs?: number
}
export type PrewarmConsumer =
    | {
          queue: WeakRef<Queue>
          track: object
          occurrence?: PrewarmOccurrence
      }
    | 'ambiguous'

const generations = new WeakMap<object, PrewarmGeneration>()
const pendingConsumers = new WeakMap<object, PrewarmConsumer>()

export function invalidatePrewarm(queue: object): void {
    const generation = generations.get(queue)
    if (generation) generation.stale = true
}

export function beginPrewarmGeneration(queue: Queue): PrewarmGeneration {
    invalidatePrewarm(queue)
    const generation: PrewarmGeneration = {
        queue: new WeakRef(queue),
        guildId: queue.guild?.id,
        startedAt: Date.now(),
        resumed: false,
        stale: false,
        headAmbiguous: false,
    }
    observeHead(generation, queue)
    generations.set(queue, generation)
    return generation
}

function hasDuplicate(queue: Queue, track: object): boolean {
    const tracks = Array.isArray(queue.tracks.store)
        ? queue.tracks.store
        : queue.tracks.toArray?.()
    return !!tracks && tracks.indexOf(track) !== tracks.lastIndexOf(track)
}

function observeHead(generation: PrewarmGeneration, queue: Queue): void {
    if (generation.stale) return
    const head = queue.tracks?.at?.(0)
    if (!head || typeof head !== 'object') {
        generation.head = undefined
        generation.headStableSince = undefined
        generation.headAmbiguous = false
        return
    }
    if (generation.head?.deref() !== head) {
        generation.head = new WeakRef(head)
        generation.headStableSince = Date.now()
        generation.headAmbiguous = false
    }
    if (hasDuplicate(queue, head)) {
        generation.headAmbiguous = true
    }
}

export function capturePrewarmTarget(
    generation: PrewarmGeneration,
    track: object,
): PrewarmOccurrence {
    const queue = generation.queue.deref()
    if (queue) observeHead(generation, queue)
    const occurrence = {
        generation,
        track: new WeakRef(track),
        stale: false,
        dispatched: false,
        ambiguous: generation.headAmbiguous,
        headStableMs:
            generation.head?.deref() === track &&
            generation.headStableSince !== undefined
                ? Date.now() - generation.headStableSince
                : undefined,
    }
    generation.target = occurrence
    return occurrence
}

function checkHead(occurrence: PrewarmOccurrence): void {
    if (occurrence.generation.stale || occurrence.stale) return
    const queue = occurrence.generation.queue.deref()
    if (!queue || queue.deleted) {
        occurrence.stale = true
        return
    }
    if (occurrence.dispatched) return
    const track = occurrence.track.deref()
    if (!track || queue.tracks.at(0) !== track) {
        occurrence.stale = true
    } else if (hasDuplicate(queue, track)) {
        occurrence.ambiguous = true
    }
}

/** Called after explicit queue mutations; a changed head permanently invalidates this occurrence. */
export function recheckPrewarmHead(queue: {
    tracks: {
        at(index: number): unknown
        store?: unknown[]
        toArray?(): unknown[]
    }
}): void {
    const generation = generations.get(queue)
    if (!generation || generation.stale) return
    if (generation.target) checkHead(generation.target)
    else observeHead(generation, queue)
}

export function revalidatePrewarmTarget(occurrence: PrewarmOccurrence): void {
    checkHead(occurrence)
}

/** The stream hook is the independent source of the queue and Track identity. */
export function rememberPrewarmConsumer(
    track: object,
    queue: Queue | undefined,
): void {
    if (!queue) {
        pendingConsumers.delete(track)
        return
    }
    const generation = generations.get(queue)
    const target = generation?.target
    // discord-player dispatches the next track before calling the hook.
    // Explicit queue edits are checked separately; the expected dispatch is valid.
    const occurrence = target?.track.deref() === track ? target : undefined
    const previous = pendingConsumers.get(track)
    const ambiguous = previous !== undefined || occurrence?.dispatched
    if (occurrence) {
        occurrence.dispatched = true
        if (ambiguous) occurrence.ambiguous = true
    }
    if (previous && previous !== 'ambiguous' && previous.occurrence) {
        previous.occurrence.ambiguous = true
    }
    pendingConsumers.set(
        track,
        ambiguous
            ? 'ambiguous'
            : { queue: new WeakRef(queue), track, occurrence },
    )
}

export function takePrewarmConsumer(
    track: object,
): PrewarmConsumer | undefined {
    const consumer = pendingConsumers.get(track)
    pendingConsumers.delete(track)
    return consumer
}

export function classifyPrewarmIdentity(
    occurrence: PrewarmOccurrence | undefined,
    consumer: PrewarmConsumer | undefined,
):
    | 'matched'
    | 'queue_mismatch'
    | 'occurrence_mismatch'
    | 'stale_generation'
    | 'missing_context'
    | 'ambiguous' {
    if (consumer === 'ambiguous') return 'ambiguous'
    if (!occurrence || !consumer) return 'missing_context'
    const { generation } = occurrence
    const queue = generation.queue.deref()
    const consumerQueue = consumer.queue.deref()
    if (!queue || !consumerQueue) return 'missing_context'
    if (
        queue !== consumerQueue ||
        generation.guildId !== consumerQueue.guild?.id
    )
        return 'queue_mismatch'
    if (generation.stale || occurrence.stale || queue.deleted)
        return 'stale_generation'
    if (occurrence.ambiguous) return 'ambiguous'
    if (
        consumer.track !== occurrence.track.deref() ||
        consumer.occurrence !== occurrence
    )
        return 'occurrence_mismatch'
    return 'matched'
}
