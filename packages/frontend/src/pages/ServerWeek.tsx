import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import {
    CalendarDays,
    Clock,
    Sparkles,
    Users,
    Watch,
    Gift,
    Music2,
    Newspaper,
    RefreshCw,
} from 'lucide-react'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { api, type GuildRecap } from '@/services/api'
import EmptyState from '@/components/ui/EmptyState'
import SectionHeader from '@/components/ui/SectionHeader'
import StatTile from '@/components/ui/StatTile'
import { useGuildStore } from '@/stores/guildStore'
import { hasModuleAccess } from '@/lib/rbac'
import type { GuildChannelOption } from '@/types'
import {
    RecapChannelControl,
    StayConnectedSwitch,
} from '@/components/ServerWeek/WeekSettings'
import ArtistAvatar from '@/components/Music/ArtistAvatar'
import { useArtistPhotos } from '@/hooks/useArtistPhotos'

function formatListened(seconds: number): string {
    const hrs = Math.floor(seconds / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`
}

function useDateFormat() {
    const { i18n } = useTranslation()
    return (iso: string) =>
        new Intl.DateTimeFormat(i18n.language, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
        }).format(new Date(iso))
}

function StatusPill({ on, label }: { on: boolean; label: string }) {
    return (
        <span
            className={
                on
                    ? 'type-body-sm rounded-full bg-lucky-success/15 px-2.5 py-0.5 font-semibold text-lucky-success'
                    : 'type-body-sm rounded-full bg-lucky-bg-active px-2.5 py-0.5 font-semibold text-lucky-text-tertiary'
            }
        >
            {label}
        </span>
    )
}

function Panel({
    icon,
    title,
    aside,
    children,
    band = false,
}: {
    icon: React.ReactNode
    title: string
    aside?: React.ReactNode
    children: React.ReactNode
    /** The week summary sits on a purple band, like a playlist header. */
    band?: boolean
}) {
    return (
        <section
            className={cn(
                'space-y-4 rounded-xl p-5 sm:p-6',
                band
                    ? // Tertiary grey is 3.9:1 on the purple band; lift it.
                      'bg-lucky-brand-deep [&_.text-lucky-text-subtle]:text-lucky-text-secondary [&_.text-lucky-text-tertiary]:text-lucky-text-secondary'
                    : 'bg-lucky-bg-tertiary',
            )}
        >
            <div className='flex items-center justify-between gap-3'>
                <h2 className='flex items-center gap-2.5 text-lg font-bold leading-snug text-lucky-text-primary'>
                    <span className='text-lucky-brand-text' aria-hidden='true'>
                        {icon}
                    </span>
                    {title}
                </h2>
                {aside}
            </div>
            {children}
        </section>
    )
}

function TopList({
    title,
    rows,
    hideTitle = false,
}: {
    title: string
    hideTitle?: boolean
    rows: Array<{
        key: string
        primary: string
        secondary?: string
        plays: number
        /** Artist photo or track cover, shown after the position. */
        avatar?: ReactNode
    }>
}) {
    const { t } = useTranslation()
    return (
        <div className='space-y-2'>
            {!hideTitle && (
                <h3 className='text-lg font-bold text-lucky-text-primary'>
                    {title}
                </h3>
            )}
            <ol
                className={
                    hideTitle
                        ? 'space-y-1'
                        : 'grid gap-x-6 gap-y-1 md:grid-cols-2'
                }
                aria-label={hideTitle ? title : undefined}
            >
                {rows.map((row, i) => (
                    <li
                        key={row.key}
                        className='flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-lucky-bg-active'
                    >
                        <span className='type-body-sm w-5 shrink-0 text-right tabular-nums text-lucky-text-subtle'>
                            {i + 1}
                        </span>
                        {row.avatar}
                        <span className='min-w-0 flex-1'>
                            <span className='type-body-sm block truncate font-semibold text-lucky-text-primary'>
                                {row.primary}
                            </span>
                            {row.secondary && (
                                <span className='type-body-sm block truncate text-lucky-text-tertiary'>
                                    {row.secondary}
                                </span>
                            )}
                        </span>
                        <span className='type-body-sm shrink-0 tabular-nums text-lucky-text-tertiary'>
                            {t('serverWeek.playsCount', { count: row.plays })}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    )
}

/** Top artists as round photos with their rank, like a streaming shelf. */
function ArtistCircles({
    title,
    artists,
    photos,
}: {
    title: string
    artists: Array<{ name: string; plays: number }>
    photos: Record<string, string | null | undefined>
}) {
    const { t } = useTranslation()
    return (
        <div className='space-y-3'>
            <h3 className='text-lg font-bold text-lucky-text-primary'>
                {title}
            </h3>
            <ol className='grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-5'>
                {artists.map((a, i) => (
                    <li key={a.name} className='min-w-0 text-center'>
                        <div className='relative'>
                            <ArtistAvatar
                                name={a.name}
                                imageUrl={photos[a.name]}
                                size='fill'
                            />
                            <span
                                aria-hidden='true'
                                className='absolute bottom-0 left-0 flex h-8 w-8 items-center justify-center rounded-full bg-lucky-bg-primary type-body-sm font-extrabold tabular-nums text-lucky-text-primary ring-2 ring-lucky-bg-tertiary'
                            >
                                {i + 1}
                            </span>
                        </div>
                        <p className='mt-2.5 truncate type-body-sm font-bold text-lucky-text-primary'>
                            <span className='sr-only'>{i + 1}. </span>
                            {a.name}
                        </p>
                        <p className='type-body-sm tabular-nums text-lucky-text-tertiary'>
                            {t('serverWeek.playsCount', { count: a.plays })}
                        </p>
                    </li>
                ))}
            </ol>
        </div>
    )
}

/** Whole-percent change, or undefined when last week had nothing to compare. */
function percentChange(current: number, previous: number) {
    if (previous <= 0) return undefined
    return Math.round(((current - previous) / previous) * 100)
}

/** A 3x3 grid of this week's top covers, like a listening collage. */
function CoverMosaic({
    covers,
    label,
}: {
    covers: GuildRecap['week']['covers']
    label: string
}) {
    const tiles = covers.slice(0, 9)
    return (
        <ul
            aria-label={label}
            className='grid aspect-square w-full grid-cols-3 gap-0.5 self-start overflow-hidden rounded-lg bg-lucky-bg-tertiary'
        >
            {Array.from({ length: 9 }, (_, i) => {
                const cover = tiles[i]
                if (!cover) {
                    return (
                        <li
                            key={`empty-${i}`}
                            aria-hidden='true'
                            className='bg-lucky-bg-secondary'
                        />
                    )
                }
                return (
                    <li
                        key={`${cover.title}\u0000${cover.author}`}
                        className='group relative overflow-hidden bg-lucky-bg-active'
                        title={`${cover.title} · ${cover.author}`}
                    >
                        {cover.thumbnail ? (
                            <img
                                src={cover.thumbnail}
                                alt={`${cover.title}, ${cover.author}`}
                                loading='lazy'
                                className='h-full w-full object-cover'
                            />
                        ) : (
                            <span className='flex h-full w-full items-center justify-center p-1 text-center text-[10px] leading-tight text-lucky-text-tertiary'>
                                {cover.title}
                            </span>
                        )}
                    </li>
                )
            })}
        </ul>
    )
}

/**
 * Plays per day of the viewer's own calendar across the recap week, from
 * the hourly counts. The week starts Sunday 18:00 UTC, so it can touch
 * eight local days; days still ahead are drawn empty.
 */
function DayBars({
    from,
    closesAt,
    hourly,
}: {
    from: string
    closesAt: string
    hourly: number[]
}) {
    const { t, i18n } = useTranslation()
    const start = new Date(from).getTime()
    const end = new Date(closesAt).getTime() - 1
    const dayKey = (ms: number) => new Date(ms).toDateString()
    const days: Array<{ key: string; at: number; plays: number }> = []
    for (let ms = start; ; ms += 60 * 60 * 1000) {
        const key = dayKey(Math.min(ms, end))
        if (days[days.length - 1]?.key !== key) {
            days.push({ key, at: Math.min(ms, end), plays: 0 })
        }
        if (ms >= end) break
    }
    hourly.forEach((count, i) => {
        const day = days.find((d) => d.key === dayKey(start + i * 3600000))
        if (day) day.plays += count
    })
    const max = Math.max(1, ...days.map((d) => d.plays))
    const short = new Intl.DateTimeFormat(i18n.language, { weekday: 'short' })
    const long = new Intl.DateTimeFormat(i18n.language, {
        weekday: 'long',
        day: 'numeric',
    })
    return (
        <div className='space-y-2'>
            <h3 className='type-body-sm font-semibold uppercase text-lucky-text-tertiary'>
                {t('serverWeek.byDay')}
            </h3>
            <ol className='flex h-28 items-end gap-1.5'>
                {days.map((d) => (
                    <li
                        key={d.key}
                        className='flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1'
                        aria-label={t('serverWeek.dayPlays', {
                            day: long.format(d.at),
                            count: d.plays,
                        })}
                    >
                        <span
                            aria-hidden='true'
                            className='type-body-sm tabular-nums text-lucky-text-tertiary'
                        >
                            {d.plays > 0 ? d.plays : ''}
                        </span>
                        <span
                            aria-hidden='true'
                            className='flex w-full flex-1 items-end'
                        >
                            <span
                                aria-hidden='true'
                                className='w-full rounded-t bg-lucky-brand'
                                style={{
                                    height: `${Math.max(d.plays > 0 ? 6 : 2, (d.plays / max) * 100)}%`,
                                    opacity: d.plays > 0 ? 1 : 0.25,
                                }}
                            />
                        </span>
                        <span
                            aria-hidden='true'
                            className='type-body-sm text-lucky-text-subtle'
                        >
                            {short.format(d.at)}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    )
}

/** Plays per hour of the viewer's day, summed over the week. */
function ListeningClock({ from, hourly }: { from: string; hourly: number[] }) {
    const { t, i18n } = useTranslation()
    const start = new Date(from).getTime()
    const byHour = new Array<number>(24).fill(0)
    hourly.forEach((count, i) => {
        byHour[new Date(start + i * 3600000).getHours()] += count
    })
    const max = Math.max(...byHour)
    const label = (hour: number) =>
        new Intl.DateTimeFormat(i18n.language, { hour: 'numeric' }).format(
            new Date(2026, 0, 1, hour),
        )
    const peak = max > 0 ? byHour.indexOf(max) : null
    return (
        <div className='space-y-3'>
            <ol className='flex h-24 items-end gap-0.5'>
                {byHour.map((count, hour) => (
                    <li
                        key={hour}
                        className='flex h-full flex-1 items-end'
                        aria-label={t('serverWeek.hourPlays', {
                            hour: label(hour),
                            count,
                        })}
                    >
                        <span
                            aria-hidden='true'
                            className='w-full rounded-t-sm bg-lucky-brand'
                            style={{
                                height: `${max > 0 ? Math.max(count > 0 ? 6 : 2, (count / max) * 100) : 2}%`,
                                opacity:
                                    hour === peak ? 1 : count > 0 ? 0.6 : 0.2,
                            }}
                        />
                    </li>
                ))}
            </ol>
            <div
                aria-hidden='true'
                className='type-body-sm flex justify-between text-lucky-text-subtle'
            >
                <span>{label(0)}</span>
                <span>{label(6)}</span>
                <span>{label(12)}</span>
                <span>{label(18)}</span>
            </div>
            {peak !== null && (
                <p className='type-body-sm text-lucky-text-secondary'>
                    {t('serverWeek.clockPeak', { hour: label(peak) })}
                </p>
            )}
        </div>
    )
}

function Requesters({ rows }: { rows: GuildRecap['week']['requesters'] }) {
    const { t } = useTranslation()
    return (
        <ol className='space-y-1'>
            {rows.map((r, i) => {
                const name = r.name ?? t('serverWeek.unknownMember')
                return (
                    <li
                        key={r.userId}
                        className='flex items-center gap-3 rounded-md px-2 py-1.5'
                    >
                        <span className='type-body-sm w-5 shrink-0 text-right tabular-nums text-lucky-text-subtle'>
                            {i + 1}
                        </span>
                        {r.avatarUrl ? (
                            <img
                                src={r.avatarUrl}
                                alt=''
                                width='28'
                                height='28'
                                loading='lazy'
                                className='h-7 w-7 shrink-0 rounded-full object-cover'
                            />
                        ) : (
                            <span
                                aria-hidden='true'
                                className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-lucky-bg-active text-lucky-brand-text'
                            >
                                <Users className='h-3.5 w-3.5' />
                            </span>
                        )}
                        <span className='type-body-sm min-w-0 flex-1 truncate font-semibold text-lucky-text-primary'>
                            {name}
                        </span>
                        <span className='type-body-sm shrink-0 tabular-nums text-lucky-text-tertiary'>
                            {t('serverWeek.playsCount', { count: r.plays })}
                        </span>
                    </li>
                )
            })}
        </ol>
    )
}

/** Channels the recap can post in: text channels (the recap refuses the rest). */
function recapChannels(channels: GuildChannelOption[]) {
    return channels.filter((ch) => ch.type === undefined || ch.type === 0)
}

/**
 * The server's week in music: what played since Sunday, the weekly recap and
 * 24/7 mode. Members who manage the server's settings and music can turn the
 * recap and 24/7 on or off here; the bot applies them, so a running queue
 * picks the change up at once. Everyone else sees the /recap and /247 hints.
 */
export default function ServerWeekPage() {
    const { t } = useTranslation()
    const formatDate = useDateFormat()
    const { selectedGuild } = useGuildSelection()
    const { memberContext } = useGuildStore()
    const guildId = selectedGuild?.id
    const effectiveAccess =
        memberContext?.effectiveAccess ?? selectedGuild?.effectiveAccess
    // Same bar as the server's routes: /247 and /recap need Manage Server.
    const canManage =
        hasModuleAccess(effectiveAccess, 'settings', 'manage') &&
        hasModuleAccess(effectiveAccess, 'music', 'manage')
    const [channels, setChannels] = useState<GuildChannelOption[] | null>(null)
    const [stayIdleHint, setStayIdleHint] = useState(false)
    const [recap, setRecap] = useState<GuildRecap | null>(null)
    const [channelName, setChannelName] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [failed, setFailed] = useState(false)

    const load = useCallback(async () => {
        if (!guildId) return
        setIsLoading(true)
        setFailed(false)
        setChannelName(null)
        try {
            const res = await api.recap.get(guildId)
            if (res.data.channelId || canManage) {
                // The channel list needs the integrations module; without it
                // the recap still shows, just without the channel's name, and
                // the controls fall back to the /recap hints.
                api.guilds
                    .getChannels(guildId)
                    .then((c) => {
                        setChannels(c.data.channels)
                        const name = c.data.channels.find(
                            (ch) => ch.id === res.data.channelId,
                        )?.name
                        if (name) setChannelName(`#${name}`)
                    })
                    .catch(() => setChannels(null))
            }
            setRecap(res.data)
        } catch {
            setFailed(true)
        } finally {
            setIsLoading(false)
        }
    }, [guildId, canManage])

    useEffect(() => {
        setRecap(null)
        setChannels(null)
        setStayIdleHint(false)
        load()
    }, [load])

    const artistNames = useMemo(
        () => [
            ...(recap?.week.topArtists ?? []).map((a) => a.name),
            ...(recap?.week.newArtists ?? []).map((a) => a.name),
        ],
        [recap],
    )
    const artistPhotos = useArtistPhotos(artistNames)

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<CalendarDays className='h-10 w-10' aria-hidden='true' />}
                title={t('serverWeek.noServerSelected')}
                description={t('serverWeek.selectServer')}
            />
        )
    }

    const recapOn = Boolean(recap?.channelId)
    const week = recap?.week

    return (
        <div className='space-y-6 px-1 sm:px-0'>
            <SectionHeader
                eyebrow={t('sidebar.sections.listen')}
                title={t('layout.routes.serverWeek.title')}
                description={t('layout.routes.serverWeek.subtitle')}
            />

            {failed && (
                <div
                    role='alert'
                    className='flex items-center justify-between gap-3 rounded-lg bg-lucky-error/10 p-3 text-lucky-error-text'
                >
                    <span className='type-body-sm'>
                        {t('serverWeek.failedToLoad')}
                    </span>
                    <button
                        type='button'
                        onClick={load}
                        className='lucky-focus-visible type-body-sm flex min-h-[44px] items-center gap-2 rounded-md px-3 font-semibold'
                    >
                        <RefreshCw className='h-4 w-4' aria-hidden='true' />
                        {t('serverWeek.retry')}
                    </button>
                </div>
            )}

            {isLoading && !recap && (
                <div className='space-y-3' aria-busy='true'>
                    {[0, 1, 2].map((i) => (
                        <div
                            key={i}
                            className='h-24 animate-pulse rounded-lg bg-lucky-bg-tertiary'
                        />
                    ))}
                </div>
            )}

            {recap && week && (
                <>
                    <Panel
                        icon={<Music2 className='h-4 w-4' />}
                        title={t('serverWeek.weekTitle')}
                        band
                    >
                        <p className='type-body-sm text-lucky-text-tertiary'>
                            {t('serverWeek.weekRange', {
                                from: formatDate(week.from),
                                to: formatDate(week.closesAt),
                            })}
                        </p>
                        <div className='grid gap-4 md:grid-cols-[minmax(0,15rem)_1fr]'>
                            {week.covers.length > 0 && (
                                <CoverMosaic
                                    covers={week.covers}
                                    label={t('serverWeek.mosaicLabel')}
                                />
                            )}
                            <div
                                className={
                                    week.covers.length > 0
                                        ? 'space-y-3'
                                        : 'space-y-3 md:col-span-2'
                                }
                            >
                                <div className='grid grid-cols-2 gap-3'>
                                    <StatTile
                                        icon={<Music2 className='h-4 w-4' />}
                                        label={t('serverWeek.plays')}
                                        value={week.plays}
                                        tone='brand'
                                        delta={percentChange(
                                            week.plays,
                                            recap.previous.plays,
                                        )}
                                    />
                                    <StatTile
                                        icon={<Clock className='h-4 w-4' />}
                                        label={t('serverWeek.listened')}
                                        value={formatListened(
                                            week.listenedSeconds,
                                        )}
                                        delta={percentChange(
                                            week.listenedSeconds,
                                            recap.previous.listenedSeconds,
                                        )}
                                    />
                                </div>
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {recap.previous.plays > 0
                                        ? t('serverWeek.comparedWithLastWeek')
                                        : t('serverWeek.noLastWeek')}
                                </p>
                                <DayBars
                                    from={week.from}
                                    closesAt={week.closesAt}
                                    hourly={week.hourly}
                                />
                            </div>
                        </div>
                    </Panel>

                    <section className='space-y-8 rounded-xl bg-lucky-bg-tertiary p-5 sm:p-6'>
                        {week.plays === 0 ? (
                            <p className='type-body-sm text-lucky-text-secondary'>
                                {t('serverWeek.emptyWeek')}
                            </p>
                        ) : (
                            <div className='space-y-6'>
                                <ArtistCircles
                                    title={t('serverWeek.topArtists')}
                                    artists={week.topArtists}
                                    photos={artistPhotos}
                                />
                                <TopList
                                    title={t('serverWeek.topTracks')}
                                    rows={week.topTracks.map((tr) => ({
                                        key: `${tr.title}\u0000${tr.author}`,
                                        primary: tr.title,
                                        secondary: tr.author,
                                        plays: tr.plays,
                                    }))}
                                />
                            </div>
                        )}
                    </section>

                    <div className='grid gap-4 lg:grid-cols-3'>
                        <Panel
                            icon={<Watch className='h-4 w-4' />}
                            title={t('serverWeek.clockTitle')}
                        >
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('serverWeek.clockHint')}
                            </p>
                            <ListeningClock
                                from={week.from}
                                hourly={week.hourly}
                            />
                        </Panel>
                        <Panel
                            icon={<Sparkles className='h-4 w-4' />}
                            title={t('serverWeek.newTitle')}
                        >
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('serverWeek.newHint')}
                            </p>
                            {week.newArtists.length > 0 ? (
                                <TopList
                                    title={t('serverWeek.newTitle')}
                                    hideTitle
                                    rows={week.newArtists.map((a) => ({
                                        key: a.name,
                                        primary: a.name,
                                        plays: a.plays,
                                        avatar: (
                                            <ArtistAvatar
                                                name={a.name}
                                                imageUrl={artistPhotos[a.name]}
                                            />
                                        ),
                                    }))}
                                />
                            ) : (
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {t('serverWeek.newEmpty')}
                                </p>
                            )}
                        </Panel>
                        <Panel
                            icon={<Users className='h-4 w-4' />}
                            title={t('serverWeek.djTitle')}
                        >
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('serverWeek.djHint')}
                            </p>
                            {week.requesters.length > 0 ? (
                                <Requesters rows={week.requesters} />
                            ) : (
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {t('serverWeek.djEmpty')}
                                </p>
                            )}
                        </Panel>
                    </div>

                    <div className='grid gap-4 md:grid-cols-2'>
                        <Panel
                            icon={<Newspaper className='h-4 w-4' />}
                            title={t('serverWeek.recapTitle')}
                            aside={
                                <StatusPill
                                    on={recapOn}
                                    label={
                                        recapOn
                                            ? t('serverWeek.recapOn')
                                            : t('serverWeek.recapOff')
                                    }
                                />
                            }
                        >
                            {canManage && guildId && channels && (
                                <RecapChannelControl
                                    key={recap.channelId ?? 'off'}
                                    guildId={guildId}
                                    channelId={recap.channelId}
                                    channels={recapChannels(channels)}
                                    onChange={load}
                                />
                            )}
                            {recapOn ? (
                                <>
                                    <p className='type-body-sm text-lucky-text-primary'>
                                        {t('serverWeek.recapPostsIn', {
                                            channel:
                                                channelName ??
                                                t(
                                                    'serverWeek.recapChannelFallback',
                                                ),
                                        })}
                                    </p>
                                    {recap.nextPostAt && (
                                        <p className='type-body-sm text-lucky-text-secondary'>
                                            {t('serverWeek.recapNext', {
                                                date: formatDate(
                                                    recap.nextPostAt,
                                                ),
                                            })}
                                        </p>
                                    )}
                                    {recap.lastPostedAt && (
                                        <p className='type-body-sm text-lucky-text-tertiary'>
                                            {t('serverWeek.recapLast', {
                                                date: formatDate(
                                                    recap.lastPostedAt,
                                                ),
                                            })}
                                        </p>
                                    )}
                                    <p className='type-body-sm text-lucky-text-tertiary'>
                                        {canManage && channels
                                            ? t(
                                                  'serverWeek.controls.recapOnHint',
                                              )
                                            : t('serverWeek.recapOnHint')}
                                    </p>
                                </>
                            ) : (
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {canManage && channels
                                        ? t('serverWeek.controls.recapOffHint')
                                        : t('serverWeek.recapOffHint')}
                                </p>
                            )}
                        </Panel>

                        <Panel
                            icon={<RefreshCw className='h-4 w-4' />}
                            title={t('serverWeek.stayTitle')}
                            aside={
                                canManage && guildId ? (
                                    <StayConnectedSwitch
                                        guildId={guildId}
                                        enabled={recap.stayConnected}
                                        onChange={(enabled, playing) => {
                                            setRecap((r) =>
                                                r
                                                    ? {
                                                          ...r,
                                                          stayConnected:
                                                              enabled,
                                                      }
                                                    : r,
                                            )
                                            setStayIdleHint(enabled && !playing)
                                        }}
                                    />
                                ) : (
                                    <StatusPill
                                        on={recap.stayConnected}
                                        label={
                                            recap.stayConnected
                                                ? t('serverWeek.recapOn')
                                                : t('serverWeek.recapOff')
                                        }
                                    />
                                )
                            }
                        >
                            <p className='type-body-sm text-lucky-text-secondary'>
                                {canManage
                                    ? recap.stayConnected
                                        ? t('serverWeek.controls.stayOnHint')
                                        : t('serverWeek.controls.stayOffHint')
                                    : recap.stayConnected
                                      ? t('serverWeek.stayOnHint')
                                      : t('serverWeek.stayOffHint')}
                            </p>
                            {canManage && stayIdleHint && (
                                <p className='type-body-sm text-lucky-text-tertiary'>
                                    {t('serverWeek.controls.stayIdleHint')}
                                </p>
                            )}
                        </Panel>
                    </div>

                    <Panel
                        icon={<Gift className='h-4 w-4' />}
                        title={t('serverWeek.yearTitle')}
                    >
                        <p className='type-body-sm text-lucky-text-secondary'>
                            {recap.yearPostedFor === new Date().getFullYear()
                                ? t('serverWeek.yearPosted', {
                                      year: recap.yearPostedFor,
                                  })
                                : t('serverWeek.yearHint')}
                        </p>
                    </Panel>
                </>
            )}
        </div>
    )
}
