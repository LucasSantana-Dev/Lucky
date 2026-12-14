/**
 * Coalesces per-member reads made in the same tick into one load.
 *
 * The autoplay refill asks for each voice member's feedback separately
 * (likes, dislikes, preferred and blocked artists), which was 4 + 2m queries
 * per refill with m members, all at once against a pool of 10. Callers keep
 * their per-member API; every request for the same batch key made before the
 * next microtask is answered by a single `load` over all their member ids.
 */
export function createMemberBatcher<Request, Rows, Result>(options: {
    /** Requests with the same key share a load (e.g. guild id). */
    keyOf: (request: Request) => string
    /** One query for every member in the batch. */
    load: (requests: Request[]) => Promise<Rows>
    /** This request's slice of the batch's rows. */
    pick: (rows: Rows, request: Request) => Result
}): (request: Request) => Promise<Result> {
    const pending = new Map<
        string,
        {
            request: Request
            resolve: (result: Result) => void
            reject: (error: unknown) => void
        }[]
    >()

    const flush = (key: string) => {
        const waiters = pending.get(key) ?? []
        pending.delete(key)
        // Through a promise, so a load that throws before returning one
        // still rejects its waiters instead of leaving them hanging.
        Promise.resolve()
            .then(() => options.load(waiters.map((w) => w.request)))
            .then(
                (rows) => {
                    for (const waiter of waiters) {
                        try {
                            waiter.resolve(options.pick(rows, waiter.request))
                        } catch (error) {
                            waiter.reject(error)
                        }
                    }
                },
                (error: unknown) => {
                    for (const waiter of waiters) waiter.reject(error)
                },
            )
    }

    return (request) =>
        new Promise<Result>((resolve, reject) => {
            const key = options.keyOf(request)
            let waiters = pending.get(key)
            if (!waiters) {
                waiters = []
                pending.set(key, waiters)
                queueMicrotask(() => flush(key))
            }
            waiters.push({ request, resolve, reject })
        })
}
