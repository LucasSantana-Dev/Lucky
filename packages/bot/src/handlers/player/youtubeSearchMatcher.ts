import type { YtSearchCandidate } from './ytdlpProcess'

// Same validation idea as soundcloudMatcher.findMatchingSoundCloudResult: the
// first YouTube hit for a Spotify track is often a radio rip, a DJ upload or
// a live version, so every hit has to match the title, the duration and carry
// no version marker the Spotify track itself lacks before it is played.

export type YouTubeMatchTarget = {
    // Cleaned Spotify title and credits, as used for the search query.
    title: string
    author: string
    // Raw Spotify title: cleanTitle strips "(Ao Vivo)" and similar, which
    // decides whether a live/remix candidate is the right version.
    sourceTitle: string
    duration?: string
}

export type ScoredYouTubeCandidate = YtSearchCandidate & {
    score: number
    // Taken from the artist's own channel past the normal length gate,
    // because no hit matched the Spotify length (see LENGTH_RELAXED_*).
    lengthRelaxed?: boolean
}

export type RejectedYouTubeCandidate = {
    id: string
    title: string
    channel: string
    durationSec: number | null
    reason: 'title' | 'duration' | 'marker' | 'channel' | 'artist'
}

const TITLE_MATCH_THRESHOLD = 0.75
// A title in another script ("青のすみか" uploaded as "Where Our Blue Is")
// only passes on the artist's own channel and this close in length.
const TRANSLATED_TITLE_MAX_DELTA_SEC = 8
// The same title in another script on any channel ("Law Qalbi" uploaded as
// "قائد حلمي - لو قلبي" by a label, LUCKY-7H): no word and no artist can be
// compared, so the length is the only evidence. Spotify and YouTube copies of
// one master differ by a second or two of encoder padding; an edit, a live
// take or another song of the same length rarely lands this close.
const CROSS_SCRIPT_MAX_DELTA_SEC = 2
// Below this many letters a one-letter change is usually another word
// ("Halo" / "Hale"), so a short word must match exactly.
const RESPELLED_WORD_MIN_LENGTH = 5
const FAN_CHANNEL_MARKERS = [
    'fan',
    'fans',
    'fanclub',
    'clips',
    'lyrics',
    'cover',
    'covers',
    'nightcore',
    'reaction',
    'reacts',
    'archive',
    'subs',
    'translations',
]
// Tighter than SoundCloud's 30 s: Spotify and YouTube "- Topic" durations
// agree within a few seconds, and the 2026-10-14 report had a different
// recording of the same song exactly 30 s off.
const MAX_DURATION_DELTA_SEC = 20
// Last resort when every hit failed only on length: the artist's own upload
// of the same title is the album or video cut of the song Spotify lists as a
// single edit ("Alive And Kicking" 4:49 on Spotify, 5:27 on Simple Minds'
// channel; The Stupendium's videos run 30 to 40 s longer). Before this the
// song was skipped as "all stages exhausted" (Lucky and Wiggler, 6/12).
// Capped so a medley, an extended mix or a video with long skits still fails.
const LENGTH_RELAXED_MAX_DELTA_SEC = 45
const LENGTH_RELAXED_MAX_RATIO = 0.2

// Markers of a different recording or a non-music upload. Only counted in a
// tag of the title (see versionMarkers); a marker the Spotify title also tags
// is allowed ("Ao Vivo" track), and so is one in the credits ("DJ Snake").
const VERSION_MARKERS = [
    'ao vivo',
    'en vivo',
    'live',
    'unplugged',
    'session',
    'sessions',
    'concert',
    'tiny desk',
    'cover',
    'karaoke',
    'remix',
    'mix',
    'megamix',
    'dj',
    'radio',
    'vinheta',
    'playback',
    'instrumental',
    'acustico',
    'acoustic',
    'sped up',
    'slowed',
    'reverb',
    'nightcore',
    '8d',
]
// Channels that rebroadcast music: radio stations, DJ and karaoke channels.
const CHANNEL_MARKERS = ['radio', 'fm', 'dj', 'karaoke']
// Channels that post live sessions ("World Cafe and Julia Jacklin", 1/12):
// fine when the Spotify title asks for a live take.
const LIVE_CHANNEL_MARKERS = [
    'kexp',
    'world cafe',
    'npr music',
    'tiny desk',
    'audiotree',
    'sofar sounds',
    'colors',
]
const LIVE_REQUEST_MARKERS = new Set([
    'ao vivo',
    'en vivo',
    'live',
    'unplugged',
    'session',
    'sessions',
    'concert',
    'tiny desk',
])

