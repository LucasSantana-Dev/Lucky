import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs))
}

export function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
}

export function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days}d ago`
    return formatDate(dateStr)
}

// Short genre/label tokens that read as initials rather than words.
const UPPERCASE_WORDS = new Set(['edm', 'idm', 'dnb', 'mpb', 'uk', 'us', 'rnb'])

/** Capitalizes each word of a backend-normalized label: `hip-hop` becomes
 * `Hip-Hop`, `r&b` becomes `R&B`, `SEED_SIMILAR` becomes `Seed Similar`. */
export function titleCaseWords(value: string): string {
    return value
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/[^\s-]+/g, (word) =>
            word.includes('&') || UPPERCASE_WORDS.has(word)
                ? word.toUpperCase()
                : word.charAt(0).toUpperCase() + word.slice(1),
        )
}

/** Capitalizes words typed all in lowercase (`marilia mendonça` becomes
 * `Marilia Mendonça`) and leaves words with any capital alone (`SZA`,
 * `McCartney`, `DUDA BEAT`). */
export function capitalizeWords(value: string): string {
    return value.replace(/[^\s-]+/g, (word) =>
        word === word.toLowerCase()
            ? word.charAt(0).toUpperCase() + word.slice(1)
            : word,
    )
}
