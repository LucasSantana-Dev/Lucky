import { describe, test, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'

const mockGetVote = vi.fn()
const mockSetVote = vi.fn()

vi.mock('@/services/api', () => ({
    api: {
        music: {
            getTrackVote: (...args: unknown[]) => mockGetVote(...args),
            setTrackVote: (...args: unknown[]) => mockSetVote(...args),
        },
    },
}))

const toastMock = vi.hoisted(() =>
    Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
)
vi.mock('sonner', () => ({ toast: toastMock }))

import TrackVote from './TrackVote'

function answer(data: Record<string, unknown>, success = true) {
    return Promise.resolve({ data: { success, data } })
}

const likeButton = () => screen.getByRole('button', { name: 'Like this song' })
const dislikeButton = () =>
    screen.getByRole('button', { name: 'Dislike this song' })

describe('TrackVote', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockGetVote.mockImplementation(() =>
            answer({ vote: null, artist: 'Julia Jacklin' }),
        )
        mockSetVote.mockImplementation((_g, _t, vote) =>
            answer({ vote, artist: 'Julia Jacklin' }),
        )
    })

    test('shows the vote the viewer already gave', async () => {
        mockGetVote.mockImplementation(() =>
            answer({ vote: 'dislike', artist: 'Julia Jacklin' }),
        )
        render(<TrackVote guildId='g-1' trackId='t-1' />)

        await waitFor(() =>
            expect(dislikeButton()).toHaveAttribute('aria-pressed', 'true'),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
        expect(mockGetVote).toHaveBeenCalledWith('g-1', 't-1')
    })

    test('a like is saved and offers "More of" the artist', async () => {
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() => expect(mockGetVote).toHaveBeenCalled())

        await userEvent.click(likeButton())

        expect(mockSetVote).toHaveBeenCalledWith('g-1', 't-1', 'like')
        expect(likeButton()).toHaveAttribute('aria-pressed', 'true')
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
        const [message, options] = toastMock.success.mock.calls[0]
        expect(message).toBe('Liked. Autoplay leans toward songs like this.')
        expect(options.action.label).toBe('More of Julia Jacklin')

        // The follow-up votes on the artist, like the Discord reply.
        options.action.onClick()
        await waitFor(() =>
            expect(mockSetVote).toHaveBeenLastCalledWith(
                'g-1',
                't-1',
                'like',
                true,
            ),
        )
        await waitFor(() =>
            expect(toastMock.success).toHaveBeenLastCalledWith(
                'Got it: autoplay will bring more Julia Jacklin when you are in the call.',
            ),
        )
    })

    test('a dislike offers "Less of" the artist', async () => {
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await userEvent.click(dislikeButton())

        await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
        const [, options] = toastMock.success.mock.calls[0]
        expect(options.action.label).toBe('Less of Julia Jacklin')
    })

    test('pressing the active thumb again takes the vote back', async () => {
        mockGetVote.mockImplementation(() =>
            answer({ vote: 'like', artist: 'Julia Jacklin' }),
        )
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() =>
            expect(likeButton()).toHaveAttribute('aria-pressed', 'true'),
        )

        await userEvent.click(likeButton())

        expect(mockSetVote).toHaveBeenCalledWith('g-1', 't-1', null)
        await waitFor(() =>
            expect(toastMock).toHaveBeenCalledWith('Vote removed.'),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
    })

    test('a refused vote goes back to what it was', async () => {
        mockGetVote.mockImplementation(() =>
            answer({ vote: 'dislike', artist: 'Julia Jacklin' }),
        )
        mockSetVote.mockImplementation(() => answer({}, false))
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() =>
            expect(dislikeButton()).toHaveAttribute('aria-pressed', 'true'),
        )

        await userEvent.click(likeButton())

        await waitFor(() =>
            expect(toastMock.error).toHaveBeenCalledWith(
                'Could not save that right now. Try again in a moment.',
            ),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
        expect(dislikeButton()).toHaveAttribute('aria-pressed', 'true')
    })

    test('a new track starts with its own vote', async () => {
        mockGetVote.mockImplementation((_g, trackId) =>
            answer({ vote: trackId === 't-1' ? 'like' : null }),
        )
        const { rerender } = render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() =>
            expect(likeButton()).toHaveAttribute('aria-pressed', 'true'),
        )

        rerender(<TrackVote guildId='g-1' trackId='t-2' />)

        await waitFor(() =>
            expect(mockGetVote).toHaveBeenLastCalledWith('g-1', 't-2'),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
    })

    test('a failed read leaves both thumbs off and usable', async () => {
        mockGetVote.mockImplementation(() => Promise.reject(new Error('down')))
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() => expect(mockGetVote).toHaveBeenCalled())
        // Let the rejected read settle before checking what it left.
        await act(async () => {})

        expect(likeButton()).not.toBeDisabled()
        expect(dislikeButton()).toHaveAttribute('aria-pressed', 'false')
    })

    test('someone outside the call is told to join it', async () => {
        mockSetVote.mockImplementation(() =>
            Promise.resolve({
                data: { success: false, error: 'not_listening' },
            }),
        )
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() => expect(mockGetVote).toHaveBeenCalled())

        await userEvent.click(likeButton())

        await waitFor(() =>
            expect(toastMock.error).toHaveBeenCalledWith(
                'Join the voice channel the bot is in to rate what plays.',
            ),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
    })

    test('an old "More of" toast does nothing once the vote changed', async () => {
        render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() => expect(mockGetVote).toHaveBeenCalled())
        await userEvent.click(likeButton())
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
        const [, options] = toastMock.success.mock.calls[0]

        // Take the like back, then click the stale toast.
        await userEvent.click(likeButton())
        await waitFor(() => expect(mockSetVote).toHaveBeenCalledTimes(2))
        options.action.onClick()

        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(mockSetVote).toHaveBeenCalledTimes(2)
    })

    test('the same song in another server loads that server vote', async () => {
        mockGetVote.mockImplementation((guildId) =>
            answer({ vote: guildId === 'g-1' ? 'like' : null }),
        )
        const { rerender } = render(<TrackVote guildId='g-1' trackId='t-1' />)
        await waitFor(() =>
            expect(likeButton()).toHaveAttribute('aria-pressed', 'true'),
        )

        rerender(<TrackVote guildId='g-2' trackId='t-1' />)

        await waitFor(() =>
            expect(mockGetVote).toHaveBeenLastCalledWith('g-2', 't-1'),
        )
        expect(likeButton()).toHaveAttribute('aria-pressed', 'false')
    })
})