// Folds accents and case but keeps every script's letters and digits, so
// Japanese, Korean or Cyrillic titles can still pass the title gate.
// "\u00d7" is a symbol, not a letter: "4\u00d74\u00d7U" is uploaded as "4x4xU".
function normalize(value: string): string {
    return value
        .replaceAll('\u00d7', 'x')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
}

function words(value: string): string[] {
    return normalize(value).split(' ').filter(Boolean)
}

function hasPhrase(normalized: string, phrase: string): boolean {
    return ` ${normalized} `.includes(` ${phrase} `)
}

function parseDurationSec(duration?: string): number | null {
    if (!duration) return null
    const parts = duration.split(':').map(Number)
    if (parts.length < 2 || parts.length > 3 || parts.some(Number.isNaN)) {
        return null
    }
    const total = parts.reduce((sum, part) => sum * 60 + part, 0)
    return total > 0 ? total : null
}

// Scripts written without spaces between words: a YouTube title glues the
// song to the artist or to brackets ("さユり酸欠少女", "x平凡な僕"), so a
// token of two or more characters in one of them counts when it appears
// anywhere in the title (a single character would match almost anything).
const UNSPACED_SCRIPT_RE =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

// A letter outside the Latin script: Japanese, Korean, Cyrillic, Greek...
const NON_LATIN_LETTER_RE = /(?!\p{Script=Latin})\p{L}/u

function hasNonLatinLetter(value: string): boolean {
    return NON_LATIN_LETTER_RE.test(value)
}

function hasLatinLetter(value: string): boolean {
    return /\p{Script=Latin}/u.test(value)
}

function tokenScore(tokens: string[], candidateNorm: string): number {
    if (tokens.length === 0) return 0
    const candidateWords = new Set(candidateNorm.split(' '))
    const compact = candidateNorm.replaceAll(' ', '')
    const hit = (t: string) =>
        candidateWords.has(t) ||
        (t.length >= 2 && UNSPACED_SCRIPT_RE.test(t) && compact.includes(t))
    return tokens.filter(hit).length / tokens.length
}

// Not split on "&": it is part of duo names such as "Simon & Garfunkel".
function creditedArtists(author: string): string[] {
    return author
        .split(/,|;|\bfeat\.?\s|\bft\.?\s/i)
        .map((name) => normalize(name))
        .filter(Boolean)
}

const TAG_RE = /\(([^)]*)\)|\[([^\]]*)\]/g // NOSONAR: S8786, video and track titles are ~100 chars, backtracking is bounded
const TITLE_SEPARATORS = [' - ', ' | ', ' \u2013 ', ' \u2014 ']

// Version markers a title carries as a tag: inside "(...)" or "[...]", or as
// the whole last " - " segment ("Song - Live", "Song - Remix Version"). A
// bare word is part of the song name ("Live Forever", "Radio Ga Ga").
// `phraseSuffix` reads that segment by phrase instead: Spotify titles put the
// version there ("Song - Nirso Remix", "Song - Live at Wembley"), while on a
// YouTube title it is often the song name ("Artist - Live Forever").
function versionMarkers(title: string, phraseSuffix = false): string[] {
    const tags = [...title.matchAll(TAG_RE)].map((m) =>
        normalize(m[1] ?? m[2] ?? ''),
    )
    const untagged = title.replace(TAG_RE, ' ')
    const cut = Math.max(
        ...TITLE_SEPARATORS.map((s) => untagged.lastIndexOf(s)),
    )
    const suffix = cut > 0 ? normalize(untagged.slice(cut + 3)) : ''
    // Phrase mode keeps a trailing "Mix" ("Song - DJ Mix" requests "mix").
    const matchesSuffix = (m: string) =>
        phraseSuffix
            ? hasPhrase(suffix, m)
            : suffix.replace(
                  / (version|edit|mix|session|sessions|performance|concert)$/,
                  '',
              ) === m
    return VERSION_MARKERS.filter(
        (m) => matchesSuffix(m) || tags.some((tag) => hasPhrase(tag, m)),
    )
}

