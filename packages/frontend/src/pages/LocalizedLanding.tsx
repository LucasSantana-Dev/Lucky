import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { LANDING_PATHS } from '@/lib/localizedLanding'
import type { SupportedLanguage } from '@/lib/i18n'
import Landing from './Landing'

/**
 * The landing page at `/pt` and `/es`. The address already chose the language
 * (see the detector in `lib/i18n.ts`); picking another one in the menu moves
 * to that language's address, so a reload does not undo the choice.
 */
export default function LocalizedLanding() {
    const { i18n } = useTranslation()
    const navigate = useNavigate()

    useEffect(() => {
        const follow = (lng: string) => {
            const path = LANDING_PATHS[lng as SupportedLanguage]
            if (path) navigate(path, { replace: true })
        }
        i18n.on('languageChanged', follow)
        return () => i18n.off('languageChanged', follow)
    }, [i18n, navigate])

    return <Landing />
}
