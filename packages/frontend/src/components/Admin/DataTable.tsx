import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react'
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
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import ColumnPicker from './ColumnPicker'
import InfoHint from './InfoHint'
import { useAdminFormat } from './useAdminFormat'
import {
    applyTableState,
    cardColumns,
    EMPTY_COLUMN_PREFS,
    fitColumns,
    loadColumnPrefs,
    saveColumnPrefs,
    tableToCsv,
    toggleColumn,
    type ColumnPrefs,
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

/** aria-sort value and arrow icon of one column header. */
function sortLook(active: boolean, dir: SortDir) {
    if (!active) return { ariaSort: 'none' as const, SortIcon: ArrowUpDown }
    if (dir === 'asc')
        return { ariaSort: 'ascending' as const, SortIcon: ArrowUp }
    return { ariaSort: 'descending' as const, SortIcon: ArrowDown }
}

/** Width of an element in px, kept up to date; 0 until it is laid out. */
function useWidth<E extends HTMLElement>(active: boolean) {
    const ref = useRef<E>(null)
    const [width, setWidth] = useState(0)
    useLayoutEffect(() => {
        if (!active) return
        const el = ref.current
        if (!el) return
        setWidth(el.clientWidth)
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() => setWidth(el.clientWidth))
        observer.observe(el)
        return () => observer.disconnect()
    }, [active])
    return { ref, width }
}

/** The column picks of one table, kept in localStorage by `tableId`. */
function useColumnPrefs(tableId: string | undefined) {
    const [state, setState] = useState<{
        id: string | undefined
        prefs: ColumnPrefs
    }>(() => ({
        id: tableId,
        prefs: tableId ? loadColumnPrefs(tableId) : EMPTY_COLUMN_PREFS,
    }))
    // A new tableId on a live table loads that table's picks instead of
    // carrying the previous ones over (and saving them under the new id).
    const current =
        state.id === tableId
            ? state
            : {
                  id: tableId,
                  prefs: tableId
                      ? loadColumnPrefs(tableId)
                      : EMPTY_COLUMN_PREFS,
              }
    if (current !== state) setState(current)
    const prefs = current.prefs
    useEffect(() => {
        if (state.id && state.id === tableId)
            saveColumnPrefs(state.id, state.prefs)
    }, [tableId, state])
    const setPrefs = useCallback(
        (next: ColumnPrefs | ((prev: ColumnPrefs) => ColumnPrefs)) =>
            setState((prev) => ({
                id: prev.id,
                prefs: typeof next === 'function' ? next(prev.prefs) : next,
            })),
        [],
    )
    return [prefs, setPrefs] as const
}

/** A cell's content, cut to one line with a hover title when asked. */
function CellContent<T>({
    col,
    row,
}: Readonly<{ col: DataTableColumn<T>; row: T }>) {
    const content = col.cell ? col.cell(row) : (col.accessor(row) ?? '')
    if (!col.truncate) return <>{content}</>
    const raw = col.accessor(row)
    return (
        <span
            className='block max-w-[16rem] truncate'
            title={raw === null ? undefined : String(raw)}
        >
            {content}
        </span>
    )
}

/**
 * The table on a phone: one card per row, the first column as its title and
 * the others as label: value lines, with a sort menu in place of headers.
 */
