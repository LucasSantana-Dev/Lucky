/**
 * Shared noise-stripping + query-cleaning helpers for music search.
 *
 * Used by:
 * - autoplay / seed candidate search (services/musicManagement/queueManipulation.ts)
 * - SoundCloud bridge in the YoutubeiExtractor (playerFactory.ts)
 * - last.fm scrobble normalization (lastfm/*)
 *
 * The goal is to strip YouTube-style noise ("(Official Video)", "[Download]",
 * uploader-channel junk like "- Topic", feat./ft., trailing tags) so downstream
 * searches find the actual track, not the uploader's decorated listing.
 *
 * Simple word/phrase noise terms live in noiseTerms.json so they can be
 * extended without touching regex logic.
 */

import noiseTerms from './noiseTerms.json' with { type: 'json' }

function escapeRegex(s: string): string {
    return s.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function termInner(term: string): string {
    return escapeRegex(term).replaceAll(/\s+/g, '\\s{0,3}')
}

type TermPattern = 'word' | 'paren' | 'bracket' | 'suffix'

function buildTermRe(term: string, type: TermPattern): RegExp {
    const inner = termInner(term)
    switch (type) {
        case 'paren':
            return new RegExp(`\\(${inner}[^)]*\\)`, 'gi') // NOSONAR
        case 'bracket':
            return new RegExp(`\\[${inner}[^\\]]*\\]`, 'gi') // NOSONAR
        case 'suffix':
            return new RegExp(
                `^${inner}(?:\\s{0,3}(?:version|edit|mix))?$`,
                'i',
            ) // NOSONAR
        default:
            return new RegExp(`\\b${inner}\\b`, 'gi') // NOSONAR
    }
}

const DYNAMIC_NOISE_PATTERNS: RegExp[] = [
    ...noiseTerms.versionVariants.flatMap((t) => [
        buildTermRe(t, 'paren'),
        buildTermRe(t, 'bracket'),
    ]),
    // Ambiguous words that are also real title words ("La Letra"): only
    // stripped when wrapped as a tag, e.g. "[Letra]" or "(Legenda)".
    ...noiseTerms.taggedOnlyNoise.flatMap((t) => [
        buildTermRe(t, 'paren'),
        buildTermRe(t, 'bracket'),
    ]),
    ...noiseTerms.bareTitleNoise.map((t) => buildTermRe(t, 'word')),
]

// prettier-ignore
const DYNAMIC_VERSION_KEYWORD_RE = new RegExp(`\\b(?:${noiseTerms.versionVariants.map(termInner).join('|')})\\b`, 'i') // NOSONAR

// One alternation per bracket kind, compiled once. hasVersionMarker used to
// build 2 RegExp per version variant on every call (58 per call), and the
// autoplay duplicate check calls it thousands of times per refill.
const VERSION_VARIANT_ALTERNATION = noiseTerms.versionVariants
    .map(termInner)
    .join('|')
const PAREN_VERSION_MARKER_RE = new RegExp(
    `\\((?:${VERSION_VARIANT_ALTERNATION})[^)]*\\)`,
    'i',
) // NOSONAR
const BRACKET_VERSION_MARKER_RE = new RegExp(
    `\\[(?:${VERSION_VARIANT_ALTERNATION})[^\\]]*\\]`,
    'i',
) // NOSONAR

const DYNAMIC_HYPHENATED_SUFFIXES: RegExp[] = noiseTerms.versionVariants.map(
    (t) => buildTermRe(t, 'suffix'),
)

const NOISE_PATTERNS: readonly RegExp[] = [
    // Korean/CJK parenthetical duplicates: "(뱅뱅뱅)" when title already has English equivalent
    /\([^\x00-\x7F]+\)/g,
    /\[[^\x00-\x7F]+\]/g,

    // Parenthetical / bracketed decorators. Order matters: longer phrases
    // like "(Official Music Video)" must be tried before the bare "(Official)"
    // fallback so they're stripped atomically rather than leaving "(Music Video)".
    /\(official\s{0,3}music\s{0,3}video\)/gi,
    /\(official\s{0,3}video\)/gi,
    /\(official\s{0,3}audio\)/gi,
    /\(official\s{0,3}lyric[s]?\s{0,3}video\)/gi,
    /\(official\)/gi,
    /\(lyrics?\s{0,3}video\)/gi,
    /\(lyrics?\)/gi,
    /\(audio\)/gi,
    /\(music\s{0,3}video\)/gi,
    /\(visualizer\)/gi,
    /\(hd\)/gi,
    /\(4k\)/gi,
    /\(remaster(?:ed)?\s{0,3}\d{0,4}\)/gi,
    /\(remaster(?:ed)?\)/gi,
    // Deezer and Spotify put the year first: "(2007 Remaster)", "(2004
    // Digital Remaster)", "[2015 Remastered Version]".
    /[([]\d{4}\s(?:digital\s)?remaster(?:ed)?(?:\sversion)?[)\]]/gi,
    /\(extended(?:\s{0,3}mix)?\)/gi,
    /\(radio\s{0,3}edit\)/gi,
    /\[official\s{0,3}music\s{0,3}video\]/gi,
    /\[official\s{0,3}video\]/gi,
    /\[official\s{0,3}audio\]/gi,
    /\[official\]/gi,
    /\[lyrics?\s{0,3}video\]/gi,
    /\[lyrics?\]/gi,
    /\[audio\]/gi,
    /\[music\s{0,3}video\]/gi,
    /\[visualizer\]/gi,
    /\[hd\]/gi,
    /\[4k\]/gi,
    /\[remaster(?:ed)?\s{0,3}\d{0,4}\]/gi,
    /\[remaster(?:ed)?\]/gi,
    /\[download\]/gi,
    /\[free\s{0,3}download\]/gi,

    // Version variants with richer context (live at venue, etc.) — kept here
    // because they go beyond a simple \bterm\b match.
    /\(live(?:\s{0,3}(?:version|session|performance|at\s[^)]+))?\)/gi,
    /\[live(?:\s{0,3}(?:version|session|performance|at\s[^\]]+))?\]/gi,

    // Bare decorators that weren't wrapped in brackets
    /\bofficial\s{0,3}music\s{0,3}video\b/gi,
    /\bofficial\s{0,3}video\b/gi,
    /\bofficial\s{0,3}audio\b/gi,
    /\bofficial\s{0,3}lyric[s]?\s{0,3}video\b/gi,
    /\blyrics?\s{0,3}video\b/gi,
    /\bmusic\s{0,3}video\b/gi,
    /\bvisualizer\b/gi,

    // Featuring credit as the last dash segment: "Stay The Night - Featuring
    // Hayley Williams Of Paramore". Left in, it counted as song title words
    // and the broad search looked for the guest instead of the song.
    /\s[-\u2013\u2014]\s{1,3}(?:feat\.?|ft\.?|featuring)\s[^()[\]\u2013\u2014-]*$/gi,

    // Featuring prefixes (leave the featured artist name in place; only strip the noise word)
    /\bft\.?\s+/gi,
    /\bfeat\.?\s+/gi,

    // Fan-upload / concert / public-cover prefixes (bracket-wrapped context tags)
    /\[k-?pop\s+in\s+public[^\]]*\]/gi,
    /\[kpop\s+in\s+public[^\]]*\]/gi,
    /\[dance\s+cover[^\]]*\]/gi,
    /\[fancam[^\]]*\]/gi,
    /\[mpd[^\]]*\]/gi,
    /\[color\s+coded[^\]]*\]/gi,
    /\[color-coded[^\]]*\]/gi,
    /\[(?:4k|hd|uhd)[\s\d+fps[^\]]*\]/gi,
    /\[(?:full\s+)?(?:perf|performance)[^\]]*\]/gi,
    /\[stage\s+mix[^\]]*\]/gi,
    /\[multi[^\]]*\]/gi,
    /\bm\.?v\.?\b/gi,

    // YouTube auto-generated "Topic" channel suffix
    /\s{0,3}-\s{0,3}topic\b/gi,

    // Director and producer credits (#3337): "(Dir. X)", "[Prod.X]",
    // "( PROD.EF)", "[prod biffe]", "(Directed by X)". Left in, they become
    // part of the song key and the duplicate check misses the same song.
    /[([]\s{0,3}(?:dir[.:]|directed\s+by\b|prod\b|produced\s+by\b)[^)\]]*[)\]]/gi,
    // The same credits trailing outside brackets: "... Dir. Thiago Veiga",
    // with the dash before them ("Song - Dir. X"). The dot or colon keeps
    // words like "Dirty" or "Productivity".
    /\s(?:[-–—]\s+)?(?:dir[.:]|directed\s+by\b|prod[.:]|prod(?:uced)?\s+by\b).*$/gi,

    // Brazilian/Portuguese YouTube title noise
    /#\S+/g,
    /\(tradu[çc][aã]o[^)]*\)/gi,
    /\[tradu[çc][aã]o[^\]]*\]/gi,
    /\btradu[çc][aã]o\b/gi,
    /\(clipe\s+oficial[^)]*\)/gi,
    /\[clipe\s+oficial[^\]]*\]/gi,

    // Brazilian version qualifiers inside brackets
    /\(vers[aã]o\s{0,3}[^)]*\)/gi,
    /\[vers[aã]o\s{0,3}[^\]]*\]/gi,
    /\(ao\s{0,3}vivo[^)]*\)/gi,
    /\[ao\s{0,3}vivo[^\]]*\]/gi,
    /\(ac[uú]stico[^)]*\)/gi,
    /\[ac[uú]stico[^\]]*\]/gi,

    // Tribute / homage tags (e.g. "(Tributo ao Batman)")
    /\(tributo[^)]*\)/gi,
    /\[tributo[^\]]*\]/gi,
    /\(homenagem[^)]*\)/gi,
    /\[homenagem[^\]]*\]/gi,

    // Duration annotations in parentheses: "(07:05:14)" — looped/extended YouTube uploads
    /\(\d{1,2}:\d{2}:\d{2}\)/g,

    // Dynamic patterns built from noiseTerms.json at module init
    ...DYNAMIC_NOISE_PATTERNS,
]

