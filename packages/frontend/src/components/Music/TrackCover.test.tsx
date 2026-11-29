import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import TrackCover from './TrackCover'

describe('TrackCover', () => {
    it('shows the saved art', () => {
        const { container } = render(
            <TrackCover thumbnail='https://i.scdn.co/image/abc' />,
        )
        expect(container.querySelector('img')).toHaveAttribute(
            'src',
            'https://i.scdn.co/image/abc',
        )
    })

    it('moves to the YouTube frame, then the note tile, as images fail', () => {
        const { container } = render(
            <TrackCover
                thumbnail='https://i.scdn.co/image/gone'
                url='https://youtu.be/dQw4w9WgXcQ'
            />,
        )
        fireEvent.error(container.querySelector('img')!)
        expect(container.querySelector('img')).toHaveAttribute(
            'src',
            'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        )
        fireEvent.error(container.querySelector('img')!)
        expect(container.querySelector('img')).toBeNull()
        expect(screen.getByTestId('track-cover-fallback')).toBeInTheDocument()
    })

    it('shows the note tile when there is no image to try', () => {
        render(<TrackCover url='https://open.spotify.com/track/x' />)
        expect(screen.getByTestId('track-cover-fallback')).toBeInTheDocument()
    })
})
