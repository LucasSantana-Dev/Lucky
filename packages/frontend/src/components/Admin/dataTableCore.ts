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