/**
 * The version words a Spotify title asks for ("Duvet - Acoustic" asks for
 * "acoustic"), without a marker another one already contains ("remix" covers
 * "mix"). cleanTitle strips them from search queries (#3276).
 */
export function requestedVersionMarkers(sourceTitle: string): string[] {
    const markers = versionMarkers(sourceTitle, true)
    return markers.filter(
        (m) => !markers.some((other) => other !== m && hasPhrase(other, m)),
    )
}

/**
 * The requested version words a search query lacks, matched as whole words
 * with accents folded: "Deliver Me - Live" still needs "live", and
 * "acústico" in the query already counts as "acustico".
 */
export function missingVersionMarkers(
    sourceTitle: string,
    query: string,
): string[] {
    const queryNorm = normalize(query)
    return requestedVersionMarkers(sourceTitle).filter(
        (m) => !hasPhrase(queryNorm, m),
    )
}

type MatchContext = {
    gateTitle: string
    gateTokens: string[]
    // Words after the last ":" of a title in "Series: Song" form ("Atlas:
    // Two" is uploaded as "Two"); empty when the title has no such part.
    subtitleTokens: string[]
    // Words before the first " / " of a title that joins two songs ("Oitavo
    // Anjo / Porque...", uploaded as "Oitavo Anjo"); empty without one.
    leadTokens: string[]
    // Words of a title with masked letters ("Bull***t"), each "*" standing
    // for one letter; null when nothing is masked.
    maskedWords: string[] | null
    // Latin-only gate title without spaces, folded (see isRespacedTitle);
    // empty when the title has letters of another script.
    gateCompact: string
    fullTokens: string[]
    requested: string
    requestedMarkers: string[]
    artists: string[]
    trackSec: number | null
}

function buildContext(target: YouTubeMatchTarget): MatchContext {
    // Gate on the title without its parentheticals: "Song (feat. X)" is
    // often uploaded as plain "Song". The full title only adds to the score.
    const coreTitle = target.title.replace(TAG_RE, ' ').trim() || target.title
    const authorNorm = normalize(target.author)
    return {
        gateTitle: coreTitle,
        gateTokens: words(coreTitle),
        subtitleTokens: subtitleWords(coreTitle),
        leadTokens: leadWords(coreTitle),
        maskedWords: maskedTitleWords(coreTitle),
        gateCompact: hasNonLatinLetter(coreTitle)
            ? ''
            : foldWords(normalize(coreTitle)).join(''),
        fullTokens: words(target.title),
        requested: normalize(
            `${target.sourceTitle} ${target.title} ${target.author}`,
        ),
        requestedMarkers: [
            ...versionMarkers(target.sourceTitle, true),
            ...VERSION_MARKERS.filter((m) => hasPhrase(authorNorm, m)),
        ],
        artists: creditedArtists(target.author),
        trackSec: parseDurationSec(target.duration),
    }
}

function subtitleWords(coreTitle: string): string[] {
    const cut = coreTitle.lastIndexOf(':')
    if (cut <= 0) return []
    const before = words(coreTitle.slice(0, cut))
    const after = words(coreTitle.slice(cut + 1))
    return before.length && after.length ? after : []
}

function leadWords(coreTitle: string): string[] {
    const cut = coreTitle.indexOf(' / ')
    if (cut <= 0) return []
    return words(coreTitle.slice(cut + 3)).length
        ? words(coreTitle.slice(0, cut))
        : []
}

// Spotify censors some titles ("Bull***t", and the stored title may carry
// Discord's escape as "Bull\*\*\*t"), while the upload spells the word.
// Letters a masked title must keep for the mask to be trusted.
const MASKED_TITLE_MIN_LETTERS = 3

