import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity, AlertTriangle, ExternalLink, Radio } from 'lucide-react'
import Skeleton from '@/components/ui/Skeleton'
import { api } from '@/services/api'
import type {
    OpsErrorsReading,
    OpsLiveReading,
    OpsLiveSession,
    OpsReading,
} from '@/types/operations'
import {
    filterSessions,
    type Origin,
    type SessionSort,
    type StatusFilter,
} from './liveSessions'

// The bot refreshes its reading every minute; polling faster shows nothing new.
const REFRESH_MS = 60_000

function useClock() {
    const { i18n } = useTranslation()
    return (iso: string) =>
        iso
            ? new Date(iso).toLocaleTimeString(i18n.language, {
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : ''
}

function Stat({
    label,
    value,
    detail,
}: Readonly<{
    label: string
    value: number
    detail: string
}>) {
    return (
        <div className='rounded-lg border border-lucky-border bg-lucky-bg-secondary/60 px-4 py-3'>
            <p className='text-xs text-lucky-text-tertiary'>{label}</p>
            <p className='text-2xl font-semibold text-lucky-text-primary tabular-nums'>
                {value.toLocaleString()}
            </p>
            <p className='text-xs text-lucky-text-secondary'>{detail}</p>
        </div>
    )
}

function SessionRow({ session }: Readonly<{ session: OpsLiveSession }>) {
    const { t } = useTranslation()
    const hours = Math.floor(session.minutesActive / 60)
    const minutes = session.minutesActive % 60
    const duration =
        hours > 0
            ? t('admin.operations.durationHours', { hours, minutes })
            : t('admin.operations.durationMinutes', { minutes })
    const facts = [
        t('admin.operations.sessionFor', { duration }),
        t('admin.operations.sessionListeners', { count: session.listeners }),
        t('admin.operations.sessionTracks', { count: session.tracks }),
        t('admin.operations.sessionAutoplay', { pct: session.autoplayPct }),
    ]
    if (session.skips > 0)
        facts.push(t('admin.operations.sessionSkips', { count: session.skips }))
    if (session.errors > 0)
        facts.push(
            t('admin.operations.sessionErrors', { count: session.errors }),
        )

    return (
        <li className='rounded-lg border border-lucky-border bg-lucky-bg-secondary/60 px-4 py-3'>
            <div className='flex flex-wrap items-center gap-2'>
                <span className='truncate text-sm font-medium text-lucky-text-primary'>
                    {session.guildName}
                </span>
                <span
                    className={
                        session.external
                            ? 'rounded-full bg-lucky-brand/20 px-2 py-0.5 text-xs text-lucky-brand-text'
                            : 'rounded-full bg-lucky-bg-tertiary px-2 py-0.5 text-xs text-lucky-text-secondary'
                    }
                >
                    {session.external
                        ? t('admin.operations.external')
                        : t('admin.operations.internal')}
                </span>
                <span className='text-xs text-lucky-text-tertiary'>
                    {t(`admin.operations.status.${session.status}`)}
                </span>
            </div>
            <p className='mt-1 text-xs text-lucky-text-secondary'>
                {facts.join(' · ')}
            </p>
            {session.currentTrack && (
                <p className='mt-1 truncate text-xs text-lucky-text-tertiary'>
                    {t('admin.operations.nowPlaying', {
                        title: session.currentTrack,
                    })}
                </p>
            )}
        </li>
    )
}

function SessionGroup({
    title,
    hint,
    sessions,
}: Readonly<{ title: string; hint?: string; sessions: OpsLiveSession[] }>) {
    if (sessions.length === 0) return null
    return (
        <section aria-label={title} className='space-y-2'>
            <h4 className='text-xs font-semibold text-lucky-text-secondary'>
                {title}
            </h4>
            {hint && <p className='text-xs text-lucky-text-tertiary'>{hint}</p>}
            <ul className='space-y-2'>
                {sessions.map((session) => (
                    <SessionRow key={session.guildId} session={session} />
                ))}
            </ul>
        </section>
    )
}

const selectClass =
    'lucky-focus-visible h-8 rounded-md border border-lucky-border bg-lucky-bg-tertiary px-2 text-xs text-lucky-text-primary'

function SessionControls({
    origin,
    status,
    sort,
    onOrigin,
    onStatus,
    onSort,
}: Readonly<{
    origin: Origin
    status: StatusFilter
    sort: SessionSort
    onOrigin: (v: Origin) => void
    onStatus: (v: StatusFilter) => void
    onSort: (v: SessionSort) => void
}>) {
    const { t } = useTranslation()
    return (
        <div className='flex flex-wrap items-center gap-2'>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.live.origin')}
                <select
                    className={selectClass}
                    value={origin}
                    onChange={(e) => onOrigin(e.target.value as Origin)}
                >
                    {(['all', 'external', 'internal'] as const).map((o) => (
                        <option key={o} value={o}>
                            {t(`admin.live.origins.${o}`)}
                        </option>
                    ))}
                </select>
            </label>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.live.statusLabel')}
                <select
                    className={selectClass}
                    value={status}
                    onChange={(e) => onStatus(e.target.value as StatusFilter)}
                >
                    {(
                        ['all', 'playing', 'paused', 'waiting', 'idle'] as const
                    ).map((o) => (
                        <option key={o} value={o}>
                            {t(`admin.live.statuses.${o}`)}
                        </option>
                    ))}
                </select>
            </label>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.live.sortLabel')}
                <select
                    className={selectClass}
                    value={sort}
                    onChange={(e) => onSort(e.target.value as SessionSort)}
                >
                    {(['listeners', 'duration', 'tracks'] as const).map((o) => (
                        <option key={o} value={o}>
                            {t(`admin.live.sorts.${o}`)}
                        </option>
                    ))}
                </select>
            </label>
        </div>
    )
}

function LivePanel({ live }: Readonly<{ live: OpsLiveReading }>) {
    const { t } = useTranslation()
    const clock = useClock()
    const [origin, setOrigin] = useState<Origin>('all')
    const [status, setStatus] = useState<StatusFilter>('all')
    const [sort, setSort] = useState<SessionSort>('listeners')

    if (!live.available) {
        return (
            <p className='text-sm text-lucky-text-secondary'>
                {t('admin.operations.liveUnavailable')}
            </p>
        )
    }
    const { snapshot } = live
    const shown = filterSessions(snapshot.sessions, origin, status, sort)
    const heard = shown.filter((s) => s.listeners > 0)
    const unheard = shown.filter((s) => s.listeners === 0)
    return (
        <div className='space-y-4'>
            <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
                <Stat
                    label={t('admin.operations.servers')}
                    value={snapshot.totalGuilds}
                    detail={t('admin.operations.serversDetail', {
                        count: snapshot.externalGuilds,
                    })}
                />
                <Stat
                    label={t('admin.operations.sessions')}
                    value={snapshot.activeSessions}
                    detail={t('admin.operations.externalDetail', {
                        count: snapshot.externalSessions,
                    })}
                />
                <Stat
                    label={t('admin.operations.listeners')}
                    value={snapshot.listeners}
                    detail={t('admin.operations.externalDetail', {
                        count: snapshot.externalListeners,
                    })}
                />
            </div>
            {snapshot.sessions.length === 0 ? (
                <p className='text-sm text-lucky-text-secondary'>
                    {t('admin.operations.noSessions')}
                </p>
            ) : (
                <>
                    <SessionControls
                        origin={origin}
                        status={status}
                        sort={sort}
                        onOrigin={setOrigin}
                        onStatus={setStatus}
                        onSort={setSort}
                    />
                    {shown.length === 0 ? (
                        <p className='text-sm text-lucky-text-secondary'>
                            {t('admin.live.noMatch')}
                        </p>
                    ) : (
                        <>
                            <SessionGroup
                                title={t('admin.live.heard', {
                                    count: heard.length,
                                })}
                                sessions={heard}
                            />
                            <SessionGroup
                                title={t('admin.live.unheard', {
                                    count: unheard.length,
                                })}
                                hint={t('admin.live.unheardHint')}
                                sessions={unheard}
                            />
                        </>
                    )}
                </>
            )}
            <p className='text-xs text-lucky-text-tertiary'>
                {t('admin.operations.updatedAt', {
                    time: clock(snapshot.generatedAt),
                })}
            </p>
        </div>
    )
}

function ErrorsPanel({ errors }: Readonly<{ errors: OpsErrorsReading }>) {
    const { t } = useTranslation()
    const clock = useClock()

    if (!errors.available) {
        return (
            <p className='text-sm text-lucky-text-secondary'>
                {errors.reason === 'not_configured'
                    ? t('admin.operations.errorsNotConfigured')
                    : t('admin.operations.errorsFailed')}
            </p>
        )
    }
    if (errors.issues.length === 0) {
        return (
            <p className='text-sm text-lucky-text-secondary'>
                {t('admin.operations.noErrors')}
            </p>
        )
    }
    return (
        <ul className='space-y-2'>
            {errors.issues.map((issue) => (
                <li
                    key={issue.id}
                    className='rounded-lg border border-lucky-border bg-lucky-bg-secondary/60 px-4 py-3'
                >
                    <div className='flex items-start justify-between gap-3'>
                        <p className='min-w-0 break-words text-sm text-lucky-text-primary'>
                            {issue.title}
                        </p>
                        {issue.permalink && (
                            <a
                                href={issue.permalink}
                                target='_blank'
                                rel='noreferrer'
                                className='flex shrink-0 items-center gap-1 text-xs text-lucky-brand-text hover:underline'
                            >
                                {issue.shortId}
                                <ExternalLink
                                    className='h-3 w-3'
                                    aria-hidden='true'
                                />
                            </a>
                        )}
                    </div>
                    <p className='mt-1 text-xs text-lucky-text-secondary'>
                        {[
                            t('admin.operations.errorEvents', {
                                count: issue.count,
                            }),
                            t('admin.operations.errorUsers', {
                                count: issue.userCount,
                            }),
                            t('admin.operations.errorLastSeen', {
                                time: clock(issue.lastSeen),
                            }),
                        ].join(' · ')}
                    </p>
                </li>
            ))}
        </ul>
    )
}

export default function OperationsSection() {
    const { t } = useTranslation()
    const [reading, setReading] = useState<OpsReading | null>(null)
    const [failed, setFailed] = useState(false)

    const load = useCallback(() => {
        api.admin
            .getOperations()
            .then((res) => {
                setReading(res.data)
                setFailed(false)
            })
            .catch(() => setFailed(true))
    }, [])

    useEffect(() => {
        load()
        const timer = setInterval(load, REFRESH_MS)
        return () => clearInterval(timer)
    }, [load])

    if (!reading) {
        return failed ? (
            <p className='text-sm text-lucky-text-secondary'>
                {t('admin.operations.loadFailed')}
            </p>
        ) : (
            <div className='space-y-2'>
                <Skeleton className='h-20 w-full' />
                <Skeleton className='h-16 w-full' />
            </div>
        )
    }

    return (
        <div className='space-y-6'>
            <div className='space-y-3'>
                <h3 className='flex items-center gap-2 text-sm font-semibold text-lucky-text-primary'>
                    <Radio
                        className='h-4 w-4 text-lucky-brand-text'
                        aria-hidden='true'
                    />
                    {t('admin.operations.liveTitle')}
                </h3>
                <LivePanel live={reading.live} />
            </div>
            <div className='space-y-3'>
                <h3 className='flex items-center gap-2 text-sm font-semibold text-lucky-text-primary'>
                    <AlertTriangle
                        className='h-4 w-4 text-lucky-brand-text'
                        aria-hidden='true'
                    />
                    {t('admin.operations.errorsTitle')}
                </h3>
                <p className='text-sm text-lucky-text-secondary'>
                    {t('admin.operations.issueScope')}
                </p>
                <ErrorsPanel errors={reading.errors} />
            </div>
            {failed && (
                <p className='flex items-center gap-1 text-xs text-lucky-text-tertiary'>
                    <Activity className='h-3 w-3' aria-hidden='true' />
                    {t('admin.operations.refreshFailed')}
                </p>
            )}
        </div>
    )
}
