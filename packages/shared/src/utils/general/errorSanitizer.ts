/**
 * Utility functions to sanitize error messages for user-facing content
 * Prevents system paths and sensitive information from being exposed
 */

const UNKNOWN_ERROR = 'An unknown error occurred'
const SYSTEM_CONFIG_ERROR =
    'A system configuration error occurred. Please contact support if this persists.'

export function sanitizeErrorMessage(error: unknown): string {
    if (!error) return UNKNOWN_ERROR

    let errorMessage = ''

    if (error instanceof Error) {
        errorMessage = error.message
    } else if (typeof error === 'string') {
        errorMessage = error
    } else if (typeof error === 'object') {
        errorMessage = JSON.stringify(error)
    } else {
        errorMessage = String(error)
    }

    return sanitizeMessage(errorMessage)
}

export function sanitizeMessage(message: string): string {
    if (!message) return UNKNOWN_ERROR

    // Strip URLs first so the path regex below doesn't treat URL slashes as system paths
    let sanitized = message.replace(/https?:\/\/[^\s"]*/g, '[URL]')

    // Remove system paths (Windows and Unix style)
    sanitized = sanitized
        .replace(/[A-Z]:\\[^"]*\\/gi, '[SYSTEM_PATH]\\')
        .replace(/\/[^"]*\//g, '[SYSTEM_PATH]/')
        .replace(/C:\\[^"]*\\/gi, '[SYSTEM_PATH]\\')
        .replace(/\/c\/[^"]*\//gi, '[SYSTEM_PATH]/')

    // Remove specific error patterns that expose system information
    sanitized = sanitized
        .replace(/Cannot find module '[^']*'/g, 'Required dependency not found')
        .replace(/Cannot read properties of undefined/g, 'Configuration error')
        .replace(/spawn\([^)]*\)/g, 'External process')
        .replace(/require\([^)]*\)/g, 'Module loading')
        .replace(/Require stack:[^\n]*/g, '')

    // Remove any remaining file paths
    sanitized = sanitized
        .replace(/at [^(]*\([^)]*\)/g, 'at [INTERNAL_FUNCTION]')
        .replace(/at [^(]*\.[^:]*:[0-9]+:[0-9]+/g, 'at [INTERNAL_LOCATION]')

    // Clean up multiple spaces and newlines
    sanitized = sanitized.replace(/\s+/g, ' ').replace(/\n+/g, ' ').trim()

    // If the message is too technical, provide a generic one
    if (
        sanitized.includes('[SYSTEM_PATH]') ||
        sanitized.includes('Cannot find module') ||
        sanitized.includes('spawn') ||
        sanitized.includes('require')
    ) {
        return SYSTEM_CONFIG_ERROR
    }

    return sanitized || UNKNOWN_ERROR
}

/**
 * Sanitize a stack trace for logging: redact absolute file paths to their basename
 * and strip URLs, while keeping the frame structure so the stack stays debuggable.
 * Returns `undefined` when there is no stack (so callers can fall back to the message).
 */
export function sanitizeStack(error: unknown): string | undefined {
    if (!(error instanceof Error) || !error.stack) return undefined
    return error.stack
        .split('\n')
        .map((line) =>
            line
                .replace(/https?:\/\/\S+/g, '[url]')
                // Redact an absolute path (Unix `/…` or Windows `C:\…`) to its
                // basename. Uses a linear, delimiter-anchored pattern (no overlapping
                // quantifiers) to stay ReDoS-safe; assumes no spaces in path segments,
                // which holds for this Linux/Docker deployment.
                .replace(
                    /(?:file:\/\/)?(?:[A-Za-z]:\\|\/)(?:[^\s():\\/]+[\\/])+([^\s():\\/]+)/g,
                    '[path]/$1',
                ),
        )
        .join('\n')
}

/**
 * Strip control characters (newlines, tabs, etc.) from a value before it is
 * interpolated into a log message, preventing log forging / injection (CWE-117).
 */
export function sanitizeLogInput(value: string): string {
    // eslint-disable-next-line no-control-regex
    return value.replace(/[\u0000-\u001f\u007f]/g, '')
}

/**
 * Check if error message contains specific keywords
 */
function containsErrorKeywords(message: string, keywords: string[]): boolean {
    return keywords.some((keyword) =>
        message.toLowerCase().includes(keyword.toLowerCase()),
    )
}

/**
 * Map technical errors to user-friendly messages
 */
/**
 * Stable ids for the friendly error texts, so a caller that speaks the
 * reader's language can swap the English text for its own translation.
 */
export type UserFriendlyErrorKey =
    | 'trackUnplayable'
    | 'youtubeUnavailable'
    | 'audioProcessing'
    | 'downloadFailed'
    | 'connection'
    | 'timeout'
    | 'permissionDenied'
    | 'unknown'
    | 'systemConfig'

type ErrorMapping = {
    key: UserFriendlyErrorKey
    keywords: string[]
    message: string
}

function mapTechnicalErrors(sanitized: string): ErrorMapping | null {
    const errorMappings: ErrorMapping[] = [
        {
            key: 'trackUnplayable',
            keywords: ['could not extract stream', 'bridge exhausted'],
            message:
                "Couldn't play this track. The video may be unavailable or restricted. Try searching by name instead.",
        },
        {
            key: 'youtubeUnavailable',
            keywords: ['youtube: track metadata unavailable'],
            message:
                "Couldn't retrieve this YouTube video. It may be unavailable, age-restricted, or geo-blocked.",
        },
        {
            key: 'audioProcessing',
            keywords: ['ffmpeg'],
            message:
                'Audio processing is currently unavailable. Please try again later.',
        },
        {
            key: 'downloadFailed',
            keywords: ['download'],
            message:
                'Download failed. The content may be unavailable or restricted.',
        },
        {
            key: 'connection',
            keywords: ['connection'],
            message:
                'Connection error. Please check your internet connection and try again.',
        },
        {
            key: 'timeout',
            keywords: ['timeout'],
            message: 'Request timed out. Please try again.',
        },
        {
            key: 'permissionDenied',
            keywords: ['permission'],
            message:
                'Permission denied. Please check your settings and try again.',
        },
    ]

    for (const mapping of errorMappings) {
        if (containsErrorKeywords(sanitized, mapping.keywords)) {
            return mapping
        }
    }

    return null
}

/**
 * The friendly text for an error plus, when it is one of the known texts, its
 * key. `key` is null for an error's own (sanitized) message, which has no
 * translation.
 */
export function classifyUserFriendlyError(error: unknown): {
    key: UserFriendlyErrorKey | null
    message: string
} {
    const sanitized = sanitizeErrorMessage(error)
    const mapping = mapTechnicalErrors(sanitized)
    if (mapping) return { key: mapping.key, message: mapping.message }
    if (sanitized === UNKNOWN_ERROR)
        return { key: 'unknown', message: sanitized }
    if (sanitized === SYSTEM_CONFIG_ERROR) {
        return { key: 'systemConfig', message: sanitized }
    }
    return { key: null, message: sanitized }
}

export function createUserFriendlyError(error: unknown): string {
    return classifyUserFriendlyError(error).message
}
