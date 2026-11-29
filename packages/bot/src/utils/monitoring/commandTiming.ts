/**
 * Where a command's time goes (2026-11-29).
 *
 * command_events.latencyMs runs from the handler start to the end of the whole
 * execute, so it hides what a person feels: how long Discord took to hand the
 * interaction over, and how long until the first answer (the defer's
 * "thinking..." or a reply). Over 14 days even /pause read ~1 s p50 there,
 * and /play 2.6 s p50, 9.8 s p90, with no way to tell which part was slow.
 *
 * The first answer is read off the REST client: every acknowledgement
 * (deferReply, reply, deferUpdate, update, showModal) is a POST to
 * /interactions/{id}/{token}/callback, so the first such response per id is
 * when the person saw something. recordCommandEvent reads it back and logs
 * one "Command timing" line per command.
 */

const CALLBACK_PATH = /^\/interactions\/(\d+)\/[^/]+\/callback/
/** Entries nobody read (an untracked interaction) are dropped after this. */
export const TIMING_ENTRY_TTL_MS = 15 * 60_000
const MAX_ENTRIES = 2_000

const firstResponseAt = new Map<string, number>()
const gateMs = new Map<string, number>()

type RestLike = {
    on(
        event: 'response',
        listener: (request: { path?: string; method?: string }) => void,
    ): unknown
}

function prune(now: number): void {
    for (const [id, at] of firstResponseAt) {
        if (
            now - at <= TIMING_ENTRY_TTL_MS &&
            firstResponseAt.size <= MAX_ENTRIES
        )
            break
        firstResponseAt.delete(id)
        gateMs.delete(id)
    }
}

/** Notes the time of an interaction callback response. Exposed for tests. */
export function noteRestResponse(
    request: { path?: string; method?: string },
    now = Date.now(),
): void {
    const match = CALLBACK_PATH.exec(request.path ?? '')
    if (!match) return
    const id = match[1]
    if (firstResponseAt.has(id)) return
    firstResponseAt.set(id, now)
    prune(now)
}

/** Registers the REST listener once, at client startup. */
export function installCommandTiming(rest: RestLike | undefined): void {
    if (typeof rest?.on !== 'function') return
    rest.on('response', (request) => {
        try {
            noteRestResponse(request)
        } catch {
            // Timing must never affect a request.
        }
    })
}

/** Time spent in the gates (feature toggle, bot permissions) before execute. */
export function noteGateMs(interactionId: string, ms: number): void {
    gateMs.set(interactionId, ms)
}

export type CommandTimingFields = {
    /** Interaction creation (Discord's clock) to handler start. */
    receiveDelayMs: number | null
    /** Handler start to the first acknowledgement's response, or null. */
    firstResponseMs: number | null
    gateMs: number | null
}

/** Reads and forgets the timing of one interaction. */
export function takeCommandTiming(
    interaction: { id?: string; createdTimestamp?: number },
    startedAt: number,
): CommandTimingFields {
    const id = interaction.id ?? ''
    const responded = firstResponseAt.get(id)
    const gate = gateMs.get(id)
    firstResponseAt.delete(id)
    gateMs.delete(id)
    const created = interaction.createdTimestamp
    return {
        receiveDelayMs:
            typeof created === 'number' && created > 0
                ? Math.max(0, startedAt - created)
                : null,
        firstResponseMs:
            responded !== undefined ? Math.max(0, responded - startedAt) : null,
        gateMs: gate ?? null,
    }
}

/** Test seam. */
export function resetCommandTimingForTests(): void {
    firstResponseAt.clear()
    gateMs.clear()
}
