import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import * as metrics from '@/hooks/useAdminMetrics'
import { useAuthStore } from '@/stores/authStore'
import {
    acquisition,
    commands,
    overview,
    serverDetail,
    servers,
    system,
} from '@/test/adminFixtures'
import AdminOverviewPage from './AdminOverview'
import AdminServersPage from './AdminServers'
import AdminServerDetailPage from './AdminServerDetail'
import AdminCommandsPage from './AdminCommands'
import AdminAcquisitionPage from './AdminAcquisition'
import AdminSystemPage from './AdminSystem'

vi.mock('@/hooks/useAdminMetrics')

type Hook = keyof typeof metrics
const refetch = vi.fn()

function mockQuery(hook: Hook, state: 'loading' | 'error' | unknown) {
    const result =
        state === 'loading'
            ? { isLoading: true, isError: false, data: undefined }
            : state === 'error'
              ? { isLoading: false, isError: true, data: undefined }
              : { isLoading: false, isError: false, data: state }
    const fn = metrics[hook] as unknown as ReturnType<typeof vi.fn>
    fn.mockReturnValue({
        ...result,
        isFetching: false,
        dataUpdatedAt: 0,
        refetch,
    })
}

function Where() {
    const l = useLocation()
    return <output data-testid='where'>{l.pathname + l.search}</output>
}

function renderPage(
    element: React.ReactNode,
    path = '/admin/x',
    route = '/admin/x',
) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route
                    path={route}
                    element={
                        <>
                            {element}
                            <Where />
                        </>
                    }
                />
                <Route path='*' element={<Where />} />
            </Routes>
        </MemoryRouter>,
    )
}

/** Every column header with a sort button also explains itself. */
function expectEveryHeaderHasLegend(table: HTMLElement) {
    for (const th of within(table).getAllByRole('columnheader')) {
        expect(
            within(th).getByRole('button', { name: /^What is/ }),
        ).toBeInTheDocument()
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ adminRole: 'developer', isDeveloper: true })
    mockQuery('useAdminOperations', {
        live: {
            available: true,
            snapshot: {
                generatedAt: '2026-12-06T12:00:00.000Z',
                totalGuilds: 48,
                externalGuilds: 40,
                activeSessions: 3,
                externalSessions: 2,
                internalSessions: 1,
                listeners: 9,
                externalListeners: 6,
                sessions: [],
            },
        },
        errors: { source: 'sentry', available: true, issues: [] },
    })
})

