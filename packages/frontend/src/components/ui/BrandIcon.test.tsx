import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import {
    BRANDS,
    BrandIcon,
    brandButtonStyle,
    brandIconComponent,
} from './BrandIcon'

describe('BrandIcon', () => {
    test('fills with the brand color and hides itself when decorative', () => {
        const { container } = render(<BrandIcon brand='spotify' />)
        const svg = container.querySelector('svg')!
        expect(svg.getAttribute('fill')).toBe(BRANDS.spotify.color)
        expect(svg.getAttribute('aria-hidden')).toBe('true')
    })

    test('exposes an accessible name when titled', () => {
        const { getByRole } = render(
            <BrandIcon brand='lastfm' title='Last.fm' />,
        )
        expect(getByRole('img', { name: 'Last.fm' })).toBeInTheDocument()
    })

    test('sidebar component and button style use the brand palette', () => {
        const Twitch = brandIconComponent('twitch')
        const { container } = render(<Twitch className='h-4 w-4' />)
        expect(container.querySelector('svg')?.getAttribute('class')).toBe(
            'h-4 w-4',
        )
        expect(brandButtonStyle('spotify')).toEqual({
            backgroundColor: '#1ED760',
            color: '#000000',
        })
    })
})
