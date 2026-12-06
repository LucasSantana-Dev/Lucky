import { useMemo, useState, type ReactNode } from 'react'
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    Download,
    Search,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import InfoHint from './InfoHint'
import { useAdminFormat } from './useAdminFormat'
import {
    applyTableState,
    tableToCsv,
    type DataTableColumn,
    type DataTableState,
    type SortDir,
} from './dataTableCore'

export type { DataTableColumn, DataTableState, SortDir }

function downloadCsv(filename: string, content: string) {
    // The BOM makes Excel read accents (São Paulo) right.
    const blob = new Blob(['\uFEFF', content], {
        type: 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
}

/**
 * Generic admin table: sortable headers (aria-sort, keyboard), text search,
 * filter controls from the page (`toolbar`), 25 rows per page, a result
 * count, an empty state, sticky header, horizontal scroll on small screens
 * and CSV export of every filtered row. State can be controlled (to keep it
 * in the URL) or left to the table.
 */
/** aria-sort value and arrow icon of one column header. */
function sortLook(active: boolean, dir: SortDir) {
    if (!active) return { ariaSort: 'none' as const, SortIcon: ArrowUpDown }
    if (dir === 'asc')
        return { ariaSort: 'ascending' as const, SortIcon: ArrowUp }
    return { ariaSort: 'descending' as const, SortIcon: ArrowDown }
}

export default function DataTable<T>({
    label,
    rows,
    columns,
    getRowId,
    searchText,
    searchPlaceholder,
    toolbar,
    onRowClick,
    emptyText,
    csvFilename,
    state: controlled,
    onStateChange,
    defaultSort,
    total,
}: Readonly<{
    /** Accessible name of the table. */
    label: string
    rows: T[]
    columns: DataTableColumn<T>[]
    getRowId: (row: T) => string
    searchText?: (row: T) => string
    searchPlaceholder?: string
    toolbar?: ReactNode
    onRowClick?: (row: T) => void
    emptyText?: string
    csvFilename?: string
    state?: DataTableState
    onStateChange?: (next: DataTableState) => void
    defaultSort?: { id: string; dir: SortDir }
    /** Rows before the page's own filters, for "12 of 40". */
    total?: number
}>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const [local, setLocal] = useState<DataTableState>({
        sort: defaultSort?.id ?? null,
        dir: defaultSort?.dir ?? 'desc',
        search: '',
        page: 1,
    })
    const state = controlled ?? local
    const setState = (patch: Partial<DataTableState>) => {
        const next = { ...state, ...patch }
        if (onStateChange) onStateChange(next)
        if (!controlled) setLocal(next)
    }

    const visible = columns.filter((c) => !c.csvOnly)
    const { filtered, pageRows, pageCount, page } = useMemo(
        () => applyTableState(rows, columns, state, searchText),
        [rows, columns, state, searchText],
    )

    const toggleSort = (id: string) => {
        if (state.sort === id) {
            setState({ dir: state.dir === 'desc' ? 'asc' : 'desc', page: 1 })
        } else {
            setState({ sort: id, dir: 'desc', page: 1 })
        }
    }

    return (
        <div className='space-y-3'>
            <div className='flex flex-wrap items-center gap-2'>
                <label className='relative min-w-[200px] flex-1 sm:max-w-xs'>
                    <span className='sr-only'>
                        {searchPlaceholder ?? t('admin.table.search')}
                    </span>
                    <Search
                        className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-lucky-text-tertiary'
                        aria-hidden='true'
                    />
                    <input
                        type='search'
                        value={state.search}
                        onChange={(e) =>
                            setState({ search: e.target.value, page: 1 })
                        }
                        placeholder={
                            searchPlaceholder ?? t('admin.table.search')
                        }
                        className='lucky-focus-visible h-8 w-full rounded-md border border-lucky-border bg-lucky-bg-tertiary pl-8 pr-2 text-sm text-lucky-text-primary placeholder:text-lucky-text-tertiary'
                    />
                </label>
                {toolbar}
                <div className='ml-auto flex items-center gap-2'>
                    <span
                        className='type-meta tabular-nums text-lucky-text-tertiary'
                        aria-live='polite'
                    >
                        {t('admin.table.count', {
                            // "rows" agrees with the total, not the shown count.
                            count: total ?? rows.length,
                            shown: f.number(filtered.length),
                            total: f.number(total ?? rows.length),
                        })}
                    </span>
                    {csvFilename && (
                        <Button
                            variant='secondary'
                            size='sm'
                            className='h-8'
                            disabled={filtered.length === 0}
                            onClick={() =>
                                downloadCsv(
                                    csvFilename,
                                    tableToCsv(filtered, columns),
                                )
                            }
                        >
                            <Download
                                className='h-3.5 w-3.5'
                                aria-hidden='true'
                            />
                            {t('admin.table.exportCsv')}
                        </Button>
                    )}
                </div>
            </div>

            <div className='max-h-[70vh] overflow-auto rounded-lg border border-lucky-border'>
                <table className='w-full min-w-max border-collapse text-sm'>
                    <caption className='sr-only'>{label}</caption>
                    <thead className='sticky top-0 z-10 bg-lucky-bg-secondary'>
                        <tr className='border-b border-lucky-border'>
                            {visible.map((col) => {
                                const sortable = col.sortable !== false
                                const active = state.sort === col.id
                                const { ariaSort, SortIcon } = sortLook(
                                    active,
                                    state.dir,
                                )
                                return (
                                    <th
                                        key={col.id}
                                        scope='col'
                                        aria-sort={
                                            sortable ? ariaSort : undefined
                                        }
                                        className={cn(
                                            'whitespace-nowrap px-3 py-2 text-xs font-semibold text-lucky-text-secondary',
                                            col.align === 'right'
                                                ? 'text-right'
                                                : 'text-left',
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                'inline-flex items-center gap-0.5',
                                                col.align === 'right' &&
                                                    'flex-row-reverse',
                                            )}
                                        >
                                            {sortable ? (
                                                <button
                                                    type='button'
                                                    onClick={() =>
                                                        toggleSort(col.id)
                                                    }
                                                    className={cn(
                                                        'lucky-focus-visible inline-flex items-center gap-1 rounded-sm px-0.5 hover:text-lucky-text-primary',
                                                        active &&
                                                            'text-lucky-text-primary',
                                                    )}
                                                >
                                                    {col.header}
                                                    <SortIcon
                                                        className={cn(
                                                            'h-3 w-3',
                                                            !active &&
                                                                'opacity-40',
                                                        )}
                                                        aria-hidden='true'
                                                    />
                                                </button>
                                            ) : (
                                                <span className='px-0.5'>
                                                    {col.header}
                                                </span>
                                            )}
                                            {col.hint && (
                                                <InfoHint metric={col.hint} />
                                            )}
                                        </span>
                                    </th>
                                )
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {pageRows.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={visible.length}
                                    className='px-3 py-10 text-center text-sm text-lucky-text-tertiary'
                                >
                                    {emptyText ?? t('admin.table.empty')}
                                </td>
                            </tr>
                        ) : (
                            pageRows.map((row) => (
                                <tr
                                    key={getRowId(row)}
                                    onClick={
                                        onRowClick
                                            ? () => onRowClick(row)
                                            : undefined
                                    }
                                    tabIndex={onRowClick ? 0 : undefined}
                                    onKeyDown={
                                        onRowClick
                                            ? (e) => {
                                                  // Only the row itself: keys on a
                                                  // link or button inside keep
                                                  // their own action.
                                                  if (
                                                      e.target ===
                                                          e.currentTarget &&
                                                      (e.key === 'Enter' ||
                                                          e.key === ' ')
                                                  ) {
                                                      e.preventDefault()
                                                      onRowClick(row)
                                                  }
                                              }
                                            : undefined
                                    }
                                    className={cn(
                                        'border-b border-lucky-border/60 last:border-b-0',
                                        onRowClick &&
                                            'lucky-focus-visible cursor-pointer hover:bg-lucky-bg-active/40',
                                    )}
                                >
                                    {visible.map((col) => (
                                        <td
                                            key={col.id}
                                            className={cn(
                                                'whitespace-nowrap px-3 py-2 text-lucky-text-secondary',
                                                col.align === 'right' &&
                                                    'text-right tabular-nums',
                                                col.className,
                                            )}
                                        >
                                            {col.cell
                                                ? col.cell(row)
                                                : (col.accessor(row) ?? '')}
                                        </td>
                                    ))}
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {pageCount > 1 && (
                <nav
                    aria-label={t('admin.table.pagination')}
                    className='flex items-center justify-end gap-2'
                >
                    <Button
                        variant='ghost'
                        size='sm'
                        disabled={page <= 1}
                        onClick={() => setState({ page: page - 1 })}
                        aria-label={t('admin.table.previous')}
                    >
                        <ChevronLeft className='h-4 w-4' aria-hidden='true' />
                    </Button>
                    <span className='type-meta tabular-nums text-lucky-text-secondary'>
                        {t('admin.table.page', { page, pages: pageCount })}
                    </span>
                    <Button
                        variant='ghost'
                        size='sm'
                        disabled={page >= pageCount}
                        onClick={() => setState({ page: page + 1 })}
                        aria-label={t('admin.table.next')}
                    >
                        <ChevronRight className='h-4 w-4' aria-hidden='true' />
                    </Button>
                </nav>
            )}
        </div>
    )
}
