import { describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BrandButton from './BrandButton'

describe('BrandButton', () => {
    test('Spotify uses its green with a black label (readable on dark panels)', () => {
        render(<BrandButton brand='spotify'>Conectar com Spotify</BrandButton>)
        const button = screen.getByRole('button', {
            name: 'Conectar com Spotify',
        })
        expect(button.className).toContain('bg-brand-spotify')
        expect(button.className).toContain('text-black')
        expect(button.className).not.toContain('text-white')
        expect(button.querySelector('svg')).not.toBeNull()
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
        expect(button.querySelector('path[d^="M20.317"]')).toBeNull()
        fireEvent.click(button)
        expect(onClick).not.toHaveBeenCalled()
    })
})