const HYPHENATED_VERSION_SUFFIXES: RegExp[] = [
    /^(?:\d{4}\s+)?remaster(?:ed)?(?:\s+(?:version|\d{4}))?(?:\s+\d{4})?$/i,
    /^official\s+(?:audio|video|music\s+video)$/i,
    /^original$/i,
    /^(?:19|20)\d{2}$/,
    // Brazilian/Portuguese version descriptors after " - "
    /^vers[aã]o/i,
    /^ao\s+vivo/i,
    /^forr[oó]/i,
    /^ac[uú]stico/i,
    // Dynamic entries built from noiseTerms.json versionVariants
    ...DYNAMIC_HYPHENATED_SUFFIXES,
]

const VERSION_KEYWORD_RE = DYNAMIC_VERSION_KEYWORD_RE

/**
 * Channels whose uploads are almost always mislabeled or compilation garbage.
 * If a resolved YouTube track's author matches one of these exactly, the title
 * is probably a bad search result and the caller should treat it as noise.
 */
const SPAM_CHANNEL_AUTHORS: readonly string[] = [
    'best songs',
    'best music',
    'free music',
    'free download',
    'ncs',
    'no copyright sounds',
]

/**
 * Clean a raw title string. Used on its own for search-by-title flows and
 * composed via `cleanSearchQuery` for search-with-artist flows.
 */
