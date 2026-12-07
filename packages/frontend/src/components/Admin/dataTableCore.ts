import type { ReactNode } from 'react'
import { toCsv } from '@/lib/adminFormat'
import type { AdminMetricKey } from './adminGlossary'

export type CellValue = string | number | boolean | null

export type DataTableColumn<T> = {
    id: string
    header: string
    /** Glossary entry explained by the info button in the header. */
    hint?: AdminMetricKey
    /** Sort value and default CSV value. */
    accessor: (row: T) => CellValue
    cell?: (row: T) => ReactNode
    sortable?: boolean
    align?: 'left' | 'right'
    /** CSV value when it differs from the accessor. */
    csv?: (row: T) => CellValue
    className?: string
    /** Only in the CSV export, not drawn (an id next to the name). */
    csvOnly?: boolean
    /**
     * How much the column matters: 1 is always drawn, 2 (the default) and
     * up give way, highest number first, when the table runs out of room.
     */
    priority?: number
    /** Rough width in px (padding included), to decide what fits. */
    width?: number
    /** Cut long text to one line; the full value shows on hover. */
    truncate?: boolean
}

/** What the reader picked in the Columns menu; the rest follows priority. */
export type ColumnPrefs = { shown: string[]; hidden: string[] }

export const EMPTY_COLUMN_PREFS: ColumnPrefs = { shown: [], hidden: [] }
export const DEFAULT_COLUMN_WIDTH = 104
const DEFAULT_PRIORITY = 2

const priorityOf = (c: { priority?: number }) => c.priority ?? DEFAULT_PRIORITY

/**
 * The columns a table of `width` px draws, in their own order. Priority 1
 * and the ones the reader turned on always come; the others are added by
 * priority (then by position) while they fit, and the first one that does
 * not fit stops the rest, so a column never shows while a more important
 * one is hidden. An unknown width (0, before layout or in tests) draws all.
 */
export function fitColumns<T>(
    columns: DataTableColumn<T>[],
    width: number,
    prefs: ColumnPrefs = EMPTY_COLUMN_PREFS,
): DataTableColumn<T>[] {
    const drawable = columns.filter(
        (c) => !c.csvOnly && !prefs.hidden.includes(c.id),
    )
    if (!(width > 0)) return drawable
    const keep = new Set<string>()
    let used = 0
    for (const c of drawable) {
        if (priorityOf(c) <= 1 || prefs.shown.includes(c.id)) {
            keep.add(c.id)
            used += c.width ?? DEFAULT_COLUMN_WIDTH
        }
    }
    const rest = drawable
        .filter((c) => !keep.has(c.id))
        .map((c, i) => ({ c, i }))
        .sort((a, b) => priorityOf(a.c) - priorityOf(b.c) || a.i - b.i)
    for (const { c } of rest) {
        const w = c.width ?? DEFAULT_COLUMN_WIDTH
        if (used + w > width) break
        keep.add(c.id)
        used += w
    }
    return drawable.filter((c) => keep.has(c.id))
}

/**
 * The fields of a row card on a phone: priority 1 and 2 plus the ones the
 * reader turned on, minus the ones turned off.
 */
export function cardColumns<T>(
    columns: DataTableColumn<T>[],
    prefs: ColumnPrefs = EMPTY_COLUMN_PREFS,
): DataTableColumn<T>[] {
    return columns.filter(
        (c) =>
            !c.csvOnly &&
            !prefs.hidden.includes(c.id) &&
            (priorityOf(c) <= DEFAULT_PRIORITY || prefs.shown.includes(c.id)),
    )
}

/** Turn one column on or off in the prefs. */
export function toggleColumn(
    prefs: ColumnPrefs,
    id: string,
    show: boolean,
): ColumnPrefs {
    const shown = prefs.shown.filter((x) => x !== id)
    const hidden = prefs.hidden.filter((x) => x !== id)
    return show
        ? { shown: [...shown, id], hidden }
        : { shown, hidden: [...hidden, id] }
}

const PREFS_KEY = 'lucky-admin-columns:'

export function loadColumnPrefs(tableId: string): ColumnPrefs {
    try {
        const raw = localStorage.getItem(PREFS_KEY + tableId)
        if (!raw) return EMPTY_COLUMN_PREFS
        const parsed = JSON.parse(raw) as Partial<ColumnPrefs>
        const list = (v: unknown) =>
            Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
        return { shown: list(parsed.shown), hidden: list(parsed.hidden) }
    } catch {
        return EMPTY_COLUMN_PREFS
    }
}

export function saveColumnPrefs(tableId: string, prefs: ColumnPrefs) {
    try {
        if (prefs.shown.length === 0 && prefs.hidden.length === 0)
            localStorage.removeItem(PREFS_KEY + tableId)
        else localStorage.setItem(PREFS_KEY + tableId, JSON.stringify(prefs))
    } catch {
        // Private mode or a full disk: the choice lasts for this visit only.
    }
}

export type SortDir = 'asc' | 'desc'

export type DataTableState = {
    sort: string | null
    dir: SortDir
    search: string
    page: number
}

export const PAGE_SIZE = 25

function compare(a: CellValue, b: CellValue): number {
    // Empty values always sort last, whichever the direction.
    if (a === null || a === '') return b === null || b === '' ? 0 : 1
    if (b === null || b === '') return -1
    if (typeof a === 'number' && typeof b === 'number') return a - b
    if (typeof a === 'boolean' && typeof b === 'boolean')
        return Number(a) - Number(b)
    return String(a).localeCompare(String(b), undefined, {
        sensitivity: 'base',
        numeric: true,
    })
}

/** Search, sort and slice rows: the table's pure core, tested on its own. */
export function applyTableState<T>(
    rows: T[],
    columns: DataTableColumn<T>[],
    state: DataTableState,
    searchText?: (row: T) => string,
): { filtered: T[]; pageRows: T[]; pageCount: number; page: number } {
    const query = state.search.trim().toLowerCase()
    let filtered = query
        ? rows.filter((row) =>
              (searchText
                  ? searchText(row)
                  : columns.map((c) => String(c.accessor(row) ?? '')).join(' ')
              )
                  .toLowerCase()
                  .includes(query),
          )
        : rows
    const column = columns.find((c) => c.id === state.sort)
    if (column) {
        const sign = state.dir === 'asc' ? 1 : -1
        filtered = [...filtered].sort((a, b) => {
            const va = column.accessor(a)
            const vb = column.accessor(b)
            const empty = (v: CellValue) => v === null || v === ''
            if (empty(va) || empty(vb)) return compare(va, vb)
            return compare(va, vb) * sign
        })
    }
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
    // The page can come from the URL: anything that is not a whole number
    // (1.5, NaN) falls back to a valid page.
    const wanted = Number.isFinite(state.page) ? Math.floor(state.page) : 1
    const page = Math.min(Math.max(1, wanted), pageCount)
    const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    return { filtered, pageRows, pageCount, page }
}

export function tableToCsv<T>(rows: T[], columns: DataTableColumn<T>[]) {
    return toCsv(
        columns.map((c) => c.header),
        rows.map((row) =>
            columns.map((c) => (c.csv ? c.csv(row) : c.accessor(row))),
        ),
    )
}
