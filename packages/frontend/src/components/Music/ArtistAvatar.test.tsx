import { describe, test, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ArtistAvatar from './ArtistAvatar'

describe('ArtistAvatar', () => {
    test('shows initials when there is no photo', () => {
        render(<ArtistAvatar name='Rick Astley' imageUrl={null} />)
        expect(screen.getByTestId('artist-avatar-fallback')).toHaveTextContent(
            'RA',
        )
        expect(document.querySelector('img')).toBeNull()
    })

    test('keeps initials until the photo loads, then hides them', () => {
        render(<ArtistAvatar name='Queen' imageUrl='https://i.scdn.co/q.jpg' />)
        const img = document.querySelector('img')!
        expect(img).toHaveAttribute('src', 'https://i.scdn.co/q.jpg')
        expect(screen.getByTestId('artist-avatar-fallback')).toHaveTextContent(
            'QU',
        )
        fireEvent.load(img)
        expect(screen.queryByTestId('artist-avatar-fallback')).toBeNull()
    })

    test('falls back to initials when the photo fails', () => {
        render(<ArtistAvatar name='Pitty' imageUrl='https://i.scdn.co/p.jpg' />)
        fireEvent.error(document.querySelector('img')!)
        expect(document.querySelector('img')).toBeNull()
        expect(screen.getByTestId('artist-avatar-fallback')).toHaveTextContent(
            'PI',
        )
    })
})
