import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import AdminSupportPage from './AdminSupport'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/authStore'

vi.mock('@/stores/authStore')

vi.mock('@/services/api', () => ({
    api: {
        support: {
            listInbox: vi.fn(),
            getAdmin: vi.fn(),
            imageUrl: (id: string) => `/api/admin/support/${id}/image`,
        },
    },
}))

const listMock = api.support.listInbox as unknown as ReturnType<typeof vi.fn>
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
    source: 'report',
    createdAt: '2026-06-05T00:00:00.000Z',
    text: 'play crashed',
    title: null,
    authorName: null,
    guildName: null,
    detail: 'web-error',
    correlationId: 'ABC12345',
    hasImage: true,
    attachmentCount: 0,
    link: null,
    status: 'new',
}

const feedbackRow = {
    ...row,
    id: 'fb_1',
    source: 'feedback',
    text: '/queue broken',
    title: 'bug',
    guildName: 'Draaxus Hub',
    detail: '/queue',
    correlationId: null,
    hasImage: false,
    status: 'fixed',
}

const helpRow = {
    ...row,
    id: 'h_1',
    source: 'help',
    text: '',
    title: 'No /remove',
    authorName: 'Draaxus',
    detail: null,
    correlationId: null,
    hasImage: false,
    attachmentCount: 1,
    link: 'https://discord.com/channels/1/2/3',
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
            id: 'rep_1',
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
            expect(listMock).toHaveBeenCalledWith({ status: 'promoted' }),
        )
    })

    test('filters by source', async () => {
        listMock.mockResolvedValue([])
        renderPage()
        await screen.findByText('No reports')
        fireEvent.click(screen.getByRole('button', { name: 'Help channel' }))
        await waitFor(() =>
            expect(listMock).toHaveBeenCalledWith({ source: 'help' }),
        )
    })

    test('shows feedback with the server name and #help posts by nickname', async () => {
        listMock.mockResolvedValue([helpRow, feedbackRow])
        renderPage()

        expect(
            await screen.findByText('Draaxus · No /remove'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('Anonymous feedback · Draaxus Hub · Bug · /queue'),
        ).toBeInTheDocument()
        expect(screen.getByText('/queue broken')).toBeInTheDocument()

        fireEvent.click(screen.getByText('Draaxus · No /remove'))
        expect(
            await screen.findByRole('link', { name: /Open in Discord/ }),
        ).toHaveAttribute('href', 'https://discord.com/channels/1/2/3')
        expect(getMock).not.toHaveBeenCalled()
    })
})