export function cleanTitle(title: string): string {
    let cleaned = title
    for (const pattern of NOISE_PATTERNS) {
        cleaned = cleaned.replaceAll(pattern, ' ')
    }
    // Strip hyphenated version suffixes: "Song – 2011 Remaster", "Song - Live", etc.
    // lastIndexOf, not indexOf: a version marker is the final segment ("A - B - Live"),
    // so anchoring on the first separator would slice off "B - Live" and never match it
    // against an anchored suffix. Uses HYPHENATED_VERSION_SUFFIXES directly instead of
    // isVersionSuffix() to avoid matching version words in real song titles (e.g. "Live
    // Wire"); see issue #2312 and the hasVersionMarker fix in PR #2265.
    for (const sep of [' – ', ' - ', ' — ']) {
        const idx = cleaned.lastIndexOf(sep)
        if (idx > 0) {
            const suffix = cleaned.slice(idx + sep.length).trim()
            if (HYPHENATED_VERSION_SUFFIXES.some((re) => re.test(suffix))) {
                cleaned = cleaned.slice(0, idx)
                break
            }
        }
    }

    // Drop empty parenthesis/bracket pairs left behind by the strips above.
    cleaned = cleaned
        .replaceAll(/\(\s{0,3}\)/g, ' ')
        .replaceAll(/\[\s{0,3}\]/g, ' ')
        // Collapse bar/pipe separators — they rarely hold meaningful info
        // post-cleanup ("Song | Movie OST" → "Song OST").
        .replaceAll(/\s{0,3}\|\s{0,3}/g, ' ')
        // Collapse repeated dashes introduced by earlier strips.
        .replaceAll(/\s{0,3}-\s{0,3}-\s{0,3}/g, ' - ')
        .replaceAll(/\s{2,}/g, ' ')
        .trim()
    return cleaned
}

