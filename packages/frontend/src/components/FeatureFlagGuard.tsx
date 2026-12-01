import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import type { FeatureToggleName } from '@/types'

/**
 * A page that exists only while its feature flag is on (the Spotify page
 * behind SPOTIFY_INTEGRATION). Off, the address leads back to the overview,
 * as if the page did not exist.
 */
export default function FeatureFlagGuard({
    flag,
    children,
}: {
    flag: FeatureToggleName
    children: ReactNode
}) {
    const { t } = useTranslation()
    const { isOn, settled } = useFeatureFlags()
    if (isOn(flag)) return <>{children}</>
    if (!settled) {
        return (
            <div
                className='flex min-h-[40vh] items-center justify-center'
                role='status'
                aria-label={t('common.loading')}
            >
                <Loader2 className='h-8 w-8 animate-spin text-primary' />
            </div>
        )
    }
    return <Navigate to='/overview' replace />
}