function maskedTitleWords(coreTitle: string): string[] | null {
    const unescaped = coreTitle.replaceAll('\\', '')
    if (!unescaped.includes('*')) return null
    const masked = unescaped
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}*]+/gu, ' ')
        .trim()
    const tokens = masked.split(' ').filter((t) => t.replaceAll('*', ''))
    // "S***" alone would match any word starting with "s": too loose.
    const literal = tokens.join('').replaceAll('*', '').length
    return literal < MASKED_TITLE_MIN_LETTERS ? null : tokens
}

// One letter per "*", so "bull***t" matches "bullshit" and not "bullet".
// Compared character by character instead of a RegExp built from the title.
function matchesMaskedWord(mask: string, word: string): boolean {
    const maskChars = [...mask]
    const wordChars = [...word]
    if (maskChars.length !== wordChars.length) return false
    return maskChars.every((c, i) =>
        c === '*' ? /\p{L}/u.test(wordChars[i]) : c === wordChars[i],
    )
}

function matchesMaskedTitle(mask: string[], titleNorm: string): boolean {
    const titleWords = titleNorm.split(' ').filter(Boolean)
    for (let start = 0; start + mask.length <= titleWords.length; start++) {
        if (mask.every((m, i) => matchesMaskedWord(m, titleWords[start + i]))) {
            return true
        }
    }
    return false
}

function durationDelta(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
): number | null {
    return ctx.trackSec !== null && candidate.durationSec !== null
        ? Math.abs(candidate.durationSec - ctx.trackSec)
        : null
}

// Romanized Japanese is spelled many ways for the same word: long vowels
// ("Ohayou" / "Ohayo", "Houkago" / "Ho-kago") and doubled vowels ("Mata
// Ashita"). Folding both sides the same way lets them compare equal.
// Fold one word at a time: across a word boundary "Mata Ashita" and "Mata
// Shita" would fold to the same letters.
function foldRomaji(word: string): string {
    return word.replaceAll('ou', 'o').replace(/([aeiou])\1+/g, '$1')
}

function foldWords(normalized: string): string[] {
    return normalized.split(' ').filter(Boolean).map(foldRomaji)
}

// Below this many letters an artist is compared unfolded only: "Lou" would
// fold to "lo" and match far too many channels.
const FOLDED_ARTIST_MIN_LENGTH = 5

function isArtistChannel(ctx: MatchContext, channel: string): boolean {
    // Compared without spaces so "LeciBrandaoVEVO" counts as the artist,
    // and folded so "Houkago Teatime - Topic" counts as "Ho-kago Tea Time".
    const channelNorm = normalize(channel)
    const channelCompact = channelNorm.replaceAll(' ', '')
    const channelFolded = foldWords(channelNorm).join('')
    return ctx.artists.some((a) => {
        const artist = a.replaceAll(' ', '')
        if (artist.length >= 2 && channelCompact.includes(artist)) return true
        const folded = foldWords(a).join('')
        return (
            folded.length >= FOLDED_ARTIST_MIN_LENGTH &&
            channelFolded.includes(folded)
        )
    })
}

// Minimum folded length for the respaced match: a short title ("Halo")
// would join up with too many unrelated words.
const RESPACED_TITLE_MIN_LENGTH = 6

// A romanized title split differently than on Spotify: "Kirakira Days" as
// "Kira Kira Days", "Tenshi Ni Furetayo!" as "Tenshi ni Fureta yo!",
// "Ohayo, Mata Ashita" as "Ohayou, Mata Ashita" (Palácio do Loló and
// Wiggler, 5/12). Passes when a run of whole words in the candidate joins up
// to the whole Spotify title, so "Halo" never matches "Halogen".
function isRespacedTitle(ctx: MatchContext, titleNorm: string): boolean {
    const target = ctx.gateCompact
    if (target.length < RESPACED_TITLE_MIN_LENGTH) return false
    const candidateWords = foldWords(titleNorm)
    for (let start = 0; start < candidateWords.length; start++) {
        let joined = ''
        for (let end = start; end < candidateWords.length; end++) {
            joined += candidateWords[end]
            if (joined === target) return true
            if (joined.length >= target.length) break
        }
    }
    return false
}

