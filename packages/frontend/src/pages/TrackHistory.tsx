import {
    useState,
    useEffect,
    useCallback,
    useMemo,
    type ReactNode,
} from 'react'
import { History, BarChart3, Music2, Trash2, Clock } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { useGuildStore } from '@/stores/guildStore'
import { hasModuleAccess } from '@/lib/rbac'
import { api } from '@/services/api'
import StatTile from '@/components/ui/StatTile'
import TrackCover from '@/components/Music/TrackCover'
import ArtistAvatar from '@/components/Music/ArtistAvatar'
import { useArtistPhotos } from '@/hooks/useArtistPhotos'
import EmptyState from '@/components/ui/EmptyState'
import SectionHeader from '@/components/ui/SectionHeader'
import Button from '@/components/ui/Button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from '@/components/ui/dialog'

interface TrackEntry {
    trackId: string
    title: string
    author: string
    duration: string
    url: string
    timestamp: number
    playedBy?: string
    playedByName?: string | null
    thumbnail?: string
}

interface TopTrack {
    trackId: string
    title: string
    author?: string
    url?: string
    thumbnail?: string
    plays: number
}

interface Stats {
    totalTracks: number
    totalPlayTime: number
    topArtists: Array<{ artist: string; plays: number }>
    topTracks: TopTrack[]
    lastUpdated: string
}

