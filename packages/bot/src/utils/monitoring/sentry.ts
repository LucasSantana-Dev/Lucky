import * as Sentry from '@sentry/node'
import { telemetryLog } from '@lucky/shared/utils'

/**
 * Extract the safe origin (protocol + hostname) from a URL string.
 * Returns the origin if the URL is valid, otherwise returns a placeholder.
 * Used to redact signed/private URLs before sending to Sentry.
 */
export function safeUrlOrigin(url: unknown): string {
    if (typeof url !== 'string') return 'invalid-url'
    try {
        const parsed = new URL(url)
        return parsed.origin
    } catch {
        return 'invalid-url'
    }
}

/**
 * Replace every URL-like substring in free text with just its origin, dropping
 * the path/query where signed tokens live. Use on error messages (e.g. yt-dlp
 * output) before they reach Sentry — {@link safeUrlOrigin} only redacts an
 * explicit URL field, not URLs embedded in an Error.message.
 */
export function scrubUrls(text: string): string {
    return text.replace(/https?:\/\/[^\s"'<>]+/gi, (match) =>
        safeUrlOrigin(match),
    )
}

/**
 * Capture an exception in Sentry
 * @param error The error to capture
 * @param extras Additional data to include with the exception
 */
export function captureException(
    error: Error,
    extras?: Record<string, unknown>,
): void {
    if (!process.env.SENTRY_DSN || process.env.NODE_ENV === 'development') {
        return
    }

    Sentry.captureException(error, { extra: extras })
}

/**
 * With `attachStacktrace`, the SDK sends a message as a synthetic exception
 * with no type. Sentry titles such an event after the top frame's function,
 * so every message showed up as "captureMessage". Naming the exception after
 * the `category` tag (and clearing the synthetic flag, which makes Sentry
 * ignore the type) titles the issue "<category>: <message>" instead.
 */
export function titleMessageEvent(
    event: Sentry.Event,
    category: string,
): Sentry.Event {
    for (const value of event.exception?.values ?? []) {
        if (value.type) continue
        value.type = category
        if (value.mechanism?.synthetic) {
            value.mechanism = { ...value.mechanism, synthetic: false }
        }
    }
    return event
}

/**
 * Capture a message in Sentry
 * @param message The message to capture
 * @param level The severity level
 * @param extras Additional data to include with the message
 * @param tags Searchable string tags for aggregation and filtering
 * @param fingerprint Optional grouping key so distinct root causes get their own issue.
 *   Without one, a message with a `category` tag is grouped by that category and
 *   the call site, so it no longer merges with unrelated messages.
 */
export function captureMessage(
    message: string,
    level: Sentry.SeverityLevel = 'info',
    extras?: Record<string, unknown>,
    tags?: Record<string, string>,
    fingerprint?: string[],
): void {
    if (!process.env.SENTRY_DSN || process.env.NODE_ENV === 'development') {
        return
    }

    // Several callers pass `category` in extras instead of tags: honour it
    // there too, and promote it to a tag so it stays searchable.
    const extraCategory =
        typeof extras?.category === 'string' ? extras.category : undefined
    const declared = tags?.category ?? extraCategory
    const category = declared ?? 'message'
    const allTags =
        declared && !tags?.category ? { ...tags, category: declared } : tags
    const grouping =
        fingerprint ?? (declared ? ['{{ default }}', declared] : undefined)

    Sentry.withScope((scope) => {
        scope.addEventProcessor((event) => titleMessageEvent(event, category))
        Sentry.captureMessage(message, {
            level,
            extra: extras,
            tags: allTags,
            ...(grouping ? { fingerprint: grouping } : {}),
        })
    })
}

/**
 * Add breadcrumb for debugging
 */
export function addBreadcrumb(
    message: string,
    category?: string,
    level?: 'debug' | 'info' | 'warning' | 'error' | 'fatal',
    data?: Record<string, unknown>,
): void {
    if (!process.env.SENTRY_DSN || process.env.NODE_ENV === 'development') {
        return
    }

    Sentry.addBreadcrumb({
        message,
        category: category ?? 'general',
        level: level ?? 'info',
        data,
    })
}

type CommandLocales = {
    guildLocale?: string | null
    userLocale?: string | null
}

/**
 * Monitor command execution
 */
export function monitorCommandExecution(
    commandName: string,
    userId: string,
    guildId?: string,
    locales: CommandLocales = {},
): void {
    addBreadcrumb(`Command executed: ${commandName}`, 'command', 'info')

    // Activation telemetry (#2471): no userId, no command arguments — read in
    // aggregate (Grafana) as "commands per guild", never per user.
    // The two locales say which languages to translate next: `guildLocale` is
    // the server's Community language (what the bot replies in when nobody
    // chose one), `userLocale` is the Discord client language of whoever ran
    // the command. Neither identifies a person.
    telemetryLog('command_executed', {
        guildId: guildId ?? 'dm',
        command: commandName,
        guildLocale: locales.guildLocale ?? undefined,
        userLocale: locales.userLocale ?? undefined,
    })

    if (process.env.SENTRY_DSN && process.env.NODE_ENV !== 'development') {
        Sentry.setContext('command', {
            name: commandName,
            userId,
            guildId,
        })
    }
}

/**
 * Monitor interaction handling
 */
export function monitorInteractionHandling(
    interactionType: string,
    userId: string,
    guildId?: string,
): void {
    addBreadcrumb(
        `Interaction handled: ${interactionType}`,
        'interaction',
        'info',
    )

    if (process.env.SENTRY_DSN && process.env.NODE_ENV !== 'development') {
        Sentry.setContext('interaction', {
            type: interactionType,
            userId,
            guildId,
        })
    }
}
