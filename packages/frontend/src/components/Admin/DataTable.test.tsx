import { describe, expect, test } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import DataTable from './DataTable'
import {
    applyTableState,
    PAGE_SIZE,
    tableToCsv,
    type DataTableColumn,
    type DataTableState,
} from './dataTableCore'

type Row = { id: string; name: string; plays: number; source: string | null }

const columns: DataTableColumn<Row>[] = [
    { id: 'name', header: 'Name', hint: 'server', accessor: (r) => r.name },
    {
        id: 'plays',
        header: 'Plays',
        hint: 'plays',
        align: 'right',
        accessor: (r) => r.plays,
    },
    { id: 'source', header: 'Source', accessor: (r) => r.source },
    { id: 'id', header: 'ID', accessor: (r) => r.id, csvOnly: true },
]

const rows: Row[] = [
    { id: '1', name: 'Bravo', plays: 5, source: 'site' },
    { id: '2', name: 'alpha', plays: 50, source: null },
    { id: '3', name: 'Charlie, Inc', plays: 20, source: 'topgg' },
]

const base: DataTableState = { sort: null, dir: 'desc', search: '', page: 1 }

describe('applyTableState', () => {
    test('sorts numbers both ways', () => {
        const desc = applyTableState(rows, columns, { ...base, sort: 'plays' })
        expect(desc.filtered.map((r) => r.plays)).toEqual([50, 20, 5])
        const asc = applyTableState(rows, columns, {
            ...base,
            sort: 'plays',
            dir: 'asc',
        })
        expect(asc.filtered.map((r) => r.plays)).toEqual([5, 20, 50])
    })

    test('sorts text without case and keeps empty values last', () => {
        const byName = applyTableState(rows, columns, {
            ...base,
            sort: 'name',
            dir: 'asc',
        })
        expect(byName.filtered.map((r) => r.name)).toEqual([
            'alpha',
            'Bravo',
            'Charlie, Inc',
        ])
        const expectedSources = {
            asc: ['site', 'topgg', null],
            desc: ['topgg', 'site', null],
        } as const
        for (const dir of ['asc', 'desc'] as const) {
            const bySource = applyTableState(rows, columns, {
                ...base,
                sort: 'source',
                dir,
            })
            expect(bySource.filtered.map((r) => r.source)).toEqual(
                expectedSources[dir],
            )
        }
    })

    test('searches across columns', () => {
        const res = applyTableState(rows, columns, { ...base, search: 'TOPGG' })
        expect(res.filtered.map((r) => r.id)).toEqual(['3'])
    })

    test('paginates 25 rows per page and clamps the page', () => {
        const many = Array.from({ length: 60 }, (_, i) => ({
            id: String(i),
            name: `s${i}`,
            plays: i,
            source: null,
        }))
        const p3 = applyTableState(many, columns, { ...base, page: 3 })
        expect(PAGE_SIZE).toBe(25)
        expect(p3.pageCount).toBe(3)
        expect(p3.pageRows).toHaveLength(10)
        expect(applyTableState(many, columns, { ...base, page: 9 }).page).toBe(
            3,
        )
        // A page from the URL that is not a whole number.
        const half = applyTableState(many, columns, { ...base, page: 1.5 })
        expect(half.page).toBe(1)
        expect(half.pageRows[0]?.id).toBe('0')
        expect(
            applyTableState(many, columns, { ...base, page: NaN }).page,
        ).toBe(1)
    })

    test('CSV has every column, csv-only ones too, escaped', () => {
        expect(tableToCsv(rows.slice(0, 1).concat(rows[2]), columns)).toBe(
            'Name,Plays,Source,ID\nBravo,5,site,1\n"Charlie, Inc",20,topgg,3',
        )
    })
})

describe('DataTable', () => {
    function renderTable(
        extra: Partial<Parameters<typeof DataTable<Row>>[0]> = {},
    ) {
        return render(
            <DataTable
                label='Servers'
                rows={rows}
                columns={columns}
                getRowId={(r) => r.id}
                {...extra}
            />,
        )
    }
    const bodyNames = () =>
        within(screen.getAllByRole('rowgroup')[1])
            .getAllByRole('row')
            .map((r) => within(r).getAllByRole('cell')[0].textContent)

    test('sortable headers toggle desc then asc and set aria-sort', () => {
        renderTable()
        const header = screen.getByRole('columnheader', { name: /Plays/ })
        expect(header).toHaveAttribute('aria-sort', 'none')
        fireEvent.click(within(header).getByRole('button', { name: /Plays/ }))
        expect(header).toHaveAttribute('aria-sort', 'descending')
        expect(bodyNames()).toEqual(['alpha', 'Charlie, Inc', 'Bravo'])
        fireEvent.click(within(header).getByRole('button', { name: /Plays/ }))
        expect(header).toHaveAttribute('aria-sort', 'ascending')
        expect(bodyNames()).toEqual(['Bravo', 'Charlie, Inc', 'alpha'])
    })

    test('csv-only columns are not drawn; hinted headers get an info button', () => {
        renderTable()
        expect(screen.getAllByRole('columnheader')).toHaveLength(3)
        expect(
            screen.getByRole('button', { name: 'What is Songs played?' }),
        ).toBeInTheDocument()
    })

    test('search filters rows and updates the count', () => {
        renderTable()
        expect(screen.getByText('3 of 3 rows')).toBeInTheDocument()
        fireEvent.change(screen.getByRole('searchbox'), {
            target: { value: 'brav' },
        })
        expect(bodyNames()).toEqual(['Bravo'])
        expect(screen.getByText('1 of 3 rows')).toBeInTheDocument()
    })

    test('shows the empty text when nothing matches', () => {
        renderTable({ emptyText: 'Nothing here' })
        fireEvent.change(screen.getByRole('searchbox'), {
            target: { value: 'zzz' },
        })
        expect(screen.getByText('Nothing here')).toBeInTheDocument()
    })

    test('page filters supplied by the page render in the toolbar', () => {
        renderTable({ toolbar: <button type='button'>Only left</button> })
        expect(
            screen.getByRole('button', { name: 'Only left' }),
        ).toBeInTheDocument()
    })

    test('row click calls back with the row', () => {
        const clicked: string[] = []
        renderTable({ onRowClick: (r) => clicked.push(r.id) })
        fireEvent.click(screen.getByText('Bravo'))
        expect(clicked).toEqual(['1'])
    })

    test('a clickable row also opens from the keyboard', () => {
        const clicked: string[] = []
        renderTable({ onRowClick: (r) => clicked.push(r.id) })
        const row = screen.getByText('Bravo').closest('tr') as HTMLElement
        expect(row).toHaveAttribute('tabindex', '0')
        fireEvent.keyDown(row, { key: 'Enter' })
        fireEvent.keyDown(row, { key: ' ' })
        // Keys on something inside the row keep their own meaning.
        fireEvent.keyDown(screen.getByText('Bravo'), { key: 'Enter' })
        expect(clicked).toEqual(['1', '1'])
    })

    test('controlled state reports changes instead of keeping them', () => {
        const changes: DataTableState[] = []
        renderTable({
            state: { ...base, sort: 'name', dir: 'asc' },
            onStateChange: (s) => changes.push(s),
        })
        expect(bodyNames()[0]).toBe('alpha')
        fireEvent.click(screen.getByRole('button', { name: /Plays/ }))
        expect(changes[changes.length - 1]).toMatchObject({
            sort: 'plays',
            dir: 'desc',
        })
        expect(bodyNames()[0]).toBe('alpha')
    })
})