describe('AdminOverviewPage', () => {
    test('loading shows skeletons', () => {
        mockQuery('useAdminOverview', 'loading')
        renderPage(<AdminOverviewPage />)
        expect(
            document.querySelectorAll('.animate-pulse').length,
        ).toBeGreaterThan(0)
    })

    test('error offers a retry', () => {
        mockQuery('useAdminOverview', 'error')
        renderPage(<AdminOverviewPage />)
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(refetch).toHaveBeenCalled()
    })

    test('shows no sample for empty windows without claiming an improvement', () => {
        const data = overview()
        for (const metric of [
            'commands',
            'plays',
            'commandErrorRate',
            'commandP95Ms',
            'skipRate',
            'autoplayShare',
        ] as const) {
            data.kpis[metric].value = 0
        }
        mockQuery('useAdminOverview', data)
        renderPage(<AdminOverviewPage />)
        for (const name of [
            'commandErrorRate',
            'commandP95Ms',
            'skipRate',
            'autoplayShare',
        ]) {
            const tile = document.querySelector(
                '[data-metric="' + name + '"]',
            ) as HTMLElement
            expect(within(tile).getByText('No sample')).toBeInTheDocument()
            expect(tile.querySelector('[data-tone]')).toBeNull()
        }
        expect(
            document.querySelector('[data-metric="commands"] p'),
        ).toHaveTextContent('0')
    })

    test('keeps measured zero but skips deltas against empty samples', () => {
        const data = overview()
        data.kpis.commands.previous = 0
        data.kpis.commandErrorRate = { value: 0, previous: 0 }
        data.kpis.commandP95Ms.previous = 0
        mockQuery('useAdminOverview', data)
        renderPage(<AdminOverviewPage />)
        const rate = document.querySelector(
            '[data-metric="commandErrorRate"]',
        ) as HTMLElement
        expect(within(rate).getByText('0%')).toBeInTheDocument()
        expect(rate.querySelector('[data-tone]')).toBeNull()
        expect(
            document.querySelector('[data-metric="commandP95Ms"] [data-tone]'),
        ).toBeNull()
        expect(
            document.querySelector('[data-metric="skipRate"] [data-tone]'),
        ).toBeInTheDocument()
    })

    test('draws KPIs with legends, deltas colored by meaning and no-comparison', () => {
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />)
        const tiles = document.querySelectorAll('[data-metric]')
        expect(tiles).toHaveLength(13)
        for (const tile of tiles) {
            expect(
                within(tile as HTMLElement).getAllByRole('button', {
                    name: /^What is/,
                }).length,
            ).toBeGreaterThan(0)
        }
        const errorRate = document.querySelector(
            '[data-metric="commandErrorRate"]',
        ) as HTMLElement
        expect(within(errorRate).getByText('+50%')).toBeInTheDocument()
        expect(errorRate.querySelector('[data-tone]')).toHaveAttribute(
            'data-tone',
            'bad',
        )
        const p95 = document.querySelector(
            '[data-metric="commandP95Ms"]',
        ) as HTMLElement
        expect(p95.querySelector('[data-tone]')).toHaveAttribute(
            'data-tone',
            'good',
        )
        const requesters = document.querySelector(
            '[data-metric="requesters"]',
        ) as HTMLElement
        expect(
            within(requesters).getByTestId('no-comparison'),
        ).toHaveTextContent('no comparison')
        expect(
            screen.getByText('Includes autoplay and denied commands'),
        ).toBeInTheDocument()
    })

    test('autoplay alone and denied commands do not signal adoption', () => {
        const data = overview()
        Object.assign(data.kpis, {
            activeServers: { value: 2, previous: 1 },
            playingServers: { value: 1, previous: 0 },
            plays: { value: 3, previous: 1 },
            requestedPlays: { value: 0, previous: 0 },
            requesters: { value: 0, previous: 0 },
            autoplayShare: { value: 1, previous: 1 },
            commands: { value: 1, previous: 0 },
        })
        mockQuery('useAdminOverview', data)
        renderPage(<AdminOverviewPage />)
        for (const metric of [
            'activeServers',
            'playingServers',
            'plays',
            'commands',
        ]) {
            expect(
                document.querySelector(
                    '[data-metric="' + metric + '"] [data-tone]',
                ),
            ).toHaveAttribute('data-tone', 'neutral')
        }
        expect(
            document.querySelector('[data-metric="autoplayShare"]'),
        ).toHaveTextContent('100%')
        expect(
            document.querySelector('[data-metric="requestedPlays"]'),
        ).toHaveTextContent('Tracks without autoplay')
        expect(
            document.querySelector('[data-metric="requestedPlays"] p'),
        ).toHaveTextContent('0')
        expect(
            document.querySelector('[data-metric="plays"] p'),
        ).toHaveTextContent('3')
        expect(screen.getByText(/Recorded activity alone/)).toBeInTheDocument()
    })

    test('health bar links to servers filtered by that state, keeping period and scope', () => {
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />, '/admin/x?period=30d&scope=all')
        expect(
            screen.getByRole('link', { name: /At risk\s*4/ }),
        ).toHaveAttribute(
            'href',
            '/admin/servers?period=30d&scope=all&health=at_risk',
        )
        expect(
            screen.getByRole('link', { name: /2 new reports/ }),
        ).toHaveAttribute('href', '/admin/support?period=30d&scope=all')
    })

    test('live strip counts follow the scope', () => {
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />)
        // External only by default: 2 sessions, 6 listeners.
        expect(screen.getByTestId('live-strip')).toHaveTextContent(
            /2\s*sessions now.*6\s*listeners now/,
        )
        renderPage(<AdminOverviewPage />, '/admin/x?scope=all')
        expect(screen.getAllByTestId('live-strip')[1]).toHaveTextContent(
            /3\s*sessions now.*9\s*listeners now/,
        )
    })

    test('attention links to support, servers and commands; live strip to Live', () => {
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />)
        expect(
            screen.getByRole('link', { name: /2 new reports/ }),
        ).toHaveAttribute('href', '/admin/support')
        expect(
            screen.getByRole('link', { name: 'Zona Libre' }),
        ).toHaveAttribute('href', '/admin/servers/300')
        expect(screen.getByRole('link', { name: '/play' })).toHaveAttribute(
            'href',
            '/admin/commands?errors=1&q=play',
        )
        expect(screen.getByTestId('live-strip')).toHaveAttribute(
            'href',
            '/admin/live',
        )
        expect(screen.getByTestId('live-strip')).toHaveTextContent('2')
    })

    test('support does not see failing commands', () => {
        useAuthStore.setState({ adminRole: 'support', isDeveloper: false })
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />)
        expect(screen.queryByText('Failing commands')).not.toBeInTheDocument()
        expect(screen.getByText('Recently left')).toBeInTheDocument()
    })

    test('period selector writes the URL', () => {
        mockQuery('useAdminOverview', overview())
        renderPage(<AdminOverviewPage />)
        fireEvent.click(screen.getByRole('button', { name: '30 days' }))
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/admin/x?period=30d',
        )
        fireEvent.click(screen.getByRole('switch', { name: 'External only' }))
        expect(screen.getByTestId('where')).toHaveTextContent('scope=all')
    })
})

