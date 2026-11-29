import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import i18n from 'i18next'
import LanguageSwitcher from './LanguageSwitcher'
import * as en from '@/locales/en.json'
import * as ptBR from '@/locales/pt-BR.json'
import * as es from '@/locales/es.json'

i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: {
        en: { translation: en },
        'pt-BR': { translation: ptBR },
        es: { translation: es },
    },
    interpolation: { escapeValue: false },
    returnNull: false,
})

describe('LanguageSwitcher', () => {
    beforeEach(() => {
        void i18n.changeLanguage('en')
    })

    it('hides the text label below the sm breakpoint so the header fits 375px', () => {
        render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )
        const label = screen.getByText('English')
        expect(label).toHaveClass('hidden', 'sm:inline')
        expect(
            screen.getByRole('button', { name: /language/i }),
        ).toBeInTheDocument()
    })

    it('renders language switcher with current language label', () => {
        render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        expect(screen.getByTitle('Language')).toBeInTheDocument()
    })

    it('opens dropdown and displays language options', async () => {
        const user = userEvent.setup()
        render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        const trigger = screen.getByTitle('Language')
        await user.click(trigger)

        const languageOptions = screen.getAllByText('English')
        expect(languageOptions.length).toBeGreaterThan(1)
        expect(screen.getByText('Português (Brasil)')).toBeInTheDocument()
    })

    it('changes language when selecting Portuguese', async () => {
        const user = userEvent.setup()
        const { rerender } = render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        const trigger = screen.getByTitle('Language')
        await user.click(trigger)

        const ptBrOption = screen.getByText('Português (Brasil)')
        await user.click(ptBrOption)

        await new Promise((resolve) => setTimeout(resolve, 100))
        rerender(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        expect(i18n.language).toBe('pt-BR')
    })

    it('changes language when selecting English from Portuguese', async () => {
        const user = userEvent.setup()

        await i18n.changeLanguage('pt-BR')

        const { rerender } = render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        const trigger = screen.getByTitle('Idioma')
        await user.click(trigger)

        const enOptions = screen.getAllByText('English')
        await user.click(enOptions[enOptions.length - 1])

        await new Promise((resolve) => setTimeout(resolve, 100))
        rerender(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )

        expect(i18n.language).toBe('en')
    })

    it('switches to Spanish and labels the menu in Spanish', async () => {
        const user = userEvent.setup()
        render(
            <I18nextProvider i18n={i18n}>
                <LanguageSwitcher />
            </I18nextProvider>,
        )
        await user.click(screen.getByTitle('Language'))
        await user.click(screen.getByText('Español'))
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(i18n.language).toBe('es')
        expect(await screen.findByTitle(es.common.language)).toBeInTheDocument()
    })
})
