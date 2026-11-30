import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Heart, Loader2, Music2, Search, X, Check } from 'lucide-react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { api } from '@/services/api'
import { ApiError } from '@/services/ApiError'
import type { SpotifyArtist, ArtistPreference } from '@/services/artistsApi'
import SectionHeader from '@/components/ui/SectionHeader'
import EmptyState from '@/components/ui/EmptyState'
import { capitalizeWords, cn } from '@/lib/utils'
import { avatarFallback } from '@/lib/artistAvatar'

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

interface ArtistTileProps {
    artist: SpotifyArtist
    size?: 'sm' | 'md' | 'lg' | 'xl'
    active?: boolean
    preference?: 'prefer' | 'block' | null
    onClick?: () => void
    onPrefer?: () => void
    onBlock?: () => void
}

function ArtistTile({
    artist,
    size = 'md',
    active = false,
    preference,
    onClick,
    onPrefer,
    onBlock,
}: ArtistTileProps) {
    const { t } = useTranslation('preferredArtists')
    const [isHovered, setIsHovered] = useState(false)
    const [isFocusWithin, setIsFocusWithin] = useState(false)
    const [imageBroken, setImageBroken] = useState(false)
    const [imageLoaded, setImageLoaded] = useState(false)
    const prefersReducedMotion = useReducedMotion()

    useEffect(() => {
        setImageBroken(false)
        setImageLoaded(false)
    }, [artist.imageUrl])

    const sizeClasses = {
        sm: 'w-14 h-14',
        md: 'w-20 h-20',
        lg: 'w-24 h-24',
        xl: 'w-32 h-32',
    }

    const textSize = {
        sm: 'text-xs',
        md: 'text-sm',
        lg: 'text-base',
        xl: 'text-base',
    }

    const name = capitalizeWords(artist.name)
    const fallback = avatarFallback(name)
    const showImage = Boolean(artist.imageUrl) && !imageBroken

    const getRingColor = () => {
        if (active) return 'ring-lucky-brand'
        if (preference === 'prefer') return 'ring-lucky-success'
        if (preference === 'block') return 'ring-lucky-error'
        return isHovered ? 'ring-lucky-brand' : 'ring-lucky-border'
    }

    return (
        <div
            className='relative'
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onFocus={() => setIsFocusWithin(true)}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                    setIsFocusWithin(false)
                }
            }}
        >
            <button
                type='button'
                onClick={onClick}
                className={cn(
                    'flex flex-col items-center gap-2 rounded-xl p-2 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus',
                    active
                        ? 'bg-lucky-bg-active'
                        : isHovered
                          ? 'bg-lucky-bg-tertiary'
                          : 'hover:bg-lucky-bg-tertiary',
                    !onClick && 'cursor-default',
                )}
            >
                <div
                    className={cn(
                        'relative shrink-0 rounded-full overflow-hidden ring-2 transition-all duration-150',
                        sizeClasses[size],
                        getRingColor(),
                        !prefersReducedMotion && isHovered && 'scale-105',
                    )}
                >
                    {(!showImage || !imageLoaded) && (
                        <div
                            data-testid='artist-fallback'
                            className={cn(
                                'absolute inset-0 flex items-center justify-center',
                                showImage && 'animate-pulse',
                            )}
                            style={{
                                backgroundColor: `hsl(${fallback.hue} 28% 24%)`,
                            }}
                            aria-hidden='true'
                        >
                            <span
                                className='font-semibold text-xl tracking-wide'
                                style={{
                                    color: `hsl(${fallback.hue} 45% 82%)`,
                                }}
                            >
                                {fallback.initials}
                            </span>
                        </div>
                    )}
                    {showImage && (
                        <img
                            src={artist.imageUrl ?? undefined}
                            alt={name}
                            className={cn(
                                'relative w-full h-full object-cover transition-opacity duration-200',
                                imageLoaded ? 'opacity-100' : 'opacity-0',
                            )}
                            loading='lazy'
                            referrerPolicy='no-referrer'
                            onLoad={() => setImageLoaded(true)}
                            onError={() => setImageBroken(true)}
                        />
                    )}
                    {preference === 'prefer' && (
                        <>
                            <div className='absolute inset-0 bg-white/20 flex items-center justify-center'>
                                <Check className='h-8 w-8 text-white drop-shadow-lg' />
                            </div>
                        </>
                    )}
                    {preference === 'block' && (
                        <>
                            <div className='absolute inset-0 bg-red-500/20 flex items-center justify-center'>
                                <X className='h-8 w-8 text-white drop-shadow-lg' />
                            </div>
                        </>
                    )}
                </div>
                <span
                    className={cn(
                        'max-w-[80px] text-center leading-tight font-medium line-clamp-2',
                        textSize[size],
                        active
                            ? 'text-lucky-text-primary'
                            : 'text-lucky-text-secondary transition-colors duration-150',
                        isHovered && 'text-lucky-text-primary',
                    )}
                >
                    {name}
                </span>
            </button>
            {(onPrefer || onBlock) && (isHovered || isFocusWithin) && (
                <div
                    className={cn(
                        'pointer-events-none absolute left-1/2 top-2 -translate-x-1/2',
                        sizeClasses[size],
                    )}
                >
                    {onPrefer && (
                        <button
                            type='button'
                            aria-label={t('preferArtist')}
                            onClick={(e) => {
                                e.stopPropagation()
                                onPrefer()
                            }}
                            className='pointer-events-auto absolute top-2 left-2 rounded-full bg-lucky-bg-primary/90 p-1.5 ring-1 ring-lucky-border hover:bg-lucky-brand transition-colors group'
                        >
                            <Heart className='h-4 w-4 text-lucky-brand-text group-hover:text-white' />
                        </button>
                    )}
                    {onBlock && (
                        <button
                            type='button'
                            aria-label={t('blockArtist')}
                            onClick={(e) => {
                                e.stopPropagation()
                                onBlock()
                            }}
                            className='pointer-events-auto absolute top-2 right-2 group rounded-full bg-lucky-bg-primary/90 p-1.5 ring-1 ring-lucky-border hover:bg-lucky-error transition-colors'
                        >
                            <X className='h-4 w-4 text-lucky-error-text group-hover:text-white' />
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}

/**
 * A 503 here means Spotify answered too slowly (a slow or rate-limited
 * lookup), and that slow lookup keeps filling the server's caches after the
 * answer, so a second try a few seconds later usually has artists. Retry
 * quietly before showing an error.
 */
const SUGGESTION_RETRY_DELAYS_MS = [3_000, 8_000]

async function fetchSuggestionsWithRetry(
    guildId: string | undefined,
): Promise<SpotifyArtist[]> {
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await api.artists.getSuggestions(guildId)
            return res.data.artists
        } catch (err) {
            const delay = SUGGESTION_RETRY_DELAYS_MS[attempt]
            const retryable = err instanceof ApiError && err.status === 503
            if (!retryable || delay === undefined) throw err
            await new Promise((resolve) => setTimeout(resolve, delay))
        }
    }
}

export default function PreferredArtistsPage() {
    const { t } = useTranslation('preferredArtists')
    const { selectedGuild } = useGuildSelection()
    const guildId = selectedGuild?.id
    const prefersReducedMotion = useReducedMotion()
    const [searchParams, setSearchParams] = useSearchParams()
    const currentTab = (searchParams.get('tab') || 'discover') as
        'discover' | 'preferred' | 'blocked'

    const [query, setQuery] = useState('')
    const [searchResults, setSearchResults] = useState<SpotifyArtist[]>([])
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState<string | null>(null)

    const [suggestionsLoading, setSuggestionsLoading] = useState(true)
    const [suggestionsError, setSuggestionsError] = useState<string | null>(
        null,
    )

    const [savedPreferences, setSavedPreferences] = useState<
        Map<string, ArtistPreference>
    >(new Map())

    const [feedArtists, setFeedArtists] = useState<SpotifyArtist[]>([])
    const [feedChildren, setFeedChildren] = useState<Map<string, string[]>>(
        new Map(),
    )
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const [loadingId, setLoadingId] = useState<string | null>(null)

    const [unsavedChanges, setUnsavedChanges] = useState<
        Map<string, { preference: 'prefer' | 'block'; artist: SpotifyArtist }>
    >(new Map())
    const [isSaving, setIsSaving] = useState(false)

    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const loadPreferences = useCallback(async () => {
        if (!guildId) return
        try {
            const res = await api.artists.getPreferences(guildId)
            const map = new Map<string, ArtistPreference>()
            for (const p of res.data.preferences) {
                map.set(p.artistKey, p)
            }
            setSavedPreferences(map)
        } catch {
            // best-effort; saved preferences just stay empty on failure
        }
    }, [guildId])

    const loadSuggestions = useCallback(async () => {
        setSuggestionsLoading(true)
        setSuggestionsError(null)
        try {
            setFeedArtists(await fetchSuggestionsWithRetry(guildId))
        } catch {
            setFeedArtists([])
            // The server's own text is English-only and reads like an
            // outage; say what to do instead.
            setSuggestionsError('suggestionsUnavailable')
        } finally {
            setSuggestionsLoading(false)
        }
    }, [guildId])

    useEffect(() => {
        loadPreferences()
        loadSuggestions()
    }, [loadPreferences, loadSuggestions])

    useEffect(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current)
        const trimmed = query.trim()
        if (!trimmed) {
            setSearchResults([])
            setSearchError(null)
            return
        }
        debounceRef.current = setTimeout(async () => {
            setSearching(true)
            setSearchError(null)
            try {
                const res = await api.artists.search(trimmed)
                setSearchResults(res.data.artists)
            } catch {
                setSearchError('Failed to search artists')
                setSearchResults([])
            } finally {
                setSearching(false)
            }
        }, 400)
        return () => {
            if (debounceRef.current) clearTimeout(debounceRef.current)
        }
    }, [query])

    const collapse = useCallback(
        (parentId: string) => {
            const toRemove = new Set<string>([parentId])
            const queue = [parentId]
            while (queue.length > 0) {
                const id = queue.shift()!
                const childIds = feedChildren.get(id) ?? []
                for (const childId of childIds) {
                    toRemove.add(childId)
                    queue.push(childId)
                }
            }
            setFeedArtists((prev) => prev.filter((a) => !toRemove.has(a.id)))
            setExpanded((prev) => {
                const next = new Set(prev)
                next.delete(parentId)
                return next
            })
            setFeedChildren((prev) => {
                const next = new Map(prev)
                for (const id of toRemove) {
                    next.delete(id)
                }
                return next
            })
        },
        [feedChildren],
    )

    const expandArtist = useCallback(
        async (artist: SpotifyArtist) => {
            if (expanded.has(artist.id)) {
                collapse(artist.id)
                return
            }

            setLoadingId(artist.id)
            try {
                const res = await api.artists.getRelated(artist.id, artist.name)

                const existingKeys = new Set<string>()
                for (const a of feedArtists) {
                    existingKeys.add(normalizeArtistKey(a.name))
                }
                for (const key of savedPreferences.keys()) {
                    existingKeys.add(key)
                }
                for (const key of unsavedChanges.keys()) {
                    existingKeys.add(key)
                }

                const filteredArtists = res.data.artists.filter(
                    (relatedArtist) => {
                        const k = normalizeArtistKey(relatedArtist.name)
                        return !existingKeys.has(k)
                    },
                )

                const artistIndex = feedArtists.findIndex(
                    (a) => a.id === artist.id,
                )
                if (artistIndex >= 0 && filteredArtists.length > 0) {
                    setFeedArtists((prev) => {
                        const next = [...prev]
                        next.splice(artistIndex + 1, 0, ...filteredArtists)
                        return next
                    })

                    setFeedChildren((prev) => {
                        const next = new Map(prev)
                        next.set(
                            artist.id,
                            filteredArtists.map((a) => a.id),
                        )
                        return next
                    })
                }

                setExpanded((prev) => new Set(prev).add(artist.id))
            } catch {
                // best-effort; expansion state just doesn't update on failure
            } finally {
                setLoadingId(null)
            }
        },
        [feedArtists, expanded, savedPreferences, unsavedChanges, collapse],
    )

    const togglePreference = useCallback(
        (artist: SpotifyArtist, preference: 'prefer' | 'block') => {
            const key = normalizeArtistKey(artist.name)
            setUnsavedChanges((prev) => {
                const next = new Map(prev)
                const current = next.get(key)?.preference
                if (current === preference) {
                    next.delete(key)
                } else {
                    next.set(key, { preference, artist })
                }
                return next
            })
        },
        [],
    )

    const handleSavePreferences = useCallback(async () => {
        if (!guildId || unsavedChanges.size === 0) return
        setIsSaving(true)
        try {
            const items = Array.from(unsavedChanges.entries()).map(
                ([_key, { preference, artist }]) => ({
                    artistId: artist.id,
                    artistKey: _key,
                    artistName: artist.name,
                    imageUrl: artist.imageUrl,
                    preference,
                }),
            )
            await api.artists.savePreferencesBatch({
                guildId,
                items,
            })
            await loadPreferences()
            setUnsavedChanges(new Map())
        } catch {
            // best-effort; unsaved changes stay pending on failure
        } finally {
            setIsSaving(false)
        }
    }, [guildId, unsavedChanges, loadPreferences])

    const blockedArtists = [...savedPreferences.values()].filter(
        (p) => p.preference === 'block',
    )

    const preferredArtists = [...savedPreferences.values()].filter(
        (p) => p.preference === 'prefer',
    )

    const preferredSpotifyIds = new Set(
        preferredArtists
            .map((p) => p.spotifyId)
            .filter((id): id is string => Boolean(id)),
    )
    const preferredKeys = new Set(preferredArtists.map((p) => p.artistKey))

    const displayArtists = (query.trim() ? searchResults : feedArtists).filter(
        (artist) =>
            !preferredSpotifyIds.has(artist.id) &&
            !preferredKeys.has(normalizeArtistKey(artist.name)),
    )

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

    return (
        <div className='space-y-6'>
            <SectionHeader
                eyebrow={t('musicPersonalization')}
                title={t('musicalTaste')}
                description={t('chooseArtistsDescription')}
                actions={<Heart className='h-5 w-5 text-lucky-accent' />}
            />

            {}
            <div className='surface-panel p-4 border border-lucky-border'>
                <div className='flex gap-2'>
                    {(['discover', 'preferred', 'blocked'] as const).map(
                        (tab) => {
                            const counts = {
                                discover: feedArtists.length,
                                preferred: preferredArtists.length,
                                blocked: blockedArtists.length,
                            }
                            return (
                                <button
                                    key={tab}
                                    type='button'
                                    onClick={() => setSearchParams({ tab })}
                                    className={cn(
                                        'px-4 py-2 rounded-lg font-medium transition-colors flex items-center gap-2',
                                        currentTab === tab
                                            ? 'bg-lucky-brand-strong text-white'
                                            : 'bg-lucky-bg-tertiary text-lucky-text-secondary hover:bg-lucky-bg-active',
                                    )}
                                >
                                    <span className='capitalize'>
                                        {tab === 'discover' && t('discoverTab')}
                                        {tab === 'preferred' &&
                                            t('preferredTab')}
                                        {tab === 'blocked' && t('blockedTab')}
                                    </span>
                                    <span
                                        className={cn(
                                            'inline-flex items-center justify-center h-5 px-1.5 rounded-full text-xs font-medium',
                                            currentTab === tab
                                                ? 'bg-white/20 text-white'
                                                : 'bg-lucky-bg-primary text-lucky-brand-text',
                                        )}
                                    >
                                        {counts[tab]}
                                    </span>
                                </button>
                            )
                        },
                    )}
                </div>
            </div>

            <div className='space-y-4'>
                {}
                {currentTab === 'discover' && (
                    <div className='surface-panel p-4 border border-lucky-border'>
                        <div className='relative'>
                            <Search className='absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-lucky-text-subtle' />
                            <input
                                type='text'
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={t('searchForArtist')}
                                className='w-full rounded-lg border border-lucky-border bg-lucky-bg-tertiary py-2.5 pl-9 pr-10 type-body-sm text-lucky-text-primary placeholder:text-lucky-text-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus:border-lucky-focus focus:bg-lucky-bg-primary'
                            />
                            {query && (
                                <button
                                    type='button'
                                    onClick={() => setQuery('')}
                                    className='absolute right-3 top-1/2 -translate-y-1/2 text-lucky-text-subtle hover:text-lucky-text-primary'
                                >
                                    <X className='h-3.5 w-3.5' />
                                </button>
                            )}
                        </div>

                        {searching && (
                            <div className='flex items-center justify-center py-6'>
                                <Loader2 className='h-5 w-5 animate-spin text-lucky-text-tertiary' />
                                <span className='text-lucky-text-tertiary text-sm'>
                                    {t('searching')}
                                </span>
                            </div>
                        )}

                        {searchError && (
                            <p className='mt-3 type-body-sm text-lucky-error-text'>
                                {t('failedToSearchArtists')}
                            </p>
                        )}

                        {!searching &&
                            query.trim() &&
                            searchResults.length === 0 &&
                            !searchError && (
                                <p className='mt-3 type-body-sm text-lucky-text-tertiary'>
                                    {t('noArtistsFound', { query })}
                                </p>
                            )}

                        {!searching && !query.trim() && suggestionsLoading && (
                            <div className='flex items-center justify-center py-6'>
                                <Loader2 className='h-5 w-5 animate-spin text-lucky-text-tertiary' />
                                <span className='text-lucky-text-tertiary text-sm'>
                                    {t('searching')}
                                </span>
                            </div>
                        )}

                        {!searching && displayArtists.length > 0 && (
                            <motion.div
                                layout
                                className='mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 isolate relative z-0'
                            >
                                <AnimatePresence mode='popLayout'>
                                    {displayArtists.map((artist) => {
                                        const key = normalizeArtistKey(
                                            artist.name,
                                        )
                                        const unsaved =
                                            unsavedChanges.get(key)
                                                ?.preference ?? null
                                        const pref =
                                            unsaved ??
                                            savedPreferences.get(key)
                                                ?.preference ??
                                            null
                                        const isExpanded = expanded.has(
                                            artist.id,
                                        )
                                        const isLoading =
                                            loadingId === artist.id

                                        return (
                                            <motion.div
                                                key={artist.id + key}
                                                layout
                                                initial={
                                                    prefersReducedMotion
                                                        ? undefined
                                                        : {
                                                              opacity: 0,
                                                              scale: 0.8,
                                                          }
                                                }
                                                animate={
                                                    prefersReducedMotion
                                                        ? undefined
                                                        : {
                                                              opacity: 1,
                                                              scale: 1,
                                                          }
                                                }
                                                exit={
                                                    prefersReducedMotion
                                                        ? undefined
                                                        : {
                                                              opacity: 0,
                                                              scale: 0.8,
                                                          }
                                                }
                                                transition={
                                                    prefersReducedMotion
                                                        ? {}
                                                        : { duration: 0.2 }
                                                }
                                            >
                                                <ArtistTile
                                                    artist={artist}
                                                    size='xl'
                                                    active={
                                                        isExpanded || isLoading
                                                    }
                                                    preference={pref}
                                                    onClick={() =>
                                                        expandArtist(artist)
                                                    }
                                                    onPrefer={() => {
                                                        // Liking an artist opens
                                                        // its similar artists right
                                                        // after it, so the grid grows
                                                        // with what you like.
                                                        const liking =
                                                            pref !== 'prefer'
                                                        togglePreference(
                                                            artist,
                                                            'prefer',
                                                        )
                                                        if (
                                                            liking &&
                                                            !isExpanded &&
                                                            !isLoading
                                                        ) {
                                                            void expandArtist(
                                                                artist,
                                                            )
                                                        }
                                                    }}
                                                    onBlock={() =>
                                                        togglePreference(
                                                            artist,
                                                            'block',
                                                        )
                                                    }
                                                />
                                            </motion.div>
                                        )
                                    })}
                                </AnimatePresence>
                            </motion.div>
                        )}

                        {!searching &&
                            !query.trim() &&
                            suggestionsError &&
                            !suggestionsLoading && (
                                <div className='py-6 text-center space-y-3'>
                                    <p className='type-body-sm text-lucky-error-text'>
                                        {t(suggestionsError)}
                                    </p>
                                    <button
                                        type='button'
                                        onClick={loadSuggestions}
                                        className='lucky-focus-visible rounded-lg bg-lucky-brand-strong px-4 py-2 type-body-sm font-medium text-white hover:bg-lucky-brand-deep'
                                    >
                                        {t('tryAgain')}
                                    </button>
                                </div>
                            )}

                        {!query.trim() &&
                            displayArtists.length === 0 &&
                            !suggestionsLoading &&
                            !suggestionsError && (
                                <div className='py-6 text-center'>
                                    <p className='type-body-sm text-lucky-text-tertiary'>
                                        {t('noSuggestionsAvailable')}
                                    </p>
                                </div>
                            )}
                    </div>
                )}

                {}
                {currentTab === 'preferred' && (
                    <div className='surface-panel p-4 border border-lucky-border'>
                        {preferredArtists.length === 0 ? (
                            <EmptyState
                                icon={
                                    <Heart
                                        className='h-10 w-10'
                                        aria-hidden='true'
                                    />
                                }
                                title={t('noPreferredArtistsYet')}
                                description={t('addFromDiscover')}
                            />
                        ) : (
                            <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5'>
                                {preferredArtists.map((pref) => {
                                    const artist = prefToArtist(pref)
                                    return (
                                        <div
                                            key={pref.id}
                                            className='transition-opacity'
                                        >
                                            <ArtistTile
                                                artist={artist}
                                                size='lg'
                                                preference='prefer'
                                                onClick={async () => {
                                                    if (!guildId) return
                                                    await api.artists.deletePreference(
                                                        pref.artistKey,
                                                        guildId,
                                                    )
                                                    await loadPreferences()
                                                }}
                                            />
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                )}

                {}
                {currentTab === 'blocked' && (
                    <div className='surface-panel p-4 border border-lucky-border'>
                        {blockedArtists.length === 0 ? (
                            <EmptyState
                                icon={
                                    <X
                                        className='h-10 w-10'
                                        aria-hidden='true'
                                    />
                                }
                                title={t('noBlockedArtists')}
                                description={t('blockArtistsDescription')}
                            />
                        ) : (
                            <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5'>
                                {blockedArtists.map((pref) => {
                                    const artist = prefToArtist(pref)
                                    return (
                                        <div
                                            key={pref.id}
                                            className='transition-opacity'
                                        >
                                            <ArtistTile
                                                artist={artist}
                                                size='lg'
                                                preference='block'
                                                onClick={async () => {
                                                    if (!guildId) return
                                                    await api.artists.deletePreference(
                                                        pref.artistKey,
                                                        guildId,
                                                    )
                                                    await loadPreferences()
                                                }}
                                            />
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                )}

                {unsavedChanges.size > 0 && (
                    <button
                        type='button'
                        onClick={handleSavePreferences}
                        disabled={isSaving}
                        className={cn(
                            'lucky-focus-visible w-full rounded-lg px-4 py-2.5 type-body-sm font-medium transition-colors',
                            isSaving
                                ? 'bg-lucky-brand-strong/50 text-white'
                                : 'bg-lucky-brand-strong text-white hover:bg-lucky-brand-deep',
                        )}
                    >
                        {isSaving ? (
                            <div className='flex items-center justify-center gap-2'>
                                <Loader2 className='h-4 w-4 animate-spin' />
                                {t('saving')}
                            </div>
                        ) : (
                            t('savePreferences', { count: unsavedChanges.size })
                        )}
                    </button>
                )}
            </div>
        </div>
    )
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