describe('AdminServersPage', () => {
    test('error state', () => {
        mockQuery('useAdminServers', 'error')
        renderPage(<AdminServersPage />)
        expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    test('lists servers with a legend on every column', () => {
        mockQuery('useAdminServers', servers())
        renderPage(<AdminServersPage />)
        const table = screen.getByRole('table')
        expect(within(table).getAllByRole('row')).toHaveLength(4)
        expect(within(table).getAllByRole('columnheader')).toHaveLength(13)
        expectEveryHeaderHasLegend(table)
    })

    test('health filter from the URL and sort writes the URL', () => {
        mockQuery('useAdminServers', servers())
        renderPage(<AdminServersPage />, '/admin/x?health=at_risk,left')
        const table = screen.getByRole('table')
        expect(within(table).getAllByRole('row')).toHaveLength(3)
        expect(
            screen.getByRole('button', { name: /At risk/, pressed: true }),
        ).toBeInTheDocument()
        fireEvent.click(
            within(table).getByRole('button', { name: /^Songs played/ }),
        )
        expect(screen.getByTestId('where')).toHaveTextContent(
            'health=at_risk%2Cleft&dir=asc',
        )
    })

    test('row click opens the server page', () => {
        mockQuery('useAdminServers', servers())
        renderPage(<AdminServersPage />, '/admin/x?period=14d')
        fireEvent.click(screen.getAllByRole('row')[1])
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/admin/servers/100?period=14d',
        )
    })
})

describe('AdminServerDetailPage', () => {
    const renderDetail = () =>
        renderPage(
            <AdminServerDetailPage />,
            '/admin/servers/100',
            '/admin/servers/:guildId',
        )

    test('loading', () => {
        mockQuery('useAdminServerDetail', 'loading')
        renderDetail()
        expect(
            document.querySelectorAll('.animate-pulse').length,
        ).toBeGreaterThan(0)
    })

    test('shows header, requesters, settings and commands', () => {
        mockQuery('useAdminServerDetail', serverDetail())
        renderDetail()
        expect(
            screen.getByRole('heading', { level: 2, name: 'Game Room' }),
        ).toBeInTheDocument()
        expect(screen.getAllByText('Active')[0]).toBeInTheDocument()
        expect(screen.getByText('555000111')).toHaveClass('font-mono')
        expect(screen.getByText('volume')).toBeInTheDocument()
        expect(screen.getByText('not set')).toBeInTheDocument()
        expect(screen.getByText('Lucky was added')).toBeInTheDocument()
        expect(screen.getByText('/play')).toBeInTheDocument()
        expect(
            screen.getByRole('link', { name: 'Back to servers' }),
        ).toHaveAttribute('href', '/admin/servers')
    })
})

describe('AdminCommandsPage', () => {
    test('loading', () => {
        mockQuery('useAdminCommands', 'loading')
        renderPage(<AdminCommandsPage />)
        expect(
            document.querySelectorAll('.animate-pulse').length,
        ).toBeGreaterThan(0)
    })

    test('lists commands, only-errors filter and error classes', () => {
        mockQuery('useAdminCommands', commands())
        renderPage(<AdminCommandsPage />)
        const [main, classes] = screen.getAllByRole('table')
        expectEveryHeaderHasLegend(main)
        expectEveryHeaderHasLegend(classes)
        expect(within(main).getAllByRole('row')).toHaveLength(3)
        expect(
            within(main).getByRole('button', {
                name: /^Slow response time/,
            }),
        ).toBeInTheDocument()
        fireEvent.click(
            screen.getByRole('checkbox', {
                name: 'Only commands with failures',
            }),
        )
        expect(within(main).getAllByRole('row')).toHaveLength(2)
        expect(screen.getByTestId('where')).toHaveTextContent('errors=1')
        expect(within(classes).getByText('YouTubeError')).toBeInTheDocument()
    })
})

describe('AdminAcquisitionPage', () => {
    test('error', () => {
        mockQuery('useAdminAcquisition', 'error')
        renderPage(<AdminAcquisitionPage />)
        expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    test('three later clicks cannot establish conversion for three earlier joins', () => {
        // This is all the API exposes, even when every click follows every join.
        mockQuery('useAdminAcquisition', {
            ...acquisition(),
            funnel: { clicks: 3, joins: 3, firstPlay: 1, returned: 0 },
            sources: [
                { source: 'landing', clicks: 0, joins: 2, firstPlay: 1 },
                { source: 'topgg', clicks: 2, joins: 1, firstPlay: 0 },
                { source: 'direct', clicks: 1, joins: 0, firstPlay: 0 },
            ],
        })
        renderPage(<AdminAcquisitionPage />)
        expect(screen.queryAllByText(/of the step before/)).toHaveLength(0)
        expect(screen.getByText(/Clicks are not matched/)).toBeInTheDocument()
        const row = screen.getByText('landing').closest('tr') as HTMLElement
        expect(within(row).getByText('0')).toBeInTheDocument()
        expect(within(row).getByText('2')).toBeInTheDocument()
        expect(
            within(screen.getByRole('table')).queryAllByText(/%/),
        ).toHaveLength(0)
        expectEveryHeaderHasLegend(screen.getByRole('table'))
        expect(screen.getByText('Lucky was removed')).toBeInTheDocument()
        expect(screen.getByText('Queue ran out')).toBeInTheDocument()
    })

    test('a late return need not have a first-week play', () => {
        mockQuery('useAdminAcquisition', {
            ...acquisition(),
            period: '30d',
            funnel: { clicks: 0, joins: 1, firstPlay: 0, returned: 1 },
            sources: [{ source: 'unknown', clicks: 0, joins: 1, firstPlay: 0 }],
        })
        renderPage(<AdminAcquisitionPage />)
        expect(
            document.querySelector('[data-count="firstPlay"] dd'),
        ).toHaveTextContent('0')
        expect(
            document.querySelector('[data-count="returned"] dd'),
        ).toHaveTextContent('1')
        expect(screen.queryAllByText(/of the step before/)).toHaveLength(0)
    })

    test('empty acquisition has no conversion base', () => {
        mockQuery('useAdminAcquisition', {
            ...acquisition(),
            funnel: { clicks: 0, joins: 0, firstPlay: 0, returned: 0 },
            sources: [],
        })
        renderPage(<AdminAcquisitionPage />)
        expect(
            screen.getByText('No joins recorded in this window.'),
        ).toBeInTheDocument()
        expect(screen.queryAllByText(/of the step before/)).toHaveLength(0)
    })
})

describe('AdminSystemPage', () => {
    test('loading', () => {
        mockQuery('useAdminSystem', 'loading')
        renderPage(<AdminSystemPage />)
        expect(
            document.querySelectorAll('.animate-pulse').length,
        ).toBeGreaterThan(0)
    })

    test('limits a positive summary to the three reported probes', () => {
        const data = system()
        data.checks[0] = {
            name: 'postgres',
            ok: true,
            detail: null,
            latencyMs: 1,
        }
        mockQuery('useAdminSystem', data)
        renderPage(<AdminSystemPage />)
        expect(screen.getByText('3 of 3 checks passed')).toBeInTheDocument()
        expect(screen.queryByText('All working')).not.toBeInTheDocument()
    })

    test('missing snapshot check leaves system coverage unknown', () => {
        mockQuery(
            'useAdminSystem',
            system({
                checks: [
                    { name: 'redis', ok: true, detail: null, latencyMs: 1 },
                ],
            }),
        )
        renderPage(<AdminSystemPage />)
        expect(screen.getByText('Incomplete checks')).not.toHaveClass(
            'text-lucky-success',
        )
    })

    test('checks, backend facts and a fresh snapshot', () => {
        mockQuery('useAdminSystem', system())
        renderPage(<AdminSystemPage />)
        expect(screen.getByText('1 failing')).toBeInTheDocument()
        expect(screen.getByText('postgres')).toBeInTheDocument()
        expect(screen.getByText('timeout')).toBeInTheDocument()
        expect(screen.getByText('2.102.0')).toBeInTheDocument()
        expect(screen.getByText('3 d 4 h')).toBeInTheDocument()
        expect(screen.getByText('45 s ago')).not.toHaveClass(
            'text-lucky-warning',
        )
        expect(screen.getByText('7 of 10 on')).toBeInTheDocument()
        // System has no period: it is always now.
        expect(
            screen.queryByRole('button', { name: '7 days' }),
        ).not.toBeInTheDocument()
    })

    test('warns when the bot reading is older than 3 minutes', () => {
        mockQuery('useAdminSystem', system({ liveSnapshotAgeSeconds: 400 }))
        renderPage(<AdminSystemPage />)
        expect(screen.getByText('400 s ago').closest('dd')).toHaveClass(
            'text-lucky-warning',
        )
    })
})