/**
 * Clean an author string. Mostly this trims whitespace and drops "- Topic" if
 * the cleaner missed it earlier, but it also drops `VEVO` corporate suffixes.
 */
export function cleanAuthor(author: string): string {
    return (
        author
            .replaceAll(/\s{0,3}-\s{0,3}topic\b/gi, '')
            // Strip VEVO only as a channel prefix or suffix, glued or not:
            // "QueenVEVO" → "Queen", "Queen VEVO" → "Queen", "VEVO Queen" →
            // "Queen". A VEVO inside a name ("The Vevo Band") stays.
            .replace(/vevo$/i, '')
            .replace(/^vevo\s{1,3}/i, '')
            .replaceAll(/\s{2,}/g, ' ')
            .trim()
    )
}

/**
 * Build a cleaned `${title} ${author}` search query for downstream providers.
 * Empty-tolerant: if either field is blank after cleaning, returns the other
 * field alone rather than emitting a stray trailing/leading space.
 */
export function cleanSearchQuery(title: string, author: string): string {
    const cleanedTitle = cleanTitle(title)
    const cleanedAuthor = cleanAuthor(author)
    if (!cleanedTitle && !cleanedAuthor) return ''
    if (!cleanedAuthor) return cleanedTitle
    if (!cleanedTitle) return cleanedAuthor
    return `${cleanedTitle} ${cleanedAuthor}`.trim()
}

// A release suffix after the dash: Spotify writes "Song - Live at X",
// "Song - 2011 Remaster", "Song - From \"Film\" / Soundtrack Version" and
// never puts the artist there. Tested against the right side up to its first
// inner dash, so a song title like "Live Forever" or "Club Mix" stays a song.
const RELEASE_TAG_PATTERNS: readonly RegExp[] = [
    /^from ["“'(]/i,
    /^live (?:at|in|from)\b/i,
    /^live$/i,
    /^(?:ao|en) vivo\b/i,
    /^(?:\d{4} )?remaster(?:ed)?\b/i,
    /^(?:soundtrack|acoustic|instrumental|commentary|demo|mono)\b/i,
    /^karaok/i,
    /^coment[aá]rio\b/i,
    /^(?:bonus track|radio edit)\b/i,
    /\bversion$/i,
    /\bremaster(?:ed)?(?: \d{4})?$/i,
    // Japanese releases tag the take as "Piano ver.", "EXPO Ver.", "album
    // ver.", "TV Size" or "self cover" (Wiggler, 4/12): without these the
    // broad query searched "TV Size <artist>" instead of the song.
    /\bver\.?$/i,
    /\b(?:tv|full|short|movie|game) size$/i,
    /\bself cover$/i,
]

function isReleaseSuffix(text: string): boolean {
    const head = text.split(/\s[-–—]\s/, 1)[0]?.trim() ?? ''
    return RELEASE_TAG_PATTERNS.some((pattern) => pattern.test(head))
}

/**
 * Extract the song-title core from a YouTube-style "Artist - Song" title.
 * Uses the author field to determine which side of the separator is the artist
 * (handles both "Artist - Song" and inverted "Song - Artist" formats).
 * Strips secondary separators from the core (e.g. "Halo - VERSÃO FORROZINHO" → "Halo").
 * Returns null when no separator is found in the cleaned title.
 */
export function extractSongCore(title: string, author?: string): string | null {
    const cleaned = cleanTitle(title)
    for (const sep of [' - ', ' – ', ' — ']) {
        const idx = cleaned.indexOf(sep)
        if (idx < 2 || idx > 60) continue
        const left = cleaned.slice(0, idx).trim()
        if (/[()[\]]/.test(left)) continue
        const right = cleaned.slice(idx + sep.length).trim()
        if (left.length < 2 || right.length < 2) continue

        let songPart: string
        if (author) {
            const norm = (s: string) =>
                s.toLowerCase().replaceAll(/[^a-z0-9]+/g, '')
            const authNorm = norm(cleanAuthor(author))
            const overlaps = (a: string, b: string) =>
                a.length >= 3 &&
                b.length >= 3 &&
                (a.includes(b.slice(0, 4)) || b.includes(a.slice(0, 4)))
            if (overlaps(authNorm, norm(left))) {
                songPart = right
            } else if (overlaps(authNorm, norm(right))) {
                songPart = left
            } else {
                songPart = isReleaseSuffix(right) ? left : right
            }
        } else {
            songPart = isReleaseSuffix(right) ? left : right
        }

        const firstParen = Math.min(
            ...[songPart.indexOf('('), songPart.indexOf('[')].filter(
                (i) => i >= 0,
            ),
            songPart.length,
        )
        const bareRegion = songPart.slice(0, firstParen)
        for (const innerSep of [' - ', ' – ', ' — ']) {
            const innerIdx = bareRegion.indexOf(innerSep)
            if (innerIdx > 0) {
                songPart = songPart.slice(0, innerIdx).trim()
                break
            }
        }

        return songPart.length >= 2 ? songPart : null
    }
    return null
}

const FEATURING_TAIL_RE = /\s(?:feat\.?|ft\.?|featuring)\s.*$/i
const SEPARATOR_RE = /\s[-–—]\s/

// Keeps combining marks (\p{M}): in Devanagari "कु" and "क" are different words.
function songKey(value: string): string {
    return value
        .normalize('NFKC')
        .toLowerCase()
        .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, '')
}