// The song uploaded under its title in another script: the Spotify title is
// Japanese and the official video is "Where Our Blue Is" (Wiggler, 5/12), or
// the Spotify title is romanized and the upload is in kana. Token overlap is
// zero there, so the title gate alone would reject the right video.
function isTranslatedTitleOnArtistChannel(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
): boolean {
    if (
        hasNonLatinLetter(ctx.gateTitle) === hasNonLatinLetter(candidate.title)
    ) {
        return false
    }
    if (!isArtistChannel(ctx, candidate.channel)) return false
    // "Tatsuya Kitani Fan Channel" names the artist too: words a fan,
    // clip or lyrics channel carries keep it on the title gate.
    const channelNorm = normalize(candidate.channel)
    if (FAN_CHANNEL_MARKERS.some((m) => hasPhrase(channelNorm, m))) {
        return false
    }
    const delta = durationDelta(ctx, candidate)
    return delta !== null && delta <= TRANSLATED_TITLE_MAX_DELTA_SEC
}

// A romanized Spotify title uploaded as "artist - title" wholly in another
// script, on any channel (LUCKY-7H: a label channel). Tags are ignored, so
// "(Official Video)" does not count as Latin. The two parts must have the
// word counts of a credited artist and of the Spotify title, which is how a
// transliteration reads; a bare foreign title ("ブルーアワー" for "Blue Hour")
// names no artist. Never the other way round: a kana or Hangul title and
// artist are one word each, so any Latin "X - Y" would fit the shape.
function isCrossScriptUpload(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
): boolean {
    const untagged = candidate.title.replace(TAG_RE, ' ')
    if (
        !hasLatinLetter(ctx.gateTitle) ||
        hasNonLatinLetter(ctx.gateTitle) ||
        hasLatinLetter(untagged) ||
        !hasNonLatinLetter(untagged)
    ) {
        return false
    }
    const channelNorm = normalize(candidate.channel)
    if (FAN_CHANNEL_MARKERS.some((m) => hasPhrase(channelNorm, m))) {
        return false
    }
    const parts = TITLE_SEPARATORS.reduce(
        (acc, sep) => acc.flatMap((p) => p.split(sep)),
        [untagged],
    ).map((p) => words(p).length)
    const artistCounts = new Set(ctx.artists.map((a) => a.split(' ').length))
    const titleCount = ctx.gateTokens.length
    const shaped =
        parts.length === 2 &&
        ((artistCounts.has(parts[0]) && parts[1] === titleCount) ||
            (artistCounts.has(parts[1]) && parts[0] === titleCount))
    const delta = durationDelta(ctx, candidate)
    return shaped && delta !== null && delta <= CROSS_SCRIPT_MAX_DELTA_SEC
}

// The same word romanized another way: same length, letters only, exactly
// one letter apart ("Mshiti" / "Mchiti"). A plural or a longer word
// ("Angel" / "Angels") changes the length and never counts.
function isRespelledWord(a: string, b: string): boolean {
    if (a.length !== b.length || a.length < RESPELLED_WORD_MIN_LENGTH) {
        return false
    }
    if (!/^\p{L}+$/u.test(a) || !/^\p{L}+$/u.test(b)) return false
    let differences = 0
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) differences++
    }
    return differences === 1
}

// A romanized title with one word spelled another way (LUCKY-7H: "Enti
// Mshiti" uploaded as "Enti Mchiti"). One word only, and only when the
// upload is the artist's: their own channel or their name in the title. The
// usual duration gates still apply afterwards.
function isRespelledTitleByArtist(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
    titleNorm: string,
): boolean {
    const byArtist =
        isOwnArtistChannel(ctx, candidate.channel) ||
        ctx.artists.some((a) => hasPhrase(titleNorm, a))
    if (!byArtist) return false
    const artistWords = new Set(ctx.artists.flatMap((a) => a.split(' ')))
    // Tags and the artist name are not the song title ("(Music Video)",
    // "Qaed Helmy" for "Helmi"): never a respelling of it.
    const candidateWords = words(candidate.title.replace(TAG_RE, ' ')).filter(
        (w) => !artistWords.has(w),
    )
    const misses = ctx.gateTokens.filter(
        (t) => tokenScore([t], titleNorm) === 0,
    )
    // Every other word must match: the respelling replaces the base gate's
    // one-word miss allowance instead of adding to it.
    return (
        misses.length === 1 &&
        candidateWords.some((w) => isRespelledWord(misses[0], w))
    )
}

