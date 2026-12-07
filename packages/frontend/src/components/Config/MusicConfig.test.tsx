import { describe, test, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import MusicConfig from './MusicConfig'
import { api } from '@/services/api'
import { toast } from 'sonner'

vi.mock('@/services/api', () => ({
    api: {
        modules: {
            getSettings: vi.fn(),
            updateSettings: vi.fn(),
        },
    },
}))

vi.mock('sonner', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}))

vi.mock('@/hooks/useGuildSelection', () => ({
    useGuildSelection: () => ({
        selectedGuild: {
            id: '123456789',
            name: 'Test Server',
            icon: null,
            owner: true,
            permissions: '8',
            features: [],
            botAdded: true,
        },
    }),
}))

describe('MusicConfig', () => {
    const mockGuildId = '123456789'

    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('renders music configuration form', () => {
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: { settings: null },
        } as never)

        render(<MusicConfig guildId={mockGuildId} />)

        expect(screen.getByText('Music Configuration')).toBeInTheDocument()
        expect(screen.getByLabelText(/autoplay/i)).toBeInTheDocument()
        expect(screen.queryByLabelText(/volume/i)).not.toBeInTheDocument()
        expect(screen.queryByLabelText(/shuffle/i)).not.toBeInTheDocument()
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })

    test('loads existing settings on mount', async () => {
        // API returns GuildSettings column names (#2637)
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: { settings: { autoPlayEnabled: false } },
        } as never)

        render(<MusicConfig guildId={mockGuildId} />)

        await waitFor(() => {
            expect(screen.getByLabelText(/toggle autoplay/i)).not.toBeChecked()
        })
    })

    test('ignores a slow response for a previously selected guild', async () => {
        let resolveOld: (value: unknown) => void = () => {}
        vi.mocked(api.modules.getSettings)
            .mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        resolveOld = resolve
                    }) as never,
            )
            .mockResolvedValueOnce({
                data: { settings: { autoPlayEnabled: false } },
            } as never)

        const { rerender } = render(<MusicConfig guildId='999999999' />)
        rerender(<MusicConfig guildId={mockGuildId} />)
        await waitFor(() => {
            expect(screen.getByLabelText(/toggle autoplay/i)).not.toBeChecked()
        })

        await act(async () => {
            resolveOld({ data: { settings: { autoPlayEnabled: true } } })
        })

        expect(screen.getByLabelText(/toggle autoplay/i)).not.toBeChecked()
    })

    test('toggle switches work correctly', async () => {
        const user = userEvent.setup()
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: {
                settings: { autoPlayEnabled: false },
            },
        } as never)

        render(<MusicConfig guildId={mockGuildId} />)

        const autoplayToggle = screen.getByLabelText(/toggle autoplay/i)
        await user.click(autoplayToggle)

        expect(autoplayToggle).toBeChecked()
    })

    test('submits form and shows success toast', async () => {
        const user = userEvent.setup()
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: { settings: null },
        } as never)
        vi.mocked(api.modules.updateSettings).mockResolvedValue({
            data: {},
        } as never)

        render(<MusicConfig guildId={mockGuildId} />)

        const submitButton = screen.getByRole('button', {
            name: /save configuration/i,
        })
        await user.click(submitButton)

        await waitFor(() => {
            expect(api.modules.updateSettings).toHaveBeenCalledWith(
                mockGuildId,
                'music',
                { autoPlayEnabled: true },
            )
            expect(toast.success).toHaveBeenCalledWith(
                'Music configuration saved successfully!',
            )
        })
    })

    test('shows error toast on submit failure', async () => {
        const user = userEvent.setup()
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: { settings: null },
        } as never)
        vi.mocked(api.modules.updateSettings).mockRejectedValue(
            new Error('Network error'),
        )

        render(<MusicConfig guildId={mockGuildId} />)

        const submitButton = screen.getByRole('button', {
            name: /save configuration/i,
        })
        await user.click(submitButton)

        await waitFor(() => {
            expect(toast.error).toHaveBeenCalledWith(
                'Failed to save music configuration',
            )
        })
    })

    test('disables submit button while loading', async () => {
        const user = userEvent.setup()
        vi.mocked(api.modules.getSettings).mockResolvedValue({
            data: { settings: null },
        } as never)
        vi.mocked(api.modules.updateSettings).mockImplementation(
            () =>
                new Promise((resolve) =>
                    setTimeout(() => resolve({ data: {} } as never), 100),
                ),
        )

        render(<MusicConfig guildId={mockGuildId} />)

        const submitButton = screen.getByRole('button', {
            name: /save configuration/i,
        })
        await user.click(submitButton)

        await waitFor(() => {
            expect(submitButton).toBeDisabled()
        })
    })
})
