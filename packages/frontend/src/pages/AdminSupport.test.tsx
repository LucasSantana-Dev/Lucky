import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import AdminSupportPage from './AdminSupport'
import { ApiError } from '@/services/ApiError'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore')

vi.mock('@/services/api', () => ({
    api: {
        support: {
            listAdmin: vi.fn(),
            getAdmin: vi.fn(),
            updateStatus: vi.fn(),
            imageUrl: (id: string) => `/api/admin/support/${id}/image`,
        },
    },
}))

const listMock = api.support.listAdmin as unknown as ReturnType<typeof vi.fn>
const getMock = api.support.getAdmin as unknown as ReturnType<typeof vi.fn>

function renderPage() {
    const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    })
    return render(
        <QueryClientProvider client={qc}>
            <MemoryRouter>
                <AdminSupportPage />
            </MemoryRouter>
        </QueryClientProvider>,
    )
}

const row = {
    id: 'rep_1',
    createdAt: '2026-06-05T00:00:00.000Z',
    context: 'play crashed',
    imageMimeType: 'image/png',
    correlationId: 'ABC12345',
    guildId: '123',
    surface: 'web',
    errorCategory: 'web-error',
    status: 'new',
    revision: 0,
}

function mockAuth(isDeveloper: boolean, isAuthenticated = true) {
    const state = { isDeveloper, isAuthenticated }
    vi.mocked(useAuthStore).mockImplementation((selector?: unknown) =>
        typeof selector === 'function'
            ? (selector as (s: typeof state) => unknown)(state)
            : state,
    )
}

beforeEach(() => {
    vi.clearAllMocks()
    mockAuth(true)
})

describe('AdminSupportPage', () => {
    test('shows access denied and skips the fetch for non-developers', () => {
        mockAuth(false)
        renderPage()
        expect(
            screen.getByRole('heading', { name: 'Access Denied' }),
        ).toBeInTheDocument()
        expect(listMock).not.toHaveBeenCalled()
    })

    test('renders a report list', async () => {
        listMock.mockResolvedValue([row])
        renderPage()
        expect(await screen.findByText('play crashed')).toBeInTheDocument()
        expect(screen.getByText('Support reports')).toBeInTheDocument()
    })

    test('labels where each entry came from', async () => {
        listMock.mockResolvedValue([
            row,
            {
                ...row,
                id: 'rep_2',
                context: 'idea',
                surface: 'bot',
                errorCategory: 'feedback:idea',
            },
            {
                ...row,
                id: 'rep_3',
                context: 'help msg',
                surface: 'discord',
                errorCategory: 'help-channel',
            },
        ])
        renderPage()
        expect(await screen.findByText('help msg')).toBeInTheDocument()
        expect(screen.getByText('Web')).toBeInTheDocument()
        expect(screen.getByText('Feedback')).toBeInTheDocument()
        expect(screen.getByText('Help channel')).toBeInTheDocument()
    })

    test('shows the empty state when there are no reports', async () => {
        listMock.mockResolvedValue([])
        renderPage()
        expect(await screen.findByText('No reports')).toBeInTheDocument()
    })

    test('shows an error state when the list fails', async () => {
        listMock.mockRejectedValue(new Error('boom'))
        renderPage()
        expect(
            await screen.findByText('Could not load reports.'),
        ).toBeInTheDocument()
    })

    test('selecting a report loads its detail + image', async () => {
        listMock.mockResolvedValue([row])
        getMock.mockResolvedValue({
            ...row,
            hasImage: true,
            rateLimitKey: null,
        })
        renderPage()

        fireEvent.click(await screen.findByText('play crashed'))

        await waitFor(() => expect(getMock).toHaveBeenCalledWith('rep_1'))
        const img = await screen.findByRole('img', {
            name: 'Report screenshot',
        })
        expect(img).toHaveAttribute('src', '/api/admin/support/rep_1/image')
    })

    test('filters by status', async () => {
        listMock.mockResolvedValue([])
        renderPage()
        await screen.findByText('No reports')
        fireEvent.click(screen.getByRole('button', { name: 'Promoted' }))
        await waitFor(() =>
            expect(listMock).toHaveBeenCalledWith({
                status: 'promoted',
                take: 100,
            }),
        )
    })

    test('loads every page so the search reaches older reports', async () => {
        const firstPage = Array.from({ length: 100 }, (_, i) => ({
            ...row,
            id: `rep_new_${i}`,
            context: `recent ${i}`,
        }))
        listMock
            .mockResolvedValueOnce(firstPage)
            .mockResolvedValueOnce([
                { ...row, id: 'rep_old', context: 'old lyrics bug' },
            ])
        renderPage()
        fireEvent.change(await screen.findByRole('searchbox'), {
            target: { value: 'lyrics' },
        })
        expect(await screen.findByText('old lyrics bug')).toBeInTheDocument()
        expect(listMock).toHaveBeenLastCalledWith({
            take: 100,
            cursor: 'rep_new_99',
        })
    })

    test('a search that hides the selected report hides its detail', async () => {
        listMock.mockResolvedValue([
            row,
            { ...row, id: 'rep_2', context: 'queue stuck' },
        ])
        getMock.mockResolvedValue({
            ...row,
            hasImage: false,
            rateLimitKey: null,
        })
        renderPage()
        fireEvent.click(await screen.findByText('play crashed'))
        await waitFor(() => expect(getMock).toHaveBeenCalledWith('rep_1'))
        fireEvent.change(screen.getByRole('searchbox'), {
            target: { value: 'queue' },
        })
        expect(
            await screen.findByText('Select a report to view details.'),
        ).toBeInTheDocument()
    })
})

test('triage is explicit and reopens a resolved report as new', async () => {
    let report = { ...row }
    listMock.mockImplementation(async () => [report])
    getMock.mockImplementation(async () => ({ ...report, hasImage: false }))
    const update = vi.mocked(api.support.updateStatus)
    update.mockImplementation(async (_id, _expected, status) => {
        report = { ...report, status, revision: report.revision + 1 }
    })
    renderPage()
    fireEvent.click(await screen.findByText('play crashed'))
    await screen.findByRole('button', { name: 'Mark as read' })
    expect(update).not.toHaveBeenCalled()
    for (const [label, status, badge] of [
        ['Mark as read', 'read', 'Read'],
        ['Mark as triaged', 'triaged', 'Triaged'],
        ['Move to backlog', 'backlog', 'Backlog'],
        ['Resolve', 'resolved', 'Resolved'],
        ['Reopen', 'new', 'New'],
    ]) {
        const revision = report.revision
        const previous = report.status
        fireEvent.click(await screen.findByRole('button', { name: label }))
        await waitFor(() =>
            expect(update).toHaveBeenCalledWith(
                row.id,
                previous,
                status,
                revision,
            ),
        )
        await waitFor(() => expect(screen.getAllByText(badge)).toHaveLength(3))
    }
})

test('shows a conflict and refreshes without replaying a stale action', async () => {
    listMock.mockResolvedValue([row])
    getMock
        .mockResolvedValueOnce(row)
        .mockResolvedValue({ ...row, revision: 2 })
    const update = vi.mocked(api.support.updateStatus)
    update.mockRejectedValueOnce(new ApiError(409, 'Conflict'))
    renderPage()
    fireEvent.click(await screen.findByText('play crashed'))
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed')
    expect(update).toHaveBeenCalledTimes(1)
    expect(getMock).toHaveBeenCalledTimes(2)
})
