import { useMemo } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { AdminServerHealth, AdminServerRow } from '@lucky/shared/constants'
import {
    AdminQueryState,
    AdminPageHeader,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import DataTable, {
    type DataTableColumn,
    type DataTableState,
} from '@/components/Admin/DataTable'
import CompactCount from '@/components/Admin/CompactCount'
import { HealthBadge } from '@/components/Admin/health'
import { HEALTH_STYLE } from '@/components/Admin/healthStyle'
import { CopyId, GuildIcon } from '@/components/Admin/GuildIdentity'
import { ADMIN_HEALTH_STATES } from '@/components/Admin/adminGlossary'
import {
    applyGuildFilters,
    parseGuildFilters,
    UNKNOWN_SOURCE,
} from '@/components/Admin/guildFilters'
import { useAdminFormat } from '@/components/Admin/useAdminFormat'
import { useAdminFilters } from '@/hooks/useAdminFilters'
import { useAdminServers } from '@/hooks/useAdminMetrics'
import { cn } from '@/lib/utils'

const selectClass =
    'lucky-focus-visible h-8 rounded-md border border-lucky-border bg-lucky-bg-tertiary px-2 text-xs text-lucky-text-primary'

/** Table state (sort, search, page) read from and written to the URL. */
function useTableUrlState(defaultSort: string) {
    const { params, update } = useAdminFilters()
    const dir = params.get('dir')
    const state: DataTableState = {
        sort: params.get('sort') ?? defaultSort,
        dir: dir === 'asc' ? 'asc' : 'desc',
        search: params.get('q') ?? '',
        page: Math.max(1, Number(params.get('page')) || 1),
    }
    const onStateChange = (next: DataTableState) =>
        update({
            sort: next.sort === defaultSort ? null : next.sort,
            dir: next.dir === 'desc' ? null : next.dir,
            q: next.search || null,
            page: next.page > 1 ? String(next.page) : null,
        })
    return { state, onStateChange }
}

function GuildFiltersBar({ rows }: Readonly<{ rows: AdminServerRow[] }>) {
    const { t } = useTranslation()
    const { params, update } = useAdminFilters()
    const filters = parseGuildFilters(params)
    const sources = useMemo(
        () =>
            [...new Set(rows.map((r) => r.joinSource ?? UNKNOWN_SOURCE))].sort(
                (a, b) => a.localeCompare(b),
            ),
        [rows],
    )
    const toggleHealth = (h: AdminServerHealth) => {
        const next = filters.health.includes(h)
            ? filters.health.filter((x) => x !== h)
            : [...filters.health, h]
        update({ health: next.join(',') || null, page: null })
    }
    const active =
        filters.health.length > 0 ||
        filters.presence !== 'all' ||
        filters.source !== '' ||
        filters.played !== 'all'

    return (
        <div className='flex w-full flex-wrap items-center gap-2'>
            <fieldset className='flex flex-wrap gap-1'>
                <legend className='sr-only'>
                    {t('admin.glossary.metrics.health.label')}
                </legend>
                {ADMIN_HEALTH_STATES.map((h) => {
                    const on = filters.health.includes(h)
                    const Icon = HEALTH_STYLE[h].icon
                    return (
                        <button
                            key={h}
                            type='button'
                            aria-pressed={on}
                            onClick={() => toggleHealth(h)}
                            title={t(`admin.glossary.health.${h}.rule`)}
                            className={cn(
                                'lucky-focus-visible inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-xs font-semibold transition-colors',
                                on
                                    ? HEALTH_STYLE[h].badge
                                    : 'border-lucky-border text-lucky-text-tertiary hover:text-lucky-text-primary',
                            )}
                        >
                            <Icon className='h-3 w-3' aria-hidden='true' />
                            {t(`admin.glossary.health.${h}.label`)}
                        </button>
                    )
                })}
            </fieldset>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.servers.filters.presence')}
                <select
                    className={selectClass}
                    value={filters.presence}
                    onChange={(e) =>
                        update({
                            presence:
                                e.target.value === 'all'
                                    ? null
                                    : e.target.value,
                            page: null,
                        })
                    }
                >
                    {(['all', 'in', 'left'] as const).map((v) => (
                        <option key={v} value={v}>
                            {t(`admin.servers.filters.presenceOptions.${v}`)}
                        </option>
                    ))}
                </select>
            </label>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.glossary.metrics.joinSource.label')}
                <select
                    className={selectClass}
                    value={filters.source}
                    onChange={(e) =>
                        update({ source: e.target.value || null, page: null })
                    }
                >
                    <option value=''>{t('admin.servers.filters.any')}</option>
                    {sources.map((s) => (
                        <option key={s} value={s}>
                            {s === UNKNOWN_SOURCE
                                ? t('admin.servers.unknownSource')
                                : s}
                        </option>
                    ))}
                </select>
            </label>
            <label className='flex items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                {t('admin.servers.filters.played')}
                <select
                    className={selectClass}
                    value={filters.played}
                    onChange={(e) =>
                        update({
                            played:
                                e.target.value === 'all'
                                    ? null
                                    : e.target.value,
                            page: null,
                        })
                    }
                >
                    {(['all', 'yes', 'no'] as const).map((v) => (
                        <option key={v} value={v}>
                            {t(`admin.servers.filters.playedOptions.${v}`)}
                        </option>
                    ))}
                </select>
            </label>
            {active && (
                <button
                    type='button'
                    onClick={() =>
                        update({
                            health: null,
                            presence: null,
                            source: null,
                            played: null,
                            page: null,
                        })
                    }
                    className='lucky-focus-visible inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-lucky-brand-text hover:underline'
                >
                    <X className='h-3 w-3' aria-hidden='true' />
                    {t('admin.servers.filters.clear')}
                </button>
            )}
        </div>
    )
}

function useServerColumns(): DataTableColumn<AdminServerRow>[] {
    const { t } = useTranslation()
    const { search } = useLocation()
    const f = useAdminFormat()
    const { link } = useAdminFilters()
    const h = (k: string) => t(`admin.glossary.metrics.${k}.label`)
    return useMemo<DataTableColumn<AdminServerRow>[]>(
        () => [
            {
                id: 'name',
                priority: 1,
                width: 210,
                header: h('server'),
                hint: 'server',
                accessor: (r) => r.name,
                csv: (r) => r.name,
                cell: (r) => (
                    <div className='flex min-w-[180px] items-center gap-2'>
                        <GuildIcon name={r.name} iconUrl={r.iconUrl} />
                        <div className='min-w-0'>
                            <Link
                                to={link(`/admin/servers/${r.guildId}`)}
                                state={{ from: search }}
                                onClick={(e) => e.stopPropagation()}
                                title={r.name}
                                className='lucky-focus-visible block max-w-[220px] truncate font-medium text-lucky-text-primary hover:text-lucky-brand-text'
                            >
                                {r.name}
                            </Link>
                            <CopyId id={r.guildId} />
                        </div>
                    </div>
                ),
            },
            {
                id: 'guildId',
                header: 'ID',
                accessor: (r) => r.guildId,
                csvOnly: true,
            },
            {
                id: 'health',
                priority: 1,
                width: 132,
                header: h('health'),
                hint: 'health',
                accessor: (r) => ADMIN_HEALTH_STATES.indexOf(r.health),
                csv: (r) => r.health,
                cell: (r) => <HealthBadge health={r.health} />,
            },
            {
                id: 'plays',
                priority: 1,
                width: 116,
                header: h('plays'),
                hint: 'plays',
                align: 'right',
                accessor: (r) => r.plays,
                cell: (r) => <CompactCount value={r.plays} />,
            },
            {
                id: 'requestedPlays',
                priority: 3,
                width: 116,
                header: h('requestedPlays'),
                hint: 'requestedPlays',
                align: 'right',
                accessor: (r) => r.requestedPlays,
                cell: (r) => <CompactCount value={r.requestedPlays} />,
            },
            {
                id: 'requesters',
                priority: 2,
                width: 116,
                header: h('requesters'),
                hint: 'requesters',
                align: 'right',
                accessor: (r) => r.requesters,
                cell: (r) => <CompactCount value={r.requesters} />,
            },
            {
                id: 'lastPlay',
                priority: 1,
                width: 132,
                header: h('lastPlay'),
                hint: 'lastPlay',
                accessor: (r) => r.lastPlayAt,
                cell: (r) =>
                    r.lastPlayAt ? (
                        <time
                            dateTime={r.lastPlayAt}
                            title={f.dateTime(r.lastPlayAt) ?? ''}
                        >
                            {f.relative(r.lastPlayAt)}
                        </time>
                    ) : (
                        <span className='text-lucky-text-tertiary'>
                            {t('admin.servers.never')}
                        </span>
                    ),
            },
            {
                id: 'skipRate',
                priority: 3,
                width: 116,
                header: h('skipRate'),
                hint: 'skipRate',
                align: 'right',
                accessor: (r) => r.skipRate,
                cell: (r) => f.rate(r.skipRate),
            },
            {
                id: 'autoplayShare',
                priority: 4,
                width: 120,
                header: h('autoplayShare'),
                hint: 'autoplayShare',
                align: 'right',
                accessor: (r) => r.autoplayShare,
                cell: (r) => f.rate(r.autoplayShare),
            },
            {
                id: 'commands',
                priority: 3,
                width: 128,
                header: h('commands'),
                hint: 'commands',
                align: 'right',
                accessor: (r) => r.commands,
                cell: (r) => <CompactCount value={r.commands} />,
            },
            {
                id: 'commandErrors',
                priority: 2,
                width: 104,
                header: h('commandErrors'),
                hint: 'commandErrors',
                align: 'right',
                accessor: (r) => r.commandErrors,
                cell: (r) => (
                    <span
                        className={
                            r.commandErrors > 0 ? 'text-lucky-error-text' : ''
                        }
                    >
                        {f.number(r.commandErrors)}
                    </span>
                ),
            },
            {
                id: 'members',
                priority: 2,
                width: 120,
                header: h('members'),
                hint: 'members',
                align: 'right',
                accessor: (r) => r.memberCount,
                cell: (r) =>
                    r.memberCount === null ? (
                        ''
                    ) : (
                        <CompactCount value={r.memberCount} />
                    ),
            },
            {
                id: 'joinedAt',
                priority: 4,
                width: 148,
                header: h('joinedAt'),
                hint: 'joinedAt',
                accessor: (r) => r.joinedAt,
                cell: (r) => f.date(r.joinedAt) ?? '',
            },
            {
                id: 'joinSource',
                priority: 3,
                width: 120,
                header: h('joinSource'),
                hint: 'joinSource',
                accessor: (r) => r.joinSource,
                cell: (r) =>
                    r.joinSource ? (
                        <span
                            className='block max-w-[9rem] truncate'
                            title={r.joinSource}
                        >
                            {r.joinSource}
                        </span>
                    ) : (
                        <span className='text-lucky-text-tertiary'>
                            {t('admin.servers.unknownSource')}
                        </span>
                    ),
            },
        ],
        [t, f, link, search],
    )
}

export default function AdminServersPage() {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const { params, link } = useAdminFilters()
    const query = useAdminServers()
    const location = useLocation()
    const columns = useServerColumns()
    const table = useTableUrlState('plays')
    const rows = useMemo(
        () =>
            applyGuildFilters(
                query.data?.servers ?? [],
                parseGuildFilters(params),
            ),
        [query.data, params],
    )

    return (
        <section aria-labelledby='admin-servers-heading' className='space-y-4'>
            <AdminPageHeader
                id='admin-servers-heading'
                title={t('admin.servers.title')}
                subtitle={t('admin.servers.subtitle')}
            />
            <AdminToolbar
                updatedAt={query.data?.generatedAt ?? query.dataUpdatedAt}
                onRefresh={() => void query.refetch()}
                refreshing={query.isFetching}
            />
            <AdminQueryState query={query} rows={1}>
                {(data) => (
                    <DataTable
                        label={t('admin.servers.title')}
                        rows={rows}
                        total={data.servers.length}
                        columns={columns}
                        getRowId={(r) => r.guildId}
                        searchText={(r) => `${r.name} ${r.guildId}`}
                        searchPlaceholder={t('admin.servers.search')}
                        toolbar={<GuildFiltersBar rows={data.servers} />}
                        onRowClick={(r) =>
                            navigate(link(`/admin/servers/${r.guildId}`), {
                                state: { from: location.search },
                            })
                        }
                        emptyText={t('admin.servers.empty')}
                        csvFilename={`lucky-servers-${data.period}.csv`}
                        tableId='admin-servers'
                        state={table.state}
                        onStateChange={table.onStateChange}
                    />
                )}
            </AdminQueryState>
        </section>
    )
}
