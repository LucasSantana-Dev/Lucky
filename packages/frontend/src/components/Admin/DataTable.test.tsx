import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import DataTable from './DataTable'
import {
    applyTableState,
    cardColumns,
    fitColumns,
    loadColumnPrefs,
    PAGE_SIZE,
    saveColumnPrefs,
    tableToCsv,
    toggleColumn,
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

type Wide = {
    id: string
    name: string
    health: string
    plays: number
    members: number
    joined: string
}

const wideColumns: DataTableColumn<Wide>[] = [
    {
        id: 'name',
        header: 'Name',
        accessor: (r) => r.name,
        priority: 1,
        width: 200,
        truncate: true,
    },
    { id: 'health', header: 'Health', accessor: (r) => r.health, priority: 1 },
    { id: 'plays', header: 'Plays', accessor: (r) => r.plays, priority: 1 },
    { id: 'members', header: 'Members', accessor: (r) => r.members },
    {
        id: 'joined',
        header: 'Joined',
        accessor: (r) => r.joined,
        priority: 3,
        width: 120,
    },
    { id: 'id', header: 'ID', accessor: (r) => r.id, csvOnly: true },
]

const wideRows: Wide[] = [
    {
        id: '1',
        name: 'A very long server name that does not fit',
        health: 'active',
        plays: 12,
        members: 300,
        joined: '2026-01-02',
    },
    {
        id: '2',
        name: 'Beta',
        health: 'at_risk',
        plays: 40,
        members: 50,
        joined: '2026-02-03',
    },
]

const ids = (cols: { id: string }[]) => cols.map((c) => c.id)

describe('column priority', () => {
    test('draws every column while the width is unknown', () => {
        expect(ids(fitColumns(wideColumns, 0))).toEqual([
            'name',
            'health',
            'plays',
            'members',
            'joined',
        ])
    })

    test('drops the least important columns first and keeps the order', () => {
        // 200 + 104 + 104 = 408 for priority 1, then members (104), then
        // joined (120).
        expect(ids(fitColumns(wideColumns, 640))).toEqual([
            'name',
            'health',
            'plays',
            'members',
            'joined',
        ])
        expect(ids(fitColumns(wideColumns, 600))).toEqual([
            'name',
            'health',
            'plays',
            'members',
        ])
        expect(ids(fitColumns(wideColumns, 450))).toEqual([
            'name',
            'health',
            'plays',
        ])
        // Priority 1 stays even when nothing fits.
        expect(ids(fitColumns(wideColumns, 100))).toEqual([
            'name',
            'health',
            'plays',
        ])
    })

    test('a less important column never shows while a more important one is out', () => {
        const cols: DataTableColumn<Wide>[] = [
            wideColumns[0],
            { ...wideColumns[3], width: 300 },
            { ...wideColumns[4], width: 50 },
        ]
        // members (priority 2) does not fit, so joined (3) stays out too.
        expect(ids(fitColumns(cols, 400))).toEqual(['name'])
    })

    test('the reader can force a column in or out', () => {
        const prefs = toggleColumn(
            toggleColumn({ shown: [], hidden: [] }, 'joined', true),
            'health',
            false,
        )
        expect(prefs).toEqual({ shown: ['joined'], hidden: ['health'] })
        expect(ids(fitColumns(wideColumns, 450, prefs))).toEqual([
            'name',
            'plays',
            'joined',
        ])
        // Turning it back on moves it from hidden to shown.
        expect(toggleColumn(prefs, 'health', true)).toEqual({
            shown: ['joined', 'health'],
            hidden: [],
        })
    })

    test('cards show priority 1 and 2 plus what the reader turned on', () => {
        expect(ids(cardColumns(wideColumns))).toEqual([
            'name',
            'health',
            'plays',
            'members',
        ])
        expect(
            ids(
                cardColumns(wideColumns, {
                    shown: ['joined'],
                    hidden: ['plays'],
                }),
            ),
        ).toEqual(['name', 'health', 'members', 'joined'])
    })

    test('prefs survive a reload and bad storage is ignored', () => {
        saveColumnPrefs('t1', { shown: ['a'], hidden: ['b'] })
        expect(loadColumnPrefs('t1')).toEqual({ shown: ['a'], hidden: ['b'] })
        saveColumnPrefs('t1', { shown: [], hidden: [] })
        expect(localStorage.getItem('lucky-admin-columns:t1')).toBeNull()
        localStorage.setItem('lucky-admin-columns:t2', '{not json')
        expect(loadColumnPrefs('t2')).toEqual({ shown: [], hidden: [] })
        localStorage.setItem(
            'lucky-admin-columns:t3',
            JSON.stringify({ shown: [1, 'x'], hidden: 'y' }),
        )
        expect(loadColumnPrefs('t3')).toEqual({ shown: ['x'], hidden: [] })
    })
})

describe('DataTable without horizontal scroll', () => {
    let widthSpy: ReturnType<typeof vi.spyOn> | undefined
    function setTableWidth(px: number) {
        widthSpy = vi
            .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
            .mockReturnValue(px)
    }
    function renderWide(
        extra: Partial<Parameters<typeof DataTable<Wide>>[0]> = {},
    ) {
        return render(
            <DataTable
                label='Servers'
                rows={wideRows}
                columns={wideColumns}
                getRowId={(r) => r.id}
                {...extra}
            />,
        )
    }
    const headers = () =>
        screen.getAllByRole('columnheader').map((h) => h.textContent)

    beforeEach(() => localStorage.clear())
    afterEach(() => {
        widthSpy?.mockRestore()
        widthSpy = undefined
        vi.unstubAllGlobals()
    })

    test('hides lower priority columns when the table is narrow', () => {
        setTableWidth(450)
        renderWide()
        expect(headers()).toEqual(['Name', 'Health', 'Plays'])
    })

    test('long text is cut with the full value on hover', () => {
        renderWide()
        const cell = screen.getByText(wideRows[0].name)
        expect(cell).toHaveClass('truncate')
        expect(cell).toHaveAttribute('title', wideRows[0].name)
    })

    test('the Columns menu shows a hidden column and remembers it', () => {
        setTableWidth(450)
        const { unmount } = renderWide({ tableId: 'servers' })
        fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
        const menu = screen.getByRole('group', { name: 'Columns' })
        const joined = within(menu).getByRole('checkbox', { name: 'Joined' })
        expect(joined).not.toBeChecked()
        expect(
            within(menu).getByRole('checkbox', { name: 'Name' }),
        ).toBeChecked()
        // csv-only columns are not offered.
        expect(
            within(menu).queryByRole('checkbox', { name: 'ID' }),
        ).not.toBeInTheDocument()

        fireEvent.click(joined)
        fireEvent.click(within(menu).getByRole('checkbox', { name: 'Health' }))
        expect(headers()).toEqual(['Name', 'Plays', 'Joined'])
        expect(
            JSON.parse(
                localStorage.getItem('lucky-admin-columns:servers') ?? '{}',
            ),
        ).toEqual({ shown: ['joined'], hidden: ['health'] })

        // Escape closes the menu.
        fireEvent.keyDown(document, { key: 'Escape' })
        expect(
            screen.queryByRole('group', { name: 'Columns' }),
        ).not.toBeInTheDocument()

        // A new visit keeps the choice; reset goes back to the priorities.
        unmount()
        renderWide({ tableId: 'servers' })
        expect(headers()).toEqual(['Name', 'Plays', 'Joined'])
        fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
        fireEvent.click(
            screen.getByRole('button', { name: 'Back to the default' }),
        )
        expect(headers()).toEqual(['Name', 'Health', 'Plays'])
        expect(localStorage.getItem('lucky-admin-columns:servers')).toBeNull()
    })

    test('a new tableId on a live table loads its own picks', () => {
        setTableWidth(450)
        localStorage.setItem(
            'lucky-admin-columns:b',
            JSON.stringify({ shown: ['joined'], hidden: [] }),
        )
        const props = {
            label: 'Servers',
            rows: wideRows,
            columns: wideColumns,
            getRowId: (r: Wide) => r.id,
        }
        const { rerender } = render(<DataTable {...props} tableId='a' />)
        fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
        fireEvent.click(screen.getByRole('checkbox', { name: 'Health' }))
        expect(headers()).not.toContain('Health')

        rerender(<DataTable {...props} tableId='b' />)
        expect(headers()).toContain('Health')
        expect(headers()).toContain('Joined')
        expect(
            JSON.parse(localStorage.getItem('lucky-admin-columns:b') ?? '{}'),
        ).toEqual({ shown: ['joined'], hidden: [] })
        expect(
            JSON.parse(localStorage.getItem('lucky-admin-columns:a') ?? '{}'),
        ).toEqual({ shown: [], hidden: ['health'] })
    })

    test('the last column on screen cannot be turned off', () => {
        setTableWidth(210)
        renderWide({
            columns: [wideColumns[0], { ...wideColumns[1], priority: 5 }],
        })
        fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
        expect(screen.getByRole('checkbox', { name: 'Name' })).toBeDisabled()
    })

    test('below md each row is a card of label: value lines', () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn((query: string) => ({
                matches: false,
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            })),
        )
        const clicked: string[] = []
        renderWide({
            defaultSort: { id: 'plays', dir: 'desc' },
            onRowClick: (r) => clicked.push(r.id),
        })
        expect(screen.queryByRole('table')).not.toBeInTheDocument()
        const cards = screen.getAllByTestId('data-card')
        expect(cards).toHaveLength(2)
        // Sorted by plays, most first; the name is the card title.
        expect(cards[0]).toHaveTextContent('Beta')
        const first = within(cards[0])
        expect(first.getByText('Health')).toBeInTheDocument()
        expect(first.getByText('at_risk')).toBeInTheDocument()
        expect(first.getByText('Members')).toBeInTheDocument()
        // Priority 3 stays off the card.
        expect(first.queryByText('Joined')).not.toBeInTheDocument()

        // Sort from the menu that replaces the headers.
        fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
            target: { value: 'members' },
        })
        expect(screen.getAllByTestId('data-card')[0]).toHaveTextContent(
            wideRows[0].name,
        )
        fireEvent.click(
            screen.getByRole('button', { name: 'Descending order' }),
        )
        expect(screen.getAllByTestId('data-card')[0]).toHaveTextContent('Beta')

        fireEvent.keyDown(screen.getAllByTestId('data-card')[0], {
            key: 'Enter',
        })
        expect(clicked).toEqual(['2'])
    })
})
