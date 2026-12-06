import { useMemo } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { AdminServerHealth, AdminServerRow } from '@lucky/shared/constants'
import {
    AdminError,
    AdminLoading,
    AdminPageHeader,
    AdminToolbar,
} from '@/components/Admin/AdminChrome'
import DataTable, {
    type DataTableColumn,
    type DataTableState,
} from '@/components/Admin/DataTable'
import { HealthBadge } from '@/components/Admin/health'
import { HEALTH_STYLE } from '@/components/Admin/healthStyle'
import { CopyId, ServerIcon } from '@/components/Admin/ServerIdentity'
import { ADMIN_HEALTH_STATES } from '@/components/Admin/adminGlossary'
import {
    applyServerFilters,
    parseServerFilters,
    UNKNOWN_SOURCE,
} from '@/components/Admin/serverFilters'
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

function ServerFiltersBar({ rows }: { rows: AdminServerRow[] }) {
    const { t } = useTranslation()
    const { params, update } = useAdminFilters()
    const filters = parseServerFilters(params)
    const sources = useMemo(
        () =>
            [
                ...new Set(rows.map((r) => r.joinSource ?? UNKNOWN_SOURCE)),
            ].sort(),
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
            <div
                role='group'
                aria-label={t('admin.glossary.metrics.health.label')}
                className='flex flex-wrap gap-1'
            >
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
            </div>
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
                header: h('server'),
                hint: 'server',
                accessor: (r) => r.name,
                csv: (r) => r.name,
                cell: (r) => (
                    <div className='flex min-w-[220px] items-center gap-2'>
                        <ServerIcon name={r.name} iconUrl={r.iconUrl} />
                        <div className='min-w-0'>
                            <Link
                                to={link(`/admin/servers/${r.guildId}`)}
                                state={{ from: search }}
                                onClick={(e) => e.stopPropagation()}
                                className='lucky-focus-visible block max-w-[240px] truncate font-medium text-lucky-text-primary hover:text-lucky-brand-text'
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
                header: h('health'),
                hint: 'health',
                accessor: (r) => ADMIN_HEALTH_STATES.indexOf(r.health),
                csv: (r) => r.health,
                cell: (r) => <HealthBadge health={r.health} />,
            },
            {
                id: 'plays',
                header: h('plays'),
                hint: 'plays',
                align: 'right',
                accessor: (r) => r.plays,
                cell: (r) => f.number(r.plays),
            },
            {
                id: 'requestedPlays',
                header: h('requestedPlays'),
                hint: 'requestedPlays',
                align: 'right',
                accessor: (r) => r.requestedPlays,
                cell: (r) => f.number(r.requestedPlays),
            },
            {
                id: 'requesters',
                header: h('requesters'),
                hint: 'requesters',
                align: 'right',
                accessor: (r) => r.requesters,
                cell: (r) => f.number(r.requesters),
            },
            {
                id: 'lastPlay',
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
                header: h('skipRate'),
                hint: 'skipRate',
                align: 'right',
                accessor: (r) => r.skipRate,
                cell: (r) => f.rate(r.skipRate),
            },
            {
                id: 'autoplayShare',
                header: h('autoplayShare'),
                hint: 'autoplayShare',
                align: 'right',
                accessor: (r) => r.autoplayShare,
                cell: (r) => f.rate(r.autoplayShare),
            },
            {
                id: 'commands',
                header: h('commands'),
                hint: 'commands',
                align: 'right',
                accessor: (r) => r.commands,
                cell: (r) => f.number(r.commands),
            },
            {
                id: 'commandErrors',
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
                header: h('members'),
                hint: 'members',
                align: 'right',
                accessor: (r) => r.memberCount,
                cell: (r) =>
                    r.memberCount === null ? '' : f.number(r.memberCount),
            },
            {
                id: 'joinedAt',
                header: h('joinedAt'),
                hint: 'joinedAt',
                accessor: (r) => r.joinedAt,
                cell: (r) => f.date(r.joinedAt) ?? '',
            },
            {
                id: 'joinSource',
                header: h('joinSource'),
                hint: 'joinSource',
                accessor: (r) => r.joinSource,
                cell: (r) =>
                    r.joinSource ?? (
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
            applyServerFilters(
                query.data?.servers ?? [],
                parseServerFilters(params),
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
            {query.isLoading ? (
                <AdminLoading rows={1} />
            ) : query.isError || !query.data ? (
                <AdminError onRetry={() => void query.refetch()} />
            ) : (
                <DataTable
                    label={t('admin.servers.title')}
                    rows={rows}
                    total={query.data.servers.length}
                    columns={columns}
                    getRowId={(r) => r.guildId}
                    searchText={(r) => `${r.name} ${r.guildId}`}
                    searchPlaceholder={t('admin.servers.search')}
                    toolbar={<ServerFiltersBar rows={query.data.servers} />}
                    onRowClick={(r) =>
                        navigate(link(`/admin/servers/${r.guildId}`), {
                            state: { from: location.search },
                        })
                    }
                    emptyText={t('admin.servers.empty')}
                    csvFilename={`lucky-servers-${query.data.period}.csv`}
                    state={table.state}
                    onStateChange={table.onStateChange}
                />
            )}
        </section>
    )
}
