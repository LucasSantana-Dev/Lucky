import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
    CalendarDays,
    Clock,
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
}: {
    icon: React.ReactNode
    title: string
    aside?: React.ReactNode
    children: React.ReactNode
}) {
    return (
        <section className='surface-panel space-y-3 p-5'>
            <div className='flex items-center justify-between gap-3'>
                <h2 className='type-title flex items-center gap-2 text-lucky-text-primary'>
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
}: {
    title: string
    rows: Array<{
        key: string
        primary: string
        secondary?: string
        plays: number
    }>
}) {
    const { t } = useTranslation()
    return (
        <div className='space-y-2'>
            <h3 className='type-body-sm font-semibold uppercase text-lucky-text-tertiary'>
                {title}
            </h3>
            <ol className='space-y-1'>
                {rows.map((row, i) => (
                    <li
                        key={row.key}
                        className='flex items-center gap-3 rounded-md px-2 py-1.5'
                    >
                        <span className='type-body-sm w-5 shrink-0 text-right tabular-nums text-lucky-text-subtle'>
                            {i + 1}
                        </span>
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

/**
 * The server's week in music: what played since Sunday, the weekly recap and
 * 24/7 mode. Read-only: the bot's /recap and /247 commands change them, so a
 * running queue picks the change up at once.
 */
export default function ServerWeekPage() {
    const { t } = useTranslation()
    const formatDate = useDateFormat()
    const { selectedGuild } = useGuildSelection()
    const guildId = selectedGuild?.id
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
            if (res.data.channelId) {
                // The channel list needs the integrations module; without it
                // the recap still shows, just without the channel's name.
                api.guilds
                    .getChannels(guildId)
                    .then((c) => {
                        const name = c.data.channels.find(
                            (ch) => ch.id === res.data.channelId,
                        )?.name
                        if (name) setChannelName(`#${name}`)
                    })
                    .catch(() => undefined)
            }
            setRecap(res.data)
        } catch {
            setFailed(true)
        } finally {
            setIsLoading(false)
        }
    }, [guildId])

    useEffect(() => {
        setRecap(null)
        load()
    }, [load])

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
                    >
                        <p className='type-body-sm text-lucky-text-tertiary'>
                            {t('serverWeek.weekRange', {
                                from: formatDate(week.from),
                                to: formatDate(week.closesAt),
                            })}
                        </p>
                        <div className='grid grid-cols-2 gap-3'>
                            <StatTile
                                icon={<Music2 className='h-4 w-4' />}
                                label={t('serverWeek.plays')}
                                value={week.plays}
                                tone='brand'
                            />
                            <StatTile
                                icon={<Clock className='h-4 w-4' />}
                                label={t('serverWeek.listened')}
                                value={formatListened(week.listenedSeconds)}
                            />
                        </div>
                        {week.plays === 0 ? (
                            <p className='type-body-sm text-lucky-text-secondary'>
                                {t('serverWeek.emptyWeek')}
                            </p>
                        ) : (
                            <div className='grid gap-5 md:grid-cols-2'>
                                <TopList
                                    title={t('serverWeek.topArtists')}
                                    rows={week.topArtists.map((a) => ({
                                        key: a.name,
                                        primary: a.name,
                                        plays: a.plays,
                                    }))}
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
                    </Panel>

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
                                        {t('serverWeek.recapOnHint')}
                                    </p>
                                </>
                            ) : (
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {t('serverWeek.recapOffHint')}
                                </p>
                            )}
                        </Panel>

                        <Panel
                            icon={<RefreshCw className='h-4 w-4' />}
                            title={t('serverWeek.stayTitle')}
                            aside={
                                <StatusPill
                                    on={recap.stayConnected}
                                    label={
                                        recap.stayConnected
                                            ? t('serverWeek.recapOn')
                                            : t('serverWeek.recapOff')
                                    }
                                />
                            }
                        >
                            <p className='type-body-sm text-lucky-text-secondary'>
                                {recap.stayConnected
                                    ? t('serverWeek.stayOnHint')
                                    : t('serverWeek.stayOffHint')}
                            </p>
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
