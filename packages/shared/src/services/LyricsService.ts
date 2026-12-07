import { errorLog } from '../utils/general/log'

export interface LyricsResult {
    title: string
    artist: string
    lyrics: string
    source: string
}

interface LrclibTrack {
    trackName?: string
    artistName?: string
    instrumental?: boolean
    plainLyrics?: string | null
}

export interface LyricsError {
    error: string
    message: string
}

/**
 * Remove balanced (...) and [...] groups, nested ones included, in one linear
 * pass (a regex here was either ReDoS-prone or missed nesting). An unclosed
 * opener keeps the rest of the text as-is. Non-strings (e.g. a repeated query
 * param parsed as an array) yield '' instead of being iterated.
 */
export function stripBracketedAnnotations(text: string): string {
    if (typeof text !== 'string') return ''
    let out = ''
    let depth = 0
    let groupStart = 0
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (ch === '(' || ch === '[') {
            if (depth === 0) groupStart = i
            depth++
        } else if ((ch === ')' || ch === ']') && depth > 0) {
            depth--
            if (depth === 0) out += ' '
        } else if (depth === 0) {
            out += ch
        }
    }
    return depth > 0 ? out + text.slice(groupStart) : out
}

/**
 * Service for fetching song lyrics from multiple sources
 * Uses free APIs without authentication requirements
 */
export class LyricsService {
    private static readonly TIMEOUT = 10000 // 10 seconds

    /**
     * Search for lyrics using song title and optional artist
     * Tries multiple sources in order of reliability
     */
    async searchLyrics(
        title: string,
        artist?: string,
    ): Promise<LyricsResult | LyricsError> {
        // Clean up the title and artist
        const cleanTitle = this.cleanSearchQuery(title)
        const cleanArtist = artist ? this.cleanSearchQuery(artist) : undefined

        // LRCLIB first: it searches by title alone, so a search without an
        // artist (the common case in the web panel) still finds the song.
        try {
            const result = await this.fetchFromLrclib(cleanTitle, cleanArtist)
            if (result) return result
        } catch (error) {
            errorLog({ message: 'LRCLIB failed', error })
        }

        // lyrics.ovh needs an artist; use the given one or "Artist - Title"
        const ovhQueries: Array<[string, string]> = []
        if (cleanArtist) {
            ovhQueries.push([cleanTitle, cleanArtist])
        } else if (cleanTitle.includes('-')) {
            const [extractedArtist, extractedTitle] = cleanTitle
                .split('-')
                .map((s) => s.trim())
            if (extractedArtist && extractedTitle) {
                ovhQueries.push([extractedTitle, extractedArtist])
            }
        }
        for (const [ovhTitle, ovhArtist] of ovhQueries) {
            try {
                const result = await this.fetchFromLyricsOvh(
                    ovhTitle,
                    ovhArtist,
                )
                if (result) return result
            } catch (error) {
                errorLog({ message: 'LyricsOVH failed', error })
            }
        }

        return {
            error: 'NOT_FOUND',
            message: `Could not find lyrics for "${title}"${artist ? ` by ${artist}` : ''}`,
        }
    }

    /**
     * Fetch lyrics from LRCLIB (https://lrclib.net), free and keyless.
     * Searches by track name, narrowed by artist when one is given, and
     * takes the first non-instrumental hit with plain lyrics.
     */
    private async fetchFromLrclib(
        title: string,
        artist?: string,
    ): Promise<LyricsResult | null> {
        if (!title) return null
        const params = new URLSearchParams({ track_name: title })
        if (artist) params.set('artist_name', artist)

        const response = await fetch(
            `https://lrclib.net/api/search?${params.toString()}`,
            {
                signal: AbortSignal.timeout(LyricsService.TIMEOUT),
                headers: { 'User-Agent': 'Lucky/1.0' },
            },
        )
        if (!response.ok) {
            throw new Error(`LRCLIB responded with ${response.status}`)
        }

        const data = (await response.json()) as LrclibTrack[] | null
        const hits = Array.isArray(data) ? data : []
        const hit = hits.find(
            (h) =>
                !h.instrumental &&
                typeof h.plainLyrics === 'string' &&
                h.plainLyrics.trim() !== '',
        )
        if (!hit?.plainLyrics) return null

        return {
            title: hit.trackName || title,
            artist: hit.artistName || artist || '',
            lyrics: hit.plainLyrics.trim(),
            source: 'lrclib',
        }
    }

    /**
     * Fetch lyrics from lyrics.ovh API
     * Free API, no authentication required
     */
    private async fetchFromLyricsOvh(
        title: string,
        artist?: string,
    ): Promise<LyricsResult | null> {
        if (!artist) return null

        const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`

        const response = await fetch(url, {
            signal: AbortSignal.timeout(LyricsService.TIMEOUT),
            headers: {
                'User-Agent': 'Lucky/1.0',
            },
        })
        if (response.status === 404) {
            return null // Not found, try next source
        }
        if (!response.ok) {
            throw new Error(`lyrics.ovh responded with ${response.status}`)
        }

        const data = (await response.json()) as { lyrics?: string } | null
        if (data && data.lyrics) {
            return {
                title,
                artist,
                lyrics: data.lyrics.trim(),
                source: 'lyrics.ovh',
            }
        }

        return null
    }

    /**
     * Clean search query by removing common suffixes and special characters
     */
    private cleanSearchQuery(query: string): string {
        const stripped = stripBracketedAnnotations(query)
        // Cut at the first common suffix (exec + slice, since `.*$` is ReDoS-prone)
        const suffix =
            /-\s*(?:official|audio|video|lyric|music|mv|hd|4k)/i.exec(stripped)
        return (
            (suffix ? stripped.slice(0, suffix.index) : stripped)
                // Remove special characters but keep spaces and hyphens
                .replace(/[^\w\s-]/g, '')
                .replace(/\s+/g, ' ')
                .trim()
        )
    }

    /**
     * Split lyrics into chunks that fit Discord's message limit (2000 chars)
     * Tries to split at paragraph breaks for better readability
     */
    splitLyrics(lyrics: string, maxLength: number = 1900): string[] {
        if (lyrics.length <= maxLength) {
            return [lyrics]
        }

        const chunks: string[] = []
        const paragraphs = lyrics.split('\n\n')
        let currentChunk = ''

        for (const paragraph of paragraphs) {
            // If single paragraph is too long, split by lines
            if (paragraph.length > maxLength) {
                if (currentChunk) {
                    chunks.push(currentChunk.trim())
                    currentChunk = ''
                }

                const lines = paragraph.split('\n')
                for (const line of lines) {
                    if ((currentChunk + '\n' + line).length > maxLength) {
                        if (currentChunk) {
                            chunks.push(currentChunk.trim())
                        }
                        currentChunk = line
                    } else {
                        currentChunk += (currentChunk ? '\n' : '') + line
                    }
                }
            } else {
                // Try to add paragraph to current chunk
                if ((currentChunk + '\n\n' + paragraph).length > maxLength) {
                    chunks.push(currentChunk.trim())
                    currentChunk = paragraph
                } else {
                    currentChunk += (currentChunk ? '\n\n' : '') + paragraph
                }
            }
        }

        if (currentChunk) {
            chunks.push(currentChunk.trim())
        }

        return chunks
    }
}

export const lyricsService = new LyricsService()
