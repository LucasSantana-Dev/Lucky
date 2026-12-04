import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import Skeleton from '@/components/ui/Skeleton'
import AdminSectionHeader from '@/components/Admin/AdminSectionHeader'
import GlobalTogglesSection from '@/components/Features/GlobalTogglesSection'
import FeatureErrorBanner from '@/components/Features/FeatureErrorBanner'
import { useFeatures } from '@/hooks/useFeatures'

export default function AdminFlagsPage() {
    const { t } = useTranslation()
    const {
        globalToggles,
        globalToggleProvider,
        globalTogglesWritable,
        isLoading,
        loadError,
        retryLoad,
        handleGlobalToggle,
    } = useFeatures()

    return (
        <section aria-labelledby='global-toggles-heading' className='space-y-4'>
            <div className='flex items-start justify-between gap-3'>
                <AdminSectionHeader
                    id='global-toggles-heading'
                    title={t('admin.globalFeatureToggles')}
                    subtitle={t('admin.manageFeatureFlags')}
                />
                {loadError && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={retryLoad}
                        className='text-lucky-text-secondary hover:text-lucky-text-primary'
                        aria-label={t('ui.features.retryLoad')}
                    >
                        <RotateCcw className='w-4 h-4' />
                    </Button>
                )}
            </div>
            {loadError && (
                <FeatureErrorBanner
                    loadError={loadError}
                    retryLoad={retryLoad}
                />
            )}
            {isLoading ? (
                <div className='space-y-3'>
                    {[1, 2, 3].map((i) => (
                        <Skeleton key={i} className='h-10 w-full' />
                    ))}
                </div>
            ) : (
                <GlobalTogglesSection
                    toggles={globalToggles}
                    provider={globalToggleProvider}
                    writable={globalTogglesWritable}
                    onToggle={handleGlobalToggle}
                />
            )}
        </section>
    )
}