// The upload is titled with the subtitle alone, give or take the artist
// name and tags: "Two", 'Sleeping At Last - "Two" (Official Lyric Video)',
// but not "Two Hearts".
function isSubtitleOnlyTitle(ctx: MatchContext, title: string): boolean {
    if (ctx.subtitleTokens.length === 0) return false
    const artistWords = new Set(ctx.artists.flatMap((a) => a.split(' ')))
    const rest = words(title.replace(TAG_RE, ' ')).filter(
        (w) => !artistWords.has(w),
    )
    return (
        rest.length === ctx.subtitleTokens.length &&
        rest.every((w, i) => w === ctx.subtitleTokens[i])
    )
}

// Shortest run of opening words that counts as a cut-off title: fewer are
// often another song of the same artist ("Love Me" / "Love Me Do").
const CUT_TITLE_MIN_WORDS = 5

// The artist's upload carries only the start of the title: cut off because it
// is very long ("She's the Prettiest Girl at the Party and She..."), or the
// first of two joined songs ("Oitavo Anjo / Porque..."). Only the artist's
// own channel within 2 s passes, so another song with the same opening words
// does not.
function isCutTitleOnArtistChannel(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
): boolean {
    const delta = durationDelta(ctx, candidate)
    if (delta === null || delta > CROSS_SCRIPT_MAX_DELTA_SEC) return false
    if (!isOwnArtistChannel(ctx, candidate.channel)) return false
    const parts = TITLE_SEPARATORS.reduce(
        (acc, sep) => acc.flatMap((p) => p.split(sep)),
        [candidate.title.replace(TAG_RE, ' ')],
    ).map(words)
    return parts.some((part) => {
        const opens = part.every((w, i) => w === ctx.gateTokens[i])
        return (
            opens &&
            (part.length >= CUT_TITLE_MIN_WORDS ||
                (part.length > 0 && part.length === ctx.leadTokens.length))
        )
    })
}

// Title gates beyond the plain token overlap, each for a title shape the
// overlap cannot see (Wiggler and Palácio do Loló, 6/12):
// - "Atlas: Two" uploaded as "Two": the part after ":" on the artist's
//   own channel within 8 s.
// - "&" (Tally Hall): no letters to compare, so only the artist's own
//   upload this close in length passes.
// - "Bull***t": the masked word spelled out.
function passesAltTitleGate(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
    titleNorm: string,
): boolean {
    if (ctx.maskedWords && matchesMaskedTitle(ctx.maskedWords, titleNorm)) {
        return true
    }
    const shortTitleOnArtistChannel = () => {
        const delta = durationDelta(ctx, candidate)
        return (
            isOwnArtistChannel(ctx, candidate.channel) &&
            delta !== null &&
            delta <= TRANSLATED_TITLE_MAX_DELTA_SEC
        )
    }
    if (ctx.gateTokens.length === 0) return shortTitleOnArtistChannel()
    if (isSubtitleOnlyTitle(ctx, candidate.title)) {
        // A one-word subtitle is in many titles ("Two Hearts"): only the
        // artist's own upload this close in length passes.
        return shortTitleOnArtistChannel()
    }
    return false
}

// `crossScript` opens the gate to isCrossScriptUpload, which only the
// last-resort pass (crossScriptPicks) does.
function passesTitleGate(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
    titleNorm: string,
    crossScript: boolean,
): boolean {
    return (
        tokenScore(ctx.gateTokens, titleNorm) >= TITLE_MATCH_THRESHOLD ||
        isRespacedTitle(ctx, titleNorm) ||
        isTranslatedTitleOnArtistChannel(ctx, candidate) ||
        (crossScript && isCrossScriptUpload(ctx, candidate)) ||
        isRespelledTitleByArtist(ctx, candidate, titleNorm) ||
        isCutTitleOnArtistChannel(ctx, candidate) ||
        passesAltTitleGate(ctx, candidate, titleNorm)
    )
}

