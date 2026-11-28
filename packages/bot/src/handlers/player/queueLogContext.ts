import { getLogContext, runWithLogContext } from '@lucky/shared/utils'

type EventsLike = { on: (event: string, handler: Function) => void }

function queueGuildId(arg: unknown): string | undefined {
    if (typeof arg !== 'object' || arg === null) return undefined
    const guild = (arg as { guild?: { id?: unknown } }).guild
    return typeof guild?.id === 'string' ? guild.id : undefined
}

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
 */
export function scopeQueueEventLogs<T extends { events: EventsLike }>(
    player: T,
): T {
    const events = player.events
    const on = events.on.bind(events)
    const scoped: EventsLike = {
        on: (event, handler) =>
            on(event, (...args: unknown[]) => {
                const guildId = queueGuildId(args[0])
                const ambient = getLogContext()
                const ctx =
                    guildId && ambient?.guildId === guildId
                        ? ambient
                        : guildId
                          ? { guildId }
                          : {}
                const run = handler as (...a: unknown[]) => unknown
                return runWithLogContext(ctx, () => run(...args))
            }),
    }
    return { ...player, events: scoped }
}
