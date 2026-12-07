import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

/** Shelves "Parecido com" built from liked and most played artists. */
const MAX_SIMILAR_SHELVES = 3
/** Shelves opened by a click or a like stay on top, up to this many. */
const MAX_OPENED_SHELVES = 2
const TOP_PLAYED_LIMIT = 20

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

    const [suggestions, setSuggestions] = useState<SpotifyArtist[]>([])
    const [suggestionsLoading, setSuggestionsLoading] = useState(true)
    const [suggestionsError, setSuggestionsError] = useState(false)

    const [played, setPlayed] = useState<PlayedArtist[]>([])
    const [playedLoading, setPlayedLoading] = useState(true)

    const [opened, setOpened] = useState<SpotifyArtist[]>([])
    const [related, setRelated] = useState<Map<string, RelatedState>>(new Map())
    const requestedRelated = useRef<Set<string>>(new Set())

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
        setRelated(new Map())
        requestedRelated.current = new Set()
        relatedGeneration.current += 1
        pendingKeys.current = new Set()
        setHiddenBlocked(new Set())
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

    const preferenceOf = useCallback(
        (name: string): TastePreference =>
            preferences.get(normalizeArtistKey(name))?.preference ?? null,
        [preferences],
    )

    // Anchors of the "Parecido com" shelves: what you opened or just liked,
    // then your likes (newest first), then what the server plays most.
    const anchors = useMemo(() => {
        const seen = new Set<string>()
        const pick: SpotifyArtist[] = []
        const add = (artist: SpotifyArtist) => {
            const key = normalizeArtistKey(artist.name)
            if (!key || seen.has(key) || hiddenBlocked.has(key)) return
            seen.add(key)
            pick.push(artist)
        }
        opened.slice(0, MAX_OPENED_SHELVES).forEach(add)
        const base = pick.length
        for (const candidate of [
            ...liked.map(prefToArtist),
            ...played.map(playedToArtist),
        ]) {
            if (pick.length - base >= MAX_SIMILAR_SHELVES) break
            add(candidate)
        }
        return pick
    }, [opened, liked, played, hiddenBlocked])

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
    }, [anchors])

    const openSimilar = useCallback((artist: SpotifyArtist) => {
        const key = normalizeArtistKey(artist.name)
        setOpened((prev) => [
            artist,
            ...prev.filter((a) => normalizeArtistKey(a.name) !== key),
        ])
        if (typeof window !== 'undefined') {
            window.scrollTo?.({ top: 0, behavior: 'smooth' })
        }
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
                        artistId: artist.id,
                        artistKey: key,
                        artistName: artist.name,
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
            setPreferences((prev) => {
                const map = new Map(prev)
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
            const previous = preferences.get(key)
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

            applyLocal(artist, next)
            if (next !== 'block') unhide()
            if (next === 'prefer') openSimilar(artist)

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
                savePreference(artist, previous?.preference ?? null, undefined)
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
        [guildId, preferences, applyLocal, openSimilar, savePreference, t],
    )

    const renderCard = (
        artist: SpotifyArtist,
        subtitle?: string,
        keyPrefix = '',
    ) => (
        <ArtistCard
            key={`${keyPrefix}${artist.id}-${normalizeArtistKey(artist.name)}`}
            name={artist.name}
            imageUrl={artist.imageUrl}
            subtitle={subtitle}
            preference={preferenceOf(artist.name)}
            onOpen={() => openSimilar(artist)}
            onPrefer={() => togglePreference(artist, 'prefer')}
            onBlock={() => togglePreference(artist, 'block')}
        />
    )

    const withoutBlocked = (artists: SpotifyArtist[], exclude?: string) =>
        artists.filter((a) => {
            const key = normalizeArtistKey(a.name)
            return key && key !== exclude && !hiddenBlocked.has(key)
        })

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
        <div className='space-y-10 pb-6'>
            <header className='space-y-5'>
                <div className='space-y-2'>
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
                        <div className='flex flex-wrap gap-x-5 gap-y-8'>
                            {searchResults.map((artist) => renderCard(artist))}
                        </div>
                    )}
                </section>
            ) : showAllLiked ? (
                <section className='space-y-5' aria-labelledby='liked-all'>
                    <div className='flex items-end justify-between gap-4'>
                        <div>
                            <p className='type-meta uppercase tracking-[0.14em] text-lucky-text-tertiary'>
                                {t('yourTasteStrapline')}
                            </p>
                            <h2
                                id='liked-all'
                                className='type-h2 text-lucky-text-primary'
                            >
                                {t('likedArtistsCount', {
                                    count: liked.length,
                                })}
                            </h2>
                        </div>
                        <button
                            type='button'
                            onClick={() => setSearchParams({})}
                            className='lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                        >
                            {t('back')}
                        </button>
                    </div>
                    <div className='flex flex-wrap gap-x-5 gap-y-8'>
                        {likedArtists.map((artist) => renderCard(artist))}
                    </div>
                </section>
            ) : (
                <>
                    <Shelf
                        id='liked'
                        strapline={t('yourTasteStrapline')}
                        title={t('likedArtists')}
                        actions={
                            liked.length > 0 ? (
                                <button
                                    type='button'
                                    onClick={() =>
                                        setSearchParams({ view: 'liked' })
                                    }
                                    className='lucky-focus-visible rounded-full px-4 py-1.5 type-body-sm font-medium ring-1 ring-lucky-border text-lucky-text-primary hover:bg-lucky-bg-tertiary'
                                >
                                    {t('seeAll', { count: liked.length })}
                                </button>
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
                        {likedArtists.map((artist) =>
                            renderCard(artist, undefined, 'liked-'),
                        )}
                    </Shelf>

                    {anchors.map((anchor) => {
                        const key = normalizeArtistKey(anchor.name)
                        const state = related.get(key)
                        const artists = withoutBlocked(
                            state?.artists ?? [],
                            key,
                        )
                        if (state?.status === 'error') return null
                        if (state?.status === 'ready' && artists.length === 0)
                            return null
                        return (
                            <Shelf
                                key={`similar-${key}`}
                                id={`similar-${key}`}
                                strapline={t('similarTo')}
                                title={capitalizeWords(anchor.name)}
                                anchor={
                                    <ArtistAvatar
                                        name={anchor.name}
                                        imageUrl={anchor.imageUrl}
                                        size='sm'
                                        className='h-12 w-12'
                                    />
                                }
                                placeholder={
                                    !state || state.status === 'loading' ? (
                                        <ShelfSkeleton />
                                    ) : undefined
                                }
                            >
                                {artists.map((artist) =>
                                    renderCard(artist, undefined, `${key}-`),
                                )}
                            </Shelf>
                        )
                    })}

                    {(playedLoading || played.length > 0) && (
                        <Shelf
                            id='played'
                            strapline={t('onServerStrapline', {
                                server: selectedGuild.name,
                            })}
                            title={t('mostPlayed')}
                            placeholder={
                                playedLoading ? <ShelfSkeleton /> : undefined
                            }
                        >
                            {played
                                .filter(
                                    (p) =>
                                        !hiddenBlocked.has(
                                            normalizeArtistKey(p.name),
                                        ),
                                )
                                .map((p) =>
                                    renderCard(
                                        playedToArtist(p),
                                        t('plays', { count: p.plays }),
                                        'played-',
                                    ),
                                )}
                        </Shelf>
                    )}

                    <Shelf
                        id='discover'
                        strapline={t('forYouStrapline')}
                        title={t('discover')}
                        placeholder={
                            suggestionsLoading ? (
                                <ShelfSkeleton />
                            ) : suggestionsError ? (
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
                            ) : withoutBlocked(suggestions).length === 0 ? (
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('noSuggestionsAvailable')}
                                </p>
                            ) : undefined
                        }
                    >
                        {withoutBlocked(suggestions).map((artist) =>
                            renderCard(artist, undefined, 'discover-'),
                        )}
                    </Shelf>

                    {blocked.length > 0 && (
                        <section
                            aria-labelledby='blocked-title'
                            className='space-y-3'
                        >
                            <div>
                                <h2
                                    id='blocked-title'
                                    className='type-title text-lucky-text-primary'
                                >
                                    {t('blockedTitle', {
                                        count: blocked.length,
                                    })}
                                </h2>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('blockedDescription')}
                                </p>
                            </div>
                            <ul className='divide-y divide-lucky-border-soft rounded-xl border border-lucky-border'>
                                {blocked.map((pref) => {
                                    const artist = prefToArtist(pref)
                                    const name = capitalizeWords(
                                        pref.artistName,
                                    )
                                    return (
                                        <li
                                            key={pref.artistKey}
                                            className='flex items-center gap-3 px-4 py-2.5'
                                        >
                                            <ArtistAvatar
                                                name={pref.artistName}
                                                imageUrl={pref.imageUrl}
                                                size='sm'
                                            />
                                            <span className='min-w-0 flex-1 truncate type-body-sm text-lucky-text-primary'>
                                                {name}
                                            </span>
                                            <button
                                                type='button'
                                                onClick={() =>
                                                    togglePreference(
                                                        artist,
                                                        'block',
                                                    )
                                                }
                                                aria-label={t('unblockArtist', {
                                                    name,
                                                })}
                                                className='lucky-focus-visible rounded-full px-3 py-1 text-xs font-medium ring-1 ring-lucky-border text-lucky-text-secondary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary'
                                            >
                                                {t('unblock')}
                                            </button>
                                        </li>
                                    )
                                })}
                            </ul>
                        </section>
                    )}
                </>
            )}
        </div>
    )
}