// A format label describes the upload only when it is the entire prefix.
const UPLOAD_LABEL =
    /^(?:official )?(?:audio|lyrics|mv|(?:music |lyrics? )?video)$/

function matchesArtistCredit(prefix: string, artist: string): boolean {
    // Channel matching allows glued suffixes like VEVO. In a credit that
    // substring rule would find Sia in Alessia and IU in Triumph.
    if (hasPhrase(prefix, artist) || hasPhrase(artist, prefix)) return true
    const names = artist.split(' ')
    if (names.length === 2 && prefix === names[1] + ' ' + names[0]) return true
    // Exact spacing variants (AC/DC and ACDC) need no vowel folding.
    if (names.join('') === prefix.replaceAll(' ', '')) return true
    // Preserve romanization only for a full name.
    const folded = foldWords(artist).join('')
    return (
        folded.length >= FOLDED_ARTIST_MIN_LENGTH &&
        folded === foldWords(prefix).join('')
    )
}

// Only infer credits from "artist - exact song title". A channel alone,
// a translated title or incomparable scripts cannot establish a conflict.
function conflictingCredits(ctx: MatchContext, title: string): boolean {
    const parts = title.replace(TAG_RE, ' ').split(/\s[-\u2013\u2014]\s/)
    if (parts.length !== 2 || !ctx.artists.length || !ctx.gateTokens.length)
        return false
    const [credit, song] = parts
    if (normalize(song) !== ctx.gateTokens.join(' ')) return false
    if (!hasLatinLetter(credit) || hasNonLatinLetter(credit)) return false
    const prefix = normalize(credit)
    if (!prefix || UPLOAD_LABEL.test(prefix)) return false
    return ctx.artists.every(
        (artist) =>
            hasLatinLetter(artist) &&
            !hasNonLatinLetter(artist) &&
            !matchesArtistCredit(prefix, artist),
    )
}

function rejectionReason(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
    crossScript = false,
): RejectedYouTubeCandidate['reason'] | null {
    const titleNorm = normalize(candidate.title)
    const channelNorm = normalize(candidate.channel)
    const isUnrequested = (marker: string) => !hasPhrase(ctx.requested, marker)

    if (!passesTitleGate(ctx, candidate, titleNorm, crossScript)) {
        return 'title'
    }
    if (
        CHANNEL_MARKERS.some(
            (m) => hasPhrase(channelNorm, m) && isUnrequested(m),
        )
    ) {
        return 'channel'
    }
    const liveRequested = ctx.requestedMarkers.some((m) =>
        LIVE_REQUEST_MARKERS.has(m),
    )
    if (
        !liveRequested &&
        LIVE_CHANNEL_MARKERS.some(
            (m) => hasPhrase(channelNorm, m) && isUnrequested(m),
        )
    ) {
        return 'channel'
    }
    if (
        versionMarkers(candidate.title).some(
            (m) => !ctx.requestedMarkers.includes(m),
        )
    ) {
        return 'marker'
    }
    // Before the length gate: only duration failures can be relaxed.
    if (conflictingCredits(ctx, candidate.title)) return 'artist'
    // A hit without a duration is a live stream or an unknown upload: only
    // acceptable when there is no Spotify duration to compare.
    if (ctx.trackSec !== null) {
        const delta = durationDelta(ctx, candidate)
        if (delta === null || delta > MAX_DURATION_DELTA_SEC) return 'duration'
    }
    return null
}

