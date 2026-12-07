import { afterEach, describe, expect, test } from 'vitest'
import i18n from '@/lib/i18n'

describe('i18n language resolution', () => {
    const initial = i18n.language

    afterEach(async () => {
        await i18n.changeLanguage(initial)
    })

    test('pt-BR stays in the hierarchy and resolves Portuguese strings', async () => {
        await i18n.changeLanguage('pt-BR')

        expect(i18n.languages).toContain('pt-BR')
        expect(i18n.t('config.back')).toBe('Voltar')
    })

    test('en-US still resolves the English strings', async () => {
        await i18n.changeLanguage('en-US')

        expect(i18n.t('config.back')).toBe('Back')
    })
})

describe('lazy locale catalogues', () => {
    test('English is bundled; pt-BR and es load on demand', async () => {
        const { loadCatalogue } = await import('@/lib/i18n')
        expect(await loadCatalogue('en')).toHaveProperty('config')
        expect(await loadCatalogue('es')).toHaveProperty('config')
        expect(await loadCatalogue('xx')).toEqual({})
    })

    test('pickNamespace returns the whole catalogue or one group', async () => {
        const { pickNamespace } = await import('@/lib/i18n')
        const catalogue = { config: { back: 'Back' } }
        expect(pickNamespace(catalogue, 'translation')).toBe(catalogue)
        expect(pickNamespace(catalogue, 'config')).toEqual({ back: 'Back' })
        expect(pickNamespace(catalogue, 'missing')).toEqual({})
    })

    test('backend read answers a namespace of a lazy language', async () => {
        const { lazyLocaleBackend } = await import('@/lib/i18n')
        const result = await new Promise<unknown>((resolve, reject) => {
            lazyLocaleBackend.read('pt-BR', 'config', (err, data) =>
                err ? reject(err) : resolve(data),
            )
        })
        expect(result).toHaveProperty('back', 'Voltar')
    })
})
