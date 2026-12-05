import { getLogContext, runWithLogContext } from '@lucky/shared/utils'

type EventsLike = { on: (event: string, handler: Function) => void }

function queueGuildId(arg: unknown): string | undefined {
    if (typeof arg !== 'object' || arg === null) return undefined
    const guild = (arg as { guild?: { id?: unknown } }).guild
    return typeof guild?.id === 'string' ? guild.id : undefined
}

/**
 * Runs `fn` in a log context scoped to `guildId`. The ambient context is kept
 * only when it already belongs to that guild (so a command's correlationId
 * still ties its own work together); otherwise the context is `{ guildId }`,
 * or empty when the guild is unknown, so no other guild's identity leaks in.
 */
export function runInGuildLogContext<T>(
    guildId: string | undefined,
    fn: () => T,
): T {
    const ambient = getLogContext()
    const ctx =
        guildId && ambient?.guildId === guildId
            ? ambient
            : guildId
              ? { guildId }
              : {}
    return runWithLogContext(ctx, fn)
}

// Stream extraction runs from discord-player's play path, which inherits the
// async context of whatever first started that guild's audio (the same leak
// as the queue events above): on 2026-12-03 one correlationId from a server
// that played nothing tagged ~600 Bridge lines a day from three others. The
// stream hook gets the queue, so the guild is remembered per track there, and
// per extraction pass (discord-player's `extractors.context` scope) so the
// fallback search hit of the same pass, a different Track, finds it too.
const streamTrackGuilds = new WeakMap<object, string>()
const streamPassGuilds = new WeakMap<object, string>()

function extractionPass(ext: unknown): object | null {
    try {
        const scope = (
            ext as { context?: { getContext?: () => unknown } } | undefined
        )?.context?.getContext?.()
        return scope !== null && typeof scope === 'object' ? scope : null
    } catch {
        return null
    }
}

/** Remembers which guild's queue asked for this track's stream. */
export function rememberStreamGuild(
    track: object,
    guildId: string | undefined,
): void {
    if (guildId) streamTrackGuilds.set(track, guildId)
}

/**
 * Runs an extractor `createStream` call in the log context of the guild that
 * asked for it (see `rememberStreamGuild`); an unknown guild gets an empty
 * context rather than whatever leaked in.
 */
export function runInStreamLogContext<T>(
    track: object,
    ext: unknown,
    fn: () => T,
): T {
    const pass = extractionPass(ext)
    const guildId =
        streamTrackGuilds.get(track) ??
        (pass ? streamPassGuilds.get(pass) : undefined)
    if (guildId && pass) streamPassGuilds.set(pass, guildId)
    return runInGuildLogContext(guildId, fn)
}

const SCOPED = Symbol.for('lucky.queueLogContext.scoped')

type Listener = (...args: unknown[]) => unknown
type AddMethod = 'on' | 'addListener' | 'prependListener'
type ScopableEvents = EventsLike & {
    addListener?: (event: string, handler: Function) => unknown
    prependListener?: (event: string, handler: Function) => unknown
    off?: (event: string, handler: Function) => unknown
    removeListener?: (event: string, handler: Function) => unknown
    [SCOPED]?: true
}

// `once` and `prependOnceListener` go through `on` and `prependListener` in
// node's EventEmitter, so wrapping these three covers every way to listen
// without wrapping a handler twice.
const ADD_METHODS: readonly AddMethod[] = [
    'on',
    'addListener',
    'prependListener',
]

