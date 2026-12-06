import { Lock, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import Skeleton from '@/components/ui/Skeleton'
import { AdminPageHeader } from '@/components/Admin/AdminChrome'
import GlobalTogglesSection from '@/components/Features/GlobalTogglesSection'
import FeatureErrorBanner from '@/components/Features/FeatureErrorBanner'
import { useFeatures } from '@/hooks/useFeatures'
import { canWriteAdmin } from '@/components/Admin/adminAccess'
import { selectAdminRole } from '@/lib/adminRole'
import { useAuthStore } from '@/stores/authStore'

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
    const canWrite = canWriteAdmin(useAuthStore(selectAdminRole))

    return (
        <section aria-labelledby='global-toggles-heading' className='space-y-4'>
            <div className='flex items-start justify-between gap-3'>
                <AdminPageHeader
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
            {!canWrite && (
                <p
                    className='flex items-center gap-2 rounded-md border border-lucky-border bg-lucky-bg-tertiary px-3 py-2 type-body-sm text-lucky-text-secondary'
                    data-testid='flags-readonly'
                >
                    <Lock className='h-4 w-4 shrink-0' aria-hidden='true' />
                    {t('admin.access.flagsReadOnly')}
                </p>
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
                    canEdit={canWrite}
                    onToggle={handleGlobalToggle}
                />
            )}
        </section>
    )
}
