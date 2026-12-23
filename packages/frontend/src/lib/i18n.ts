import i18n, { type BackendModule, type ResourceKey } from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import en from '@/locales/en.json'
import { landingLanguage } from './localizedLanding'

export const SUPPORTED_LANGUAGES = ['en', 'pt-BR', 'es'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

type Catalogue = Record<string, ResourceKey>

// English ships in the main bundle: it is the fallback for every language and
// what crawlers render. The other catalogues (~30 kB gzip each) are fetched
// only by the visitors who use them, instead of every visitor downloading all
// three on first load.
const lazyCatalogues: Record<string, () => Promise<{ default: Catalogue }>> = {
    'pt-BR': () => import('@/locales/pt-BR.json'),
    es: () => import('@/locales/es.json'),
}

export const loadCatalogue = async (lng: string): Promise<Catalogue> => {
    if (lng === 'en') return en as Catalogue
    const load = lazyCatalogues[lng]
    if (!load) return {}
    return (await load()).default
}

// Each top-level group is exposed BOTH under the default `translation`
// namespace (pages call t('group.key')) AND as its own namespace (pages
// using useTranslation('group') + t('key')). Both conventions are in use.
export const pickNamespace = (catalogue: Catalogue, ns: string): ResourceKey =>
    ns === 'translation' ? catalogue : (catalogue[ns] ?? {})

export const lazyLocaleBackend: BackendModule = {
    type: 'backend',
    init: () => {},
    read: (lng, ns, callback) => {
        loadCatalogue(lng).then(
            (catalogue) => callback(null, pickNamespace(catalogue, ns)),
            (err: unknown) =>
                callback(err instanceof Error ? err : new Error(String(err)), null),
        )
    },
}

// `/pt` and `/es` are Portuguese and Spanish pages whatever the browser says.
const languageDetector = new LanguageDetector()
languageDetector.addDetector({
    name: 'landingPath',
    lookup: () => landingLanguage(window.location.pathname),
})

export const i18nReady = i18n
    .use(lazyLocaleBackend)
    .use(languageDetector)
    .use(initReactI18next)
    .init({
        resources: {
            en: { translation: en, ...en },
        },
        partialBundledLanguages: true,
        // Load every group namespace with the language, so a page calling
        // useTranslation('group') never suspends on a missing namespace.
        ns: ['translation', ...Object.keys(en)],
        defaultNS: 'translation',
        fallbackLng: 'en',
        supportedLngs: SUPPORTED_LANGUAGES,
        interpolation: { escapeValue: false },
        detection: {
            order: ['landingPath', 'localStorage', 'navigator'],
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
