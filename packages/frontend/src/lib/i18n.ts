import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import en from '@/locales/en.json'
import ptBR from '@/locales/pt-BR.json'
import es from '@/locales/es.json'

export const SUPPORTED_LANGUAGES = ['en', 'pt-BR', 'es'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

void i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
        // Each top-level group is exposed BOTH under the default `translation`
        // namespace (pages call t('group.key')) AND as its own namespace (pages
        // using useTranslation('group') + t('key')). Both conventions are in use.
        resources: {
            en: { translation: en, ...en },
            'pt-BR': { translation: ptBR, ...ptBR },
            es: { translation: es, ...es },
        },
        fallbackLng: 'en',
        supportedLngs: SUPPORTED_LANGUAGES,
        interpolation: { escapeValue: false },
        detection: {
            order: ['localStorage', 'navigator'],
            lookupLocalStorage: 'lucky-language',
            caches: ['localStorage'],
            // Any regional variant maps to the one we ship: pt-PT reads
            // pt-BR, es-MX and es-ES read es.
            convertDetectedLanguage: (lng: string) => {
                const lower = lng.toLowerCase()
                if (lower.startsWith('pt')) return 'pt-BR'
                if (lower.startsWith('es')) return 'es'
                return lng
            },
        },
        returnNull: false,
    })

// Screen readers and the browser's own hyphenation and translation offers
// read the page language from <html lang>.
const syncHtmlLang = (lng: string) => {
    if (typeof document !== 'undefined') document.documentElement.lang = lng
}
i18n.on('languageChanged', syncHtmlLang)
if (i18n.language) syncHtmlLang(i18n.language)

export default i18n
