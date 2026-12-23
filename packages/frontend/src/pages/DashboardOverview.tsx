import { useMemo, type ReactElement } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import {
    Activity,
    AlertTriangle,
    ArrowRight,
    Ban,
    CalendarDays,
    Clock,
    History,
    MessageSquare,
    Music,
    ScrollText,
    Shield,
    ShieldAlert,
    TrendingUp,
    Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import Skeleton from '@/components/ui/Skeleton'
import SectionHeader from '@/components/ui/SectionHeader'
import EmptyState from '@/components/ui/EmptyState'
import TrackCover from '@/components/Music/TrackCover'
import StatTile from '@/components/ui/StatTile'
import { useGuildStore } from '@/stores/guildStore'
import { hasModuleAccess } from '@/lib/rbac'
import { cn } from '@/lib/utils'
import {
    useModerationCases,
    useModerationStats,
} from '@/hooks/useModerationQueries'
import { useRecentTracks } from '@/hooks/useTrackHistoryQueries'
import { useLevelLeaderboard } from '@/hooks/useLevelQueries'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import NowPlayingCard from '@/components/Overview/NowPlayingCard'
import WeekSummaryCard from '@/components/Overview/WeekSummaryCard'
import type { ModerationCase, ModuleKey } from '@/types'

const ACTION_COLORS: Record<string, string> = {
    warn: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
    mute: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
    kick: 'bg-red-500/15 text-red-400 border-red-500/30',
    ban: 'bg-red-600/15 text-red-300 border-red-600/30',
    unban: 'bg-green-500/15 text-green-400 border-green-500/30',
    unmute: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
}

const ACTION_ICONS: Record<
    string,
    React.ComponentType<{ className?: string }>
> = {
    warn: AlertTriangle,
    mute: Clock,
    kick: ShieldAlert,
    ban: Ban,
    unban: Shield,
    unmute: Shield,
}

function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)

    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`

    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`

    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`

    return new Date(dateStr).toLocaleDateString()
}

type CompactStatTone = 'brand' | 'accent' | 'success' | 'warning' | 'neutral'

const compactToneClass: Record<CompactStatTone, string> = {
    brand: 'bg-lucky-brand/15 text-lucky-brand-text',
    accent: 'bg-lucky-brand/15 text-lucky-brand-text',
    success: 'bg-lucky-success/15 text-lucky-success',
    warning: 'bg-lucky-warning/15 text-lucky-warning',
    neutral: 'bg-lucky-bg-active text-lucky-text-tertiary',
}

function CompactStat({
    label,
    value,
    icon,
    tone = 'neutral',
    delta,
}: {
    label: string
    value: string | number
    icon?: ReactElement
    tone?: CompactStatTone
    delta?: number
}) {
    return (
        <div className='flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-lucky-bg-active/25'>
            <div className='flex items-center gap-2.5 min-w-0'>
                {icon && (
                    <span
                        className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-xs',
                            compactToneClass[tone],
                        )}
                        aria-hidden='true'
                    >
                        {icon}
                    </span>
                )}
                <p className='type-meta truncate text-lucky-text-tertiary uppercase tracking-wide'>
                    {label}
                </p>
            </div>
            <div className='flex items-center gap-2'>
                {delta !== undefined && (
                    <span
                        className={cn(
                            'rounded-sm px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider',
                            delta >= 0
                                ? 'bg-lucky-success/20 text-lucky-success'
                                : 'bg-lucky-error/20 text-lucky-error-text',
                        )}
                    >
                        {delta >= 0 ? '+' : ''}
                        {delta}%
                    </span>
                )}
                <p className='font-[var(--font-lucky-display)] text-lg font-semibold text-lucky-text-primary tabular-nums'>
                    {typeof value === 'number' ? value.toLocaleString() : value}
                </p>
            </div>
        </div>
    )
}

function CaseRow({ case: c, index }: { case: ModerationCase; index: number }) {
    const ActionIcon = ACTION_ICONS[c.type] || Shield
    const { t } = useTranslation()
    const prefersReducedMotion = useReducedMotion()

    return (
        <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
                duration: 0.2,
                delay: prefersReducedMotion ? 0 : index * 0.05,
            }}
            className='grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-lucky-bg-tertiary/50'
        >
            <p className='text-xs font-mono text-lucky-text-tertiary'>
                #{c.caseNumber}
            </p>
            <div className='min-w-0'>
                <p className='type-body-sm truncate text-lucky-text-primary'>
                    {c.username || c.userId}
                </p>
                <p className='type-body-sm truncate text-lucky-text-tertiary'>
                    {c.reason || t('moderation.noReasonProvided')}
                </p>
            </div>
            <div className='flex items-center gap-2'>
                <Badge
                    variant='outline'
                    className={cn(
                        'border text-[10px] font-semibold uppercase',
                        ACTION_COLORS[c.type],
                    )}
                >
                    <ActionIcon className='mr-1 h-3 w-3' />
                    {c.type}
                </Badge>
                <span className='hidden text-xs text-lucky-text-tertiary sm:block'>
                    {timeAgo(c.createdAt)}
                </span>
            </div>
        </motion.div>
    )
}

export default function DashboardOverview() {
    const { t } = useTranslation()
    const prefersReducedMotion = useReducedMotion()
    const { selectedGuild, memberContext } = useGuildStore()
    const effectiveAccess =
        memberContext?.effectiveAccess ?? selectedGuild?.effectiveAccess
    const canMusic = hasModuleAccess(effectiveAccess, 'music', 'view')
    // Moderation and levels belong to the server management tools, which are
    // being retired: with MANAGEMENT_SUITE off their panels and requests go.
    const managementOn = useFeatureFlags().isOn('MANAGEMENT_SUITE')
    const canModeration =
        managementOn && hasModuleAccess(effectiveAccess, 'moderation', 'view')
    const canSettings =
        managementOn && hasModuleAccess(effectiveAccess, 'settings', 'view')
    const { data: stats, isLoading: statsLoading } = useModerationStats(
        selectedGuild?.id,
        canModeration,
    )
    const { data: casesData, isLoading: casesLoading } = useModerationCases(
        selectedGuild?.id,
        { limit: 8 },
        canModeration,
    )
    const { data: recentTracksData, isLoading: tracksLoading } =
        useRecentTracks(selectedGuild?.id, 5)
    const { data: leaderboardData, isLoading: leaderboardLoading } =
        useLevelLeaderboard(selectedGuild?.id, 5, canSettings)

    const recentCases = casesData?.cases ?? []
    const loading = canModeration && (statsLoading || casesLoading)
    const quickActions: Array<{
        title: string
        description: string
        icon: ReactElement
        href: string
        module: ModuleKey
        management?: boolean
    }> = useMemo(
        () => [
            {
                title: t('dashboardOverview.musicPlayer'),
                description: t(
                    'dashboardOverview.viewQueuePlaybackTrackHistory',
                ),
                icon: <Music className='h-4 w-4' />,
                href: '/music',
                module: 'music',
            },
            {
                title: t('dashboardOverview.thisWeek'),
                description: t('dashboardOverview.weekActionHint'),
                icon: <CalendarDays className='h-4 w-4' />,
                href: '/music/week',
                module: 'music',
            },
            {
                title: t('dashboardOverview.trackHistory'),
                description: t('dashboardOverview.trackHistoryHint'),
                icon: <History className='h-4 w-4' />,
                href: '/music/history',
                module: 'music',
            },
            {
                title: t('dashboardOverview.moderationCases'),
                description: t(
                    'dashboardOverview.reviewWarningsMutesKicksBans',
                ),
                icon: <Shield className='h-4 w-4' />,
                href: '/moderation',
                management: true,
                module: 'moderation',
            },
            {
                title: t('dashboardOverview.autoModeration'),
                description: t(
                    'dashboardOverview.tuneFiltersAntiSpamAutomation',
                ),
                icon: <ShieldAlert className='h-4 w-4' />,
                href: '/automod',
                management: true,
                module: 'moderation',
            },
            {
                title: t('dashboardOverview.serverLogs'),
                description: t(
                    'dashboardOverview.auditEventsAndModerationActivity',
                ),
                icon: <ScrollText className='h-4 w-4' />,
                href: '/logs',
                management: true,
                module: 'moderation',
            },
            {
                title: t('dashboardOverview.levelsAndXP'),
                description: t(
                    'dashboardOverview.configureXPLevelRewardsLeaderboards',
                ),
                icon: <TrendingUp className='h-4 w-4' />,
                href: '/levels',
                management: true,
                module: 'settings',
            },
        ],
        [t],
    )
    const visibleQuickActions = useMemo(
        () =>
            quickActions.filter((action) => {
                if (action.management && !managementOn) return false
                if (!selectedGuild || !effectiveAccess) {
                    return true
                }
                return hasModuleAccess(effectiveAccess, action.module, 'view')
            }),
        [quickActions, selectedGuild, effectiveAccess, managementOn],
    )

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<Activity className='h-10 w-10' />}
                title={t('dashboardOverview.selectAServer')}
                description={t('dashboardOverview.chooseServerFromSidebar')}
            />
        )
    }

    return (
        <div className='space-y-6'>
            <SectionHeader
                title={t('dashboardOverview.dashboardTitle')}
                description={t('dashboardOverview.overviewOf', {
                    name: selectedGuild.name,
                })}
                eyebrow={t('dashboardOverview.serverAnalytics')}
            />

            {canMusic && <NowPlayingCard guildId={selectedGuild.id} />}

            <div
                className={cn(
                    'grid grid-cols-1 gap-6',
                    canMusic && 'lg:grid-cols-[2fr_1fr]',
                )}
            >
                {canMusic && (
                    <motion.section
                        className='surface-panel overflow-hidden border border-lucky-border'
                        initial={
                            prefersReducedMotion ? false : { opacity: 0, y: 12 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: 0 }}
                    >
                        <div className='flex items-center justify-between border-b border-lucky-border px-4 py-3 sm:px-6'>
                            <div>
                                <h2 className='type-title text-lucky-text-primary'>
                                    {t('dashboardOverview.recentMusic')}
                                </h2>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('dashboardOverview.latestTracksPlayed')}
                                </p>
                            </div>
                            <Link
                                to='/music/history'
                                className='type-body-sm inline-flex items-center gap-1 text-lucky-brand-text transition-colors hover:text-lucky-text-strong'
                            >
                                {t('dashboardOverview.viewAll')}
                                <ArrowRight className='h-3.5 w-3.5' />
                            </Link>
                        </div>

                        {tracksLoading ? (
                            <div className='space-y-4 p-4 sm:p-6'>
                                <div className='flex items-center gap-4'>
                                    <Skeleton className='h-14 w-14 shrink-0 rounded-lg' />
                                    <div className='flex-1 space-y-2'>
                                        <Skeleton className='h-5 w-1/2' />
                                        <Skeleton className='h-4 w-1/3' />
                                    </div>
                                </div>
                                <div className='space-y-3'>
                                    {Array.from({ length: 3 }).map((_, i) => (
                                        <Skeleton
                                            key={i}
                                            className='h-4 w-full'
                                        />
                                    ))}
                                </div>
                            </div>
                        ) : recentTracksData && recentTracksData.length > 0 ? (
                            <div className='p-4 sm:p-6'>
                                <div className='flex items-center gap-4 rounded-lg bg-lucky-bg-active/40 p-4'>
                                    <TrackCover
                                        thumbnail={
                                            recentTracksData[0].thumbnail
                                        }
                                        url={recentTracksData[0].url}
                                        size='lg'
                                        className='shadow-lg shadow-black/30'
                                    />
                                    <div className='min-w-0 flex-1'>
                                        <p className='type-meta mb-1 font-semibold uppercase tracking-wide text-lucky-text-tertiary'>
                                            {t('dashboardOverview.lastPlayed')}
                                        </p>
                                        <p className='type-h2 truncate text-lucky-text-primary'>
                                            {recentTracksData[0].title}
                                        </p>
                                        <p className='type-body-sm truncate text-lucky-text-tertiary'>
                                            {recentTracksData[0].author}
                                        </p>
                                    </div>
                                    <p className='type-body-sm shrink-0 text-right text-lucky-text-tertiary'>
                                        {timeAgo(
                                            new Date(
                                                recentTracksData[0].timestamp,
                                            ).toISOString(),
                                        )}
                                    </p>
                                </div>

                                {recentTracksData.length > 1 && (
                                    <div className='mt-2 divide-y divide-lucky-border/50'>
                                        {recentTracksData
                                            .slice(1)
                                            .map((track, index) => (
                                                <motion.div
                                                    key={track.trackId}
                                                    initial={
                                                        prefersReducedMotion
                                                            ? false
                                                            : {
                                                                  opacity: 0,
                                                                  x: -8,
                                                              }
                                                    }
                                                    animate={{
                                                        opacity: 1,
                                                        x: 0,
                                                    }}
                                                    transition={{
                                                        duration: 0.2,
                                                        delay: prefersReducedMotion
                                                            ? 0
                                                            : index * 0.05,
                                                    }}
                                                    className='flex items-center gap-3 px-1 py-2.5 transition-colors hover:bg-lucky-bg-tertiary/50'
                                                >
                                                    <TrackCover
                                                        thumbnail={
                                                            track.thumbnail
                                                        }
                                                        url={track.url}
                                                        size='sm'
                                                    />
                                                    <div className='min-w-0 flex-1'>
                                                        <p className='type-body-sm truncate text-lucky-text-primary'>
                                                            {track.title}
                                                        </p>
                                                        <p className='type-body-sm truncate text-lucky-text-tertiary'>
                                                            {track.author}
                                                            {track.playedByName && (
                                                                <span className='hidden sm:inline'>
                                                                    {' · '}
                                                                    {
                                                                        track.playedByName
                                                                    }
                                                                </span>
                                                            )}
                                                        </p>
                                                    </div>
                                                    <p className='shrink-0 text-right text-xs text-lucky-text-tertiary'>
                                                        {timeAgo(
                                                            new Date(
                                                                track.timestamp,
                                                            ).toISOString(),
                                                        )}
                                                    </p>
                                                </motion.div>
                                            ))}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <EmptyState
                                bare
                                icon={
                                    <Music
                                        className='h-10 w-10'
                                        aria-hidden='true'
                                    />
                                }
                                title={t('dashboardOverview.noTracksPlayedYet')}
                                description={t(
                                    'dashboardOverview.trackHistoryWillAppearWhenMusicPlayed',
                                )}
                            />
                        )}
                    </motion.section>
                )}
                <div className='space-y-6'>
                    {canMusic && <WeekSummaryCard guildId={selectedGuild.id} />}
                    <motion.section
                        className='space-y-3'
                        initial={
                            prefersReducedMotion ? false : { opacity: 0, y: 12 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                            duration: 0.3,
                            delay: prefersReducedMotion ? 0 : 0.3,
                        }}
                        aria-labelledby='quick-actions-heading'
                    >
                        <h2
                            id='quick-actions-heading'
                            className='type-h2 text-lucky-text-primary'
                        >
                            {t('dashboardOverview.quickActions')}
                        </h2>
                        <nav className='surface-panel divide-y divide-lucky-border/40 overflow-hidden border border-lucky-border'>
                            {visibleQuickActions.map((action) => (
                                <Link
                                    key={action.href}
                                    to={action.href}
                                    className='group flex items-center gap-3 border-l-2 border-l-transparent px-4 py-2.5 transition-all hover:border-l-lucky-brand hover:bg-lucky-bg-active/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lucky-focus'
                                >
                                    <span
                                        className='flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-lucky-bg-tertiary text-lucky-text-secondary transition-colors group-hover:bg-lucky-brand/15 group-hover:text-lucky-brand-text'
                                        aria-hidden='true'
                                    >
                                        {action.icon}
                                    </span>
                                    <div className='min-w-0 flex-1'>
                                        <p className='type-body-sm font-medium text-lucky-text-primary'>
                                            {action.title}
                                        </p>
                                        <p className='truncate text-xs text-lucky-text-tertiary'>
                                            {action.description}
                                        </p>
                                    </div>
                                    <ArrowRight
                                        className='h-3.5 w-3.5 shrink-0 text-lucky-text-tertiary opacity-0 transition-all group-hover:opacity-100 group-hover:text-lucky-brand-text group-hover:translate-x-1'
                                        aria-hidden='true'
                                    />
                                </Link>
                            ))}
                        </nav>
                    </motion.section>
                </div>
            </div>

            <section className='space-y-4'>
                {canModeration && (
                    <h2 className='type-h2 text-lucky-text-primary'>
                        {t('dashboardOverview.moderationSection')}
                    </h2>
                )}
                <div
                    className={cn(
                        'grid grid-cols-1 gap-4',
                        canModeration && 'lg:grid-cols-[2fr_1fr]',
                    )}
                >
                    {loading ? (
                        <>
                            <div className='surface-panel flex flex-col justify-between gap-6 p-6'>
                                <Skeleton className='h-4 w-28' />
                                <Skeleton className='h-12 w-32' />
                                <Skeleton className='h-4 w-44' />
                            </div>
                            <div className='surface-panel divide-y divide-lucky-border/40'>
                                {Array.from({ length: 3 }).map((_, i) => (
                                    <div
                                        key={i}
                                        className='flex items-center justify-between px-4 py-3'
                                    >
                                        <Skeleton className='h-3 w-24' />
                                        <Skeleton className='h-5 w-12' />
                                    </div>
                                ))}
                            </div>
                        </>
                    ) : (
                        <>
                            <article className='surface-panel flex flex-col justify-between gap-6 p-6 border border-lucky-border'>
                                <div className='flex items-center justify-between gap-3'>
                                    <p className='type-meta text-lucky-text-tertiary uppercase tracking-wide font-semibold'>
                                        {t('dashboardOverview.totalMembers')}
                                    </p>
                                    <span className='flex h-8 w-8 items-center justify-center rounded-md bg-lucky-brand/15 text-lucky-brand-text'>
                                        <Users
                                            className='h-4 w-4'
                                            aria-hidden='true'
                                        />
                                    </span>
                                </div>
                                <div>
                                    <p className='font-[var(--font-lucky-display)] text-5xl font-semibold leading-none tracking-tight text-lucky-text-strong'>
                                        {typeof selectedGuild.memberCount ===
                                        'number'
                                            ? selectedGuild.memberCount.toLocaleString()
                                            : '0'}
                                    </p>
                                </div>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t(
                                        'dashboardOverview.activeMembersAcross',
                                        {
                                            name: selectedGuild.name,
                                        },
                                    )}
                                </p>
                            </article>
                            {canModeration && (
                                <div className='surface-panel divide-y divide-lucky-border/40 border border-lucky-border'>
                                    <CompactStat
                                        label={t(
                                            'dashboardOverview.activeCases',
                                        )}
                                        value={stats?.activeCases || 0}
                                        icon={
                                            <Shield className='h-3.5 w-3.5' />
                                        }
                                        tone='accent'
                                    />
                                    <CompactStat
                                        label={t(
                                            'dashboardOverview.totalCases',
                                        )}
                                        value={stats?.totalCases || 0}
                                        icon={
                                            <MessageSquare className='h-3.5 w-3.5' />
                                        }
                                        tone='neutral'
                                    />
                                    <CompactStat
                                        label={t(
                                            'dashboardOverview.autoModActions',
                                        )}
                                        value={stats?.casesByType?.warn || 0}
                                        icon={
                                            <ShieldAlert className='h-3.5 w-3.5' />
                                        }
                                        tone='warning'
                                    />
                                </div>
                            )}
                        </>
                    )}
                </div>

                {canModeration && (
                    <motion.section
                        className='surface-panel overflow-hidden border border-lucky-border'
                        initial={
                            prefersReducedMotion ? false : { opacity: 0, y: 12 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                            duration: 0.3,
                            delay: prefersReducedMotion ? 0 : 0.2,
                        }}
                    >
                        <div className='flex items-center justify-between border-b border-lucky-border px-4 py-3'>
                            <div>
                                <h2 className='type-title text-lucky-text-primary'>
                                    {t('dashboardOverview.recentCases')}
                                </h2>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t(
                                        'dashboardOverview.latestModerationActions',
                                    )}
                                </p>
                            </div>
                            <Link
                                to='/moderation'
                                className='type-body-sm inline-flex items-center gap-1 text-lucky-brand-text transition-colors hover:text-lucky-text-strong'
                            >
                                {t('dashboardOverview.viewAll')}
                                <ArrowRight className='h-3.5 w-3.5' />
                            </Link>
                        </div>

                        <div className='divide-y divide-lucky-border/50'>
                            {loading ? (
                                Array.from({ length: 5 }).map((_, index) => (
                                    <div
                                        key={index}
                                        className='grid grid-cols-[auto_1fr_auto] gap-3 px-4 py-3'
                                    >
                                        <Skeleton className='h-4 w-8' />
                                        <div className='space-y-1.5'>
                                            <Skeleton className='h-4 w-28' />
                                            <Skeleton className='h-3 w-44' />
                                        </div>
                                        <Skeleton className='h-5 w-16 rounded-full' />
                                    </div>
                                ))
                            ) : recentCases.length > 0 ? (
                                recentCases.map((item, index) => (
                                    <CaseRow
                                        key={item.id}
                                        case={item}
                                        index={index}
                                    />
                                ))
                            ) : (
                                <div className='px-4 py-10 text-center'>
                                    <Shield className='mx-auto mb-3 h-10 w-10 text-lucky-text-tertiary' />
                                    <p className='type-body text-lucky-text-secondary'>
                                        {t(
                                            'dashboardOverview.noModerationCases',
                                        )}
                                    </p>
                                    <p className='type-body-sm text-lucky-text-tertiary'>
                                        {t(
                                            'dashboardOverview.casesCasesWillAppear',
                                        )}
                                    </p>
                                </div>
                            )}
                        </div>
                    </motion.section>
                )}
            </section>

            {canSettings && (
                <motion.section
                    className='space-y-4'
                    initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 12 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                        duration: 0.3,
                        delay: prefersReducedMotion ? 0 : 0.5,
                    }}
                >
                    <h2 className='type-h2 text-lucky-text-primary'>
                        {t('dashboardOverview.community')}
                    </h2>
                    <div className='grid grid-cols-1 gap-4'>
                        <div className='surface-panel overflow-hidden border border-lucky-border'>
                            <div className='border-b border-lucky-border px-4 py-3'>
                                <h3 className='type-title text-lucky-text-primary'>
                                    {t('dashboardOverview.levelLeaderboard')}
                                </h3>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('dashboardOverview.topMembersByXP')}
                                </p>
                            </div>

                            <div className='divide-y divide-lucky-border/50'>
                                {leaderboardLoading ? (
                                    Array.from({ length: 4 }).map(
                                        (_, index) => (
                                            <div
                                                key={index}
                                                className='grid grid-cols-3 gap-2 px-4 py-3'
                                            >
                                                <Skeleton className='h-4 w-24' />
                                                <Skeleton className='h-4 w-16' />
                                                <Skeleton className='h-4 w-12 justify-self-end' />
                                            </div>
                                        ),
                                    )
                                ) : leaderboardData &&
                                  leaderboardData.length > 0 ? (
                                    leaderboardData.map((member, index) => (
                                        <motion.div
                                            key={member.userId}
                                            initial={
                                                prefersReducedMotion
                                                    ? false
                                                    : { opacity: 0, x: -8 }
                                            }
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{
                                                duration: 0.2,
                                                delay: prefersReducedMotion
                                                    ? 0
                                                    : index * 0.05,
                                            }}
                                            className='grid grid-cols-3 items-center gap-2 px-4 py-3 transition-colors hover:bg-lucky-bg-tertiary/50'
                                        >
                                            <p className='type-body-sm text-lucky-text-primary'>
                                                {t('ui.levels.compact', {
                                                    level: member.level,
                                                })}
                                            </p>
                                            <p className='type-body-sm truncate text-lucky-text-secondary'>
                                                {member.userId}
                                            </p>
                                            <p className='text-xs text-lucky-text-tertiary text-right'>
                                                {member.xp.toLocaleString()}
                                                XP
                                            </p>
                                        </motion.div>
                                    ))
                                ) : (
                                    <div className='px-4 py-8 text-center'>
                                        <TrendingUp className='mx-auto mb-2 h-8 w-8 text-lucky-text-tertiary' />
                                        <p className='type-body-sm text-lucky-text-secondary'>
                                            {t(
                                                'dashboardOverview.noLeaderboardData',
                                            )}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </motion.section>
            )}

            {canModeration &&
                Object.keys(stats?.casesByType ?? {}).length > 0 && (
                    <section className='space-y-4'>
                        <h2 className='type-h2 text-lucky-text-primary'>
                            {t('dashboardOverview.casesByType')}
                        </h2>
                        <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6'>
                            {Object.entries(stats?.casesByType ?? {}).map(
                                ([type, value]) => (
                                    <StatTile
                                        key={type}
                                        label={
                                            type.charAt(0).toUpperCase() +
                                            type.slice(1)
                                        }
                                        value={value as number}
                                        tone='neutral'
                                    />
                                ),
                            )}
                        </div>
                    </section>
                )}
        </div>
    )
}
