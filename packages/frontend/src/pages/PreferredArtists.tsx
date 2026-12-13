import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Loader2, Music2, Search, X } from 'lucide-react'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { api } from '@/services/api'
import { ApiError } from '@/services/ApiError'
import type { SpotifyArtist, ArtistPreference } from '@/services/artistsApi'
import EmptyState from '@/components/ui/EmptyState'
import ArtistAvatar from '@/components/Music/ArtistAvatar'
import ArtistCard, { type TastePreference } from '@/components/Taste/ArtistCard'
import Shelf, { ShelfSkeleton } from '@/components/Taste/Shelf'
import { capitalizeWords } from '@/lib/utils'

// Mirrors normalizeArtistKey in @lucky/shared/utils/artistKey (the backend
// re-normalizes whatever key is sent): Unicode letters, marks and digits are
// kept, and a name with no letter or digit gives an empty key.
function normalizeArtistKey(name: string): string {
    const key = name
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
    return /[\p{L}\p{N}]/u.test(key) ? key : ''
}

/**
 * Looser key to spot the same artist under another spelling: accents
 * dropped and a leading "The" ignored, so "Björk" matches a like saved as
 * "Bjork" and "The Weeknd" one saved as "Weeknd".
 */
function foldArtistName(name: string): string {
    const withoutThe = name.trim().replace(/^the\s+/i, '')
    return normalizeArtistKey(
        withoutThe.normalize('NFD').replace(/\p{M}+/gu, ''),
    )
}

/**
 * A 503 here means Spotify answered too slowly (a slow or rate-limited
 * lookup), and that slow lookup keeps filling the server's caches after the
 * answer, so a second try a few seconds later usually has artists. Retry
 * quietly before showing an error.
 */
const SUGGESTION_RETRY_DELAYS_MS = [3_000, 8_000]

class StaleGuildError extends Error {}

async function fetchSuggestionsWithRetry(
    guildId: string | undefined,
    isStale: () => boolean,
): Promise<SpotifyArtist[]> {
    for (let attempt = 0; ; attempt++) {
        if (isStale()) throw new StaleGuildError()
        try {
            const res = await api.artists.getSuggestions(guildId)
            return res.data.artists
        } catch (err) {
            const delay = SUGGESTION_RETRY_DELAYS_MS[attempt]
            const retryable = err instanceof ApiError && err.status === 503
            if (!retryable || delay === undefined) throw err
            await new Promise((resolve) => setTimeout(resolve, delay))
            if (isStale()) throw new StaleGuildError()
        }
    }
}

/**
 * "Parecido com" shelves added at a time: on load, and each time the end of
 * the page comes into view (or "Show more" is pressed). Anchors come from
 * your likes, then what the server plays most, then artists found in the
 * shelves already shown, so the page keeps going.
 */
const SIMILAR_BATCH = 3
/** Cards shown in "Liked" and "Most played" before "See all" / "Show all". */
const GRID_PREVIEW = 12
/** Names per photo request (the backend's limit). */
const PHOTO_BATCH = 20
/** Shelves opened with "See similar" stay on top, up to this many. */
const MAX_OPENED_SHELVES = 2
/** Safety cap on endless shelves (each one is a request). */
const MAX_SIMILAR_SHELVES = 30
const TOP_PLAYED_LIMIT = 30

interface PlayedArtist {
    name: string
    plays: number
    imageUrl: string | null
}

interface RelatedState {
    status: 'loading' | 'ready' | 'error'
    artists: SpotifyArtist[]
}

function prefToArtist(pref: ArtistPreference): SpotifyArtist {
    return {
        id: pref.spotifyId ?? pref.artistKey,
        name: pref.artistName,
        imageUrl: pref.imageUrl,
        popularity: 0,
        genres: [],
    }
}

function playedToArtist(played: PlayedArtist): SpotifyArtist {
    return {
        id: normalizeArtistKey(played.name),
        name: played.name,
        imageUrl: played.imageUrl,
        popularity: 0,
        genres: [],
    }
}

/** Wrapping grid of artist cards: rows grow down, never sideways. */
function ArtistGrid({ children }: { children: ReactNode }) {
    return (
        <div className='grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]'>
            {children}
        </div>
    )
}

