import type { SupportedLanguage } from './i18n'

/**
 * One address per language of the landing page. `/` follows the visitor's
 * browser, so search engines only ever saw it in English: a search in
 * Portuguese or Spanish had no page of ours to show. `/pt` and `/es` always
 * render in their language and are linked to each other through hreflang (see
 * `lib/seo/routeMeta.ts`).
 */
export const LANDING_PATHS: Record<SupportedLanguage, string> = {
    en: '/',
    'pt-BR': '/pt',
    es: '/es',
}

/** Language a localized landing address asks for; undefined anywhere else. */
export function landingLanguage(
    pathname: string,
): SupportedLanguage | undefined {
    const path = pathname.replace(/\/$/, '')
    if (path === LANDING_PATHS['pt-BR']) return 'pt-BR'
    if (path === LANDING_PATHS.es) return 'es'
    return undefined
}
