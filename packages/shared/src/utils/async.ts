/**
 * Async timeout helpers — bound external/IO calls so a hung promise surfaces as
 * a logged, recoverable error instead of an invisible forever-pending operation
 * (the failure mode behind the Musical-Taste Discover hang and the Discord-429
 * guild-context stalls).
 */

/** Rejection produced when a {@link withTimeout} deadline fires first. */
export class TimeoutError extends Error {
    readonly label: string
    readonly timeoutMs: number

    constructor(label: string, timeoutMs: number) {
        super(`Operation "${label}" timed out after ${timeoutMs}ms`)
        this.name = 'TimeoutError'
        this.label = label
        this.timeoutMs = timeoutMs
    }
}

/**
 * Race `promise` against a deadline. If `promise` settles first its result (or
 * rejection) is returned unchanged; if the deadline fires first the returned
 * promise rejects with a {@link TimeoutError} carrying `label`. The timer is
 * always cleared once the race settles, so no handle leaks.
 *
 * Note: the underlying operation is NOT cancelled — JS promises aren't
 * cancellable, so `withTimeout` only stops the CALLER from waiting. Pair it with
 * an `AbortSignal` at the fetch layer when the work itself must be aborted.
 *
 * @param promise   the operation to bound
 * @param timeoutMs deadline in milliseconds
 * @param label     human-readable name for the operation (used in the error)
 */
export const withTimeout = <T>(
    promise: PromiseLike<T>,
    timeoutMs: number,
    label: string,
): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
            () => reject(new TimeoutError(label, timeoutMs)),
            timeoutMs,
        )
    })

    return Promise.race([promise, deadline]).finally(() => {
        if (timer !== undefined) {
            clearTimeout(timer)
        }
    }) as Promise<T>
}

/** Resolve after `ms` milliseconds. Used for backoff between retries. */
export const delay = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms)
    })

export interface MapWithConcurrencyOptions<S> {
    /** Stop starting new items once aborted; in-flight items still finish. */
    signal?: AbortSignal
    /** Value left in the slot of every item that was never started. */
    skipped?: S
}

/**
 * Map `items` through `fn` with at most `limit` calls in flight. Results keep
 * the input order. The first rejection rejects the whole call (callers that
 * want per-item tolerance catch inside `fn`). With `options.signal`, items not
 * yet started when it aborts are left as `options.skipped`.
 */
export async function mapWithConcurrency<T, R, S = never>(
    items: readonly T[],
    limit: number,
    fn: (item: T, index: number) => Promise<R>,
    options: MapWithConcurrencyOptions<S> = {},
): Promise<Array<R | S>> {
    const { signal, skipped } = options
    const results = items.map(() => skipped as S) as Array<R | S>
    let next = 0
    const worker = async (): Promise<void> => {
        while (next < items.length && !signal?.aborted) {
            const index = next++
            results[index] = await fn(items[index] as T, index)
        }
    }
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, worker),
    )
    return results
}