function formatPlayTime(seconds: number): string {
    const hrs = Math.floor(seconds / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    if (hrs > 0) return `${hrs}h ${mins}m`
    return `${mins}m`
}

function formatTimeAgo(timestamp: number, t: TFunction): string {
    const diff = Date.now() - timestamp
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return t('trackHistory.justNow')
    if (mins < 60) return t('trackHistory.minutesAgo', { minutes: mins })
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return t('trackHistory.hoursAgo', { hours: hrs })
    return t('trackHistory.daysAgo', { days: Math.floor(hrs / 24) })
}

const PAGE_SIZE = 50

export default function TrackHistoryPage() {
    const { t } = useTranslation()
    const { selectedGuild } = useGuildSelection()
    const { memberContext } = useGuildStore()
    const guildId = selectedGuild?.id
    const effectiveAccess =
        memberContext?.effectiveAccess ?? selectedGuild?.effectiveAccess
    const canManageMusic = hasModuleAccess(effectiveAccess, 'music', 'manage')
    const [history, setHistory] = useState<TrackEntry[]>([])
    const [stats, setStats] = useState<Stats | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [showClearDialog, setShowClearDialog] = useState(false)
    const [isClearing, setIsClearing] = useState(false)
    const [isLoadingMore, setIsLoadingMore] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [page, setPage] = useState(1)
    const [total, setTotal] = useState(0)
    const topArtistNames = useMemo(
        () =>
            (stats?.topArtists ?? [])
                .slice(0, RANKING_ROWS)
                .map((a) => a.artist),
        [stats],
    )
    const artistPhotos = useArtistPhotos(topArtistNames)

    const loadData = useCallback(
        async (reset = true) => {
            if (!guildId) return
            if (reset) {
                setIsLoading(true)
                setHistory([])
                setPage(1)
            } else {
                setIsLoadingMore(true)
            }
            setError(null)
            try {
                const offset = reset ? 0 : (page - 1) * PAGE_SIZE
                const [histRes, statsRes] = await Promise.all([
                    api.trackHistory.getHistory(guildId, PAGE_SIZE, offset),
                    reset
                        ? api.trackHistory.getStats(guildId)
                        : Promise.resolve(null),
                ])
                if (reset) {
                    setHistory(histRes.data.history)
                    setStats(statsRes?.data.stats ?? null)
                } else {
                    setHistory((prev) => [...prev, ...histRes.data.history])
                }
                setTotal(histRes.data.total)
            } catch {
                setError(t('trackHistory.failedToLoadHistory'))
            } finally {
                setIsLoading(false)
                setIsLoadingMore(false)
            }
        },
        [guildId, page],
    )

    useEffect(() => {
        loadData(true)
    }, [guildId])

    useEffect(() => {
        if (page > 1) {
            loadData(false)
        }
    }, [page])

    const handleClear = async () => {
        if (!guildId || isClearing) return
        setIsClearing(true)
        try {
            await api.trackHistory.clearHistory(guildId)
            setHistory([])
            setStats(null)
            setTotal(0)
            setPage(1)
        } catch {
            setError(t('trackHistory.failedToClearHistory'))
        } finally {
            setIsClearing(false)
            setShowClearDialog(false)
        }
    }

    const handleLoadMore = () => {
        setPage((prev) => prev + 1)
    }

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<History className='h-10 w-10' aria-hidden='true' />}
                title={t('trackHistory.noServerSelected')}
                description={t('trackHistory.selectServerToViewHistory')}
            />
        )
    }

    return (
        <div className='space-y-6 px-1 sm:px-0'>
            <SectionHeader
                eyebrow={t('sidebar.sections.media')}
                title={t('trackHistory.trackHistory')}
                description={t('layout.routes.trackHistory.subtitle')}
                actions={
                    history.length > 0 &&
                    canManageMusic && (
                        <button
                            onClick={() => setShowClearDialog(true)}
                            className='flex min-h-[44px] items-center gap-2 rounded-sm bg-lucky-error/10 px-3 type-body-sm font-semibold uppercase text-lucky-error-text transition-colors hover:bg-lucky-error/20'
                        >
                            <Trash2 className='h-4 w-4' />
                            {t('trackHistory.clear')}
                        </button>
                    )
                }
            />

            {error && (
                <div className='p-3 rounded-lg bg-lucky-error/10 text-lucky-error-text type-body-sm'>
                    {error}
                </div>
            )}

            {isLoading ? (
                <div className='space-y-3'>
                    {[...Array(3)].map((_, i) => (
                        <div
                            key={i}
                            className='h-16 rounded-lg bg-lucky-bg-tertiary animate-pulse'
                        />
                    ))}
                </div>
            ) : (
                <>
                    {stats && (
                        <div className='grid grid-cols-1 gap-3 lg:grid-cols-3'>
                            {stats.topTracks[0] ? (
                                <MostPlayedHero
                                    track={stats.topTracks[0]}
                                    label={t('trackHistory.mostPlayed')}
                                    plays={t('trackHistory.playsCount', {
                                        count: stats.topTracks[0].plays,
                                    })}
                                />
                            ) : null}
                            <div
                                className={
                                    stats.topTracks[0]
                                        ? 'grid grid-cols-2 gap-3 lg:grid-cols-1'
                                        : 'grid grid-cols-2 gap-3 lg:col-span-3'
                                }
                            >
                                <StatTile
                                    icon={<Music2 className='w-4 h-4' />}
                                    label={t('trackHistory.tracksPlayed')}
                                    value={stats.totalTracks}
                                    tone='brand'
                                />
                                <StatTile
                                    icon={<Clock className='w-4 h-4' />}
                                    label={t('trackHistory.playTime')}
                                    value={formatPlayTime(stats.totalPlayTime)}
                                    tone='neutral'
                                />
                            </div>
                        </div>
                    )}

                    {stats && stats.topTracks.length > 0 && (
                        <div className='grid grid-cols-1 sm:grid-cols-2 gap-4'>
                            <RankingCard
                                title={t('trackHistory.topTracks')}
                                items={stats.topTracks.map((t) => ({
                                    label: t.title,
                                    sublabel: t.author,
                                    count: t.plays,
                                    cover: (
                                        <TrackCover
                                            thumbnail={t.thumbnail}
                                            url={t.url}
                                            size='xs'
                                        />
                                    ),
                                }))}
                            />
                            <RankingCard
                                title={t('trackHistory.topArtists')}
                                items={stats.topArtists.map((a) => ({
                                    label: a.artist,
                                    count: a.plays,
                                    cover: (
                                        <ArtistAvatar
                                            name={a.artist}
                                            imageUrl={artistPhotos[a.artist]}
                                        />
                                    ),
                                }))}
                            />
                        </div>
                    )}

                    <div className='space-y-1'>
                        <div className='flex items-center justify-between px-1 mb-3'>
                            <h2 className='type-meta text-lucky-text-tertiary uppercase tracking-wide font-semibold'>
                                {t('trackHistory.recentTracks')}
                            </h2>
                            {total > 0 && (
                                <span className='type-body-sm text-lucky-text-tertiary'>
                                    {t('trackHistory.showing', {
                                        count: history.length,
                                        total: total,
                                    })}
                                </span>
                            )}
                        </div>
                        {history.length === 0 ? (
                            <EmptyState
                                icon={
                                    <History
                                        className='h-10 w-10'
                                        aria-hidden='true'
                                    />
                                }
                                title={t('trackHistory.noTracksPlayed')}
                                description={t(
                                    'trackHistory.playMusicToSeeHistory',
                                )}
                                className='min-h-[180px]'
                            />
                        ) : (
                            <div className='space-y-1'>
                                <div
                                    className='surface-panel border border-lucky-border divide-y divide-lucky-border overflow-hidden'
                                    role='list'
                                >
                                    {history.map((track, i) => (
                                        <div
                                            key={`${track.trackId}-${i}`}
                                            className='flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-lucky-bg-active/25 sm:gap-4 sm:px-4'
                                            role='listitem'
                                        >
                                            <TrackCover
                                                thumbnail={track.thumbnail}
                                                url={track.url}
                                                size='md'
                                            />

                                            <div className='flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 items-start'>
                                                <div className='min-w-0'>
                                                    <a
                                                        href={track.url}
                                                        target='_blank'
                                                        rel='noopener noreferrer'
                                                        className='type-body text-lucky-text-primary truncate block hover:text-lucky-brand-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus'
                                                    >
                                                        {track.title}
                                                    </a>
                                                    <p className='type-body-sm text-lucky-text-tertiary truncate'>
                                                        {track.author}
                                                    </p>
                                                </div>

                                                <div className='hidden sm:block min-w-0'>
                                                    <p className='type-body-sm text-lucky-text-tertiary'>
                                                        {track.duration}
                                                    </p>
                                                    {track.playedByName && (
                                                        <p className='type-body-sm text-lucky-text-tertiary'>
                                                            <Trans
                                                                i18nKey='trackHistory.playedBy'
                                                                values={{
                                                                    user: track.playedByName,
                                                                }}
                                                                components={{
                                                                    bold: (
                                                                        <span className='text-lucky-text-secondary font-medium' />
                                                                    ),
                                                                }}
                                                            />
                                                        </p>
                                                    )}
                                                </div>

                                                <div className='hidden sm:flex sm:justify-end sm:items-start'>
                                                    <span className='type-body-sm text-lucky-text-tertiary'>
                                                        {formatTimeAgo(
                                                            track.timestamp,
                                                            t,
                                                        )}
                                                    </span>
                                                </div>
                                            </div>

                                            <span className='type-body-sm text-lucky-text-tertiary sm:hidden shrink-0'>
                                                {formatTimeAgo(
                                                    track.timestamp,
                                                    t,
                                                )}
                                            </span>
                                        </div>
                                    ))}
                                </div>

                                {history.length < total && (
                                    <button
                                        onClick={handleLoadMore}
                                        disabled={isLoadingMore}
                                        className='w-full mt-4 px-4 py-3 rounded-sm border border-lucky-border text-lucky-text-secondary type-body-sm font-semibold uppercase hover:text-lucky-text-primary hover:bg-lucky-bg-active transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
                                    >
                                        {isLoadingMore
                                            ? t('trackHistory.loading')
                                            : t('trackHistory.loadMore', {
                                                  remaining:
                                                      total - history.length,
                                              })}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </>
            )}

            <Dialog
                open={showClearDialog}
                onOpenChange={(open) => !isClearing && setShowClearDialog(open)}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {t('trackHistory.clearConfirmTitle')}
                        </DialogTitle>
                        <DialogDescription>
                            {t('trackHistory.clearConfirmDescription')}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button
                            variant='secondary'
                            onClick={() => setShowClearDialog(false)}
                            disabled={isClearing}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            variant='destructive'
                            onClick={handleClear}
                            disabled={isClearing}
                        >
                            {t('trackHistory.clear')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}

// Rows shown per ranking card.
const RANKING_ROWS = 5

function RankingCard({
    title,
    items,
}: {
    title: string
    items: Array<{
        label: string
        sublabel?: string
        count: number
        cover?: ReactNode
    }>
}) {
    const max = items[0]?.count ?? 1
    return (
        <div className='p-4 rounded-sm bg-lucky-bg-tertiary border border-lucky-border'>
            <h3 className='type-title mb-3 text-lucky-text-primary'>{title}</h3>
            <div className='space-y-2.5'>
                {items.slice(0, RANKING_ROWS).map((item, i) => (
                    <div key={item.label} className='flex items-center gap-3'>
                        {item.cover ?? (
                            <span className='type-meta text-lucky-text-tertiary w-4'>
                                {i + 1}
                            </span>
                        )}
                        <div className='flex-1 min-w-0'>
                            <div className='flex items-center justify-between mb-0.5'>
                                <span className='type-body-sm text-lucky-text-primary truncate'>
                                    {item.label}
                                    {item.sublabel && (
                                        <span className='text-lucky-text-tertiary'>
                                            {' · '}
                                            {item.sublabel}
                                        </span>
                                    )}
                                </span>
                                <span className='type-body-sm text-lucky-text-tertiary ml-2 shrink-0'>
                                    {item.count}
                                </span>
                            </div>
                            <div className='h-1 bg-lucky-bg-active rounded-full overflow-hidden'>
                                <div
                                    className='h-full bg-lucky-brand rounded-full'
                                    style={{
                                        width: `${(item.count / max) * 100}%`,
                                    }}
                                />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}

function MostPlayedHero({
    track,
    label,
    plays,
}: {
    track: TopTrack
    label: string
    plays: string
}) {
    return (
        <div className='relative flex items-center gap-4 overflow-hidden rounded-sm border border-lucky-border bg-lucky-bg-tertiary p-4 lg:col-span-2 sm:gap-5 sm:p-5'>
            <TrackCover
                thumbnail={track.thumbnail}
                url={track.url}
                size='lg'
                className='shadow-lg shadow-black/30 sm:h-28 sm:w-28'
            />
            <div className='min-w-0 flex-1'>
                <p className='type-meta mb-1 flex items-center gap-1.5 font-semibold uppercase tracking-wide text-lucky-brand-text'>
                    <BarChart3 className='h-3.5 w-3.5' aria-hidden='true' />
                    {label}
                </p>
                <p className='type-h2 truncate text-lucky-text-primary'>
                    {track.title}
                </p>
                {track.author && (
                    <p className='type-body-sm truncate text-lucky-text-secondary'>
                        {track.author}
                    </p>
                )}
                <p className='type-body-sm mt-2 text-lucky-text-tertiary'>
                    {plays}
                </p>
            </div>
        </div>
    )
}