// Song and artist as one key, order-free, so a fan upload "Beat It - Michael
// Jackson" matches Michael Jackson's own "Beat It" without ever keying on
// "michaeljackson" alone. "+" never appears in a songKey.
function songArtistPair(song: string, artist: string): string {
    return [song, artist].sort((a, b) => a.localeCompare(b)).join('+')
}

/**
 * Keys that identify the song itself, whatever the upload: "SZA - Kill Bill
 * (SOS Tour Recap)", "Kill Bill" and "Kill Bill (Cover)" all give "killbill".
 * Drops everything in brackets, anything after "|", a "feat./ft." tail on
 * either half and the version suffixes cleanTitle knows ("- Edit",
 * "- Remastered"). When the song is known, returns it plus its song+artist
 * pair. When neither half of an "A - B" title matches the author (a fan
 * channel), the halves are not trusted alone: only the pair is returned, so
 * that channel's other uploads of the same artist stay distinct songs.
 */
export function songIdentityKeys(title: string, author?: string): string[] {
    const halves = songTitleHalves(title)
    const authorKey = author ? songKey(cleanAuthor(author)) : ''

    if (halves.length === 1) {
        const [song] = halves
        return authorKey.length >= 2
            ? [song, songArtistPair(song, authorKey)]
            : [song]
    }
    if (halves.length !== 2) return []

    const [left, right] = halves
    const isAuthor = (key: string) =>
        authorKey.length >= 2 &&
        (key.includes(authorKey) || authorKey.includes(key))
    if (isAuthor(left)) return [right, songArtistPair(right, left)]
    if (isAuthor(right)) return [left, songArtistPair(left, right)]
    return [songArtistPair(left, right)]
}

/**
 * The song keys of a title's halves: "Don't Stop Me Now - ...Revisited"
 * gives ["dontstopmenow", "revisited"], "Don't Stop Me Now (BBC)" gives
 * ["dontstopmenow"]. Brackets, a "|" tail, "feat./ft." credits and version
 * halves ("Edit", "Remastered 2011") are dropped. Which half is the song is
 * not decided here: with neither half the author it can be a fan channel's
 * "Artist - Song" or Spotify's "Song - Descriptor" (see songIdentityKeys).
 */
