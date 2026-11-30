import { translatorFor } from '../../i18n'
import { translatedUserFriendlyError } from './friendlyError'

describe('translatedUserFriendlyError', () => {
    it('translates a known failure into the server language', () => {
        expect(
            translatedUserFriendlyError(
                new Error('connection reset'),
                translatorFor('pt-BR'),
            ),
        ).toBe('Erro de conexão. Tente de novo daqui a pouco.')
        expect(
            translatedUserFriendlyError(
                new Error('could not extract stream'),
                translatorFor('es'),
            ),
        ).toContain('No se pudo reproducir esta canción')
    })

    it('shows an error of its own as it is', () => {
        expect(
            translatedUserFriendlyError(
                new Error('No results found'),
                translatorFor('pt-BR'),
            ),
        ).toBe('No results found')
    })
})
