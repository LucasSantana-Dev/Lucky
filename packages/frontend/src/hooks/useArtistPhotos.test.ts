import { describe, test, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { api } from '@/services/api'
import { useArtistPhotos, resetArtistPhotosForTests } from './useArtistPhotos'

vi.mock('@/services/api', () => ({
    api: { artists: { getPhotos: vi.fn() } },
}))

const getPhotos = vi.mocked(api.artists.getPhotos)

describe('useArtistPhotos', () => {
    beforeEach(() => {
        resetArtistPhotosForTests()
        getPhotos.mockReset()
    })

    test('maps each name to its https photo, null when there is none', async () => {
        getPhotos.mockResolvedValue({
            data: {
                photos: [
                    { name: 'Queen', imageUrl: 'https://i.scdn.co/q.jpg' },
                    { name: 'Nobody', imageUrl: null },
                    { name: 'Bad', imageUrl: 'javascript:alert(1)' },
                ],
            },
        } as never)

        const { result } = renderHook(() =>
            useArtistPhotos(['Queen', 'Nobody', 'Bad', 'Queen']),
        )

        await waitFor(() =>
            expect(result.current).toEqual({
                Queen: 'https://i.scdn.co/q.jpg',
                Nobody: null,
                Bad: null,
            }),
        )
        expect(getPhotos).toHaveBeenCalledTimes(1)
        expect(getPhotos).toHaveBeenCalledWith(['Queen', 'Nobody', 'Bad'])
    })

    test('asks only for names it has not seen and splits big lists', async () => {
        getPhotos.mockImplementation(
            async (names) =>
                ({
                    data: {
                        photos: names.map((name) => ({ name, imageUrl: null })),
                    },
                }) as never,
        )
        const first = renderHook(() => useArtistPhotos(['A']))
        await waitFor(() => expect(first.result.current).toEqual({ A: null }))

        const many = ['A', ...Array.from({ length: 25 }, (_, i) => `N${i}`)]
        const second = renderHook(() => useArtistPhotos(many))
        await waitFor(() =>
            expect(Object.keys(second.result.current)).toHaveLength(26),
        )
        expect(getPhotos).toHaveBeenCalledTimes(3)
        expect(getPhotos.mock.calls[1]![0]).toHaveLength(20)
        expect(getPhotos.mock.calls[2]![0]).toHaveLength(5)
    })

    test('a failed lookup leaves names out and is retried later', async () => {
        getPhotos.mockRejectedValueOnce(new Error('503'))
        const first = renderHook(() => useArtistPhotos(['Queen']))
        await waitFor(() => expect(getPhotos).toHaveBeenCalledTimes(1))
        expect(first.result.current).toEqual({})

        getPhotos.mockResolvedValue({
            data: { photos: [{ name: 'Queen', imageUrl: null }] },
        } as never)
        const second = renderHook(() => useArtistPhotos(['Queen']))
        await waitFor(() =>
            expect(second.result.current).toEqual({ Queen: null }),
        )
        expect(getPhotos).toHaveBeenCalledTimes(2)
    })

    test('does not call the API for an empty ranking', () => {
        const { result } = renderHook(() => useArtistPhotos([]))
        expect(result.current).toEqual({})
        expect(getPhotos).not.toHaveBeenCalled()
    })
})