/**
 * Wraps `events.on` so every player event handler runs in a log context of
 * its own, scoped to the guild of the queue the event is about.
 *
 * discord-player emits queue events from whatever async context happened to
 * start the work (a stream, a timer, the first `/play` after boot), so the
 * ambient AsyncLocalStorage context of one guild's interaction leaked into
 * every later "Started playing" line of other guilds: on 2026-11-27 one
 * correlationId and guildId tagged plays in four different servers for
 * eleven hours. Per-guild usage read from logs was wrong because of it.
 *
 * When the ambient context already belongs to the same guild (the `/play`
 * that started this track), it is kept, so its correlationId still ties the
 * play to the command. A handler whose first argument is not a queue runs in
 * an empty context, so it never inherits another guild's identity either.
 *
 * Patches `on`, `addListener` and `prependListener` (and so `once`) in
 * place on the player's own emitter, so listeners added
 * later anywhere (web music, dashboards) are scoped too, and the player
 * object keeps its prototype. `off`/`removeListener` are patched to remove
 * the wrapper registered for the original handler, so disposers keep
 * working. Calling it twice is a no-op.
 */
export function scopeQueueEventLogs(player: { events: EventsLike }): void {
    const events = player.events as ScopableEvents
    if (events[SCOPED]) return
    // handler -> event -> wrappers (a handler may be added more than once)
    const wrappers = new WeakMap<Function, Map<string, Listener[]>>()
    // wrapper -> the per-handler maps it is listed in
    const keysOf = new WeakMap<Listener, Map<string, Listener[]>[]>()
    const wrap = (event: string, handler: Function): Listener => {
        const wrapped: Listener = (...args) => {
            const run = handler as Listener
            return runInGuildLogContext(queueGuildId(args[0]), () =>
                run(...args),
            )
        }
        // `once` hands node's own once-wrapper to the add method, with the
        // caller's callback on `.listener`. Index the wrapper under both, so
        // `off(event, callback)` before the first emit and the once-wrapper's
        // own removal after it both find it.
        const inner = (handler as { listener?: unknown }).listener
        const maps: Map<string, Listener[]>[] = []
        for (const key of typeof inner === 'function'
            ? [handler, inner]
            : [handler]) {
            const byEvent = wrappers.get(key) ?? new Map<string, Listener[]>()
            byEvent.set(event, [...(byEvent.get(event) ?? []), wrapped])
            wrappers.set(key, byEvent)
            maps.push(byEvent)
        }
        keysOf.set(wrapped, maps)
        return wrapped
    }
    const forget = (event: string, wrapped: Listener): void => {
        for (const byEvent of keysOf.get(wrapped) ?? []) {
            const list = byEvent.get(event)
            const at = list?.indexOf(wrapped) ?? -1
            if (list && at >= 0) list.splice(at, 1)
        }
    }
    for (const name of ADD_METHODS) {
        const original = events[name]?.bind(events)
        if (!original) continue
        // `addListener` reaches node's internal add directly, not `on`, so a
        // handler added that way ran in whatever context emitted the event.
        events[name] = (event: string, handler: Function) =>
            original(event, wrap(event, handler))
    }
    const unwrap = (event: string, handler: Function): Function => {
        const wrapped = wrappers.get(handler)?.get(event)?.at(-1)
        if (!wrapped) return handler
        forget(event, wrapped)
        return wrapped
    }
    for (const name of ['off', 'removeListener'] as const) {
        const original = events[name]?.bind(events)
        if (!original) continue
        events[name] = (event: string, handler: Function) =>
            original(event, unwrap(event, handler))
    }
    events[SCOPED] = true
}

type VoiceStateLike = { guild?: { id?: unknown } | null } | null | undefined

/**
 * Wraps a discord.js `voiceStateUpdate` listener so it runs in the log
 * context of the guild the voice state belongs to. The client emits these
 * from the gateway socket, whose async context is whatever was active when
 * that socket (or its reconnect) started, so the bot's own voice logs
 * ("Bot was disconnected from voice in ...") carried no guildId, or could
 * carry another guild's.
 */
export function scopeVoiceStateLogs<S extends VoiceStateLike, R>(
    handler: (oldState: S, newState: S) => R,
): (oldState: S, newState: S) => R {
    return (oldState, newState) =>
        runInGuildLogContext(
            queueGuildId(newState) ?? queueGuildId(oldState),
            () => handler(oldState, newState),
        )
}
