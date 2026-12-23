import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/lib/i18n'
import { landingLanguage } from '@/lib/localizedLanding'
import LocalizedLanding from './pages/LocalizedLanding'

vi.mock('./pages/Landing', () => ({ default: () => <p>landing</p> }))

function Where() {
    return <output>{useLocation().pathname}</output>
}

describe('localized landing', () => {
    beforeEach(() => i18n.changeLanguage('pt-BR'))
    afterEach(() => i18n.changeLanguage('en'))

    it.each([
        ['/pt', 'pt-BR'],
        ['/pt/', 'pt-BR'],
        ['/es', 'es'],
        ['/', undefined],
        ['/ptx', undefined],
        ['/docs/es', undefined],
    ])('%s asks for %s', (path, lang) => {
        expect(landingLanguage(path)).toBe(lang)
    })

    it('starts in the language of the address, over the saved one', async () => {
        localStorage.setItem('lucky-language', 'en')
        window.history.replaceState(null, '', '/es')
        vi.resetModules()
        const fresh = await import('@/lib/i18n')
        await fresh.i18nReady
        expect(fresh.default.language).toBe('es')
        window.history.replaceState(null, '', '/')
    })

    it.each([
        ['es', '/es'],
        ['en', '/'],
    ])('choosing %s in the menu moves to %s', async (lng, path) => {
        render(
            <MemoryRouter initialEntries={['/pt']}>
                <LocalizedLanding />
                <Where />
            </MemoryRouter>,
        )
        await act(() => i18n.changeLanguage(lng))
        await waitFor(() =>
            expect(screen.getByRole('status')).toHaveTextContent(path),
        )
        expect(screen.getByRole('status').textContent).toBe(path)
    })
})