// songTitleHalves runs cleanTitle (dozens of regex passes) and the autoplay
// refill asks for the same few hundred titles on every track change. Bounded
// insertion-order cache; callers get a copy so they cannot mutate an entry.
const SONG_TITLE_HALVES_CACHE_MAX = 2000
const songTitleHalvesCache = new Map<string, string[]>()

export function songTitleHalves(title: string): string[] {
    const cached = songTitleHalvesCache.get(title)
    if (cached) return [...cached]
    const halves = computeSongTitleHalves(title)
    if (songTitleHalvesCache.size >= SONG_TITLE_HALVES_CACHE_MAX) {
        const oldest = songTitleHalvesCache.keys().next().value
        if (oldest !== undefined) songTitleHalvesCache.delete(oldest)
    }
    songTitleHalvesCache.set(title, halves)
    return [...halves]
}

function computeSongTitleHalves(title: string): string[] {
    // Per half and before cleanTitle (which rewrites "ft."), so a credit on
    // the artist half ("Drake ft. Jay-Z - Light Up") cannot eat the song half.
    const withoutCredits = (title.split('|')[0] ?? '')
        .replaceAll(/\([^)]*\)|\[[^\]]*\]/g, ' ') // NOSONAR S5852 - each class stops at its closing bracket, linear
        .split(SEPARATOR_RE)
        .map((part) => part.replace(FEATURING_TAIL_RE, ''))
        .join(' - ')
    const parts = cleanTitle(withoutCredits)
        .split(SEPARATOR_RE)
        .map((part) => part.trim())
        .filter(Boolean)
        .slice(0, 2)

    // A version descriptor ("Edit", "Live", "Remastered 2011") is not a song:
    // as a key it would match every other song carrying the same suffix.
    const isVersionHalf = (part: string) =>
        /^edit$/i.test(part) || hasVersionMarker(`x - ${part}`)
    return (
        parts.length === 2 && parts.some(isVersionHalf)
            ? parts.filter((part) => !isVersionHalf(part))
            : parts
    )
        .map(songKey)
        .filter((key) => key.length >= 2)
}

/**
 * Split a YouTube-style "Artist - Song" title into artist and song, for
 * lookups that need the real artist when the track's author is the uploading
 * channel ("MoonWalker777"). Same side rules as `extractSongCore`, so the
 * inverted "Song - Artist" form works too. Returns null when the title has
 * no usable separator.
 */
export function splitArtistAndSong(
    title: string,
    author?: string,
): { artist: string; song: string } | null {
    // Featured artists go first: cleanTitle drops only the "ft." word and
    // would leave "Beauty And A Beat Nicki Minaj", which Last.fm cannot match.
    const unfeatured = dropFeaturedTail(dropFeaturedGroups(title))
    const song = extractSongCore(unfeatured, author)
    if (!song) return null
    const cleaned = cleanTitle(unfeatured)
    for (const sep of [' - ', ' \u2013 ', ' \u2014 ']) {
        const idx = cleaned.indexOf(sep)
        if (idx < 2 || idx > 60) continue
        const left = cleaned.slice(0, idx).trim()
        if (/[()[\]]/.test(left)) continue
        const right = cleaned.slice(idx + sep.length).trim()
        // "Song - <release tag>" (Spotify) names no artist in the title:
        // the tag on the right is not one, so only the author can be.
        const releaseTagged = song === left && isReleaseSuffix(right)
        const fromTitle = right.startsWith(song) ? left : right
        const artist = releaseTagged ? cleanAuthor(author ?? '') : fromTitle
        if (artist.length < 2) return null
        // Upload decorations cleanTitle keeps ("Ben 1972 (4K Remastered)"):
        // Last.fm track names carry neither the tag nor the year.
        const bareSong = dropTrailingYear(cutAtBracket(song))
        return { artist, song: bareSong || song }
    }
    return null
}

// Index-based helpers below instead of regexes over the whole title: Sonar
// S8786 flags the lazy/backtracking forms, and titles are user input.
const FEAT_WORD = /^(?:feat|ft|featuring)\.? /i

