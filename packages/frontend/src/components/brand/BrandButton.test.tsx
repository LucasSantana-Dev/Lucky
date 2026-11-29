import { describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BrandButton from './BrandButton'
import { BrandIcon } from './BrandIcons'
import { BRAND_HEX } from './brands'

describe('BrandButton', () => {
    test('Spotify uses its green with a black label (readable on dark panels)', () => {
        render(<BrandButton brand='spotify'>Conectar com Spotify</BrandButton>)
        const button = screen.getByRole('button', {
            name: 'Conectar com Spotify',
        })
        expect(button.className).toContain('bg-brand-spotify')
        expect(button.className).toContain('text-black')
        expect(button.className).not.toContain('text-white')
        expect(button.querySelector('svg[data-brand="spotify"]')).not.toBeNull()
    })

    test.each(['lastfm', 'twitch', 'discord'] as const)(
        '%s uses its own color with a white label',
        (brand) => {
            render(<BrandButton brand={brand}>Go</BrandButton>)
            const button = screen.getByRole('button', { name: 'Go' })
            expect(button.className).toContain(`bg-brand-${brand}`)
            expect(button.className).toContain('text-white')
        },
    )

    test('loading disables the button and swaps the logo for a spinner', () => {
        const onClick = vi.fn()
        render(
            <BrandButton brand='discord' loading onClick={onClick}>
                Entrar
            </BrandButton>,
        )
        const button = screen.getByRole('button', { name: 'Entrar' })
        expect(button).toBeDisabled()
        expect(button).toHaveAttribute('aria-busy', 'true')
        expect(button.querySelector('svg[data-brand]')).toBeNull()
        fireEvent.click(button)
        expect(onClick).not.toHaveBeenCalled()
    })
})

describe('BrandIcon', () => {
    test('paints the official color by default and is hidden from screen readers', () => {
        const { container } = render(<BrandIcon brand='lastfm' />)
        const svg = container.querySelector('svg')
        expect(svg).toHaveAttribute('fill', BRAND_HEX.lastfm)
        expect(svg).toHaveAttribute('aria-hidden', 'true')
    })

    test('follows the text color and exposes a title when labelled', () => {
        render(<BrandIcon brand='twitch' tone='current' title='Twitch' />)
        const svg = screen.getByRole('img', { name: 'Twitch' })
        expect(svg).toHaveAttribute('fill', 'currentColor')
    })
})
