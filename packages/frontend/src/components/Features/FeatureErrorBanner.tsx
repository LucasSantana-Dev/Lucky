import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import { api } from '@/services/api'
import type { FeatureLoadErrorState } from '@/stores/featuresStore'

interface FeatureErrorBannerProps {
    loadError: FeatureLoadErrorState
    retryLoad: () => void
}

export default function FeatureErrorBanner({
    loadError,
    retryLoad,
}: FeatureErrorBannerProps) {
    const { t } = useTranslation()
    return (
        <section className='rounded-xl border border-lucky-border bg-lucky-bg-secondary/80 p-4'>
            <div className='flex items-start gap-3'>
                <AlertTriangle className='h-5 w-5 text-lucky-yellow mt-0.5' />
                <div className='space-y-3'>
                    <div>
                        <h2 className='type-body-sm font-semibold text-lucky-text-primary'>
                            {t('features.loadErrorTitle')}
                        </h2>
                        <p className='text-sm text-lucky-text-secondary'>
                            {loadError.message}
                        </p>
                    </div>
                    <div className='flex items-center gap-3'>
                        <Button size='sm' onClick={retryLoad}>
                            {t('common.retry')}
                        </Button>
                        {(loadError.kind === 'auth' ||
                            loadError.kind === 'forbidden') && (
                            <a
                                href={api.auth.getDiscordLoginUrl()}
                                className='text-sm text-lucky-text-secondary hover:text-lucky-text-primary'
                            >
                                {t('features.reauthenticate')}
                            </a>
                        )}
                    </div>
                </div>
            </div>
        </section>
    )
}