function RowCards<T>({
    label,
    rows,
    columns,
    allColumns,
    getRowId,
    onRowClick,
    emptyText,
    sort,
    dir,
    onSort,
}: Readonly<{
    label: string
    rows: T[]
    columns: DataTableColumn<T>[]
    allColumns: DataTableColumn<T>[]
    getRowId: (row: T) => string
    onRowClick?: (row: T) => void
    emptyText: string
    sort: string | null
    dir: SortDir
    onSort: (sort: string, dir: SortDir) => void
}>) {
    const { t } = useTranslation()
    const sortable = allColumns.filter(
        (c) => !c.csvOnly && c.sortable !== false,
    )
    const [title, ...fields] = columns
    const DirIcon = dir === 'asc' ? ArrowUp : ArrowDown
    return (
        <div className='space-y-2'>
            {sortable.length > 0 && (
                <div className='flex items-center gap-2'>
                    <label className='flex min-w-0 flex-1 items-center gap-1.5 text-xs text-lucky-text-tertiary'>
                        {t('admin.table.sortBy')}
                        <select
                            className='lucky-focus-visible h-8 min-w-0 flex-1 rounded-md border border-lucky-border bg-lucky-bg-tertiary px-2 text-xs text-lucky-text-primary'
                            value={sort ?? ''}
                            onChange={(e) => onSort(e.target.value, dir)}
                        >
                            {sort === null && <option value='' />}
                            {sortable.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.header}
                                </option>
                            ))}
                        </select>
                    </label>
                    <Button
                        variant='ghost'
                        size='sm'
                        className='h-8 w-8 px-0'
                        disabled={sort === null}
                        aria-label={
                            dir === 'asc'
                                ? t('admin.table.ascending')
                                : t('admin.table.descending')
                        }
                        title={
                            dir === 'asc'
                                ? t('admin.table.ascending')
                                : t('admin.table.descending')
                        }
                        onClick={() =>
                            sort && onSort(sort, dir === 'asc' ? 'desc' : 'asc')
                        }
                    >
                        <DirIcon className='h-4 w-4' aria-hidden='true' />
                    </Button>
                </div>
            )}
            {rows.length === 0 || !title ? (
                <p className='rounded-lg border border-lucky-border px-3 py-10 text-center text-sm text-lucky-text-tertiary'>
                    {emptyText}
                </p>
            ) : (
                <ul aria-label={label} className='space-y-2'>
                    {rows.map((row) => (
                        <li
                            key={getRowId(row)}
                            data-testid='data-card'
                            onClick={
                                onRowClick ? () => onRowClick(row) : undefined
                            }
                            tabIndex={onRowClick ? 0 : undefined}
                            onKeyDown={
                                onRowClick
                                    ? (e) => {
                                          if (
                                              e.target === e.currentTarget &&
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
                                'rounded-lg border border-lucky-border bg-lucky-bg-secondary/60 px-3 py-2.5',
                                onRowClick &&
                                    'lucky-focus-visible cursor-pointer hover:bg-lucky-bg-active/40',
                            )}
                        >
                            <div className='min-w-0 text-sm text-lucky-text-primary'>
                                <CellContent col={title} row={row} />
                            </div>
                            {fields.length > 0 && (
                                <dl className='mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5'>
                                    {fields.map((col) => (
                                        <div key={col.id} className='min-w-0'>
                                            <dt className='truncate text-[11px] text-lucky-text-tertiary'>
                                                {col.header}
                                            </dt>
                                            <dd className='truncate text-sm tabular-nums text-lucky-text-secondary'>
                                                <CellContent
                                                    col={col}
                                                    row={row}
                                                />
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

/**
 * Generic admin table: sortable headers (aria-sort, keyboard), text search,
 * filter controls from the page (`toolbar`), 25 rows per page, a result
 * count, an empty state, sticky header and CSV export of every filtered
 * row. State can be controlled (to keep it in the URL) or left to the table.
 *
 * It does not scroll sideways: columns give way by priority when the table
 * runs out of room, a Columns menu lets the reader choose (kept per
 * `tableId`), and below md each row becomes a card of label: value lines.
 */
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
    tableId,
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
    /** Stable id that keeps the Columns choice in localStorage. */
    tableId?: string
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

    const wide = useMediaQuery('(min-width: 768px)')
    const { ref: frameRef, width } = useWidth<HTMLDivElement>(wide)
    const [prefs, setPrefs] = useColumnPrefs(tableId)
    // The widths in the columns are estimates; when the drawn table still
    // overflows (long headers in another language, big numbers), the room
    // is cut by the overflow and the next column gives way. It starts over
    // whenever the frame changes width or the rows on screen change.
    const { filtered, pageRows, pageCount, page } = useMemo(
        () => applyTableState(rows, columns, state, searchText),
        [rows, columns, state, searchText],
    )
    const [squeeze, setSqueeze] = useState<{
        width: number
        rows: readonly T[] | null
        px: number
    }>({ width: 0, rows: null, px: 0 })
    const slack =
        squeeze.width === width && squeeze.rows === pageRows ? squeeze.px : 0
    const room = width > 0 ? Math.max(1, width - slack) : 0
    const visible = useMemo(
        () =>
            wide
                ? fitColumns(columns, room, prefs)
                : cardColumns(columns, prefs),
        [wide, columns, room, prefs],
    )
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (!wide || !frame || width <= 0) return
        const over = frame.scrollWidth - frame.clientWidth
        const canDrop = visible.some(
            (c) => (c.priority ?? 2) > 1 && !prefs.shown.includes(c.id),
        )
        if (over > 1 && canDrop)
            setSqueeze({ width, rows: pageRows, px: slack + over })
    }, [wide, width, slack, visible, prefs, frameRef, pageRows])
    const visibleIds = useMemo(
        () => new Set(visible.map((c) => c.id)),
        [visible],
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
                    <ColumnPicker
                        columns={columns}
                        visible={visibleIds}
                        onToggle={(id, show) =>
                            setPrefs((p) => toggleColumn(p, id, show))
                        }
                        onReset={() => setPrefs(EMPTY_COLUMN_PREFS)}
                        canReset={
                            prefs.shown.length > 0 || prefs.hidden.length > 0
                        }
                    />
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

            {!wide ? (
                <RowCards
                    label={label}
                    rows={pageRows}
                    columns={visible}
                    allColumns={columns}
                    getRowId={getRowId}
                    onRowClick={onRowClick}
                    emptyText={emptyText ?? t('admin.table.empty')}
                    sort={state.sort}
                    dir={state.dir}
                    onSort={(sort, dir) => setState({ sort, dir, page: 1 })}
                />
            ) : (
                <div
                    ref={frameRef}
                    className='scrollbar-thin max-h-[70vh] overflow-auto rounded-lg border border-lucky-border'
                >
                    <table className='w-full border-collapse text-sm'>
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
                                                'px-3 py-2 align-bottom text-xs font-semibold leading-tight text-lucky-text-secondary',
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
                                                    <InfoHint
                                                        metric={col.hint}
                                                    />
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
                                                <CellContent
                                                    col={col}
                                                    row={row}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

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
