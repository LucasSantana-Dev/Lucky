import { useTranslation } from 'react-i18next'
import { Shield } from 'lucide-react'
import Skeleton from '@/components/ui/Skeleton'
import FeatureCard from '@/components/Features/FeatureCard'
import FeatureErrorBanner from '@/components/Features/FeatureErrorBanner'
import { groupFeaturesByCategory } from '@/components/Features/featureCategories'
import { useFeaturesStore } from '@/stores/featuresStore'
import { useFeatures } from '@/hooks/useFeatures'
import { usePageMetadata } from '@/hooks/usePageMetadata'

export default function FeaturesPage() {
    const { t } = useTranslation()
    const features = useFeaturesStore((state) => state.features)
    const { globalToggles, isLoading, loadError, retryLoad } = useFeatures()
    usePageMetadata({
        title: t('ui.meta.featuresTitle'),
        description: t('ui.meta.featuresDescription'),
    })

    if (isLoading) {
        return (
            <main className='p-6 space-y-6'>
                <Skeleton className='h-10 w-48' />
                <div className='space-y-4'>
                    {[1, 2, 3].map((i) => (
                        <Skeleton key={i} className='h-24 w-full' />
                    ))}
                </div>
            </main>
        )
    }

    return (
        <main className='p-4 md:p-6 space-y-8'>
            <header className='flex items-center gap-3'>
                <Shield
                    className='w-7 h-7 text-lucky-brand-text'
                    aria-hidden='true'
                />
                <h1 className='type-h1 text-lucky-text-primary'>
                    {t('ui.features.title')}
                </h1>
            </header>

            {loadError && (
                <FeatureErrorBanner
                    loadError={loadError}
                    retryLoad={retryLoad}
                />
            )}

            <section>
                <h2 className='text-lg font-semibold text-white mb-2'>
                    {t('ui.features.available')}
                </h2>
                <p className='text-sm text-lucky-text-secondary mb-6'>
                    {t('ui.features.availableDescription')}
                </p>
                <div className='space-y-6'>
                    {groupFeaturesByCategory(features).map(
                        ({ category, features: group }) => (
                            <section
                                key={category}
                                aria-labelledby={`modules-${category}`}
                                className='space-y-3'
                            >
                                <h3
                                    id={`modules-${category}`}
                                    className='text-base font-semibold text-lucky-text-primary'
                                >
                                    {t(
                                        `ui.features.categories.${category}.title`,
                                    )}
                                </h3>
                                <div className='grid grid-cols-1 gap-3 xl:grid-cols-2'>
                                    {group.map((feature) => (
                                        <FeatureCard
                                            key={feature.name}
                                            feature={feature}
                                            // The catalog carries the real
                                            // global state for everyone; the
                                            // toggles map only loads for admins.
                                            enabled={
                                                feature.enabled ??
                                                globalToggles[feature.name] ??
                                                true
                                            }
                                            onToggle={() => {}}
                                            readOnly
                                        />
                                    ))}
                                </div>
                            </section>
                        ),
                    )}
                </div>
            </section>
        </main>
    )
}