function cutAtBracket(value: string): string {
    const idx = value.search(/[([]/)
    return (idx === -1 ? value : value.slice(0, idx)).trim()
}

function dropTrailingYear(value: string): string {
    const year = value.slice(-4)
    const before = value.at(-5)
    return /^(?:19|20)\d{2}$/.test(year) && before?.trim() === ''
        ? value.slice(0, -4).trim()
        : value
}

// "(feat. X)" / "[ft. X]" anywhere in the title.
function dropFeaturedGroups(title: string): string {
    let out = ''
    let i = 0
    while (i < title.length) {
        const ch = title[i]
        const close = ch === '(' ? ')' : ch === '[' ? ']' : ''
        const end = close ? title.indexOf(close, i + 1) : -1
        if (end !== -1 && FEAT_WORD.test(title.slice(i + 1, end).trimStart())) {
            out = out.trimEnd()
            i = end + 1
            continue
        }
        out += ch
        i++
    }
    return out
}

// Bare " ft. X" runs until the next dash separator, bracket or the end.
function dropFeaturedTail(title: string): string {
    const lower = title.toLowerCase()
    for (let i = lower.indexOf(' '); i !== -1; i = lower.indexOf(' ', i + 1)) {
        if (!FEAT_WORD.test(lower.slice(i + 1, i + 13))) continue
        const rest = title.slice(i + 1)
        const stops = [
            rest.search(/ [-\u2013\u2014] /),
            rest.search(/[([]/),
        ].filter((n) => n !== -1)
        const end = stops.length ? i + 1 + Math.min(...stops) : title.length
        return dropFeaturedTail(title.slice(0, i) + title.slice(end))
    }
    return title
}

/**
 * True if a search query asks for a version variant (remix, acoustic, live,
 * etc.) by name. Unlike `hasVersionMarker`, this matches bare words — a typed
 * query has no parentheses/brackets to be structured in, and false positives
 * here (an artist/song name that happens to contain a version word) just
 * skip an optional demotion rather than wrongly filtering a real result.
 */
export function queryRequestsVersion(query: string): boolean {
    return VERSION_KEYWORD_RE.test(query)
}

/**
 * True if the text contains an unofficial-version marker (remix, sped up,
 * acoustic, cover, radio edit, etc. — the same `versionVariants` list used to
 * strip search-query noise). Callers use this to tell a search result apart
 * from the original release when the query asking for it carries no such
 * marker itself (#2133).
 *
 * For title/result detection, detects markers only in structured positions
 * (parentheses/brackets/hyphenated suffix) to avoid false positives with
 * words like "clean", "live", or "cover" that commonly appear naturally in
 * song titles. Callers checking the *query* itself should use
 * `queryRequestsVersion` instead — a typed query has no structured position
 * to carry the marker in.
 */
export function hasVersionMarker(text: string): boolean {
    // Check for markers in structured positions: parentheses, brackets, and
    // hyphenated suffixes ("Song - Acoustic"). This avoids matching words
    // like "Live Wire", "The Cover of Rolling Stone", or "Clean" when
    // they're part of the actual song/artist name.
    if (
        PAREN_VERSION_MARKER_RE.test(text) ||
        BRACKET_VERSION_MARKER_RE.test(text)
    ) {
        return true
    }
    for (const sep of [' – ', ' - ', ' — ']) {
        // lastIndexOf, not indexOf: a version marker is the final segment
        // ("A - B - Live"), so anchoring on the first separator would slice
        // off "B - Live" and never match it against an anchored suffix.
        const idx = text.lastIndexOf(sep)
        if (idx <= 0) continue
        const suffix = text.slice(idx + sep.length).trim()
        // Direct anchored-suffix check, not isVersionSuffix(): that helper's
        // keyword fallback matches version words anywhere in the suffix
        // (e.g. "live" inside "Live Wire"), which is exactly the false
        // positive this function's own docstring promises to avoid.
        if (HYPHENATED_VERSION_SUFFIXES.some((re) => re.test(suffix))) {
            return true
        }
    }
    return false
}

/**
 * True if the author is a known noise/compilation channel.
 * Callers can use this to invalidate a match and trigger a retry with a
 * cleaner query, or to skip the result entirely.
 */
export function isSpamChannel(author: string): boolean {
    const normalized = author.trim().toLowerCase()
    if (!normalized) return false
    return SPAM_CHANNEL_AUTHORS.some(
        (spam) => normalized === spam || normalized.includes(spam),
    )
}