export default function PreferredArtistsPage() {
    const { t } = useTranslation('preferredArtists')
    const { selectedGuild } = useGuildSelection()
    const guildId = selectedGuild?.id
    const [searchParams, setSearchParams] = useSearchParams()
    const showAllLiked = searchParams.get('view') === 'liked'

    const [query, setQuery] = useState('')
    const [searchResults, setSearchResults] = useState<SpotifyArtist[]>([])
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState(false)

    const [preferences, setPreferences] = useState<
        Map<string, ArtistPreference>
    >(new Map())
    const [preferencesLoaded, setPreferencesLoaded] = useState(false)
    // Artists blocked before this visit stay out of the discovery shelves;
    // one blocked now stays visible (greyed) so the undo has a target.
    const [hiddenBlocked, setHiddenBlocked] = useState<Set<string>>(new Set())
    // Artists liked before this visit are left out of the other shelves (each
    // name shows once); one liked now stays where it is, heart filled.
    const [likedAtLoad, setLikedAtLoad] = useState<Set<string>>(new Set())

    const [suggestions, setSuggestions] = useState<SpotifyArtist[]>([])
    const [suggestionsLoading, setSuggestionsLoading] = useState(true)
    const [suggestionsError, setSuggestionsError] = useState(false)

    const [played, setPlayed] = useState<PlayedArtist[]>([])
    const [playedLoading, setPlayedLoading] = useState(true)

    const [opened, setOpened] = useState<SpotifyArtist[]>([])
    // "For you" shows every similar list mixed, or one artist's list.
    const [feedAnchor, setFeedAnchor] = useState<string | null>(null)
    const [playedExpanded, setPlayedExpanded] = useState(false)
    // Photos found for saved or ranked artists that came without one.
    const [photoFill, setPhotoFill] = useState<Map<string, string | null>>(
        new Map(),
    )
    const requestedPhotos = useRef<Set<string>>(new Set())
    const feedRef = useRef<HTMLElement | null>(null)
    // "Edit" on the liked artists: each card gets a one-tap remove.
    const [editingLiked, setEditingLiked] = useState(false)
    // "See all" library: search, filter and sort over what you saved.
    const [libraryQuery, setLibraryQuery] = useState('')
    const [libraryFilter, setLibraryFilter] = useState<'prefer' | 'block'>(
        'prefer',
    )
    const [librarySort, setLibrarySort] = useState<'recent' | 'az' | 'za'>(
        'recent',
    )
    const [anchorList, setAnchorList] = useState<SpotifyArtist[]>([])
    const [related, setRelated] = useState<Map<string, RelatedState>>(new Map())
    const requestedRelated = useRef<Set<string>>(new Set())
    // Bumped by "Try again" on one artist's list, to ask for it again.
    const [relatedRetry, setRelatedRetry] = useState(0)

    // Answers that arrive after a switch to another server are dropped, so
    // one server's likes and plays never show (or get saved) on another.
    const guildRef = useRef(guildId)
    guildRef.current = guildId
    // Bumped on each server switch: related-artist answers from before it
    // are dropped.
    const relatedGeneration = useRef(0)
    // One save per artist at a time, so answers never land out of order.
    const pendingKeys = useRef<Set<string>>(new Set())

    const loadPreferences = useCallback(async () => {
        if (!guildId) return
        const isStale = () => guildRef.current !== guildId
        try {
            const res = await api.artists.getPreferences(guildId)
            if (isStale()) return
            const map = new Map<string, ArtistPreference>()
            for (const p of res.data.preferences) map.set(p.artistKey, p)
            setHiddenBlocked(
                new Set(
                    res.data.preferences
                        .filter((p) => p.preference === 'block')
                        .map((p) => p.artistKey),
                ),
            )
            setLikedAtLoad(
                new Set(
                    res.data.preferences
                        .filter((p) => p.preference === 'prefer')
                        .map((p) => p.artistKey),
                ),
            )
            setPreferences(map)
        } catch {
            // best-effort; the shelves still work without saved likes
        } finally {
            if (!isStale()) setPreferencesLoaded(true)
        }
    }, [guildId])

    const loadSuggestions = useCallback(async () => {
        const isStale = () => guildRef.current !== guildId
        setSuggestionsLoading(true)
        setSuggestionsError(false)
        try {
            const artists = await fetchSuggestionsWithRetry(guildId, isStale)
            if (isStale()) return
            setSuggestions(artists)
            setSuggestionsLoading(false)
        } catch (err) {
            if (err instanceof StaleGuildError || isStale()) return
            setSuggestions([])
            setSuggestionsError(true)
            setSuggestionsLoading(false)
        }
    }, [guildId])

    const loadPlayed = useCallback(async () => {
        if (!guildId) return
        const isStale = () => guildRef.current !== guildId
        setPlayedLoading(true)
        try {
            const res = await api.trackHistory.getTopArtists(
                guildId,
                TOP_PLAYED_LIMIT,
            )
            const ranked = res.data.artists.filter((a) => a.artist?.trim())
            let photos = new Map<string, string | null>()
            if (ranked.length > 0) {
                try {
                    const photoRes = await api.artists.getPhotos(
                        ranked.map((a) => a.artist),
                    )
                    photos = new Map(
                        photoRes.data.photos.map((p) => [p.name, p.imageUrl]),
                    )
                } catch {
                    // initials stand in for missing photos
                }
            }
            if (isStale()) return
            setPlayed(
                ranked.map((a) => ({
                    name: a.artist,
                    plays: a.plays,
                    imageUrl: photos.get(a.artist) ?? null,
                })),
            )
        } catch {
            if (!isStale()) setPlayed([])
        } finally {
            if (!isStale()) setPlayedLoading(false)
        }
    }, [guildId])

    useEffect(() => {
        setOpened([])
        setAnchorList([])
        setEditingLiked(false)
        setFeedAnchor(null)
        setPlayedExpanded(false)
        setRelated(new Map())
        requestedRelated.current = new Set()
        relatedGeneration.current += 1
        pendingKeys.current = new Set()
        setHiddenBlocked(new Set())
        setLikedAtLoad(new Set())
        setPreferences(new Map())
        setPreferencesLoaded(false)
        setSuggestions([])
        setPlayed([])
        void loadPreferences()
        void loadSuggestions()
        void loadPlayed()
    }, [loadPreferences, loadSuggestions, loadPlayed])

    useEffect(() => {
        const trimmed = query.trim()
        if (!trimmed) {
            setSearchResults([])
            setSearchError(false)
            setSearching(false)
            return
        }
        setSearching(true)
        const timer = setTimeout(async () => {
            setSearchError(false)
            try {
                const res = await api.artists.search(trimmed)
                setSearchResults(res.data.artists)
            } catch {
                setSearchError(true)
                setSearchResults([])
            } finally {
                setSearching(false)
            }
        }, 400)
        return () => clearTimeout(timer)
    }, [query])

    const liked = useMemo(
        () =>
            [...preferences.values()]
                .filter((p) => p.preference === 'prefer')
                .sort(
                    (a, b) =>
                        Date.parse(b.updatedAt ?? '') -
                        Date.parse(a.updatedAt ?? ''),
                ),
        [preferences],
    )
    const blocked = useMemo(
        () => [...preferences.values()].filter((p) => p.preference === 'block'),
        [preferences],
    )

    // Every saved artist by its loose key, to match other spellings.
    const savedByFold = useMemo(() => {
        const map = new Map<string, ArtistPreference>()
        for (const p of preferences.values()) {
            const fold = foldArtistName(p.artistName)
            if (fold) map.set(fold, p)
        }
        return map
    }, [preferences])

    const findPreference = useCallback(
        (name: string): ArtistPreference | undefined =>
            preferences.get(normalizeArtistKey(name)) ??
            savedByFold.get(foldArtistName(name)),
        [preferences, savedByFold],
    )

    const preferenceOf = useCallback(
        (name: string): TastePreference =>
            findPreference(name)?.preference ?? null,
        [findPreference],
    )

    // Loose keys of artists saved before this visit (liked or blocked):
    // they stay out of every discovery shelf, whatever the spelling.
    const savedAtLoad = useMemo(() => {
        const set = new Set<string>()
        for (const p of preferences.values()) {
            if (likedAtLoad.has(p.artistKey) || hiddenBlocked.has(p.artistKey))
                set.add(foldArtistName(p.artistName))
        }
        return set
    }, [preferences, likedAtLoad, hiddenBlocked])

    // Next anchors for "Parecido com" shelves, in order: your likes (newest
    // first), what the server plays most, then artists from the shelves
    // already loaded (round robin), so scrolling keeps finding new ones.
    const nextAnchors = useMemo(() => {
        const taken = new Set(
            [...opened, ...anchorList].map((a) => normalizeArtistKey(a.name)),
        )
        const pick: SpotifyArtist[] = []
        const add = (artist: SpotifyArtist) => {
            const key = normalizeArtistKey(artist.name)
            if (!key || taken.has(key) || hiddenBlocked.has(key)) return
            if (findPreference(artist.name)?.preference === 'block') return
            taken.add(key)
            pick.push(artist)
        }
        liked.map(prefToArtist).forEach(add)
        played.map(playedToArtist).forEach(add)
        const lists = [...opened, ...anchorList].map(
            (a) => related.get(normalizeArtistKey(a.name))?.artists ?? [],
        )
        const longest = Math.max(0, ...lists.map((l) => l.length))
        for (let i = 0; i < longest && pick.length < SIMILAR_BATCH; i++) {
            for (const list of lists) {
                const artist = list[i]
                if (artist) add(artist)
            }
        }
        return pick.slice(0, SIMILAR_BATCH)
    }, [
        opened,
        anchorList,
        liked,
        played,
        related,
        hiddenBlocked,
        findPreference,
    ])

    const canShowMore = anchorList.length < MAX_SIMILAR_SHELVES
    // The next batch waits for the shelves already asked for, so a short
    // page does not fire a burst of requests.
    const similarLoading = anchorList.some((a) => {
        const state = related.get(normalizeArtistKey(a.name))
        return !state || state.status === 'loading'
    })
    const showMoreSimilar = useCallback(() => {
        if (nextAnchors.length === 0 || !canShowMore || similarLoading) return
        setAnchorList((prev) => [...prev, ...nextAnchors])
    }, [nextAnchors, canShowMore, similarLoading])

    // First batch once likes and plays are in.
    useEffect(() => {
        if (!preferencesLoaded || playedLoading || anchorList.length > 0) return
        showMoreSimilar()
    }, [preferencesLoaded, playedLoading, anchorList.length, showMoreSimilar])

    const anchors = useMemo(() => {
        const seen = new Set<string>()
        return [...opened.slice(0, MAX_OPENED_SHELVES), ...anchorList].filter(
            (artist) => {
                const key = normalizeArtistKey(artist.name)
                if (!key || seen.has(key) || hiddenBlocked.has(key))
                    return false
                seen.add(key)
                return true
            },
        )
    }, [opened, anchorList, hiddenBlocked])

    useEffect(() => {
        for (const anchor of anchors) {
            const key = normalizeArtistKey(anchor.name)
            if (requestedRelated.current.has(key)) continue
            requestedRelated.current.add(key)
            setRelated((prev) =>
                new Map(prev).set(key, { status: 'loading', artists: [] }),
            )
            const generation = relatedGeneration.current
            api.artists
                .getRelated(anchor.id, anchor.name)
                .then((res) => {
                    if (generation !== relatedGeneration.current) return
                    setRelated((prev) =>
                        new Map(prev).set(key, {
                            status: 'ready',
                            artists: res.data.artists,
                        }),
                    )
                })
                .catch(() => {
                    if (generation !== relatedGeneration.current) return
                    // Forget the attempt so opening the artist again retries.
                    requestedRelated.current.delete(key)
                    setRelated((prev) =>
                        new Map(prev).set(key, {
                            status: 'error',
                            artists: [],
                        }),
                    )
                })
        }
    }, [anchors, relatedRetry])

    const openSimilar = useCallback((artist: SpotifyArtist) => {
        const key = normalizeArtistKey(artist.name)
        setOpened((prev) => [
            artist,
            ...prev.filter((a) => normalizeArtistKey(a.name) !== key),
        ])
        setFeedAnchor(key)
        feedRef.current?.scrollIntoView?.({
            behavior: 'smooth',
            block: 'start',
        })
    }, [])

    const savePreference = useCallback(
        async (
            artist: SpotifyArtist,
            next: TastePreference,
            previous: ArtistPreference | undefined,
        ) => {
            if (!guildId) return
            const key = normalizeArtistKey(artist.name)
            if (!key) return
            if (next === null) {
                await api.artists.deletePreference(
                    previous?.artistKey ?? key,
                    guildId,
                )
                return
            }
            const res = await api.artists.savePreferencesBatch({
                guildId,
                items: [
                    {
                        // An artist saved under another spelling keeps its
                        // row, so one artist never has two (liked and
                        // blocked at once).
                        artistId: artist.id,
                        artistKey: previous?.artistKey ?? key,
                        artistName: previous?.artistName ?? artist.name,
                        imageUrl: artist.imageUrl,
                        preference: next,
                    },
                ],
            })
            const saved = res.data.preferences?.[0]
            if (saved && guildRef.current === guildId) {
                setPreferences((prev) => {
                    const map = new Map(prev)
                    map.delete(key)
                    map.set(saved.artistKey, saved)
                    return map
                })
            }
        },
        [guildId],
    )

    const applyLocal = useCallback(
        (
            artist: SpotifyArtist,
            next: TastePreference,
            restore?: ArtistPreference,
        ) => {
            const key = normalizeArtistKey(artist.name)
            const fold = foldArtistName(artist.name)
            setPreferences((prev) => {
                const map = new Map(prev)
                // Drop the same artist saved under another spelling.
                for (const [k, p] of prev) {
                    if (k !== key && foldArtistName(p.artistName) === fold)
                        map.delete(k)
                }
                if (restore) {
                    map.set(restore.artistKey, restore)
                } else if (next === null) {
                    map.delete(key)
                } else {
                    const now = new Date().toISOString()
                    map.set(key, {
                        id: `pending-${key}`,
                        discordUserId: '',
                        guildId: guildId ?? '',
                        artistKey: key,
                        artistName: artist.name,
                        spotifyId: artist.id,
                        imageUrl: artist.imageUrl,
                        preference: next,
                        createdAt: now,
                        updatedAt: now,
                    })
                }
                return map
            })
        },
        [guildId],
    )

    const preferencesRef = useRef(preferences)
    preferencesRef.current = preferences

    const togglePreference = useCallback(
        (artist: SpotifyArtist, wanted: 'prefer' | 'block') => {
            const key = normalizeArtistKey(artist.name)
            if (!key || !guildId || pendingKeys.current.has(key)) return
            const previous = findPreference(artist.name)
            const next: TastePreference =
                previous?.preference === wanted ? null : wanted
            const name = capitalizeWords(artist.name)

            const restorePrevious = () => {
                if (previous) applyLocal(artist, previous.preference, previous)
                else applyLocal(artist, null)
            }
            const unhide = () =>
                setHiddenBlocked((prev) => {
                    if (!prev.has(key)) return prev
                    const set = new Set(prev)
                    set.delete(key)
                    return set
                })

            // The heart changes at once and the page stays put: a like
            // feeds the next "Parecido com" shelves instead of moving things.
            applyLocal(artist, next)
            if (next !== 'block') unhide()

            const undo = () => {
                // Too late once the server changed, a save for this artist
                // is running, or the artist was edited again since.
                const current =
                    preferencesRef.current.get(key)?.preference ?? null
                if (
                    guildRef.current !== guildId ||
                    pendingKeys.current.has(key) ||
                    current !== next
                ) {
                    return
                }
                pendingKeys.current.add(key)
                restorePrevious()
                savePreference(artist, previous?.preference ?? null, previous)
                    .catch(() => {
                        if (guildRef.current !== guildId) return
                        applyLocal(artist, next)
                        toast.error(t('saveFailed'))
                    })
                    .finally(() => pendingKeys.current.delete(key))
            }

            pendingKeys.current.add(key)
            savePreference(artist, next, previous)
                .then(() => {
                    const message =
                        next === 'prefer'
                            ? t('toastLiked', { name })
                            : next === 'block'
                              ? t('toastBlocked', { name })
                              : previous?.preference === 'block'
                                ? t('toastUnblocked', { name })
                                : t('toastUnliked', { name })
                    toast(message, {
                        action: { label: t('undo'), onClick: undo },
                    })
                })
                .catch(() => {
                    if (guildRef.current !== guildId) return
                    restorePrevious()
                    toast.error(t('saveFailed'))
                })
                .finally(() => pendingKeys.current.delete(key))
        },
        [guildId, findPreference, applyLocal, savePreference, t],
    )

    const library = useMemo(() => {
        const needle = foldArtistName(libraryQuery)
        const items = [...preferences.values()].filter(
            (p) =>
                p.preference === libraryFilter &&
                (!needle || foldArtistName(p.artistName).includes(needle)),
        )
        const byName = (a: ArtistPreference, b: ArtistPreference) =>
            a.artistName.localeCompare(b.artistName, undefined, {
                sensitivity: 'base',
            })
        items.sort((a, b) =>
            librarySort === 'az'
                ? byName(a, b)
                : librarySort === 'za'
                  ? byName(b, a)
                  : Date.parse(b.updatedAt ?? '') -
                    Date.parse(a.updatedAt ?? ''),
        )
        return items
    }, [preferences, libraryQuery, libraryFilter, librarySort])
    const savedCount = useMemo(
        () =>
            [...preferences.values()].filter(
                (p) => p.preference === libraryFilter,
            ).length,
        [preferences, libraryFilter],
    )

    useEffect(() => {
        if (showAllLiked ? savedCount === 0 : liked.length === 0)
            setEditingLiked(false)
    }, [liked.length, savedCount, showAllLiked])

    const playArtist = useCallback(
        async (artist: SpotifyArtist, now: boolean) => {
            if (!guildId) return
            const name = capitalizeWords(artist.name)
            try {
                const res = await api.music.play(guildId, name, undefined, now)
                if (res.data?.success === false) {
                    toast.error(res.data.error || t('playFailed'))
                    return
                }
                toast(
                    now
                        ? t('toastPlaying', { name })
                        : t('toastQueued', { name }),
                )
            } catch (err) {
                toast.error(
                    err instanceof ApiError && err.message
                        ? err.message
                        : t('playFailed'),
                )
            }
        },
        [guildId, t],
    )

    const renderCard = (
        artist: SpotifyArtist,
        subtitle?: string,
        keyPrefix = '',
        removable: false | 'prefer' | 'block' = false,
    ) => (
        <ArtistCard
            key={`${keyPrefix}${artist.id}-${normalizeArtistKey(artist.name)}`}
            name={artist.name}
            imageUrl={
                artist.imageUrl ??
                photoFill.get(foldArtistName(artist.name)) ??
                null
            }
            subtitle={subtitle}
            preference={preferenceOf(artist.name)}
            onOpen={() => openSimilar(artist)}
            onPrefer={() => togglePreference(artist, 'prefer')}
            onBlock={() => togglePreference(artist, 'block')}
            onPlayNow={() => void playArtist(artist, true)}
            onQueue={() => void playArtist(artist, false)}
            onRemove={
                removable
                    ? () => togglePreference(artist, removable)
                    : undefined
            }
        />
    )

    const renderEditButton = (visible: boolean) =>
        visible ? (
            <button
                type='button'
                onClick={() => setEditingLiked((v) => !v)}
                aria-pressed={editingLiked}
                className={
                    editingLiked
                        ? 'lucky-focus-visible rounded-full bg-lucky-brand-strong px-4 py-1.5 type-body-sm font-medium text-white hover:bg-lucky-brand-deep'
                        : 'lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                }
            >
                {editingLiked ? t('doneEditing') : t('editLiked')}
            </button>
        ) : null
    const editButton = renderEditButton(liked.length > 0)

    // Each artist shows once on the page, in this order: your likes, the
    // server's most played, the "Parecido com" shelves top to bottom, then
    // "Artists to discover". Only shelves already loaded claim names, and
    // one liked or blocked during the visit stays where it was clicked.
    const layout = useMemo(() => {
        const claimed = new Set<string>(savedAtLoad)
        const take = (artists: readonly SpotifyArtist[]) => {
            const out: SpotifyArtist[] = []
            for (const artist of artists) {
                const key = foldArtistName(artist.name)
                if (!key || claimed.has(key)) continue
                claimed.add(key)
                out.push(artist)
            }
            return out
        }
        const playedShown = played.filter((p) => {
            const key = foldArtistName(p.name)
            if (!key || claimed.has(key)) return false
            claimed.add(key)
            return true
        })
        const similar = new Map<string, SpotifyArtist[]>()
        const claimSimilar = (list: SpotifyArtist[]) => {
            for (const anchor of list) {
                const key = normalizeArtistKey(anchor.name)
                const state = related.get(key)
                if (state?.status !== 'ready') continue
                similar.set(
                    key,
                    take(
                        state.artists.filter(
                            (a) =>
                                foldArtistName(a.name) !==
                                foldArtistName(anchor.name),
                        ),
                    ),
                )
            }
        }
        claimSimilar(anchors)
        const discover = take(suggestions)
        // "For you": the lists dealt one card at a time, so the first rows
        // already mix every artist you like with the server's suggestions.
        const lists: { artists: SpotifyArtist[]; from: string | null }[] = [
            ...anchors.map((a) => ({
                artists: similar.get(normalizeArtistKey(a.name)) ?? [],
                from: a.name,
            })),
            { artists: discover, from: null },
        ]
        const feed: { artist: SpotifyArtist; from: string | null }[] = []
        const longest = Math.max(0, ...lists.map((l) => l.artists.length))
        for (let i = 0; i < longest; i++) {
            for (const list of lists) {
                const artist = list.artists[i]
                if (artist) feed.push({ artist, from: list.from })
            }
        }
        return { playedShown, similar, discover, feed }
    }, [savedAtLoad, played, related, anchors, suggestions])

    // Endless shelves: the next batch loads when the end of the page shows.
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    useEffect(() => {
        const node = sentinelRef.current
        if (!node || typeof IntersectionObserver === 'undefined') return
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) showMoreSimilar()
            },
            { rootMargin: '400px 0px' },
        )
        observer.observe(node)
        return () => observer.disconnect()
    }, [showMoreSimilar, feedAnchor, preferencesLoaded])

    // Saved artists (and some from rankings or Deezer) come without a
    // photo: ask for the missing ones in small batches, once per name.
    const missingPhotoNames = useMemo(() => {
        const names = [
            ...[...preferences.values()]
                .filter((p) => !p.imageUrl)
                .map((p) => p.artistName),
            ...anchors.filter((a) => !a.imageUrl).map((a) => a.name),
            ...layout.playedShown.filter((p) => !p.imageUrl).map((p) => p.name),
            ...layout.feed
                .filter((f) => !f.artist.imageUrl)
                .map((f) => f.artist.name),
        ]
        return [...new Set(names)].filter(
            (n) => !requestedPhotos.current.has(foldArtistName(n)),
        )
    }, [preferences, anchors, layout])

    // Photos are the same on every server, so an answer is kept even after
    // a switch; a failed batch is forgotten so the next render asks again.
    useEffect(() => {
        if (!guildId || missingPhotoNames.length === 0) return
        for (let i = 0; i < missingPhotoNames.length; i += PHOTO_BATCH) {
            const batch = missingPhotoNames.slice(i, i + PHOTO_BATCH)
            batch.forEach((n) => requestedPhotos.current.add(foldArtistName(n)))
            api.artists
                .getPhotos(batch)
                .then((res) => {
                    setPhotoFill((prev) => {
                        const map = new Map(prev)
                        for (const photo of res.data.photos) {
                            map.set(foldArtistName(photo.name), photo.imageUrl)
                        }
                        return map
                    })
                })
                .catch(() => {
                    // initials stay in place until the next try
                    batch.forEach((n) =>
                        requestedPhotos.current.delete(foldArtistName(n)),
                    )
                })
        }
    }, [guildId, missingPhotoNames])

    const anchorKeys = anchors.map((a) => normalizeArtistKey(a.name))
    const activeAnchor =
        feedAnchor && anchorKeys.includes(feedAnchor) ? feedAnchor : null
    // One artist's list is shown whole (only saved artists and the artist
    // itself left out): the page-wide dedup would leave it short or empty.
    const activeAnchorName =
        anchors.find((a) => normalizeArtistKey(a.name) === activeAnchor)
            ?.name ?? ''
    const activeState = activeAnchor ? related.get(activeAnchor) : undefined
    const feedItems = activeAnchor
        ? (activeState?.status === 'ready' ? activeState.artists : [])
              .filter((artist) => {
                  const fold = foldArtistName(artist.name)
                  return (
                      fold &&
                      fold !== foldArtistName(activeAnchorName) &&
                      !savedAtLoad.has(fold)
                  )
              })
              .map((artist) => ({ artist, from: null as string | null }))
        : layout.feed
    const retryActive = () => {
        if (!activeAnchor) return
        requestedRelated.current.delete(activeAnchor)
        setRelated((prev) => {
            const map = new Map(prev)
            map.delete(activeAnchor)
            return map
        })
        setRelatedRetry((n) => n + 1)
    }
    const feedLoading =
        anchors.length > 0 &&
        anchors.every((a) => {
            const state = related.get(normalizeArtistKey(a.name))
            return !state || state.status === 'loading'
        }) &&
        feedItems.length === 0
    const activeLoading =
        activeAnchor !== null &&
        (related.get(activeAnchor)?.status ?? 'loading') === 'loading'

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<Music2 className='h-10 w-10' aria-hidden='true' />}
                title={t('noServerSelected')}
                description={t('selectServerToManageArtists')}
            />
        )
    }

    const trimmedQuery = query.trim()
    const likedArtists = liked.map(prefToArtist)

    return (
        <div className='space-y-12 pb-6'>
            <header className='space-y-6'>
                <div className='space-y-3'>
                    <h1 className='type-h1 text-lucky-text-primary'>
                        {t('musicalTaste')}
                    </h1>
                    <p className='max-w-2xl type-body text-lucky-text-secondary'>
                        {t('pageDescription')}
                    </p>
                </div>
                <div className='relative max-w-xl'>
                    <Search
                        className='pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-lucky-text-subtle'
                        aria-hidden='true'
                    />
                    <input
                        type='search'
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t('searchForArtist')}
                        aria-label={t('searchForArtist')}
                        className='w-full rounded-full border border-lucky-border bg-lucky-bg-tertiary py-2.5 pl-10 pr-10 type-body-sm text-lucky-text-primary placeholder:text-lucky-text-subtle focus:border-lucky-focus focus:bg-lucky-bg-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus [&::-webkit-search-cancel-button]:hidden'
                    />
                    {query && (
                        <button
                            type='button'
                            onClick={() => setQuery('')}
                            aria-label={t('clearSearch')}
                            className='lucky-focus-visible absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-lucky-text-subtle hover:text-lucky-text-primary'
                        >
                            <X className='h-3.5 w-3.5' />
                        </button>
                    )}
                </div>
            </header>

            {trimmedQuery ? (
                <section aria-live='polite' className='space-y-5'>
                    <h2 className='type-h2 text-lucky-text-primary'>
                        {t('resultsFor', { query: trimmedQuery })}
                    </h2>
                    {searching ? (
                        <div className='flex items-center gap-2 py-6 text-lucky-text-tertiary'>
                            <Loader2 className='h-5 w-5 animate-spin' />
                            <span className='type-body-sm'>
                                {t('searching')}
                            </span>
                        </div>
                    ) : searchError ? (
                        <p className='type-body-sm text-lucky-error-text'>
                            {t('failedToSearchArtists')}
                        </p>
                    ) : searchResults.length === 0 ? (
                        <p className='type-body-sm text-lucky-text-tertiary'>
                            {t('noArtistsFound', { query: trimmedQuery })}
                        </p>
                    ) : (
                        <ArtistGrid>
                            {searchResults.map((artist) => renderCard(artist))}
                        </ArtistGrid>
                    )}
                </section>
            ) : showAllLiked ? (
                <section className='space-y-5' aria-labelledby='liked-all'>
                    <div className='flex items-end justify-between gap-4'>
                        <div>
                            <p className='mb-1 type-meta uppercase tracking-[0.14em] text-lucky-text-tertiary'>
                                {t('yourTasteStrapline')}
                            </p>
                            <h2
                                id='liked-all'
                                className='type-h2 text-lucky-text-primary'
                            >
                                {libraryFilter === 'prefer'
                                    ? t('likedArtistsCount', {
                                          count: savedCount,
                                      })
                                    : t('blockedTitle', { count: savedCount })}
                            </h2>
                        </div>
                        <div className='flex items-center gap-2'>
                            {renderEditButton(savedCount > 0)}
                            <button
                                type='button'
                                onClick={() => setSearchParams({})}
                                className='lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                            >
                                {t('back')}
                            </button>
                        </div>
                    </div>
                    <div className='flex flex-wrap items-center gap-3'>
                        <div
                            role='radiogroup'
                            aria-label={t('filterLibrary')}
                            className='flex gap-2'
                        >
                            <button
                                type='button'
                                role='radio'
                                aria-checked={libraryFilter === 'prefer'}
                                onClick={() => setLibraryFilter('prefer')}
                                className={
                                    libraryFilter === 'prefer'
                                        ? 'lucky-focus-visible rounded-full bg-lucky-text-primary px-4 py-1.5 type-body-sm font-medium text-lucky-bg-primary'
                                        : 'lucky-focus-visible rounded-full bg-lucky-bg-tertiary px-4 py-1.5 type-body-sm font-medium text-lucky-text-primary hover:bg-lucky-bg-secondary'
                                }
                            >
                                {t('filterLiked')}
                            </button>
                            <button
                                type='button'
                                role='radio'
                                aria-checked={libraryFilter === 'block'}
                                onClick={() => setLibraryFilter('block')}
                                className={
                                    libraryFilter === 'block'
                                        ? 'lucky-focus-visible rounded-full bg-lucky-text-primary px-4 py-1.5 type-body-sm font-medium text-lucky-bg-primary'
                                        : 'lucky-focus-visible rounded-full bg-lucky-bg-tertiary px-4 py-1.5 type-body-sm font-medium text-lucky-text-primary hover:bg-lucky-bg-secondary'
                                }
                            >
                                {t('filterBlocked')}
                            </button>
                        </div>
                        <div className='relative min-w-48 flex-1 sm:max-w-xs'>
                            <Search
                                className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-lucky-text-subtle'
                                aria-hidden='true'
                            />
                            <input
                                type='search'
                                value={libraryQuery}
                                onChange={(e) =>
                                    setLibraryQuery(e.target.value)
                                }
                                placeholder={t('searchLibrary')}
                                aria-label={t('searchLibrary')}
                                className='w-full rounded-full border border-lucky-border bg-lucky-bg-tertiary py-1.5 pl-9 pr-3 type-body-sm text-lucky-text-primary placeholder:text-lucky-text-subtle focus:border-lucky-focus focus:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus'
                            />
                        </div>
                        <label className='ml-auto flex items-center gap-2 type-body-sm text-lucky-text-secondary'>
                            {t('sortBy')}
                            <select
                                value={librarySort}
                                onChange={(e) =>
                                    setLibrarySort(
                                        e.target.value as
                                            'recent' | 'az' | 'za',
                                    )
                                }
                                className='lucky-focus-visible rounded-full border border-lucky-border bg-lucky-bg-tertiary px-3 py-1.5 type-body-sm text-lucky-text-primary'
                            >
                                <option value='recent'>
                                    {t('sortRecent')}
                                </option>
                                <option value='az'>{t('sortAz')}</option>
                                <option value='za'>{t('sortZa')}</option>
                            </select>
                        </label>
                    </div>
                    {library.length === 0 ? (
                        <p className='type-body-sm text-lucky-text-tertiary'>
                            {libraryQuery.trim()
                                ? t('noArtistsFound', {
                                      query: libraryQuery.trim(),
                                  })
                                : libraryFilter === 'prefer'
                                  ? t('noLikedTitle')
                                  : t('noBlocked')}
                        </p>
                    ) : (
                        <ArtistGrid>
                            {library.map((p) =>
                                renderCard(
                                    prefToArtist(p),
                                    undefined,
                                    '',
                                    editingLiked ? libraryFilter : false,
                                ),
                            )}
                        </ArtistGrid>
                    )}
                </section>
            ) : (
                <>
                    <Shelf
                        id='liked'
                        strapline={t('yourTasteStrapline')}
                        title={t('likedArtists')}
                        actions={
                            liked.length > 0 ? (
                                <div className='flex items-center gap-2'>
                                    {editButton}
                                    <button
                                        type='button'
                                        onClick={() =>
                                            setSearchParams({ view: 'liked' })
                                        }
                                        className='lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                                    >
                                        {t('seeAll', { count: liked.length })}
                                    </button>
                                </div>
                            ) : undefined
                        }
                        placeholder={
                            !preferencesLoaded ? (
                                <ShelfSkeleton />
                            ) : liked.length === 0 ? (
                                <div className='rounded-xl border border-dashed border-lucky-border p-6'>
                                    <p className='type-body font-medium text-lucky-text-primary'>
                                        {t('noLikedTitle')}
                                    </p>
                                    <p className='mt-1 type-body-sm text-lucky-text-secondary'>
                                        {t('noLikedDescription')}
                                    </p>
                                </div>
                            ) : undefined
                        }
                    >
                        {likedArtists
                            .slice(0, GRID_PREVIEW)
                            .map((artist) =>
                                renderCard(
                                    artist,
                                    undefined,
                                    'liked-',
                                    editingLiked && 'prefer',
                                ),
                            )}
                    </Shelf>

                    {blocked.length > 0 && (
                        <p className='-mt-4 type-body-sm text-lucky-text-tertiary'>
                            {t('blockedSummary', { count: blocked.length })}{' '}
                            <button
                                type='button'
                                onClick={() => {
                                    setLibraryFilter('block')
                                    setSearchParams({ view: 'liked' })
                                }}
                                className='lucky-focus-visible rounded font-medium text-lucky-text-primary underline underline-offset-2 hover:text-lucky-brand'
                            >
                                {t('blockedSeeList')}
                            </button>
                        </p>
                    )}

                    {(playedLoading || played.length > 0) && (
                        <Shelf
                            id='played'
                            strapline={t('onServerStrapline', {
                                server: selectedGuild.name,
                            })}
                            title={t('mostPlayed')}
                            actions={
                                layout.playedShown.length > GRID_PREVIEW ? (
                                    <button
                                        type='button'
                                        onClick={() =>
                                            setPlayedExpanded((v) => !v)
                                        }
                                        aria-expanded={playedExpanded}
                                        className='lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                                    >
                                        {playedExpanded
                                            ? t('showLess')
                                            : t('seeAll', {
                                                  count: layout.playedShown
                                                      .length,
                                              })}
                                    </button>
                                ) : undefined
                            }
                            placeholder={
                                playedLoading ? <ShelfSkeleton /> : undefined
                            }
                        >
                            {(playedExpanded
                                ? layout.playedShown
                                : layout.playedShown.slice(0, GRID_PREVIEW)
                            ).map((p) =>
                                renderCard(
                                    playedToArtist(p),
                                    t('plays', { count: p.plays }),
                                    'played-',
                                ),
                            )}
                        </Shelf>
                    )}

                    <section
                        ref={feedRef}
                        aria-labelledby='shelf-for-you'
                        className='scroll-mt-24 space-y-4'
                    >
                        <div>
                            <p className='mb-1 type-meta uppercase tracking-[0.14em] text-lucky-text-tertiary'>
                                {t('forYouStrapline')}
                            </p>
                            <h2
                                id='shelf-for-you'
                                className='type-h2 text-lucky-text-primary'
                            >
                                {t('discover')}
                            </h2>
                        </div>
                        {anchors.length > 0 && (
                            <div
                                role='radiogroup'
                                aria-label={t('similarTo')}
                                className='flex flex-wrap gap-2'
                            >
                                {[null, ...anchors].map((anchor) => {
                                    const key = anchor
                                        ? normalizeArtistKey(anchor.name)
                                        : null
                                    const selected = activeAnchor === key
                                    return (
                                        <button
                                            key={key ?? 'all'}
                                            type='button'
                                            role='radio'
                                            aria-checked={selected}
                                            onClick={() => setFeedAnchor(key)}
                                            className={
                                                selected
                                                    ? 'lucky-focus-visible flex items-center gap-2 rounded-full bg-lucky-text-primary py-1 pl-1 pr-3 type-body-sm font-medium text-lucky-bg-primary'
                                                    : 'lucky-focus-visible flex items-center gap-2 rounded-full bg-lucky-bg-tertiary py-1 pl-1 pr-3 type-body-sm font-medium text-lucky-text-primary hover:bg-lucky-bg-secondary'
                                            }
                                        >
                                            {anchor ? (
                                                <ArtistAvatar
                                                    name={anchor.name}
                                                    imageUrl={
                                                        anchor.imageUrl ??
                                                        photoFill.get(
                                                            foldArtistName(
                                                                anchor.name,
                                                            ),
                                                        ) ??
                                                        null
                                                    }
                                                    size='sm'
                                                    className='h-6 w-6'
                                                />
                                            ) : (
                                                <span className='w-1' />
                                            )}
                                            {anchor
                                                ? t('similarToName', {
                                                      name: capitalizeWords(
                                                          anchor.name,
                                                      ),
                                                  })
                                                : t('feedAll')}
                                        </button>
                                    )
                                })}
                            </div>
                        )}
                        {(!activeAnchor &&
                            suggestionsLoading &&
                            feedItems.length === 0) ||
                        feedLoading ||
                        activeLoading ? (
                            <ShelfSkeleton />
                        ) : activeAnchor && activeState?.status === 'error' ? (
                            <div className='flex flex-wrap items-center gap-3 rounded-xl border border-lucky-border p-5'>
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {t('similarUnavailable', {
                                        name: capitalizeWords(activeAnchorName),
                                    })}
                                </p>
                                <button
                                    type='button'
                                    onClick={retryActive}
                                    className='lucky-focus-visible rounded-full bg-lucky-brand-strong px-4 py-1.5 type-body-sm font-medium text-white hover:bg-lucky-brand-deep'
                                >
                                    {t('tryAgain')}
                                </button>
                            </div>
                        ) : activeAnchor && feedItems.length === 0 ? (
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('noSimilarFound', {
                                    name: capitalizeWords(activeAnchorName),
                                })}
                            </p>
                        ) : feedItems.length === 0 ? (
                            suggestionsError ? (
                                <div className='flex flex-wrap items-center gap-3 rounded-xl border border-lucky-border p-5'>
                                    <p className='type-body-sm text-lucky-text-secondary'>
                                        {t('suggestionsUnavailable')}
                                    </p>
                                    <button
                                        type='button'
                                        onClick={loadSuggestions}
                                        className='lucky-focus-visible rounded-full bg-lucky-brand-strong px-4 py-1.5 type-body-sm font-medium text-white hover:bg-lucky-brand-deep'
                                    >
                                        {t('tryAgain')}
                                    </button>
                                </div>
                            ) : (
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('noSuggestionsAvailable')}
                                </p>
                            )
                        ) : (
                            <ArtistGrid>
                                {feedItems.map(({ artist, from }) =>
                                    renderCard(
                                        artist,
                                        from
                                            ? t('similarToName', {
                                                  name: capitalizeWords(from),
                                              })
                                            : undefined,
                                        'feed-',
                                    ),
                                )}
                            </ArtistGrid>
                        )}
                        {!activeAnchor && (
                            <div
                                ref={sentinelRef}
                                className='flex justify-center pt-2'
                            >
                                {nextAnchors.length > 0 && canShowMore && (
                                    <button
                                        type='button'
                                        onClick={showMoreSimilar}
                                        className='lucky-focus-visible rounded-full px-5 py-2 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                                    >
                                        {t('showMore')}
                                    </button>
                                )}
                            </div>
                        )}
                    </section>
                </>
            )}
        </div>
    )
}