function scoreCandidate(
    ctx: MatchContext,
    candidate: YtSearchCandidate,
): number {
    const titleNorm = normalize(candidate.title)
    const isTopic = / - topic$/i.test(candidate.channel.trim())
    const artistChannel = isArtistChannel(ctx, candidate.channel)
    const artistMentioned =
        artistChannel || ctx.artists.some((a) => hasPhrase(titleNorm, a))
    const delta = durationDelta(ctx, candidate)
    return (
        tokenScore(ctx.fullTokens, titleNorm) +
        (isTopic ? 0.5 : 0) +
        (artistChannel ? 0.3 : 0) +
        (artistMentioned ? 0.2 : 0) +
        (delta === null ? 0 : 0.5 * (1 - delta / MAX_DURATION_DELTA_SEC))
    )
}

export function pickYouTubeCandidate(
    target: YouTubeMatchTarget,
    candidates: readonly YtSearchCandidate[],
): {
    pick: ScoredYouTubeCandidate | null
    // Every validated hit, best first: the next one is tried when the pick
    // turns out unplayable (removed, region-locked or age-restricted).
    ranked: ScoredYouTubeCandidate[]
    rejected: RejectedYouTubeCandidate[]
} {
    const ctx = buildContext(target)
    const rejected: RejectedYouTubeCandidate[] = []
    const ranked: ScoredYouTubeCandidate[] = []

    for (const candidate of candidates) {
        const reason = rejectionReason(ctx, candidate)
        if (reason) {
            rejected.push({ ...candidate, reason })
            continue
        }
        ranked.push({ ...candidate, score: scoreCandidate(ctx, candidate) })
    }
    // Stable sort: on a tie the earlier search hit wins.
    ranked.sort((a, b) => b.score - a.score)
    if (ranked.length === 0) ranked.push(...lengthRelaxedPicks(ctx, rejected))
    if (ranked.length === 0) ranked.push(...crossScriptPicks(ctx, candidates))

    return { pick: ranked[0] ?? null, ranked, rejected }
}

/**
 * Last resort, after the length-relaxed picks: hits that pass only as a
 * cross-script upload, the weakest evidence (no word and no artist compared).
 * Taken only when they all carry one title, tags aside: two different titles
 * mean another song fits the length too, so none is played.
 */
function crossScriptPicks(
    ctx: MatchContext,
    candidates: readonly YtSearchCandidate[],
): ScoredYouTubeCandidate[] {
    const passing = candidates.filter(
        (c) => rejectionReason(ctx, c, true) === null,
    )
    const titles = new Set(
        passing.map((c) => normalize(c.title.replace(TAG_RE, ' '))),
    )
    if (titles.size !== 1) return []
    return passing
        .map((c) => ({ ...c, score: scoreCandidate(ctx, c) }))
        .sort((a, b) => b.score - a.score)
}

/**
 * Hits rejected only for their length, on the artist's own channel, within
 * the relaxed bound: closest length first.
 */
function lengthRelaxedPicks(
    ctx: MatchContext,
    rejected: readonly RejectedYouTubeCandidate[],
): ScoredYouTubeCandidate[] {
    if (ctx.trackSec === null) return []
    const limit = Math.min(
        LENGTH_RELAXED_MAX_DELTA_SEC,
        Math.max(
            MAX_DURATION_DELTA_SEC,
            ctx.trackSec * LENGTH_RELAXED_MAX_RATIO,
        ),
    )
    return rejected
        .filter((r) => r.reason === 'duration')
        .filter((r) => isOwnArtistChannel(ctx, r.channel))
        .map((r) => ({ candidate: r, delta: durationDelta(ctx, r) }))
        .filter(
            (c): c is { candidate: RejectedYouTubeCandidate; delta: number } =>
                c.delta !== null && c.delta <= limit,
        )
        .sort((a, b) => a.delta - b.delta)
        .map(({ candidate }) => ({
            id: candidate.id,
            title: candidate.title,
            channel: candidate.channel,
            durationSec: candidate.durationSec,
            score: scoreCandidate(ctx, candidate),
            lengthRelaxed: true,
        }))
}

function isOwnArtistChannel(ctx: MatchContext, channel: string): boolean {
    if (!isArtistChannel(ctx, channel)) return false
    const channelNorm = normalize(channel)
    return !FAN_CHANNEL_MARKERS.some((m) => hasPhrase(channelNorm, m))
}

export function youtubeWatchUrl(id: string): string {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
}
